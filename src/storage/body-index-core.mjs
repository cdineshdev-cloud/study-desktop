import {projectSearchTexts,visibleSearchQuery,SEARCH_PROJECTION_VERSION} from './search-projection';
const B=16384,SHARD=1024,MAX_DOCS=100100,MAX_CHARS=4096,MAX_RAW=32768,MAX_GRAMS=512,MAX_BYTES=32*1024*1024,MAX_RECORDS=150000,MAX_UNCOVERED=1024,MAX_CANDIDATES=2048,MAX_DIRTY=256;
const norm=s=>s.normalize().trim().toLowerCase();
function projection(x){const html=x.html||'';if([x.name,x.type==='folder'?undefined:x.label,x.answer,x.trick,html].some(v=>typeof v==='string'&&v.length>MAX_RAW))return null;const text=projectSearchTexts(x);return !text||text.legacy.length>MAX_CHARS||(text.visible?.length??0)>MAX_CHARS?null:text}
const hash=(a,b,c)=>(Math.imul(a,0x9e3779b1)^Math.imul(b,0x85ebca6b)^Math.imul(c,0xc2b2ae35))&(B-1);
function grams(s,stamps,mark,max=Infinity){const out=[];let a=-1,b=-1;for(const char of s){const c=char.codePointAt(0);if(a>=0){const h=hash(a,b,c);if(stamps[h]!==mark){stamps[h]=mark;out.push(h);if(out.length>max)return null}}a=b;b=c}return out}
function pack(list){const out=new Uint8Array(list.length*2);let at=0,prev=0;for(const n of list){let delta=n-prev;prev=n;while(delta>=128){out[at++]=(delta&127)|128;delta>>>=7}out[at++]=delta}return out.slice(0,at)}
function unpack(data){const out=[];let value=0,shift=0,prev=0;for(const byte of data){value|=(byte&127)<<shift;if(byte&128){shift+=7;if(shift>21)throw Error('bad posting')}else{prev+=value;if(prev>=SHARD||out.length&&prev<=out.at(-1))throw Error('bad ordinal');out.push(prev);value=0;shift=0}}if(shift)throw Error('truncated posting');return out}
export class SessionBodyIndex {
 constructor(){this.counts=new Uint32Array(B);this.stamps=new Uint32Array(B);this.shards=[];this.uncovered=[];this.ids=[];this.postings=new Map();this.docs=0;this.records=0;this.retainedBytes=this.counts.byteLength+this.stamps.byteLength;this.mark=0;this.last=undefined;this.ready=false}
 append(row){
  if(this.ready||typeof row.id!=='string'||(this.last!==undefined&&row.id<=this.last))throw Error('non-monotonic committed primary key');
  if(++this.docs>MAX_DOCS)throw Error('body-index row cap');this.last=row.id;
  const ordinal=this.ids.length;this.ids.push(row.id);
  const text=projection(row),mark=++this.mark;
  let gs=text===null?null:grams(text.legacy,this.stamps,mark,MAX_GRAMS);
  // Each row's postings contain the union of both projections; reuse one
  // stamp so no bucket can ever receive a duplicate ordinal.
  if(gs!==null&&typeof text.visible==='string'){const extra=grams(text.visible,this.stamps,mark,MAX_GRAMS-gs.length);gs=extra===null?null:gs.concat(extra)}
  if(gs===null){this.uncovered.push(row.id);if(this.uncovered.length>MAX_UNCOVERED)throw Error('body-index coverage cap')}
  else for(const bucket of gs){const list=this.postings.get(bucket)??[];list.push(ordinal);this.postings.set(bucket,list);this.counts[bucket]++}
  if(this.ids.length===SHARD)this.flush()
 }
 flush(){
  if(!this.ids.length)return;
  const buckets=Uint16Array.from([...this.postings.keys()].sort((a,b)=>a-b));const offsets=new Uint32Array(buckets.length+1);
  let size=0;const packed=[],ids=this.ids;
  for(let i=0;i<buckets.length;i++){const data=pack(this.postings.get(buckets[i]));packed.push(data);size+=data.byteLength;offsets[i+1]=size}
  const payload=new Uint8Array(size);for(let i=0;i<packed.length;i++)payload.set(packed[i],offsets[i]);
  this.retainedBytes+=payload.byteLength+offsets.byteLength+buckets.byteLength+ids.reduce((n,id)=>n+2*id.length+40,0)+128;
  this.records+=buckets.length;
  if(this.retainedBytes>MAX_BYTES||this.records>MAX_RECORDS)throw Error('body-index capacity cap');
  this.shards.push({ids,buckets,offsets,payload});this.ids=[];this.postings=new Map();
 }
 finish(){this.flush();this.ready=true;return {projectionVersion:SEARCH_PROJECTION_VERSION,docs:this.docs,records:this.records,retainedBytes:this.retainedBytes,uncovered:this.uncovered.length}}
 candidates(query,dirty=[]){
  if(!this.ready||dirty.length>MAX_DIRTY)return null;
  // The caller passes the exact normalized durable query. Falling back is
  // safer than renormalizing a non-idempotent Unicode string or matching a
  // newline/NUL against the worker's deliberately conservative HTML projection.
  const q=norm(query);if(q!==query||/[\r\n\0]/.test(q)||[...q].length<3||q.length>MAX_CHARS||/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/u.test(q))return null;
  const vq=visibleSearchQuery(q),queries=vq===undefined||vq===q?[q]:[q,vq],covered=new Set();
  // An exact match may be in the historical raw lane OR visible lane. For
  // differently spaced queries, union their conservative candidate sets;
  // an over-broad lane must fall back, never silently drop its matches.
  for(const query of queries){
   if([...query].length<3||query.length>MAX_CHARS)return null;
   const gs=grams(query,new Uint32Array(B),1);if(!gs.length)return null;
   const rare=gs.sort((a,b)=>this.counts[a]-this.counts[b]).slice(0,3);
   if(this.counts[rare[0]]+this.uncovered.length+dirty.length>MAX_CANDIDATES)return null;
   // Every exact substring contains every one of its distinct hashed trigrams.
   // Intersect at most three bounded snapshot postings; collisions only widen
   // matches. Never intersect the uncovered rows or post-build dirty overlay.
   let lane;
   for(const bucket of rare){
    if(this.counts[bucket]>MAX_CANDIDATES)break;
    const found=new Set();let count=0;
    for(const {ids,buckets,offsets,payload} of this.shards){
     let lo=0,hi=buckets.length;
     while(lo<hi){const mid=(lo+hi)>>>1;if(buckets[mid]<bucket)lo=mid+1;else hi=mid}
     if(buckets[lo]!==bucket)continue;
     try{for(const n of unpack(payload.subarray(offsets[lo],offsets[lo+1]))){if(n>=ids.length||++count>MAX_CANDIDATES)return null;found.add(ids[n])}}catch{return null}
    }
    if(count!==this.counts[bucket]||found.size!==count)return null;
    lane=lane===undefined?found:new Set([...lane].filter(id=>found.has(id)));
   }
   for(const id of lane??[])covered.add(id);
   if(covered.size+this.uncovered.length+dirty.length>MAX_CANDIDATES)return null;
  }
  const out=new Set([...this.uncovered,...dirty,...covered]);
  return out.size<=MAX_CANDIDATES?[...out].sort():null
 }
}
