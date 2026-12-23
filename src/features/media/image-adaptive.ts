/** Upload-only visual optimization. Ambiguous/text/alpha/metadata-sensitive
 * sources use the verified exact original/lossless path. Only confidently
 * photo-like opaque media may use one smaller lossy WebP image for all views.
 * Heuristics are not OCR; bias towards preserving source resolution/details. */
import {inspectRaster,OPTIMIZE_MAX_BYTES,MAX_NEW_WEBP_BYTES} from './raster-inspect'
import {optimizeRasterBlob,verifyLosslessCandidate,pixelsEqual,guardKnownSrgbNative,type NativeDecoder,type OptimizedImage} from './image-optimization'
import type {Pixels,RasterCodecs} from './image-codecs'
import {compactScanPaper} from './scan-paper'
export const PHOTO_QUALITY=76,PHOTO_LONG_SIDE=1920
type AdaptiveCodecs=RasterCodecs
type Resize=(source:Pixels,w:number,h:number)=>Promise<Pixels>
export type PhotoEvidence={flatAdjacent:number;sharpAdjacent:number;noisyEdges:number;quantizedColors:number;tileTextWarning:boolean;photoLike:boolean}
const delta=(a:Uint8ClampedArray,i:number,j:number)=>Math.max(Math.abs(a[i]-a[j]),Math.abs(a[i+1]-a[j+1]),Math.abs(a[i+2]-a[j+2]))
export function photoEvidence(p:Pixels):PhotoEvidence{
 const {data,width:w,height:h}=p,step=Math.max(1,Math.floor(Math.sqrt(w*h/65536))),colors=new Set<number>()
 let n=0,flat=0,sharp=0,noisy=0,transparent=false
 for(let i=3;i<data.length;i+=4)if(data[i]!==255){transparent=true;break}
 for(let y=0;y<h-1;y+=step)for(let x=0;x<w-1;x+=step){
  const i=(y*w+x)*4,d=Math.max(delta(data,i,i+4),delta(data,i,i+w*4))
  n++;if(d<=4)flat++;if(d>=75)sharp++;if(d>=35)noisy++
  colors.add(((data[i]>>3)<<10)|((data[i+1]>>3)<<5)|(data[i+2]>>3))
 }
 let tileTextWarning=false
 for(let y=0;y<h&&!tileTextWarning;y+=64)for(let x=0;x<w&&!tileTextWarning;x+=64){
  let count=0,low=0,high=0
  // Include partial edge tiles; pick adjacent samples across the tile's
  // right/bottom boundary or backward at the outer image border.
  for(let yy=y;yy<Math.min(y+64,h);yy+=2)for(let xx=x;xx<Math.min(x+64,w);xx+=2){
   const i=(yy*w+xx)*4,rx=xx+2<w?xx+2:Math.max(0,xx-2),ry=yy+2<h?yy+2:Math.max(0,yy-2)
   const d=Math.max(delta(data,i,(yy*w+rx)*4),delta(data,i,(ry*w+xx)*4));count++;if(d<=4)low++;if(d>=70)high++
  }
  if(count&&((low/count>=.6&&high/count>=.025)||high/count>=.035))tileTextWarning=true
 }
 const flatAdjacent=flat/(n||1),sharpAdjacent=sharp/(n||1),noisyEdges=noisy/(n||1),quantizedColors=colors.size
 return {flatAdjacent,sharpAdjacent,noisyEdges,quantizedColors,tileTextWarning,photoLike:!transparent&&n>0&&flatAdjacent<.62&&sharpAdjacent<.12&&noisyEdges<.32&&quantizedColors>=180&&!tileTextWarning}
}
export function photoQuality(a:Pixels,b:Pixels){
 if(a.width!==b.width||a.height!==b.height||a.data.length!==b.data.length)return {mae:Infinity,psnr:0,p95:255,ok:false}
 let absolute=0,square=0,count=0;const histogram=new Uint32Array(256)
 for(let i=0;i<a.data.length;i+=4){
  if(a.data[i+3]!==255||b.data[i+3]!==255)return {mae:Infinity,psnr:0,p95:255,ok:false}
  for(let k=0;k<3;k++){const e=Math.abs(a.data[i+k]-b.data[i+k]);histogram[e]++;absolute+=e;square+=e*e;count++}
 }
 let n=0,p95=0;for(;p95<255;p95++){n+=histogram[p95];if(n>=count*.95)break}
 const mae=absolute/count,psnr=square===0?99:10*Math.log10(255*255/(square/count))
 return {mae,psnr,p95,ok:psnr>=32&&mae<=6&&p95<=16}
}
export async function optimizeAdaptiveRaster(blob:Blob,mime:string,codecs:AdaptiveCodecs,native?:NativeDecoder,resize?:Resize,webpOnly=false):Promise<OptimizedImage>{
 // Baseline exact lossless policy remains available for all uncertain inputs.
 if(webpOnly&&mime==='image/webp'||blob.size>OPTIMIZE_MAX_BYTES||!codecs.encodePhoto||!native)return optimizeRasterBlob(blob,mime,codecs,native,webpOnly)
 try{
  const input=await blob.arrayBuffer(),header=inspectRaster(new Uint8Array(input),mime,webpOnly)
  if(!header.eligible)return {kind:'keep',reason:header.reason}
  if(header.knownSrgb)native=guardKnownSrgbNative(native)
  if(!['png','jpeg','webp'].includes(header.kind))return optimizeRasterBlob(blob,mime,codecs,native,webpOnly)
  const p=header.kind==='png'?await codecs.png(input):header.kind==='webp'?await codecs.webp(input):await native(blob,header.width,header.height)
  if(p.width!==header.width||p.height!==header.height||p.data.length!==p.width*p.height*4)return {kind:'keep',reason:'pixel-mismatch'}
  if(header.kind==='jpeg'){for(let i=3;i<p.data.length;i+=4)if(p.data[i]!==255)return {kind:'keep',reason:'pixel-mismatch'}}
  const exact=async()=>verifyLosslessCandidate(blob,p.width,p.height,p,await codecs.encode(p),codecs,header.kind!=='jpeg',native,webpOnly)
  // Already decoded: preserve exact path without a second full source decode.
  if(!photoEvidence(p).photoLike){
   const verified=await exact()
   // Only new PNG scans and only after a proven exact candidate exceeds
   // the hard cap. Other types (especially JPEG and entropy) remain exact
   // or rejected. No adjustment for already acceptable study images.
   if(!webpOnly||header.kind!=='png'||verified.kind!=='optimized'||verified.bytes.byteLength<=MAX_NEW_WEBP_BYTES)return verified
   const paper=compactScanPaper(p)
   if(!paper)return verified
   const encoded=await codecs.encode(paper)
   if(encoded.byteLength>MAX_NEW_WEBP_BYTES)return verified
   const output=inspectRaster(new Uint8Array(encoded),'image/webp'),candidate=new Blob([encoded],{type:'image/webp'})
   if(!output.eligible||!output.lossless||output.width!==p.width||output.height!==p.height)return verified
   // Codec and native renderer must both reproduce the entire bounded
   // transformed raster exactly; the exact original was verified above.
   if(!pixelsEqual(paper,await codecs.webp(encoded))||!pixelsEqual(paper,await native(candidate,p.width,p.height)))return verified
   return {kind:'optimized',mode:'paper',bytes:encoded,width:p.width,height:p.height,originalBytes:blob.size,needsRenderCheck:false}
  }
  // Verify native decode corresponds to the original raw decode before
  // compressing a PNG/WebP. JPEG pixels already came from native.
  if(header.kind!=='jpeg'&&!photoQuality(p,await native(blob,p.width,p.height)).ok)return await exact()
  // Compare both encodings of this same source. Do not irreversibly
  // discard original pixels if the exact candidate is smaller or close.
  // Both encoders share one worker/heap, one source decode, and the 15s
  // job deadline. A timeout safely returns the original instead.
  const exactEncoded=await codecs.encode(p)
  const exactBytes=Math.min(blob.size,exactEncoded.byteLength)
  const keepExact=()=>verifyLosslessCandidate(blob,p.width,p.height,p,exactEncoded,codecs,header.kind!=='jpeg',native,webpOnly)
  const ratio=resize?Math.min(1,PHOTO_LONG_SIDE/Math.max(p.width,p.height)):1
  const target=ratio<1?await resize!(p,Math.round(p.width*ratio),Math.round(p.height*ratio)):p
  // Try the smaller photo-only encoding first. Retry the previous validated
  // quality only when the actual decoded output fails its quality gate.
  for(const quality of webpOnly?[PHOTO_QUALITY,84]:[84]){
   const encoded=await codecs.encodePhoto(target,quality)
   if(encoded.byteLength>=exactBytes*.9||exactBytes-encoded.byteLength<1024)return await keepExact()
   const output=inspectRaster(new Uint8Array(encoded),'image/webp')
   if(!output.eligible||output.lossless!==false||output.width!==target.width||output.height!==target.height)return await keepExact()
   const decoded=await codecs.webp(encoded),measured=photoQuality(target,decoded)
   const rendered=await native(new Blob([encoded],{type:'image/webp'}),target.width,target.height)
   if(!measured.ok||!photoQuality(target,rendered).ok)continue
   return {kind:'optimized',mode:'photo',bytes:encoded,width:target.width,height:target.height,originalWidth:p.width,originalHeight:p.height,originalBytes:blob.size,needsRenderCheck:false}
  }
  return await keepExact()
 }catch{return {kind:'keep',reason:'codec-unavailable'}}
}
