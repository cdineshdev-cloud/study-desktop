/** Test-only derived index feasibility. NEVER imported by the app or backup. */
const B=16384,SHARD=1024,READ=128,MAX_DOCS=100100,MAX_CHARS=4096,MAX_RAW=32768,MAX_GRAMS=512,MAX_BYTES=32*1024*1024,MAX_RECORDS=150000,MAX_UNCOVERED=1024,MAX_CANDIDATES=2048,MAX_DIRTY=256;
const enc=new TextEncoder(),bytes=x=>enc.encode(JSON.stringify(x)).length,norm=s=>s.normalize().trim().toLowerCase(),extensions={deck:'.terms',notes:'.notes',concepts:'.concept',flowcharts:'.flowchart',stickies:'.sticky'};
function collectionFilename(name,kind){const ext=extensions[kind];return !ext||name.toLowerCase().endsWith(ext)?name:name+ext}
// Worker cannot use the app's textarea decoder. Uncertain HTML is explicitly
// uncovered rather than changing the canonical search semantics.
function projection(x){const html=x.html||'';if(html.length>MAX_RAW)return null;const stripped=html.replace(/<[^>]*>/g,' ');if(/[&<\r\n\0]/.test(stripped))return null;const text=norm([x.name,collectionFilename(x.name,x.type),x.label,x.answer,x.trick,stripped].join(' '));return text.length>MAX_CHARS?null:text}
const hash=(a,b,c)=>(Math.imul(a,0x9e3779b1)^Math.imul(b,0x85ebca6b)^Math.imul(c,0xc2b2ae35))&(B-1);
function grams(s,stamps,mark,max=Infinity){const out=[];let a=-1,b=-1;for(const char of s){const c=char.codePointAt(0);if(a>=0){const h=hash(a,b,c);if(stamps[h]!==mark){stamps[h]=mark;out.push(h);if(out.length>max)return null}}a=b;b=c}return out}
function pack(list){const out=new Uint8Array(list.length*2);let at=0,prev=0;for(const n of list){let delta=n-prev;prev=n;while(delta>=128){out[at++]=(delta&127)|128;delta>>>=7}out[at++]=delta}return out.slice(0,at)}
function unpack(data){const out=[];let value=0,shift=0,prev=0;for(const byte of data){value|=(byte&127)<<shift;if(byte&128){shift+=7;if(shift>21)throw Error('bad posting')}else{prev+=value;if(prev>=SHARD||out.length&&prev<=out.at(-1))throw Error('bad ordinal');out.push(prev);value=0;shift=0}}if(shift)throw Error('truncated posting');return out}
const req=r=>new Promise((ok,bad)=>{r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error)}),finished=t=>new Promise((ok,bad)=>{t.oncomplete=ok;t.onabort=()=>bad(t.error??Error('abort'));t.onerror=()=>{}});
function open(name,kind){return new Promise((ok,bad)=>{const r=indexedDB.open(name,1);r.onupgradeneeded=()=>{if(kind==='canonical'){r.transaction.abort();bad(Error('Canonical fixture absent'));return}r.result.createObjectStore('post',{keyPath:['bucket','shard']});r.result.createObjectStore('docs',{keyPath:'shard'});r.result.createObjectStore('meta',{keyPath:'id'})};r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error);r.onblocked=()=>bad(Error('blocked'))})}
const read=(db,tab,method,...args)=>req(db.transaction(tab,'readonly').objectStore(tab)[method](...args));
let canonical,derived,scope,baseRevision=-1,trusted=false,active=null,names;
function check(job){if(job.cancelled||job.scope!==scope)throw new DOMException('Cancelled or stale','AbortError')}
async function clearDerived(){trusted=false;const tx=derived.transaction(['post','docs','meta'],'readwrite'),done=finished(tx);for(const tab of ['post','docs','meta'])tx.objectStore(tab).clear();await done}
async function build(job){
 await clearDerived();check(job);
 const started=performance.now(),counts=new Uint32Array(B),stamps=new Uint32Array(B),uncovered=[];
 let last,mark=0,ids=[],postings=new Map(),shard=0,docs=0,records=0,postBytes=0,keyBytes=0,docBytes=0,pairs=0,maxShardPairs=0,maxShardKeys=0,peakWorkerHeap=performance.memory?.usedJSHeapSize??null;
 const cap=Math.min(MAX_BYTES,job.testCapBytes??MAX_BYTES);
 const guard=()=>{check(job);if(performance.now()-started>180000)throw Error('build time guard');if(docs>MAX_DOCS||uncovered.length>MAX_UNCOVERED)throw Error('coverage guard')};
 async function flush(){
  if(!ids.length)return;
  guard();maxShardPairs=Math.max(maxShardPairs,pairs);maxShardKeys=Math.max(maxShardKeys,postings.size);
  const out=[];for(const [bucket,list] of postings){const data=pack(list);postBytes+=data.byteLength;keyBytes+=bytes([bucket,shard]);records++;out.push({bucket,shard,data})}docBytes+=bytes({shard,ids});
  if(postBytes+keyBytes+docBytes+counts.byteLength+bytes(uncovered)>cap||records>MAX_RECORDS)throw Error('index capacity guard');
  const tx=derived.transaction(['post','docs'],'readwrite'),done=finished(tx);for(const x of out)tx.objectStore('post').put(x);tx.objectStore('docs').put({shard,ids});await done;
  if(job.testQuota&&shard===0)throw new DOMException('Synthetic quota fault','QuotaExceededError');
  check(job);shard++;ids=[];postings=new Map();pairs=0;const h=performance.memory?.usedJSHeapSize;if(typeof h==='number')peakWorkerHeap=Math.max(peakWorkerHeap??0,h);
 }
 for(;;){guard();const page=await read(canonical,'entries','getAll',last===undefined?null:IDBKeyRange.lowerBound(last,true),READ);check(job);if(!page.length)break;
  for(const row of page){const ordinal=ids.length;ids.push(row.id);docs++;const text=projection(row),gs=text===null?null:grams(text,stamps,++mark,MAX_GRAMS);
   if(gs===null){uncovered.push(row.id)}else for(const bucket of gs){const list=postings.get(bucket)??[];list.push(ordinal);postings.set(bucket,list);counts[bucket]++;pairs++}
   if(ids.length===SHARD)await flush()
  }last=page.at(-1).id;if(page.length<READ)break;
 }
 await flush();guard();
 const meta={id:'ready',scope,baseRevision:job.revision,counts,uncovered,docs,shards:shard,records};const tx=derived.transaction('meta','readwrite'),done=finished(tx);tx.objectStore('meta').put(meta);await done;check(job);
 baseRevision=job.revision;trusted=true;return {docs,shards:shard,records,postBytes,keyBytes,docBytes,countBytes:counts.byteLength,uncoveredBytes:bytes(uncovered),logicalBytes:postBytes+keyBytes+docBytes+counts.byteLength+bytes(uncovered),uncovered:uncovered.length,maxShardPairs,maxShardKeys,peakWorkerHeap,buildMs:performance.now()-started}
}
async function candidates(job){
 const start=performance.now(),q=norm(job.query),fallback=reason=>({mode:'fallback:'+reason,workerMs:performance.now()-start});
 if(!trusted||job.scope!==scope||job.revision<baseRevision||job.dirty.length>MAX_DIRTY)return fallback('untrusted');
 if(Array.from(q).length<3||q.length>MAX_CHARS||/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/u.test(q))return fallback('short-or-surrogate');
 check(job);const meta=await read(derived,'meta','get','ready');check(job);if(!meta||meta.scope!==scope||meta.baseRevision!==baseRevision)return fallback('missing-generation');
 const gs=grams(q,new Uint32Array(B),1);if(!gs.length)return fallback('no-grams');const bucket=gs.reduce((a,b)=>meta.counts[a]<=meta.counts[b]?a:b);
 if(meta.counts[bucket]+meta.uncovered.length+job.dirty.length>MAX_CANDIDATES)return fallback('broad');
 const posts=await read(derived,'post','getAll',IDBKeyRange.bound([bucket,0],[bucket,Number.MAX_SAFE_INTEGER]),meta.shards+1);check(job);if(posts.length>meta.shards)return fallback('corrupt-shards');
 const ids=new Set([...meta.uncovered,...job.dirty]);let decoded=0;
 for(const p of posts){const doc=await read(derived,'docs','get',p.shard);check(job);if(!doc)return fallback('missing-shard');try{for(const ordinal of unpack(p.data)){if(ordinal>=doc.ids.length)return fallback('bad-ordinal');ids.add(doc.ids[ordinal]);if(++decoded>MAX_CANDIDATES)return fallback('corrupt-posting')}}catch{return fallback('bad-posting')}}
 if(decoded!==meta.counts[bucket]||ids.size>MAX_CANDIDATES)return fallback('posting-count');
 return {mode:'candidates',ids:[...ids].sort(),rarePostingCount:meta.counts[bucket],workerMs:performance.now()-start}
}
self.onmessage=async event=>{
 const msg=event.data;if(msg.type==='cancel'){if(active&&active.id===msg.id)active.cancelled=true;return}
 if(active){self.postMessage({id:msg.id,error:'Worker busy'});return}const job={...msg,cancelled:false};active=job;
 try{
  let result;
  if(job.type==='init'){if(!/^qa-canonical-\d+$/.test(job.canonical)||!/^qa-derived-\d+$/.test(job.derived))throw Error('Synthetic fixture names only');scope=job.scope;names={canonical:job.canonical,derived:job.derived};canonical=await open(names.canonical,'canonical');derived=await open(names.derived,'derived');trusted=false;result={trusted}}
  else if(job.type==='build'){try{result=await build(job)}catch(e){trusted=false;try{await clearDerived()}catch{}throw e}}
  else if(job.type==='query')result=await candidates(job)
  else if(job.type==='reopen'){check(job);derived.close();derived=await open(names.derived,'derived');const meta=await read(derived,'meta','get','ready');trusted=trusted&&meta?.scope===scope&&meta.baseRevision===baseRevision;result={trusted}}
  else if(job.type==='clear'){check(job);await clearDerived();result={trusted}}
  else if(job.type==='corrupt'){check(job);const q=norm(job.query),meta=await read(derived,'meta','get','ready'),gs=grams(q,new Uint32Array(B),1),bucket=gs.reduce((a,b)=>meta.counts[a]<=meta.counts[b]?a:b);const rows=await read(derived,'post','getAll',IDBKeyRange.bound([bucket,0],[bucket,Number.MAX_SAFE_INTEGER]));if(!rows.length)throw Error('No posting to corrupt');const tx=derived.transaction('post','readwrite'),done=finished(tx);tx.objectStore('post').delete([bucket,rows[0].shard]);await done;result={removed:true}}
  else throw Error('Unknown diagnostic action');
  check(job);self.postMessage({id:job.id,result})
 }catch(e){self.postMessage({id:job.id,error:e.message,name:e.name})}finally{active=null}
};
