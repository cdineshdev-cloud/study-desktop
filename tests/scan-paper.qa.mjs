/** Actual pinned WASM pipeline with decoded-pixel native adapter; native
 * Chromium verification of the original mixed fixture is a separate gate. */
import assert from 'node:assert/strict'
import {readFile,writeFile,unlink} from 'node:fs/promises'
import {build} from 'esbuild'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
globalThis.ImageData??=class{constructor(data,width,height){Object.assign(this,{data,width,height})}}
const out=resolve('.scan-paper-'+process.pid+'.mjs')
await build({stdin:{contents:"export * from './src/features/media/image-codecs';export * from './src/features/media/image-adaptive';export * from './src/features/media/image-optimization';export * from './src/features/media/scan-paper';export * from './src/features/media/raster-inspect';",resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'esm',packages:'external',outfile:out})
try{
 const m=await import(pathToFileURL(out)),paths={'image-webp_enc.wasm':'@jsquash/webp/codec/enc/webp_enc.wasm','image-webp_enc_simd.wasm':'@jsquash/webp/codec/enc/webp_enc_simd.wasm','image-webp_dec.wasm':'@jsquash/webp/codec/dec/webp_dec.wasm','image-squoosh_png_bg.wasm':'@jsquash/png/codec/pkg/squoosh_png_bg.wasm'}
 const codecs=m.createImageCodecs(async key=>WebAssembly.compile(await readFile(resolve('node_modules',paths[key])))),adapter=async blob=>blob.type==='image/png'?codecs.png(await blob.arrayBuffer()):codecs.webp(await blob.arrayBuffer())
 const files=process.argv.slice(2).filter(x=>x.endsWith('.png'));if(!files.length)files.push('tests/fixtures/paper-scan-reference.png')
 for(const file of files){
  const src=new Blob([await readFile(file)],{type:'image/png'}),a=await codecs.png(await src.arrayBuffer()),exact=await codecs.encode(a)
  assert.ok(exact.byteLength>m.MAX_NEW_WEBP_BYTES,'Fixture must exceed cap with exact original')
  const hd=await m.optimizeRasterBlob(src,src.type,codecs,adapter,true);assert.equal(hd.kind,'optimized');assert.notEqual(hd.mode,'paper');assert.equal(hd.bytes.byteLength,exact.byteLength);assert.ok(m.pixelsEqual(a,await codecs.webp(hd.bytes)),'HD must preserve all original pixels; no scan paper adjustment')
  const start=performance.now(),result=await m.optimizeAdaptiveRaster(src,src.type,codecs,adapter,undefined,true)
  assert.equal(result.kind,'optimized');assert.equal(result.mode,'paper');assert.ok(result.bytes.byteLength<=m.MAX_NEW_WEBP_BYTES)
  const b=await codecs.webp(result.bytes);assert.equal(b.width,a.width);assert.equal(b.height,a.height)
  const w=a.width,h=a.height,d=a.data,output=b.data
  const mask=new Uint8Array(w*h),prefix=new Uint32Array((w+1)*(h+1))
  const edge=(i,j)=>Math.max(Math.abs(d[4*i]-d[4*j]),Math.abs(d[4*i+1]-d[4*j+1]),Math.abs(d[4*i+2]-d[4*j+2]))>=18
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=y*w+x,rgb=[d[4*i],d[4*i+1],d[4*i+2]];if(d[4*i+3]!==255||Math.min(...rgb)<205||Math.max(...rgb)-Math.min(...rgb)>20)mask[i]=1;if(x+1<w&&edge(i,i+1))mask[i]=mask[i+1]=1;if(y+1<h&&edge(i,i+w))mask[i]=mask[i+w]=1}
  for(let y=1;y<=h;y++)for(let x=1;x<=w;x++){const i=y*(w+1)+x;prefix[i]=mask[(y-1)*w+x-1]+prefix[i-1]+prefix[i-w-1]-prefix[i-w-2]}
  let changed=0,abs=0,sq=0,max=0,protectedCount=0
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
   const i=4*(y*w+x),delta=output[i]-d[i],x0=Math.max(0,x-2),x1=Math.min(w,x+3),y0=Math.max(0,y-2),y1=Math.min(h,y+3),protectedArea=prefix[y1*(w+1)+x1]-prefix[y0*(w+1)+x1]-prefix[y1*(w+1)+x0]+prefix[y0*(w+1)+x0]
   if(protectedArea){protectedCount++;assert.equal(delta,0,'Ink/color/edge halo must remain pixel-exact')}
   assert.equal(output[i+3],d[i+3]);assert.equal(output[i+1]-d[i+1],delta);assert.equal(output[i+2]-d[i+2],delta);assert.ok(Math.abs(delta)<=2)
   if(delta)changed++;max=Math.max(max,Math.abs(delta));abs+=Math.abs(delta);sq+=delta*delta
  }
  assert.ok(protectedCount>0)
  assert.ok(changed>0);const mae=abs/(w*h),psnr=10*Math.log10(255*255*w*h/sq);assert.ok(mae<=1.2&&psnr>=45)
  console.log('PASS',JSON.stringify({file,source:src.size,exact:exact.byteLength,stored:result.bytes.byteLength,ms:Math.round(performance.now()-start),geometry:[w,h],changed,mae,psnr,max,protectedExact:true}))
  if(process.env.STUDY_SCAN_VISUAL==='1')await writeFile(file.replace(/\.png$/,'.candidate.webp'),new Uint8Array(result.bytes))
 }
 const pixels=(kind)=>{const w=128,h=128,data=new Uint8ClampedArray(w*h*4);let state=7;for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=4*(y*w+x);state=(Math.imul(state,1664525)+1013904223)>>>0;const ink=y>30&&y<35&&x>8&&x<100;data[i]=kind==='entropy'?state>>>24:ink?30:kind==='color'?190:240;data[i+1]=kind==='entropy'?(state>>>16)&255:ink?30:240;data[i+2]=kind==='entropy'?(state>>>8)&255:ink?30:240;data[i+3]=kind==='alpha'&&x===4?0:255}return {data,width:w,height:h}}
 for(const kind of ['flat','entropy','color','alpha'])assert.equal(m.compactScanPaper(pixels(kind)),undefined,kind+' must not enter paper conversion')
 console.log('PASS flat screenshot, entropy, colored, alpha rejected by paper classifier')
}finally{await unlink(out)}
