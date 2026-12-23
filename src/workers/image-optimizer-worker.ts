import {optimizeAdaptiveRaster} from '../features/media/image-adaptive'
import {createImageCodecs,type Pixels} from '../features/media/image-codecs'
import {optimizeRasterBlob,type NativeDecoder,type OptimizedImage} from '../features/media/image-optimization'
import {OPTIMIZE_MAX_BYTES} from '../features/media/raster-inspect'
type Job={id:number;blob:Blob;mime:string;quality?:'compressed'|'hd'}
type Reply={id:number;result:OptimizedImage}
const scope=globalThis as typeof globalThis&{onmessage:((e:MessageEvent<Job>)=>void)|null;postMessage:(r:Reply,transfer?:Transferable[])=>void}
const codecs=createImageCodecs(async name=>{
 // Explicit same-origin build assets only. All copied WASM resources are
 // included in the existing offline service-worker manifest.
 const response=await fetch(new URL('./'+name,import.meta.url))
 if(!response.ok)throw Error('Image codec asset unavailable')
 return WebAssembly.compile(await response.arrayBuffer())
})
const native:NativeDecoder|undefined=typeof createImageBitmap==='function'&&typeof OffscreenCanvas==='function'?
 async(blob,w,h,colorSpaceConversion='none')=>{
  const bitmap=await createImageBitmap(blob,{imageOrientation:'none',premultiplyAlpha:'none',colorSpaceConversion})
  try{
   if(bitmap.width!==w||bitmap.height!==h)throw Error('Image dimensions differ')
   const canvas=new OffscreenCanvas(w,h),ctx=canvas.getContext('2d',{willReadFrequently:true,colorSpace:'srgb'})
   if(!ctx)throw Error('Image pixel decoder unavailable')
   try{ctx.drawImage(bitmap,0,0);const result=ctx.getImageData(0,0,w,h);return {width:w,height:h,data:new Uint8ClampedArray(result.data)}}finally{canvas.width=1;canvas.height=1}
  }finally{bitmap.close()}
 }:undefined
// Worker-only high-quality downsampling; never produce screen-specific variants.
const resize=typeof OffscreenCanvas==='function'?async(p:Pixels,w:number,h:number):Promise<Pixels>=>{
 const source=new OffscreenCanvas(p.width,p.height),target=new OffscreenCanvas(w,h)
 try{
  const a=source.getContext('2d',{colorSpace:'srgb'}),b=target.getContext('2d',{colorSpace:'srgb',willReadFrequently:true})
  if(!a||!b)throw Error('Photo resizing unavailable')
  a.putImageData(new ImageData(p.data,p.width,p.height),0,0)
  b.imageSmoothingEnabled=true;b.imageSmoothingQuality='high';b.drawImage(source,0,0,w,h)
  return {width:w,height:h,data:new Uint8ClampedArray(b.getImageData(0,0,w,h).data)}
 }finally{source.width=1;source.height=1;target.width=1;target.height=1}
}:undefined
let queue=Promise.resolve()
scope.onmessage=e=>{
 const job=e.data;if(!job||!Number.isSafeInteger(job.id)||!(job.blob instanceof Blob)||typeof job.mime!=='string')return
 queue=queue.then(async()=>{
  const result:OptimizedImage=job.blob.size>OPTIMIZE_MAX_BYTES?{kind:'keep',reason:'resource-limit'}:job.quality==='hd'?await optimizeRasterBlob(job.blob,job.mime,codecs,native,true):await optimizeAdaptiveRaster(job.blob,job.mime,codecs,native,resize,true)
  if(result.kind==='optimized')scope.postMessage({id:job.id,result},[result.bytes])
  else scope.postMessage({id:job.id,result})
 })
}
