/** Synthetic exact-profile metadata guard; actual browser color equivalence
 * is independently measured by mixed benchmark and native WebP gate. */
import assert from 'node:assert/strict'
import {readFile,unlink} from 'node:fs/promises'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {createHash} from 'node:crypto'
import {build} from 'esbuild'
globalThis.ImageData??=class{constructor(data,width,height){Object.assign(this,{data,width,height})}}
const out=resolve('.known-srgb-'+process.pid+'.mjs')
const profile=await readFile('tests/fixtures/chromium-srgb-456.icc')
assert.equal(profile.length,456);assert.equal(createHash('sha256').update(profile).digest('hex'),'12afb4d9953adee0607d347daee5b78b18d6b3cab2d572b88970703f5edb37bc')
const compact=await readFile('tests/fixtures/webp-only-compact-whiteboard.jpg'),large=await readFile('tests/fixtures/webp-only-whiteboard.jpg')
function segment(marker,payload){const h=Buffer.alloc(4);h[0]=255;h[1]=marker;h.writeUInt16BE(payload.length+2,2);return Buffer.concat([h,payload])}
const app2=(payload=profile,sequence=1,count=1)=>segment(0xe2,Buffer.concat([Buffer.from('ICC_PROFILE\0'),Buffer.from([sequence,count]),payload]))
const append=(jpeg,...parts)=>Buffer.concat([jpeg.subarray(0,20),...parts,jpeg.subarray(20)]) // standard fixture JFIF APP0 ends at byte20
await build({stdin:{contents:"export * from './src/features/media/raster-inspect';export * from './src/features/media/image-codecs';export * from './src/features/media/image-optimization';export * from './src/features/media/image-adaptive';",resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'esm',packages:'external',outfile:out})
try{
 const m=await import(pathToFileURL(out))
 const valid=append(compact,app2());assert.deepEqual(m.inspectRaster(valid,'image/jpeg',true),{eligible:true,kind:'jpeg',width:640,height:400,lossless:undefined,knownSrgb:true})
 assert.equal(m.inspectRaster(valid,'image/jpeg').eligible,false,'Legacy strict mode must not be broadened')
 const changed=Buffer.from(profile);changed[300]^=1
 const unknown=Buffer.alloc(456,0),exif=segment(0xe1,Buffer.from('Exif\0\0orientation test')),comment=segment(0xfe,Buffer.from('comment'))
 for(const [label,b] of [['altered exact profile',append(compact,app2(changed))],['unknown ICC',append(compact,app2(unknown))],['duplicate ICC',append(compact,app2(),app2())],['incorrect seq',append(compact,app2(profile,2,1))],['incorrect count',append(compact,app2(profile,1,2))],['truncated profile',append(compact,app2(profile.subarray(0,-1)))],['additional EXIF',append(compact,app2(),exif)],['EXIF preceding ICC',append(compact,exif,app2())],['extra comment',append(compact,app2(),comment)],['duplicate JFIF',append(compact,compact.subarray(2,20),app2())]])assert.equal(m.inspectRaster(b,'image/jpeg',true).eligible,false,label+' must refuse')
 console.log('PASS only exact 456-byte sRGB profile accepted once; altered, unknown, duplicate, malformed, segmented, EXIF, comment and duplicate JFIF refused; legacy mode unchanged')
 const paths={'image-webp_enc.wasm':'@jsquash/webp/codec/enc/webp_enc.wasm','image-webp_enc_simd.wasm':'@jsquash/webp/codec/enc/webp_enc_simd.wasm','image-webp_dec.wasm':'@jsquash/webp/codec/dec/webp_dec.wasm','image-squoosh_png_bg.wasm':'@jsquash/png/codec/pkg/squoosh_png_bg.wasm'}
 const codecs=m.createImageCodecs(async key=>WebAssembly.compile(await readFile(resolve('node_modules',paths[key]))))
 // Real native behavior is independently checked by Chromium. The local
 // focused codec adapter supplies deterministic opaque synthetic pixels.
 const w=640,h=400,data=new Uint8ClampedArray(w*h*4);for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=4*(y*w+x),ink=(x%21<3)&&(y%30<12);data[i]=data[i+1]=data[i+2]=ink?25:240;data[i+3]=255}
 const pixels={width:w,height:h,data},calls=[]
 const adapter=async(blob,width,height,conversion)=>{calls.push({mime:blob.type,conversion});return blob.type==='image/jpeg'?pixels:codecs.webp(await blob.arrayBuffer())}
 const b=new Blob([valid],{type:'image/jpeg'}),result=await m.optimizeAdaptiveRaster(b,b.type,codecs,adapter,undefined,true)
 assert.equal(result.kind,'optimized');assert.ok(result.bytes.byteLength<=m.MAX_NEW_WEBP_BYTES&&m.pixelsEqual(pixels,await codecs.webp(result.bytes)))
 for(const mime of ['image/jpeg','image/webp'])for(const conversion of ['none','default'])assert.ok(calls.some(x=>x.mime===mime&&x.conversion===conversion),mime+' not checked in '+conversion)
 const wrong=async(blob,width,height,conversion)=>{const p=await adapter(blob,width,height,conversion);if(conversion==='default'&&blob.type==='image/jpeg'){const clone=new Uint8ClampedArray(p.data);clone[0]^=1;return {...p,data:clone}}return p}
 assert.equal((await m.optimizeAdaptiveRaster(b,b.type,codecs,wrong,undefined,true)).kind,'keep','Default vs no-conversion color mismatch must refuse')
 console.log('PASS actual pinned WASM output + none/default checks, mismatched native color refuses; adapter synthetic pixels, not real JPEG native decode')
 // Optional local Pillow-decoded actual fixtures demonstrate image sizes
 // without pretending Pillow is a real Chromium native pixel decoder.
 if(process.env.STUDY_JPEG_LOCAL_RASTER==='1')for(const [file,source,width,height,expected] of [['compact-whiteboard',compact,640,400,true],['whiteboard',large,1280,800,false]]){
  const pixels={width,height,data:new Uint8ClampedArray(await readFile(file+'.rgba'))},blob=new Blob([append(source,app2())],{type:'image/jpeg'}),native=async b=>b.type==='image/jpeg'?pixels:codecs.webp(await b.arrayBuffer())
  const r=await m.optimizeAdaptiveRaster(blob,blob.type,codecs,native,undefined,true);assert.equal(r.kind,'optimized');assert.ok(m.pixelsEqual(pixels,await codecs.webp(r.bytes)));assert.equal(r.bytes.byteLength<=300000,expected)
  console.log('PILLOW_RASTER',JSON.stringify({file,source:blob.size,stored:r.bytes.byteLength,exact:true,underCap:expected}))
 }
}finally{await unlink(out)}
