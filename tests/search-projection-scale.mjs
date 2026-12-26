/** Synthetic session-index scale probe; not a physical device or durable DB benchmark. */
import assert from 'node:assert/strict'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {resolve,join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {build} from 'esbuild'
const repo=resolve(process.argv[2]),n=Number(process.argv[3]),expected=process.argv[4]==='visible'
assert.ok(Number.isSafeInteger(n)&&n>=5000&&n<=100100)
const dir=await mkdtemp(join(tmpdir(),'study-index-scale-')),bundle=join(dir,'index.mjs')
const gc=()=>{globalThis.gc?.();return process.memoryUsage()}
try{
 await build({entryPoints:[join(repo,'src/storage/body-index-core.mjs')],platform:'node',format:'esm',bundle:true,outfile:bundle,logLevel:'error'})
 const {SessionBodyIndex}=await import(pathToFileURL(bundle).href)
 const before=gc(),index=new SessionBodyIndex,planted=[],start=performance.now()
 let stats,error
 try{
  for(let i=0;i<n;i++){
   const id='r'+String(i).padStart(6,'0'),rich=i%3===0?'<p>Learn <strong>cybersecurity</strong> in தமிழ். Review the material and practice.</p>':i%3===1?'<p>Study <em>network</em> architecture; <span style="color: #123456;">தமிழ்</span> examples.</p>':'<p>Notes: authentication, authorization, memory and practice.</p>'
   const special=i%9999===17?'<p>Index<em>Focus</em>Marker</p>':''
   if(special)planted.push(id)
   index.append({id,parentId:'',name:'Fixture '+i,type:'note',updated:i,order:i,html:rich+'<p>Unique-lesson-'+i+'</p>'+special})
  }
  stats=index.finish()
 }catch(e){error=String(e?.message??e)}
 const buildMs=performance.now()-start,after=gc()
 let queries
 if(stats){
  queries=[];for(let i=0;i<5;i++){const t=performance.now(),candidate=index.candidates('indexfocusmarker'),elapsedMs=performance.now()-t;assert.ok(candidate!==null);if(expected)for(const id of planted)assert.ok(candidate.includes(id),'missing '+id);queries.push({elapsedMs,candidates:candidate.length})}
 }
 console.log(JSON.stringify({n,expectedVisible:expected,buildMs,stats,error,memory:{before,after,heapDelta:after.heapUsed-before.heapUsed,rssDelta:after.rss-before.rss},planted:planted.length,queries,limitations:['Node session index only; no IndexedDB or production data','Synthetic varied short rich text, not crore-scale or universal capacity','GC-enabled process memory snapshot; retainedBytes is index accounting, not entire process']},null,2))
}catch(e){console.error(e);process.exitCode=1}finally{await rm(dir,{recursive:true,force:true})}
