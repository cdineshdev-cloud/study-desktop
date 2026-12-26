/** Optional body index: a worker holds one disposable committed snapshot. */
import {SEARCH_PROJECTION_VERSION} from './search-projection'
type BuildResult={projectionVersion:number,docs:number,records:number,retainedBytes:number,uncovered:number}
type Pending={id:number,resolve:(v:unknown)=>void,timer:number,signal?:AbortSignal,abort?:()=>void}
let worker:Worker|undefined,pending:Pending|undefined,serial=0,version=0
export const bodyWorkerVersion=()=>version
function settle(value:unknown){
 const p=pending;if(!p)return;pending=undefined;clearTimeout(p.timer);if(p.abort)p.signal?.removeEventListener('abort',p.abort);p.resolve(value)
}
export function dropBodyWorker(){version++;worker?.terminate();worker=undefined;settle(null)}
function request(payload:Record<string,unknown>,timeout:number,signal?:AbortSignal):Promise<unknown>{
 if(pending||signal?.aborted)return Promise.resolve(null)
 try{
  if(!worker){const created=new Worker(new URL('./body-index-worker.js',import.meta.url),{type:'module',name:'study-body-index'});worker=created;created.onmessage=e=>{if(worker===created&&e.data?.id===pending?.id){if(e.data.error)dropBodyWorker();else settle(e.data.result)}};created.onerror=created.onmessageerror=()=>{if(worker===created)dropBodyWorker()}}
  const target=worker,id=++serial;
  return new Promise(resolve=>{
   const p:Pending={id,resolve,timer:window.setTimeout(dropBodyWorker,timeout),signal};pending=p;
   // Abort consumer only, keep busy slot until reply/timeout.
   p.abort=()=>{p.resolve(null);p.resolve=()=>{}};signal?.addEventListener('abort',p.abort,{once:true});
   try{if(signal?.aborted){settle(null);return}target.postMessage({...payload,id})}catch{dropBodyWorker()}
  })
 }catch{dropBodyWorker();return Promise.resolve(null)}
}
export async function buildBodyWorker(name:string,expectedCount:number):Promise<BuildResult|null>{
 const r=await request({kind:'build',name,expectedCount},185000) as BuildResult|null
 return r?.projectionVersion===SEARCH_PROJECTION_VERSION&&Number.isSafeInteger(r.docs)&&r.docs===expectedCount&&r.records<=150000&&r.retainedBytes<=32*1024*1024&&r.uncovered<=1024?r:null
}
export async function queryBodyWorker(query:string,dirty:string[],signal?:AbortSignal):Promise<string[]|null>{
 const r=await request({kind:'query',query,dirty},2000,signal)
 return Array.isArray(r)&&r.length<=2048&&r.every((id,i)=>typeof id==='string'&&(i===0||r[i-1]<id))?r:null
}

export function bodyIndexCapabilityAllows(rows:number,memory:unknown,cores:unknown,visible:boolean){
 const positive=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v)&&v>0
 if(!visible||!Number.isSafeInteger(rows)||rows<5000||rows>100100)return false
 if(positive(cores)&&cores<=2)return false
 if(positive(memory))return memory>2
 return rows<=25000
}
