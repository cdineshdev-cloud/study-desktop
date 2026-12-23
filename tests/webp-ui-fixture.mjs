// Real WASM image codec in a synthetic DOM. Only Worker transport is simulated;
// the fixture is decoded and optimized with the same algorithm as production.
import assert from 'node:assert/strict'
import {readFile,unlink} from 'node:fs/promises'
import {deflateSync} from 'node:zlib'
import {build} from 'esbuild'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
export function pngFixture(){
 const chunk=(type,bytes)=>{const body=Buffer.concat([Buffer.from(type),Buffer.from(bytes)]),len=Buffer.alloc(4),crc=Buffer.alloc(4);len.writeUInt32BE(bytes.length);let c=0xffffffff;for(const n of body){c^=n;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0)}crc.writeUInt32BE((c^0xffffffff)>>>0);return Buffer.concat([len,body,crc])}
 const hdr=Buffer.alloc(13);hdr.writeUInt32BE(1,0);hdr.writeUInt32BE(1,4);hdr[8]=8;hdr[9]=6
 return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',hdr),chunk('IDAT',deflateSync(Buffer.from([0,20,110,180,255]))),chunk('IEND',[])])
}
export async function installWebpFixture(checkout){
 globalThis.ImageData??=class{constructor(data,width,height){Object.assign(this,{data,width,height})}}
 const out=resolve(checkout,'.webp-fixture-'+process.pid+'.mjs')
 await build({stdin:{contents:"export * from './src/features/media/image-codecs';export * from './src/features/media/image-adaptive';export * from './src/features/media/image-optimization';",resolveDir:checkout,loader:'ts'},bundle:true,platform:'node',format:'esm',packages:'external',outfile:out})
 let m;try{m=await import(pathToFileURL(out))}finally{await unlink(out)}
 const paths={'image-webp_enc.wasm':'@jsquash/webp/codec/enc/webp_enc.wasm','image-webp_enc_simd.wasm':'@jsquash/webp/codec/enc/webp_enc_simd.wasm','image-webp_dec.wasm':'@jsquash/webp/codec/dec/webp_dec.wasm','image-squoosh_png_bg.wasm':'@jsquash/png/codec/pkg/squoosh_png_bg.wasm'}
 const codecs=m.createImageCodecs(async key=>WebAssembly.compile(await readFile(resolve(checkout,'node_modules',paths[key]))))
 const native=async blob=>blob.type==='image/png'?codecs.png(await blob.arrayBuffer()):codecs.webp(await blob.arrayBuffer())
 globalThis.Worker=class{postMessage({id,blob,mime,quality}){void (quality==='hd'?m.optimizeRasterBlob(blob,mime,codecs,native,true):m.optimizeAdaptiveRaster(blob,mime,codecs,native,undefined,true)).then(result=>this.onmessage?.({data:{id,result}})).catch(()=>this.onerror?.())}terminate(){}}
 return async (png,blob,max=300000)=>{assert.equal(blob.type,'image/webp');assert.ok(blob.size<=max);assert.ok(m.pixelsEqual(await codecs.png(new Uint8Array(png).buffer),await codecs.webp(await blob.arrayBuffer())))}
}
