/** Disposable exact search projection, bounded intersection and corruption checks. */
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {resolve,join,dirname} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {build} from 'esbuild'
const req=createRequire(join(resolve(process.argv[2]),'..','package.json')), {JSDOM}=req('jsdom')
const dom=new JSDOM(''),decoder=dom.window.document.createElement('textarea')
const norm=s=>s.normalize().trim().toLowerCase()
const plain=html=>{if(!html)return '';const stripped=html.replace(/<[^>]*>/g,' ');if(!/[&<\r\n\0]/.test(stripped))return stripped;decoder.innerHTML=stripped;return decoder.value}
const seed=(id,fields={})=>({id,parentId:'',name:'Fixture '+id,type:'note',order:0,updated:42,...fields})
const dir=await mkdtemp(join(tmpdir(),'body-intersect-')),root=resolve(dirname(fileURLToPath(import.meta.url)),'..'),target=join(dir,'worker.mjs')
try{
 await build({stdin:{contents:"export {SessionBodyIndex} from './src/storage/body-index-core.mjs'; export {collectionFilename} from './src/storage/entry-model';",resolveDir:root,loader:'ts',sourcefile:'intersection-qa.ts'},platform:'node',format:'esm',bundle:true,outfile:target})
 const {SessionBodyIndex,collectionFilename}=await import(pathToFileURL(target).href)
 const content=x=>norm([x.name,collectionFilename(x.name,x.type),x.type==='folder'?undefined:x.label,x.answer,x.trick,plain(x.html||'')].join(' '))
 const hash=(a,b,c)=>(Math.imul(a,0x9e3779b1)^Math.imul(b,0x85ebca6b)^Math.imul(c,0xc2b2ae35))&16383
 const grams=q=>{const cps=[...q].map(c=>c.codePointAt(0));return [...new Set(cps.slice(2).map((c,i)=>hash(cps[i],cps[i+1],c)))]}
 const docs=Array.from({length:6000},(_,i)=>seed('doc-'+String(i).padStart(5,'0'),{html:'<p>bodytoken-'+String(i).padStart(5,'0')+' தமிழ் குறிப்பு-'+String(i).padStart(5,'0')+(i%97===0?' café &amp; test</p>':' café test</p>') }))
 // Include every coverage/normalization edge: unknown HTML, mixed Unicode,
 // apostrophes/diacritics, repeated whitespace, CR/LF/NUL, supplementary text.
 const special=[
 seed('special-00',{html:'<p>alpha\r\nbridge\nbeta</p>'}),
 seed('special-01',{html:'<p>Tamil தமிழ்   two\tspaces  Café J\u030c İstanbul 𝄞🎓𑀓 Greek Σ σ ς</p>'}),
 seed('special-02',{html:'<p>needle &amp; entity</p>'}),
 seed('special-03',{html:'<p>oversized-only '+('a'.repeat(35000))+'</p>'}),
 seed('special-04',{answer:'exact\ranswer\0value'}),
 seed('special-05',{name:'File name',type:'notes',html:'abc xyz'}),
 seed('special-06',{type:'folder',label:'ignored label',name:'Folder root'}),
 ];
 const rows=[...docs,...special],index=new SessionBodyIndex;for(const x of rows)index.append(x);const stats=index.finish();assert.equal(stats.docs,rows.length);assert.ok(stats.uncovered>=2)
 const exactRows=rows.map(row=>({id:row.id,body:content(row)}));
 const queries=['bodytoken-01234','குறிப்பு-01234','  bodytoken-01234  ','cafe\u0301','needle & entity','oversized-only','two\tspaces','தமிழ்   two','exact\ranswer','answer\0value','alpha\nbridge','alpha\r\nbridge','bridge\nbeta','foo\ud800bar','𝄞🎓𑀓','file name.notes','folder root','ignored label','café j\u030c','  Greek Σ  ','abc xyz','\u030c İ','  absent query   '];
 for(let i=0;i<300;i++){
  const row=exactRows[(i*157+3)%exactRows.length],arr=[...row.body],from=(i*17)%(arr.length-4),len=3+(i%27)
  queries.push(arr.slice(from,from+len).join(''))
 }
 let selective=0,fallback=0;
 for(const query of queries){const q=norm(query),actual=index.candidates(q),expected=exactRows.filter(row=>row.body.includes(q)).map(row=>row.id)
  if(actual===null){fallback++;continue}
  selective++;assert.deepEqual(actual,[...new Set(actual)].sort());assert.ok(actual.length<=2048)
  for(const id of expected)assert.ok(actual.includes(id),'Missing exact match: '+JSON.stringify({query,id}))
 }
 console.log('property counts',{selective,fallback});assert.ok(selective>100&&fallback>0,JSON.stringify({selective,fallback}))
 for(const q of ['alpha\nbridge','alpha\r\nbridge','exact\ranswer','answer\0value','foo\ud800bar','x j\u030c y'])assert.equal(index.candidates(q),null,'Ambiguous query must use durable fallback: '+JSON.stringify(q))
 assert.notEqual(norm('X J\u030c Y'),norm(norm('X J\u030c Y')),'Fixture non-idempotent normalization valid')
 const dirty=['special-05','doc-00001','brand-new-delayed'];
 const q='bodytoken-01234',first=index.candidates(q,dirty);for(const id of [...dirty,'special-02','special-03','doc-01234'])assert.ok(first.includes(id))
 assert.equal(index.candidates('nonexistent marker',Array.from({length:257},(_,i)=>'dirty'+i)),null)
 // Corruption/under-count/duplicate decode in any of the selected postings must
 // never silently turn a valid exact match into a false negative.
 const chosen=grams(q).sort((a,b)=>index.counts[a]-index.counts[b]).slice(0,3)
 assert.ok(chosen.length===3&&chosen.every(b=>index.counts[b]>0&&index.counts[b]<=2048))
 for(const bucket of chosen){const before=index.counts[bucket];index.counts[bucket]=before+1;assert.equal(index.candidates(q),null,'Changed count must reject');index.counts[bucket]=before}
 const bucket=chosen[1],shard=index.shards.find(s=>s.buckets.includes(bucket)),pos=shard.buckets.indexOf(bucket),at=shard.offsets[pos],end=shard.offsets[pos+1]
 assert.ok(end>at);const last=shard.payload[end-1];shard.payload[end-1]=last|128;assert.equal(index.candidates(q),null,'Truncated varint in secondary posting must reject');shard.payload[end-1]=last
 assert.deepEqual(index.candidates(q,dirty),first,'Restored posting returns identical exact candidate set')
 // Broad query keeps fallback rather than scanning giant postings. Dirty and
 // uncovered coverage is unconditional even for zero-postings query.
 assert.equal(index.candidates('fixture'),null);assert.deepEqual(index.candidates('ab'),null)
 const zero=index.candidates('not-in-any-record-🪐',dirty);assert.ok(zero&&dirty.every(id=>zero.includes(id)));assert.ok(zero.includes('special-02')&&zero.includes('special-03'))
 console.log('PASS exact projection subset, all bounded postings, ambiguity/fallback, dirty/uncovered union and corrupted secondary count/payload',{stats,selective,fallback,pointCandidates:first.length})
}finally{dom.window.close();await rm(dir,{recursive:true,force:true})}
