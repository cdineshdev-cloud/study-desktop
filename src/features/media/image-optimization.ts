import {inspectRaster,OPTIMIZE_MAX_BYTES,type KeepReason} from './raster-inspect'
import type {Pixels,RasterCodecs} from './image-codecs'
export type OptimizedImage={kind:'optimized';bytes:ArrayBuffer;width:number;height:number;originalBytes:number;needsRenderCheck:boolean;mode?:'lossless'|'photo'|'paper';originalWidth?:number;originalHeight?:number}|{kind:'keep';reason:KeepReason}
export type NativeDecoder=(blob:Blob,width:number,height:number,colorSpaceConversion?:'none'|'default')=>Promise<Pixels>
const valid=(p:Pixels,w:number,h:number)=>p.width===w&&p.height===h&&p.data.length===w*h*4
export function pixelsEqual(a:Pixels,b:Pixels):boolean{
 if(a.width!==b.width||a.height!==b.height||a.data.length!==b.data.length)return false
 // Aligned words compare the exact same four RGBA bytes, independent of endianness.
 if(a.data.byteOffset%4===0&&b.data.byteOffset%4===0&&a.data.byteLength%4===0){
  const av=new Uint32Array(a.data.buffer,a.data.byteOffset,a.data.length/4),bv=new Uint32Array(b.data.buffer,b.data.byteOffset,b.data.length/4)
  for(let i=0;i<av.length;i++)if(av[i]!==bv[i])return false
  return true
 }
 for(let i=0;i<a.data.length;i++)if(a.data[i]!==b.data[i])return false
 return true
}
/** Only the exact allowlisted sRGB JPEG profile needs this extra guard.
 * Check actual native default-color rendering against the no-conversion
 * renderer for source and output, with no color-profile generalization. */
export function guardKnownSrgbNative(native:NativeDecoder):NativeDecoder{
 return async(blob,w,h)=>{
  const raw=await native(blob,w,h,'none'),rendered=await native(blob,w,h,'default')
  if(!valid(raw,w,h)||!valid(rendered,w,h)||!pixelsEqual(raw,rendered))throw Error('Known JPEG sRGB profile rendered differently')
  return raw
 }
}
function opaque(p:Pixels){for(let i=3;i<p.data.length;i+=4)if(p.data[i]!==255)return false;return true}
/** Smart policy: a newly optimized file is accepted only if it is strictly
 * smaller, really lossless WebP, and exactly equal under full RGBA decoding.
 * Metadata-sensitive, animated, resource-heavy, malformed or unavailable
 * codecs return a keep decision. Nothing modifies the input Blob.
 */
export async function optimizeRasterBlob(blob:Blob,mime:string,codecs:RasterCodecs,native?:NativeDecoder,webpOnly=false):Promise<OptimizedImage>{
 if(blob.size>OPTIMIZE_MAX_BYTES)return {kind:'keep',reason:'resource-limit'}
 try{
  const input=await blob.arrayBuffer(),checked=inspectRaster(new Uint8Array(input),mime,webpOnly)
  if(!checked.eligible)return {kind:'keep',reason:checked.reason}
  const {width,height,kind}=checked
  if(checked.knownSrgb&&native)native=guardKnownSrgbNative(native)
  const rawCodec=kind==='png'||kind==='webp'
  if(!rawCodec&&!native)return {kind:'keep',reason:'unsupported'}
  const decoded=kind==='png'?await codecs.png(input):kind==='webp'?await codecs.webp(input):await native!(blob,width,height)
  if(!valid(decoded,width,height)||(!rawCodec&&!opaque(decoded)))return {kind:'keep',reason:'pixel-mismatch'}
  if(webpOnly&&kind==='webp'){
   if(native&&!valid(await native(blob,width,height),width,height))return {kind:'keep',reason:'pixel-mismatch'}
   return {kind:'optimized',mode:'lossless',bytes:input,width,height,originalBytes:blob.size,needsRenderCheck:!native}
  }
  const encoded=await codecs.encode(decoded)
  return await verifyLosslessCandidate(blob,width,height,decoded,encoded,codecs,rawCodec,native,webpOnly)
 }catch{return {kind:'keep',reason:'codec-unavailable'}}
}

/** Verify a pre-encoded exact candidate, shared by the upload photo policy. */
export async function verifyLosslessCandidate(blob:Blob,width:number,height:number,decoded:Pixels,encoded:ArrayBuffer,codecs:RasterCodecs,rawCodec:boolean,native?:NativeDecoder,webpOnly=false):Promise<OptimizedImage>{
  if(!webpOnly&&encoded.byteLength>=blob.size)return {kind:'keep',reason:'not-smaller'}
  const header=inspectRaster(new Uint8Array(encoded),'image/webp')
  if(!header.eligible||!header.lossless||header.width!==width||header.height!==height)return {kind:'keep',reason:'pixel-mismatch'}
  const restored=await codecs.webp(encoded)
  if(!valid(restored,width,height)||!pixelsEqual(decoded,restored))return {kind:'keep',reason:'pixel-mismatch'}
  // Browser render cross-check where supported; PNG/WebP raw decoder above is
  // independent of canvas premultiplication and preserves hidden RGB at A=0.
  // Opaque JPEG/GIF/BMP use native source decode and also require native output
  // decode, preventing different browser color conversion from being accepted.
  if(native){
   const originalRender=rawCodec?await native(blob,width,height):decoded
   const outputRender=await native(new Blob([encoded],{type:'image/webp'}),width,height)
   if(!valid(originalRender,width,height)||!valid(outputRender,width,height)||!pixelsEqual(originalRender,outputRender))return {kind:'keep',reason:'pixel-mismatch'}
  }
  return {kind:'optimized',bytes:encoded,width,height,originalBytes:blob.size,needsRenderCheck:!native}

}
