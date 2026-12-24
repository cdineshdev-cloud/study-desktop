import {CHUNK,checkZstdFrame} from '../backup/sdesk'
type Job={id:number;kind:'ready'|'compress'|'decompress';bytes?:Uint8Array<ArrayBuffer>;level?:1|3;expected?:number}
type Response={id:number;ok:true;bytes?:Uint8Array<ArrayBuffer>}|{id:number;ok:false;error:string}
const scope=globalThis as typeof globalThis&{onmessage:((event:MessageEvent<Job>)=>void)|null;postMessage:(r:Response,transfer?:Transferable[])=>void}
let queue=Promise.resolve()
let codecPromise:Promise<Awaited<ReturnType<(typeof import('@hpcc-js/wasm-zstd'))['Zstd']['load']>>>|null=null
const loadCodec=()=>codecPromise??(codecPromise=import('@hpcc-js/wasm-zstd').then(({Zstd})=>Zstd.load()).catch(e=>{codecPromise=null;throw e}))
scope.onmessage=event=>{
 const job=event.data
 if(!job||!Number.isSafeInteger(job.id))return
 queue=queue.then(async()=>{
  try{
   const codec=await loadCodec()
   if(job.kind==='ready'){scope.postMessage({id:job.id,ok:true});return}
   if(!(job.bytes instanceof Uint8Array)||job.bytes.length===0||job.bytes.length>CHUNK+65536)throw Error('Invalid backup worker input')
   let result:Uint8Array
   if(job.kind==='compress'){if(job.bytes.length>CHUNK||![1,3].includes(job.level??3))throw Error('Invalid compression request');result=codec.compress(job.bytes,job.level??3)}
   else if(job.kind==='decompress'){if(!Number.isSafeInteger(job.expected))throw Error('Invalid requested decoded size');checkZstdFrame(job.bytes,job.expected!);result=codec.decompress(job.bytes);if(result.length!==job.expected)throw Error('Decoded length mismatch')}
   else throw Error('Unknown backup worker request')
   const bytes=new Uint8Array(result);scope.postMessage({id:job.id,ok:true,bytes},[bytes.buffer])
  }catch(e){scope.postMessage({id:job.id,ok:false,error:e instanceof Error?e.message:'Backup compression failed'})}
 })
}
