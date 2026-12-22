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
 for(const kind of ['photo','study','alpha']){
  const blob=makePng(512,384,kind),decoded=await codecs.png(await blob.arrayBuffer()),classification=m.photoEvidence(decoded),baselineStart=performance.now(),baseline=await m.optimizeRasterBlob(blob,blob.type,codecs,nativeAdapter),baselineWallMs=performance.now()-baselineStart,photoStart=performance.now(),result=await m.optimizeAdaptiveRaster(blob,blob.type,codecs,nativeAdapter),adaptiveWallMs=performance.now()-photoStart
  if(kind==='photo'){assert.ok(classification.photoLike,JSON.stringify(classification));assert.equal(result.kind,'optimized');assert.equal(result.mode,'photo');assert.ok(result.bytes.byteLength<blob.size);assert.ok(m.photoQuality(decoded,await codecs.webp(result.bytes)).ok)}
  else{if(result.kind==='optimized')assert.ok(m.pixelsEqual(decoded,await codecs.webp(result.bytes)));else assert.equal(result.kind,'keep');assert.ok(result.mode!=='photo')}
  console.log('PASS',JSON.stringify({kind,originalBytes:blob.size,baselineBytes:baseline.kind==='optimized'?baseline.bytes.byteLength:blob.size,adaptiveBytes:result.kind==='keep'?blob.size:result.bytes.byteLength,classification,result:result.kind,mode:result.mode,baselineWallMs:Math.round(baselineWallMs),adaptiveWallMs:Math.round(adaptiveWallMs),nodeProcessPeakRssKiB:process.resourceUsage().maxRSS}))
 }
 // Simulate a codec producing a candidate that beats original but not
 // current exact mode: no irreversible lossy adoption for marginal savings.
 const photo=makePng(512,384,'photo'),photoPixels=await nativeAdapter(photo)
 const exactEncoded=await codecs.encode(photoPixels)
 let compared=0
 const near={...codecs,async encodePhoto(){compared++;return exactEncoded.slice(0)}}
 const decision=await m.optimizeAdaptiveRaster(photo,photo.type,near,nativeAdapter)
 assert.equal(compared,1);assert.equal(decision.kind,'optimized');assert.notEqual(decision.mode,'photo')
 assert.equal(decision.bytes.byteLength,exactEncoded.byteLength)
 console.log('PASS lossy path cannot displace an equally small exact candidate')
 // 513x385 leaves one-column/one-row partial tiles. Strong contrasting
 // annotation at the far right/bottom must be classified conservatively.
 const edgeBlob=makePng(513,385,'photo'),edge=await nativeAdapter(edgeBlob)
 for(let y=0;y<edge.height;y++){const p=(y*edge.width+edge.width-1)*4;edge.data[p]=255;edge.data[p+1]=255;edge.data[p+2]=255}
 assert.equal(m.photoEvidence(edge).tileTextWarning,true);assert.equal(m.photoEvidence(edge).photoLike,false)
 const bottom=await nativeAdapter(edgeBlob)
 for(let x=0;x<bottom.width;x++){const p=((bottom.height-1)*bottom.width+x)*4;bottom.data[p]=0;bottom.data[p+1]=0;bottom.data[p+2]=0}
 assert.equal(m.photoEvidence(bottom).tileTextWarning,true);assert.equal(m.photoEvidence(bottom).photoLike,false)
 console.log('PASS partial right/bottom edge annotation guard')
 const tamil=new Blob([await readFile('tests/fixtures/adaptive-tamil-study.png')],{type:'image/png'}),tamilPixels=await nativeAdapter(tamil),textResult=await m.optimizeAdaptiveRaster(tamil,tamil.type,codecs,nativeAdapter)
 assert.notEqual(textResult.mode,'photo');assert.ok(!m.photoEvidence(tamilPixels).photoLike)
 if(textResult.kind==='optimized')assert.ok(m.pixelsEqual(tamilPixels,await codecs.webp(textResult.bytes)))
 console.log('PASS Tamil screenshot and thin colored diagram edges stay pixel-exact')
 // Real codec, deterministic injected resizer to prove path/size contracts.
 // Chromium actual OffscreenCanvas high-quality resize is separately gated.
 const large=makePng(2048,512,'photo'),largePixels=await nativeAdapter(large)
 const resize=async(src,w,h)=>{const data=new Uint8ClampedArray(w*h*4);for(let y=0;y<h;y++)for(let x=0;x<w;x++){const ix=Math.min(src.width-1,Math.round(x*src.width/w)),iy=Math.min(src.height-1,Math.round(y*src.height/h));data.set(src.data.subarray((iy*src.width+ix)*4,(iy*src.width+ix)*4+4),(y*w+x)*4)}return {width:w,height:h,data}}
 const bigStart=performance.now(),compact=await m.optimizeAdaptiveRaster(large,large.type,codecs,nativeAdapter,resize)
 assert.equal(compact.kind,'optimized');assert.equal(compact.mode,'photo');assert.deepEqual([compact.width,compact.height],[1920,480]);assert.deepEqual([compact.originalWidth,compact.originalHeight],[2048,512]);assert.ok(compact.bytes.byteLength<large.size)
 console.log('PASS candidate enforces one resized photo:',large.size,'→',compact.bytes.byteLength,'bytes, 2048×512→1920×480',Math.round(performance.now()-bigStart)+'ms Node process peak RSS '+process.resourceUsage().maxRSS+'KiB')
 const original=makePng(64,64,'photo'),b=Buffer.from(await original.arrayBuffer()),meta=new Blob([b.subarray(0,33),chunk('tEXt',Buffer.from('Description\0Keep original')),b.subarray(33)],{type:'image/png'})
 let calls=0;const noCodec={png:async()=>{calls++;throw Error()},webp:async()=>{calls++;throw Error()},encode:async()=>{calls++;throw Error()},encodePhoto:async()=>{calls++;throw Error()}}
 assert.equal((await m.optimizeAdaptiveRaster(meta,meta.type,noCodec,nativeAdapter)).kind,'keep');assert.equal(calls,0)
 class FailingWorker{postMessage(){queueMicrotask(()=>this.onerror?.())}terminate(){} }
 globalThis.Worker=FailingWorker
 assert.deepEqual(await m.optimizeUploadedRaster(original,original.type),{kind:'keep',reason:'codec-unavailable'})
 delete globalThis.Worker
 assert.deepEqual(await m.optimizeUploadedRaster(original,original.type),{kind:'keep',reason:'codec-unavailable'})
 console.log('PASS metadata leaves original and worker failure/unavailability keeps original')
}finally{await unlink(out)}
