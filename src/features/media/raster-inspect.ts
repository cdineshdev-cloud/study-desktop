/** Conservative header/metadata preflight before decoding user-provided images.
 * No metadata is stripped from a file we decide to retain. */
export const MAX_NEW_WEBP_BYTES=300000
export const MAX_HD_WEBP_BYTES=600000
export const OPTIMIZE_MAX_BYTES=16*1024*1024
export const OPTIMIZE_MAX_PIXELS=4*1024*1024
export const OPTIMIZE_MAX_DIMENSION=4096
export type RasterKind='png'|'jpeg'|'webp'|'gif'|'bmp'
export type KeepReason='metadata'|'animated'|'unsupported'|'resource-limit'|'invalid'|'not-smaller'|'pixel-mismatch'|'codec-unavailable'|'timeout'
type Result={eligible:true;kind:RasterKind;width:number;height:number;lossless?:boolean;knownSrgb?:boolean}|{eligible:false;reason:KeepReason}
const keep=(reason:KeepReason):Result=>({eligible:false,reason})
const text=(b:Uint8Array,start:number,n:number)=>String.fromCharCode(...b.subarray(start,start+n))
const okDim=(w:number,h:number)=>Number.isSafeInteger(w)&&Number.isSafeInteger(h)&&w>0&&h>0&&w<=OPTIMIZE_MAX_DIMENSION&&h<=OPTIMIZE_MAX_DIMENSION&&w*h<=OPTIMIZE_MAX_PIXELS
const supported=(kind:RasterKind,width:number,height:number,lossless?:boolean):Result=>okDim(width,height)?{eligible:true,kind,width,height,lossless}:keep('resource-limit')
function png(b:Uint8Array,allowPhysicalResolution=false):Result{
 if(b.length<45||![137,80,78,71,13,10,26,10].every((x,i)=>b[i]===x))return keep('invalid')
 const v=new DataView(b.buffer,b.byteOffset,b.byteLength);let p=8,width=0,height=0,header=false,data=false,physical=false
 while(p+12<=b.length){
  const len=v.getUint32(p,false),type=text(b,p+4,4),start=p+8,end=start+len
  if(end+4>b.length)return keep('invalid')
  if(!header){
   if(type!=='IHDR'||len!==13)return keep('invalid')
   width=v.getUint32(start,false);height=v.getUint32(start+4,false);if(!okDim(width,height))return keep('resource-limit')
   const depth=b[start+8],color=b[start+9]
   if(depth===16)return keep('metadata') // preserve the original higher-precision samples
   if(![1,2,4,8].includes(depth)||![0,2,3,4,6].includes(color)||b[start+10]!==0||b[start+11]!==0||b[start+12]>1)return keep('unsupported')
   header=true
  }else if(type==='IDAT')data=true
  else if(type==='IEND'){if(len!==0||!data||end+4!==b.length)return keep('invalid');return supported('png',width,height)}
  else if(type==='acTL'||type==='fcTL'||type==='fdAT')return keep('animated')
  else if(type==='PLTE'||type==='tRNS'){if(data)return keep('invalid')}
  else if(type==='IHDR')return keep('invalid')
  else if(type==='pHYs'&&allowPhysicalResolution){
   // Physical pixel density/aspect metadata is not used by this editor's
   // on-screen raster rendering. Permit only a structurally valid singleton
   // before IDAT, with recognized units and valid CRC.
   if(physical||data||len!==9||!v.getUint32(start,false)||!v.getUint32(start+4,false)||b[start+8]>1)return keep('invalid')
   let crc=0xffffffff;for(let i=p+4;i<end;i++){crc^=b[i];for(let bit=0;bit<8;bit++)crc=(crc>>>1)^((crc&1)?0xedb88320:0)}
   if(((crc^0xffffffff)>>>0)!==v.getUint32(end,false))return keep('invalid')
   physical=true
  }
  else return keep('metadata') // preserve ICC, EXIF, gamma, dpi, text, unknown chunks etc.
  p=end+4
 }
 return keep('invalid')
}
// Exact canonical sRGB ICC profile emitted by Chromium's sRGB Canvas JPEG
// encoder. Native verification: original and profile-stripped synthetic
// JPEG had identical RGBA in both default and no-conversion rendering.
// SHA-256: 12afb4d9953adee0607d347daee5b78b18d6b3cab2d572b88970703f5edb37bc
// Match every byte synchronously rather than trusting a profile name, length,
// or arbitrary ICC color transforms. Other ICC/EXIF/orientation remain refused.
const KNOWN_CHROMIUM_SRGB_HEX=[
 '000001c800000000043000006d6e74725247422058595a2007e000010001000000000000616373700000000000000000',
 '00000000000000000000000000000000000000010000f6d6000100000000d32d00000000000000000000000000000000',
 '00000000000000000000000000000000000000000000000000000000000000000000000964657363000000f000000024',
 '7258595a00000114000000146758595a00000128000000146258595a0000013c00000014777470740000015000000014',
 '725452430000016400000028675452430000016400000028625452430000016400000028637072740000018c0000003c',
 '6d6c756300000000000000010000000c656e5553000000080000001c007300520047004258595a200000000000006fa2',
 '000038f50000039058595a2000000000000062990000b785000018da58595a2000000000000024a000000f840000b6cf',
 '58595a20000000000000f6d6000100000000d32d706172610000000000040000000266660000f2a700000d59000013d0',
 '00000a5b00000000000000006d6c756300000000000000010000000c656e5553000000200000001c0047006f006f0067',
 '006c006500200049006e0063002e00200032003000310036',
].join('')
const KNOWN_CHROMIUM_SRGB=new Uint8Array(KNOWN_CHROMIUM_SRGB_HEX.match(/../g)!.map(x=>parseInt(x,16)))
function knownSrgbICC(b:Uint8Array,start:number,len:number){
 if(len!==KNOWN_CHROMIUM_SRGB.length+16||text(b,start,12)!=='ICC_PROFILE\0'||b[start+12]!==1||b[start+13]!==1)return false
 for(let i=0;i<KNOWN_CHROMIUM_SRGB.length;i++)if(b[start+14+i]!==KNOWN_CHROMIUM_SRGB[i])return false
 return true
}
function jpeg(b:Uint8Array,allowKnownSrgb=false):Result{
 if(b.length<8||b[0]!==255||b[1]!==216)return keep('invalid')
 const v=new DataView(b.buffer,b.byteOffset,b.byteLength);let p=2,width=0,height=0,inScan=false,scan=false,knownSrgb=false,jfif=false
 while(p<b.length){
  if(b[p]!==255){if(!inScan)return keep('invalid');p++;continue}
  while(p<b.length&&b[p]===255)p++
  if(p===b.length)return keep('invalid')
  const marker=b[p++]
  if(inScan&&(marker===0||(marker>=0xd0&&marker<=0xd7)))continue
  if(marker===0xd9){if(!scan||!width||p!==b.length)return keep('invalid');const found=supported('jpeg',width,height);return found.eligible&&knownSrgb?{...found,knownSrgb:true}:found}
  inScan=false
  if(p+2>b.length)return keep('invalid')
  const len=v.getUint16(p,false),start=p+2,end=p+len
  if(len<2||end>b.length)return keep('invalid')
  if(marker>=0xe0&&marker<=0xef){
   // JFIF's ordinary unitless square-pixel no-thumbnail marker is safe.
   // Other ICC, EXIF, XMP, Adobe, thumbnails and APP metadata are refused.
   if(marker===0xe2&&allowKnownSrgb&&!scan&&!knownSrgb&&knownSrgbICC(b,start,len))knownSrgb=true
   else{
    if(marker!==0xe0||jfif||scan||len!==16||text(b,start,5)!=='JFIF\0'||b[start+7]!==0||v.getUint16(start+8,false)!==1||v.getUint16(start+10,false)!==1||b[start+12]||b[start+13])return keep('metadata')
    jfif=true
   }
  }else if(marker===0xfe)return keep('metadata')
  else if([0xc0,0xc1,0xc2].includes(marker)){
   if(width||len<8||b[start]!==8||![1,3].includes(b[start+5]))return keep('unsupported')
   height=v.getUint16(start+1,false);width=v.getUint16(start+3,false)
   if(!okDim(width,height))return keep('resource-limit')
  }else if(marker===0xda){if(!width)return keep('invalid');inScan=true;scan=true}
  else if(![0xdb,0xc4,0xdd].includes(marker))return keep('unsupported')
  p=end
 }
 return keep('invalid')
}
function webp(b:Uint8Array):Result{
 if(b.length<20||text(b,0,4)!=='RIFF'||text(b,8,4)!=='WEBP')return keep('invalid')
 const v=new DataView(b.buffer,b.byteOffset,b.byteLength);if(v.getUint32(4,true)+8!==b.length)return keep('invalid')
 let p=12,width=0,height=0,canvasW=0,canvasH=0,extended=false,alpha=false,picture=false,lossless=false
 while(p+8<=b.length){
  const type=text(b,p,4),len=v.getUint32(p+4,true),start=p+8,end=start+len
  if(end+(len&1)>b.length)return keep('invalid')
  if(type==='VP8X'){
   if(extended||picture||len!==10)return keep('invalid')
   extended=true;const flags=b[start]
   if(flags&2)return keep('animated')
   if(flags&~16)return keep('metadata')
   if(b[start+1]||b[start+2]||b[start+3])return keep('invalid')
   canvasW=1+b[start+4]+(b[start+5]<<8)+(b[start+6]<<16);canvasH=1+b[start+7]+(b[start+8]<<8)+(b[start+9]<<16)
   if(!okDim(canvasW,canvasH))return keep('resource-limit')
  }else if(type==='VP8L'){
   if(picture||len<5||b[start]!==0x2f)return keep('invalid')
   const bits=v.getUint32(start+1,true);if(bits>>>29)return keep('unsupported')
   width=(bits&0x3fff)+1;height=((bits>>>14)&0x3fff)+1;picture=true;lossless=true
  }else if(type==='VP8 '){
   if(picture||len<10||(b[start]&1)||b[start+3]!==0x9d||b[start+4]!==0x01||b[start+5]!==0x2a)return keep('invalid')
   width=v.getUint16(start+6,true)&0x3fff;height=v.getUint16(start+8,true)&0x3fff;picture=true
  }else if(type==='ALPH'){if(!extended||alpha||picture)return keep('invalid');alpha=true}
  else if(type==='ANIM'||type==='ANMF')return keep('animated')
  else return keep('metadata')
  p=end+(len&1)
 }
 if(p!==b.length||!picture||(extended&&(canvasW!==width||canvasH!==height)))return keep('invalid')
 return supported('webp',width,height,lossless)
}
function gif(b:Uint8Array):Result{
 if(b.length<14||!['GIF87a','GIF89a'].includes(text(b,0,6)))return keep('invalid')
 const v=new DataView(b.buffer,b.byteOffset,b.byteLength),width=v.getUint16(6,true),height=v.getUint16(8,true)
 if(!okDim(width,height))return keep('resource-limit')
 let p=13,images=0
 if(b[10]&128)p+=3*(1<<((b[10]&7)+1))
 const skip=()=>{while(p<b.length){const n=b[p++];if(!n)return true;if(p+n>b.length)return false;p+=n}return false}
 while(p<b.length){
  const block=b[p++]
  if(block===0x3b)return images===1&&p===b.length?supported('gif',width,height):keep('invalid')
  if(block===0x21){
   if(p>=b.length)return keep('invalid')
   const label=b[p++];if(label!==0xf9)return keep(label===0xff?'animated':'metadata')
   if(p+6>b.length||b[p]!==4||b[p+5]!==0)return keep('invalid')
   // Transparency, timings, disposal semantics and external metadata are
   // retained; browser canvas may discard invisible palette RGB values.
   if(b[p+1]||b[p+2]||b[p+3]||b[p+4])return keep('metadata')
   p+=6;continue
  }
  if(block!==0x2c||p+9>b.length)return keep('invalid')
  if(++images>1)return keep('animated')
  const left=v.getUint16(p,true),top=v.getUint16(p+2,true),w=v.getUint16(p+4,true),h=v.getUint16(p+6,true),flags=b[p+8]
  if(left||top||w!==width||h!==height)return keep('metadata')
  p+=9;if(flags&128)p+=3*(1<<((flags&7)+1));if(p>=b.length)return keep('invalid')
  p++;if(!skip())return keep('invalid')
 }
 return keep('invalid')
}
function bmp(b:Uint8Array):Result{
 if(b.length<54||text(b,0,2)!=='BM')return keep('invalid')
 const v=new DataView(b.buffer,b.byteOffset,b.byteLength)
 if(v.getUint32(2,true)!==b.length||v.getUint32(10,true)!==54||v.getUint32(14,true)!==40||v.getUint16(26,true)!==1||v.getUint16(28,true)!==24||v.getUint32(30,true)!==0)return keep('metadata')
 const width=v.getInt32(18,true),height=Math.abs(v.getInt32(22,true))
 if(!okDim(width,height))return keep('resource-limit')
 if(v.getInt32(38,true)!==0||v.getInt32(42,true)!==0||v.getUint32(46,true)!==0||v.getUint32(50,true)!==0)return keep('metadata')
 const stride=Math.ceil(width*3/4)*4
 if(54+stride*height!==b.length)return keep('invalid')
 return supported('bmp',width,height)
}
export function inspectRaster(b:Uint8Array,mime:string,allowPhysicalResolution=false):Result{
 if(b.length>OPTIMIZE_MAX_BYTES)return keep('resource-limit')
 switch(mime){
  case 'image/png':return png(b,allowPhysicalResolution)
  case 'image/jpeg':return jpeg(b,allowPhysicalResolution)
  case 'image/webp':return webp(b)
  case 'image/gif':return gif(b)
  case 'image/bmp':return bmp(b)
  default:return keep('unsupported') // AVIF/unknown containers may be animated or higher bit depth
 }
}
