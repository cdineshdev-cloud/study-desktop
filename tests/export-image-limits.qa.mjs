/** Source header, unique decoded area, cancellation and safe export bounds. */
import assert from 'node:assert/strict'
import {build} from 'esbuild'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {unlink} from 'node:fs/promises'
const target=resolve('.export-image-limits-'+process.pid+'.mjs')
await build({stdin:{contents:"export * from './src/features/notes/export-image-limits'",resolveDir:process.cwd()},bundle:true,platform:'node',format:'esm',outfile:target,logLevel:'error'})
try{
 const m=await import(pathToFileURL(target))
 const data=(mime,bytes)=>'data:image/'+mime+';base64,'+Buffer.from(bytes).toString('base64')
 // These are deliberately header-only synthetic dimension probes, not claims
 // that an incomplete image is decodable. Browser decode is a separate gate.
 function png(w,h,distinct=0){const b=Buffer.alloc(34);Buffer.from('89504e470d0a1a0a','hex').copy(b);b.writeUInt32BE(13,8);b.write('IHDR',12);b.writeUInt32BE(w,16);b.writeUInt32BE(h,20);b[24]=8;b[25]=6;b[33]=distinct;return data('png',b)}
 assert.deepEqual(await m.inspectLocalExportImage(png(96,72)),{width:96,height:72,bytes:34,maxArea:undefined})
 await assert.rejects(m.inspectLocalExportImage(png(65535,65535)),/decoded pixel limit/)
 await assert.rejects(m.inspectLocalExportImage(data('png',Buffer.alloc(24))),/invalid/)
 await assert.rejects(m.inspectLocalExportImage('https://example.invalid/image.png'),/invalid/)
 const a=png(4000,3000,1),b=png(4000,3000,2),c=png(4000,3000,3)
 const same=await m.preflightLocalExportImages(Array(20).fill(a));assert.equal(same.totalPixels,12_000_000);assert.equal(same.unique.size,1)
 const pair=await m.preflightLocalExportImages([a,b]);assert.equal(pair.totalPixels,24_000_000);assert.equal(pair.unique.size,2)
 await assert.rejects(m.preflightLocalExportImages([a,b,c]),/combined decoded image area/)
 await assert.rejects(m.preflightLocalExportImages(Array(241).fill(a)),/Too many images/)
 let checks=0;const controller=new AbortController()
 await assert.rejects(m.preflightLocalExportImages([a,b,c],()=>{if(++checks===3)controller.abort();controller.signal.throwIfAborted()}),e=>e.name==='AbortError')
 const jpeg=Buffer.from([255,216,255,192,0,8,8,0,72,0,96,1,255,217]);assert.equal((await m.inspectLocalExportImage(data('jpeg',jpeg))).height,72)
 const gif=Buffer.from([71,73,70,56,57,97,96,0,72,0]);assert.equal((await m.inspectLocalExportImage(data('gif',gif))).width,96)
 const bmp=Buffer.alloc(54);bmp.write('BM');bmp.writeUInt32LE(40,14);bmp.writeInt32LE(96,18);bmp.writeInt32LE(-72,22);assert.equal((await m.inspectLocalExportImage(data('bmp',bmp))).height,72)
 const webp=Buffer.alloc(30);webp.write('RIFF');webp.writeUInt32LE(22,4);webp.write('WEBP',8);webp.write('VP8X',12);webp.writeUInt32LE(10,16);webp[24]=95;webp[27]=71;assert.equal((await m.inspectLocalExportImage(data('webp',webp))).height,72)
 assert.doesNotThrow(()=>m.assertDecodedExportImage({naturalWidth:72,naturalHeight:96},{width:96,height:72,bytes:34}))
 assert.throws(()=>m.assertDecodedExportImage({naturalWidth:97,naturalHeight:72},{width:96,height:72,bytes:34}),/validated header/)
 console.log('PASS bounded local export PNG/JPEG/GIF/BMP/WebP headers, unique aggregate, invalid and oversized rejection, cancellation and decoded metadata confirmation')
}finally{await unlink(target)}
