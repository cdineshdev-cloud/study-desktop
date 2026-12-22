import assert from 'node:assert/strict'
import {readFile,unlink} from 'node:fs/promises'
import {deflateSync} from 'node:zlib'
import {build} from 'esbuild'
import {pathToFileURL} from 'node:url'
import {resolve} from 'node:path'
globalThis.ImageData??=class {constructor(data,width,height){this.data=data;this.width=width;this.height=height}}
const out=resolve('.codec-test-'+process.pid+'.mjs')
await build({stdin:{contents:'export * from "./src/features/media/image-codecs.ts"; export * from "./src/features/media/image-optimization.ts"; export * from "./src/features/media/raster-inspect.ts"',resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'esm',packages:'external',outfile:out})
try {
const {createImageCodecs,optimizeRasterBlob,inspectRaster,pixelsEqual}=await import(pathToFileURL(out))
const paths={'image-webp_enc.wasm':'@jsquash/webp/codec/enc/webp_enc.wasm','image-webp_enc_simd.wasm':'@jsquash/webp/codec/enc/webp_enc_simd.wasm','image-webp_dec.wasm':'@jsquash/webp/codec/dec/webp_dec.wasm','image-squoosh_png_bg.wasm':'@jsquash/png/codec/pkg/squoosh_png_bg.wasm'}
const codec=createImageCodecs(async key=>WebAssembly.compile(await readFile(resolve('node_modules',paths[key]))))
function chunk(type,bytes){const name=Buffer.from(type),data=Buffer.from(bytes),size=Buffer.alloc(4),crc=Buffer.alloc(4);size.writeUInt32BE(data.length);let c=0xffffffff;for(const n of Buffer.concat([name,data])){c^=n;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0)}crc.writeUInt32BE((c^0xffffffff)>>>0);return Buffer.concat([size,name,data,crc])}
function png(w,h,metadata,noise=false){const ih=Buffer.alloc(13);ih.writeUInt32BE(w);ih.writeUInt32BE(h,4);ih[8]=8;ih[9]=6;const rows=Buffer.alloc(h*(w*4+1));let x=12345;for(let y=0;y<h;y++)for(let i=0;i<w;i++){const p=y*(w*4+1)+1+i*4;x=(Math.imul(x,1664525)+1013904223)>>>0;rows[p]=noise?x>>>24:(i%3)*100;rows[p+1]=noise?x>>>16:(y%5)*40;rows[p+2]=noise?x>>>8:80;rows[p+3]=noise?x: [0,127,255][i%3]}return new Blob([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',ih),...(metadata?[chunk(metadata,Buffer.from('proof'))]:[]),chunk('IDAT',deflateSync(rows)),chunk('IEND',[])],{type:'image/png'})}
const source=png(512,384),original=await codec.png(await source.arrayBuffer()),t=performance.now()
const result=await optimizeRasterBlob(source,'image/png',codec)
assert.equal(result.kind,'optimized',JSON.stringify(result));assert.equal(result.width,512);assert.equal(result.height,384);assert.ok(result.bytes.byteLength<source.size);assert.ok(inspectRaster(new Uint8Array(result.bytes),'image/webp').lossless)
assert.ok(pixelsEqual(original,await codec.webp(result.bytes)));assert.equal(original.data[3],0);assert.equal(original.data[2],80)
console.log('PASS actual PNG → lossless WebP, exact RGBA incl. hidden transparent colors:',source.size,'→',result.bytes.byteLength,'bytes;',Math.round(performance.now()-t),'ms Node/WASM')
for(const key of ['tEXt','pHYs','iCCP','eXIf','sRGB','acTL']){
 const b=png(32,32,key);const before=Buffer.from(await b.arrayBuffer());let calls=0
 const never={png:async()=>{calls++;throw Error()},webp:async()=>{calls++;throw Error()},encode:async()=>{calls++;throw Error()}}
 const value=await optimizeRasterBlob(b,'image/png',never);assert.equal(value.kind,'keep');assert.equal(calls,0);assert.deepEqual(Buffer.from(await b.arrayBuffer()),before)
}
console.log('PASS metadata/animation original retention with zero codec work')
const unchanged=new Blob([result.bytes],{type:'image/webp'});const same=await optimizeRasterBlob(unchanged,'image/webp',codec);assert.equal(same.kind,'keep');assert.equal(same.reason,'not-smaller')
const mismatch={...codec,webp:async data=>{const value=await codec.webp(data);value.data[0]^=1;return value}}
assert.deepEqual(await optimizeRasterBlob(source,'image/png',mismatch),{kind:'keep',reason:'pixel-mismatch'})
const oversized=new Blob([new Uint8Array(16*1024*1024+1)],{type:'image/png'});assert.deepEqual(await optimizeRasterBlob(oversized,'image/png',codec),{kind:'keep',reason:'resource-limit'})
const invalid=new Blob([new Uint8Array([137,80,78,71,13,10,26,10])],{type:'image/png'});assert.equal((await optimizeRasterBlob(invalid,'image/png',codec)).kind,'keep')

// Real JPEG fixture; known constant RGB from Pillow decode. Inject native adapter
// here to prove policy and actual WebP codec independent of browser availability.
const jpeg=new Blob([Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAIBAQEBAQIBAQECAgICAgQDAgICAgUEBAMEBgUGBgYFBgYGBwkIBgcJBwYGCAsICQoKCgoKBggLDAsKDAkKCgr/2wBDAQICAgICAgUDAwUKBwYHCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgr/wAARCAAgACADASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwAooooAKKKKACiiigAooooA/9k=','base64')],{type:'image/jpeg'})
assert.ok(inspectRaster(new Uint8Array(await jpeg.arrayBuffer()),'image/jpeg').eligible)
const jpegPixels={width:32,height:32,data:new Uint8ClampedArray(32*32*4)}
for(let i=0;i<jpegPixels.data.length;i+=4){jpegPixels.data[i]=jpegPixels.data[i+1]=jpegPixels.data[i+2]=128;jpegPixels.data[i+3]=255}
const native=(b,w,h)=>b.type==='image/jpeg'?Promise.resolve(jpegPixels):b.arrayBuffer().then(x=>codec.webp(x))
const jpg=await optimizeRasterBlob(jpeg,'image/jpeg',codec,native)
assert.equal(jpg.kind,'optimized');assert.ok(pixelsEqual(jpegPixels,await codec.webp(jpg.bytes)))
assert.deepEqual(await optimizeRasterBlob(jpeg,'image/jpeg',codec),{kind:'keep',reason:'unsupported'})
console.log('PASS JPEG fixture → actual lossless WebP / native adapter policy; no native support preserves JPEG')
console.log('PASS smart not-smaller fallback, exact pixel mismatch refusal, malformed and resource bound')
}finally{await unlink(out)}
