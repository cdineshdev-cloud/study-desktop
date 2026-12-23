import assert from 'node:assert/strict'
import {readFile,unlink} from 'node:fs/promises'
import {deflateSync} from 'node:zlib'
import {build} from 'esbuild'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
globalThis.ImageData??=class{constructor(data,width,height){Object.assign(this,{data,width,height})}}
const out=resolve('.adaptive-wasm-'+process.pid+'.mjs')
await build({stdin:{contents:"export * from './src/features/media/image-codecs';export * from './src/features/media/image-adaptive';export * from './src/features/media/image-optimization';export * from './src/features/media/image-optimizer-client';export * from './src/features/media/raster-inspect';",resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'esm',packages:'external',outfile:out})
try{
 const m=await import(pathToFileURL(out)),paths={'image-webp_enc.wasm':'@jsquash/webp/codec/enc/webp_enc.wasm','image-webp_enc_simd.wasm':'@jsquash/webp/codec/enc/webp_enc_simd.wasm','image-webp_dec.wasm':'@jsquash/webp/codec/dec/webp_dec.wasm','image-squoosh_png_bg.wasm':'@jsquash/png/codec/pkg/squoosh_png_bg.wasm'}
 const codecs=m.createImageCodecs(async key=>WebAssembly.compile(await readFile(resolve('node_modules',paths[key]))))
 const chunk=(type,bytes)=>{const body=Buffer.concat([Buffer.from(type),Buffer.from(bytes)]),size=Buffer.alloc(4),crc=Buffer.alloc(4);size.writeUInt32BE(bytes.length);let c=0xffffffff;for(const n of body){c^=n;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0)}crc.writeUInt32BE((c^0xffffffff)>>>0);return Buffer.concat([size,body,crc])}
 function makePng(w,h,kind){const hdr=Buffer.alloc(13);hdr.writeUInt32BE(w);hdr.writeUInt32BE(h,4);hdr[8]=8;hdr[9]=6;const raw=Buffer.alloc(h*(w*4+1));let seed=123456;for(let y=0;y<h;y++)for(let x=0;x<w;x++){seed=(Math.imul(seed,1664525)+1013904223)>>>0;const p=y*(w*4+1)+1+x*4,jitter=(seed>>>24)%17-8;raw[p]=kind==='photo'?Math.max(0,Math.min(255,30+x/w*180+jitter)):(x%3)*100;raw[p+1]=kind==='photo'?Math.max(0,Math.min(255,30+y/h*180+jitter)):(y%5)*40;raw[p+2]=kind==='photo'?Math.max(0,Math.min(255,120+Math.sin((x+y)/60)*80+jitter)):80;raw[p+3]=kind==='alpha'?(x%3)*127:255}return new Blob([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',hdr),chunk('IDAT',deflateSync(raw)),chunk('IEND',[])],{type:'image/png'})}
 const nativeAdapter=async(blob)=>blob.type==='image/png'?codecs.png(await blob.arrayBuffer()):codecs.webp(await blob.arrayBuffer())
 let original=0,stored=0
 const cases=[['photo',makePng(512,384,'photo')],['study',makePng(512,384,'study')],['alpha',makePng(512,384,'alpha')],['tiny',makePng(1,1,'study')],['tall',makePng(720,4096,'study')],['Tamil',new Blob([await readFile('tests/fixtures/adaptive-tamil-study.png')],{type:'image/png'})]]
 for(const [kind,blob] of cases){
  const start=performance.now(),result=await m.optimizeAdaptiveRaster(blob,blob.type,codecs,nativeAdapter,undefined,true)
  if(result.kind==='keep'){console.log('REJECT',kind,result.reason,blob.size);continue}
  const decoded=await codecs.png(await blob.arrayBuffer()),out=await codecs.webp(result.bytes)
  if(kind!=='photo')assert.ok(m.pixelsEqual(decoded,out),kind+' must retain all pixels')
  else if(result.mode==='photo')assert.ok(m.photoQuality(decoded,out).ok)
  original+=blob.size;stored+=result.bytes.byteLength
  console.log('PASS',JSON.stringify({kind,source:blob.size,webp:result.bytes.byteLength,mode:result.mode??'lossless',ms:Math.round(performance.now()-start)}))
 }
 console.log('TOTAL',original,stored,(100*(1-stored/original)).toFixed(2)+'% saved on accepted fixtures')
 const invalid=new Blob([new Uint8Array([137,80,78,71,13,10,26,10])],{type:'image/png'})
 assert.deepEqual(await m.optimizeAdaptiveRaster(invalid,invalid.type,codecs,nativeAdapter,undefined,true),{kind:'keep',reason:'invalid'})
 const src=makePng(64,64,'study'),b=Buffer.from(await src.arrayBuffer()),meta=new Blob([b.subarray(0,33),chunk('tEXt',Buffer.from('Description\0Keep metadata')),b.subarray(33)],{type:'image/png'})
 assert.deepEqual(await m.optimizeAdaptiveRaster(meta,meta.type,codecs,nativeAdapter,undefined,true),{kind:'keep',reason:'metadata'})
 const anim=new Blob([b.subarray(0,33),chunk('acTL',Buffer.alloc(8)),b.subarray(33)],{type:'image/png'})
 assert.deepEqual(await m.optimizeAdaptiveRaster(anim,anim.type,codecs,nativeAdapter,undefined,true),{kind:'keep',reason:'animated'})
 console.log('PASS explicit invalid/metadata/animated rejection decisions')
 const density=Buffer.alloc(9);density.writeUInt32BE(3780,0);density.writeUInt32BE(3780,4);density[8]=1
 const withDpi=new Blob([b.subarray(0,33),chunk('pHYs',density),b.subarray(33)],{type:'image/png'})
 const dpiResult=await m.optimizeAdaptiveRaster(withDpi,withDpi.type,codecs,nativeAdapter,undefined,true);assert.equal(dpiResult.kind,'optimized');assert.ok(m.pixelsEqual(await codecs.png(await withDpi.arrayBuffer()),await codecs.webp(dpiResult.bytes)))
 density[8]=2
 const badDpi=new Blob([b.subarray(0,33),chunk('pHYs',density),b.subarray(33)],{type:'image/png'})
 assert.deepEqual(await m.optimizeAdaptiveRaster(badDpi,badDpi.type,codecs,nativeAdapter,undefined,true),{kind:'keep',reason:'invalid'})
 console.log('PASS valid pHYs density conversion preserves all pixels, invalid units rejected')
}finally{await unlink(out)}
