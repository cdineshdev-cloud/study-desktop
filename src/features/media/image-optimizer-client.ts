import type {OptimizedImage} from './image-optimization'
import {OPTIMIZE_MAX_BYTES} from './raster-inspect'
type Reply={id:number;result:OptimizedImage}
const TIMEOUT_MS=15000,IDLE_MS=10000,MAX_QUEUED=2
let worker:Worker|null=null,serial=0,idle:ReturnType<typeof setTimeout>|undefined,queue=Promise.resolve(),pending=0
function stop(){if(idle)clearTimeout(idle);idle=undefined;worker?.terminate();worker=null}
function job(blob:Blob,mime:string,quality:'compressed'|'hd'):Promise<OptimizedImage>{
 if(typeof Worker!=='function')return Promise.resolve({kind:'keep',reason:'codec-unavailable'})
 if(idle)clearTimeout(idle);idle=undefined
 return new Promise(resolve=>{
  let done=false,timer:ReturnType<typeof setTimeout>|undefined
  const finish=(result:OptimizedImage,discardWorker=false)=>{
   if(done)return;done=true;if(timer)clearTimeout(timer)
   if(discardWorker)stop()
   else idle=setTimeout(stop,IDLE_MS)
   resolve(result)
  }
  try{
   worker??=new Worker(new URL('./image-optimizer-worker.js',import.meta.url),{type:'module',name:'study-image-optimizer'})
   const id=++serial,active=worker
   active.onmessage=(event:MessageEvent<Reply>)=>{
    if(event.data?.id!==id||active!==worker)return
    const result=event.data.result
    if(result?.kind==='optimized'&&result.bytes instanceof ArrayBuffer&&result.bytes.byteLength>0&&result.bytes.byteLength<=16*1024*1024)finish(result)
    else if(result?.kind==='keep')finish(result)
    else finish({kind:'keep',reason:'codec-unavailable'},true)
   }
   active.onerror=()=>finish({kind:'keep',reason:'codec-unavailable'},true)
   active.onmessageerror=()=>finish({kind:'keep',reason:'codec-unavailable'},true)
   timer=setTimeout(()=>finish({kind:'keep',reason:'timeout'},true),TIMEOUT_MS)
   // File/Blob is a structured-cloned handle, not a giant main-thread pixel buffer.
   active.postMessage({id,blob,mime,quality})
  }catch{finish({kind:'keep',reason:'codec-unavailable'},true)}
 })
}
async function checkRenderable(blob:Blob,width:number,height:number):Promise<boolean>{
 // Worker without native decoding can still prove raw RGBA equality in WASM;
 // confirm the browser actually supports displaying the output before storing.
 if(typeof createImageBitmap==='function'){
  try{const bitmap=await createImageBitmap(blob);try{return bitmap.width===width&&bitmap.height===height}finally{bitmap.close()}}catch{return false}
 }
 if(typeof Image!=='function')return false
 const url=URL.createObjectURL(blob),image=new Image()
 try{
  image.src=url
  if(typeof image.decode!=='function')return false
  let timer:ReturnType<typeof setTimeout>|undefined
  try{await Promise.race([image.decode(),new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(Error('Image decode timeout')),3000)})]);return image.naturalWidth===width&&image.naturalHeight===height}finally{if(timer)clearTimeout(timer)}
 }catch{return false}finally{image.src='';URL.revokeObjectURL(url)}
}
/** Global one-image-at-a-time queue across all document types and wallpaper.
 * The idle worker is disposed to release codec heaps. Failure preserves input. */
export function optimizeUploadedRaster(blob:Blob,mime:string,quality:'compressed'|'hd'='compressed'):Promise<OptimizedImage>{
 if(blob.size>OPTIMIZE_MAX_BYTES)return Promise.resolve({kind:'keep',reason:'resource-limit'})
 if(pending>=MAX_QUEUED)return Promise.resolve({kind:'keep',reason:'resource-limit'})
 pending++
 const result=queue.then(async():Promise<OptimizedImage>=>{
  const value=await job(blob,mime,quality)
  if(value.kind==='optimized'&&value.needsRenderCheck){
   const candidate=new Blob([value.bytes],{type:'image/webp'})
   if(!await checkRenderable(candidate,value.width,value.height))return {kind:'keep',reason:'codec-unavailable'}
  }
  return value
 }).finally(()=>{pending--})
 queue=result.then(()=>{},()=>{})
 return result
}
