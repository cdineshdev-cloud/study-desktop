/** Read bounded local source headers BEFORE mounting any image URL. Existing
 * assets are not rewritten. Unknown/truncated/unbounded formats fail closed. */
export const EXPORT_IMAGE_MAX_PIXELS=24_000_000
export const EXPORT_IMAGE_MAX_TOTAL_PIXELS=32_000_000
export const EXPORT_IMAGE_MAX_COUNT=240
const MAX_BYTES=12*1024*1024,MAX_TOTAL_BYTES=48*1024*1024,MAX_DIM=16384
type Header={width:number;height:number;bytes:number;maxArea?:number}
const fail=()=>{throw Error('A local export image has an invalid or unsupported size header. Restore an intact image; nothing was exported.')}
const dims=(width:number,height:number,bytes:number,maxArea?:number):Header=>{
 if(!Number.isSafeInteger(width)||!Number.isSafeInteger(height)||width<1||height<1||width>MAX_DIM||height>MAX_DIM||width*height>EXPORT_IMAGE_MAX_PIXELS||(maxArea??0)>EXPORT_IMAGE_MAX_PIXELS)throw Error('A local export image exceeds the safe decoded pixel limit. Split or resize it explicitly; nothing was exported.')
 return {width,height,bytes,maxArea}
}
const string=(b:Uint8Array,i:number,n:number)=>String.fromCharCode(...b.subarray(i,i+n))
function raster(mime:string,b:Uint8Array):Header{
 if(b.length<10)return fail()
 const v=new DataView(b.buffer,b.byteOffset,b.length),w=(x:number)=>v.getUint32(x,false),little=(x:number)=>v.getUint16(x,true),triple=(x:number)=>b[x]+b[x+1]*256+b[x+2]*65536
 if(mime==='png'){
  if(b.length<24||string(b,0,8)!=='\x89PNG\r\n\x1a\n'||w(8)!==13||string(b,12,4)!=='IHDR')return fail()
  return dims(w(16),w(20),b.length)
 }
 if(mime==='gif'){
  if(!/^GIF8[79]a$/.test(string(b,0,6)))return fail()
  return dims(little(6),little(8),b.length)
 }
 if(mime==='bmp'){
  if(b.length<26||string(b,0,2)!=='BM')return fail()
  const dib=v.getUint32(14,true)
  if(dib===12)return dims(little(18),little(20),b.length)
  if(dib<40||dib>b.length-14)return fail()
  return dims(v.getInt32(18,true),Math.abs(v.getInt32(22,true)),b.length)
 }
 if(mime==='jpeg'){
  if(b[0]!==255||b[1]!==216)return fail()
  let p=2,segments=0
  while(p+3<b.length&&++segments<4096){
   if(b[p++]!==255)return fail()
   while(b[p]===255)p++
   const marker=b[p++];if(marker===217||marker===218)return fail()
   if(marker===1||marker>=208&&marker<=215)continue
   if(p+2>b.length)return fail()
   const len=v.getUint16(p,false);if(len<2||p+len>b.length)return fail()
   if([192,193,194,195,197,198,199,201,202,203,205,206,207].includes(marker)){if(len<8)return fail();return dims(v.getUint16(p+5,false),v.getUint16(p+3,false),b.length)}
   p+=len
  }
  return fail()
 }
 if(mime==='webp'){
  if(b.length<30||string(b,0,4)!=='RIFF'||string(b,8,4)!=='WEBP')return fail()
  for(let p=12,n=0;p+8<b.length&&++n<=1024;){
   const tag=string(b,p,4),len=v.getUint32(p+4,true),i=p+8;if(i+len>b.length)return fail()
   if(tag==='VP8X'&&len>=10)return dims(triple(i+4)+1,triple(i+7)+1,b.length)
   if(tag==='VP8L'&&len>=5&&b[i]===47){const packed=v.getUint32(i+1,true);return dims((packed&16383)+1,((packed>>>14)&16383)+1,b.length)}
   if(tag==='VP8 '&&len>=10&&b[i+3]===157&&b[i+4]===1&&b[i+5]===42)return dims(little(i+6)&16383,little(i+8)&16383,b.length)
   p=i+len+(len&1)
  }
  return fail()
 }
 if(mime==='avif'){
  if(b.length<24||string(b,4,4)!=='ftyp')return fail()
  let best:Header|undefined,boxes=0
  function scan(start:number,end:number,depth:number){
   if(depth>8)return fail()
   for(let p=start;p<end;){
    if(++boxes>4096||p+8>end)return fail()
    let len=w(p),offset=8
    const type=string(b,p+4,4)
    if(len===1){if(p+16>end)return fail();const wide=v.getBigUint64(p+8,false);if(wide>BigInt(end-p))return fail();len=Number(wide);offset=16}
    if(len===0)len=end-p
    if(len<offset||p+len>end)return fail()
    const data=p+offset
    if(type==='ispe'){if(data+12>p+len)return fail();const current=dims(w(data+4),w(data+8),b.length);if(!best||current.width*current.height>best.width*best.height)best=current}
    else if(['meta','iprp','ipco','moov','trak','mdia','minf','stbl'].includes(type)){const begin=data+(type==='meta'?4:0);if(begin>p+len)return fail();scan(begin,p+len,depth+1)}
    p+=len
   }
  }
  scan(0,b.length,0);if(best)return best
 }
 return fail()
}
async function decodeBase64(payload:string,check:()=>void){
 const bytes=payload.length/4*3-(payload.endsWith('==')?2:payload.endsWith('=')?1:0)
 if(!Number.isSafeInteger(bytes)||bytes<1||bytes>MAX_BYTES)return fail()
 const out=new Uint8Array(bytes);let written=0
 for(let i=0;i<payload.length;i+=262144){
  check();let decoded:string;try{decoded=atob(payload.slice(i,i+262144))}catch{return fail()}if(written+decoded.length>bytes)return fail()
  for(let j=0;j<decoded.length;j++)out[written+j]=decoded.charCodeAt(j)
  written+=decoded.length
  if(i%1048576===0&&payload.length>262144)await new Promise<void>(ok=>setTimeout(ok,0))
 }
 if(written!==bytes)return fail();check();return out
}
export async function inspectLocalExportImage(src:string,check=()=>{}):Promise<Header>{
 const comma=src.indexOf(',');if(comma<0||!src.startsWith('data:image/'))return fail()
 const head=src.slice(0,comma),payload=src.slice(comma+1)
 if(payload.length>MAX_BYTES*4+256)throw Error('A local export image exceeds the safe encoded byte limit.')
 if(head.startsWith('data:image/svg+xml')){
  if(payload.length>3_000_000)return fail()
  const decoded=head.includes(';base64')?await decodeBase64(payload,check):undefined
  let markup:string
  try{markup=decoded?new TextDecoder('utf-8',{fatal:true}).decode(decoded):decodeURIComponent(payload)}catch{return fail()}check()
  if(/<!DOCTYPE|<!ENTITY|<\?xml-stylesheet/i.test(markup))return fail()
  const doc=new DOMParser().parseFromString(markup,'image/svg+xml'),el=doc.documentElement
  if(el.localName!=='svg'||el.namespaceURI!=='http://www.w3.org/2000/svg')return fail()
  const parse=(value:string|null)=>{if(!value||!/^\d+(?:\.\d+)?(?:px)?$/.test(value))return fail();return Math.ceil(parseFloat(value))}
  return dims(parse(el.getAttribute('width')),parse(el.getAttribute('height')),new TextEncoder().encode(markup).length)
 }
 const m=/^data:image\/(png|jpeg|webp|gif|bmp|avif);base64$/i.exec(head)
 if(!m||payload.length>MAX_BYTES*4/3+8)return fail()
 const decoded=await decodeBase64(payload,check);check();return raster(m[1].toLowerCase(),decoded)
}
export async function preflightLocalExportImages(sources:readonly string[],check=()=>{}){
 if(sources.length>EXPORT_IMAGE_MAX_COUNT)throw Error('Too many images for one safe export. Split the collection.')
 const unique=new Map<string,Header>();let totalPixels=0,totalBytes=0
 for(const src of sources){check();if(unique.has(src))continue;const header=await inspectLocalExportImage(src,check);unique.set(src,header);totalPixels+=header.maxArea??header.width*header.height;totalBytes+=header.bytes
  if(totalPixels>EXPORT_IMAGE_MAX_TOTAL_PIXELS||totalBytes>MAX_TOTAL_BYTES)throw Error('The combined decoded image area is too large for one safe export. Split the collection; nothing was exported.')
 }
 return {unique,totalPixels,totalBytes}
}
export function assertDecodedExportImage(img:HTMLImageElement,expected:Header){
 if(!img.naturalWidth||!img.naturalHeight||img.naturalWidth*img.naturalHeight>EXPORT_IMAGE_MAX_PIXELS||img.naturalWidth*img.naturalHeight>(expected.maxArea??expected.width*expected.height))throw Error('A decoded export image exceeds its validated header dimensions. Nothing was exported.')
}
