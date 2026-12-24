import assert from 'node:assert/strict'
import {build} from 'esbuild'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {resolve,join,dirname} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
const temp=await mkdtemp(join(tmpdir(),'study-png-validation-'))
try{
 const src=resolve(dirname(fileURLToPath(import.meta.url)),'../src/features/notes/png-render-validation.ts'),out=join(temp,'validation.mjs')
 await build({entryPoints:[src],bundle:true,platform:'node',format:'esm',outfile:out,logLevel:'error'})
 const {PNG_MARKER_SIZE,visiblePngMarker,visiblePngInk}=await import(pathToFileURL(out))
 const pixels=(r,g,b,a,count=PNG_MARKER_SIZE**2)=>new Uint8ClampedArray(Array.from({length:count},()=>[r,g,b,a]).flat())
 const exact=pixels(17,137,211,255);assert.ok(visiblePngMarker(exact))
 const noise=exact.map((v,i)=>i%4===3?255:v+(i%5)-2);assert.ok(visiblePngMarker(noise),'low-bit canvas noise is accepted')
 const mixed=exact.slice();mixed.fill(0,0,12*4);assert.ok(visiblePngMarker(mixed),'majority visible marker remains')
 mixed.fill(0,0,17*4);assert.equal(visiblePngMarker(mixed),false,'insufficient visibly correct marker is rejected')
 for(const invalid of [pixels(255,255,255,255),pixels(17,137,211,0),pixels(211,137,17,255),pixels(0,0,0,0),new Uint8ClampedArray(4)])assert.equal(visiblePngMarker(invalid),false)
 const whiteNoise=pixels(252,254,253,255,800);assert.equal(visiblePngInk(whiteNoise),false);assert.equal(visiblePngInk(pixels(0,0,0,0,800)),false)
 const documentInk=whiteNoise.slice();documentInk.set(pixels(31,40,50,255,12),4*50);assert.ok(visiblePngInk(documentInk));documentInk.fill(255,4*50,4*51);assert.equal(visiblePngInk(documentInk),false)
 console.log('PASS exact marker, benign noise, majority threshold, incorrect/transparent/blank rejection, independent document ink required')
}finally{await rm(temp,{recursive:true,force:true})}
