/** Synthetic new-upload regression using real production worker/preflight and
 * actual WASM PNG decode. Node worker_threads adapter, not Chromium/native canvas. */
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {mkdtemp,rm,readFile,writeFile,symlink} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {resolve,join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {Worker as NodeWorker} from 'node:worker_threads'
import {deflateSync} from 'node:zlib'
import {build} from 'esbuild'
const qaDeps=process.argv[2],baseline=process.argv[3]==='baseline'
const req=createRequire(join(resolve(qaDeps),'..','package.json')),fake=req('fake-indexeddb')
const {JSDOM,VirtualConsole}=req('jsdom'),dom=new JSDOM('<!doctype html><html><body><div id="warning" hidden></div><div id="toast" hidden></div></body></html>',{url:'https://qa-raster.invalid/',virtualConsole:new VirtualConsole()})
const set=(k,v)=>Object.defineProperty(globalThis,k,{value:v,writable:true,configurable:true})
for(const k of ['window','document','localStorage','location','CustomEvent','Event'])set(k,k==='window'?dom.window:dom.window[k])
for(const k of ['indexedDB','IDBKeyRange','IDBCursor','IDBDatabase','IDBIndex','IDBObjectStore','IDBRequest','IDBTransaction','IDBOpenDBRequest'])set(k,fake[k])
set('navigator',{userAgent:dom.window.navigator.userAgent,locks:{request(name,_opts,cb){return Promise.resolve(cb({name}))}}})
globalThis.ImageData??=class{constructor(data,width,height){Object.assign(this,{data,width,height})}}
const root=process.cwd(),temp=await mkdtemp(join(tmpdir(),'study-corrupt-raster-')),bundle=join(temp,'bundle.mjs'),workerFile=join(temp,'image-worker.mjs'),bridge=join(temp,'bridge.mjs')
const paths={'image-webp_enc.wasm':'@jsquash/webp/codec/enc/webp_enc.wasm','image-webp_enc_simd.wasm':'@jsquash/webp/codec/enc/webp_enc_simd.wasm','image-webp_dec.wasm':'@jsquash/webp/codec/dec/webp_dec.wasm','image-squoosh_png_bg.wasm':'@jsquash/png/codec/pkg/squoosh_png_bg.wasm'}
const workers=new Set(),replies=[]
class ImageWorkerAdapter{
 constructor(){this.worker=new NodeWorker(bridge);workers.add(this.worker);this.worker.on('message',data=>{replies.push(data.result);this.onmessage?.({data})});this.worker.on('error',e=>{console.error('Worker adapter error',e.message);this.onerror?.(e)})}
 postMessage(data){this.worker.postMessage(data)}
 terminate(){workers.delete(this.worker);void this.worker.terminate()}
}
set('Worker',ImageWorkerAdapter)
const sig=Buffer.from([137,80,78,71,13,10,26,10])
const chunk=(type,bytes)=>{const body=Buffer.concat([Buffer.from(type),Buffer.from(bytes)]),size=Buffer.alloc(4),crc=Buffer.alloc(4);size.writeUInt32BE(bytes.length);let c=0xffffffff;for(const n of body){c^=n;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0)}crc.writeUInt32BE((c^0xffffffff)>>>0);return Buffer.concat([size,body,crc])}
const hdr=Buffer.alloc(13);hdr.writeUInt32BE(1);hdr.writeUInt32BE(1,4);hdr[8]=8;hdr[9]=6
const pixel=Buffer.from([0,12,34,56,255]),data=chunk('IDAT',deflateSync(pixel)),end=chunk('IEND',[])
const valid=Buffer.concat([sig,chunk('IHDR',hdr),chunk('tEXt',Buffer.from('Description\0preserve metadata')),data,end])
const malformed=[
 ['magic.png','image/png',sig],
 ['magic.jpg','image/jpeg',Buffer.from([255,216,255])],
 ['truncated.png','image/png',Buffer.concat([sig,chunk('IHDR',hdr),data,Buffer.from([0,0,0,0])])],
 ['truncated.jpg','image/jpeg',Buffer.from([255,216,255,224,0,16,74,70,73,70,0])]
]
let m
try{
 await symlink(join(root,'node_modules'),join(temp,'node_modules'),'dir')
 await build({entryPoints:[join(root,'src/workers/image-optimizer-worker.ts')],platform:'node',bundle:true,format:'esm',packages:'external',outfile:workerFile,logLevel:'error'})
 await writeFile(bridge,`import {parentPort} from 'node:worker_threads';import{readFile}from'node:fs/promises';import{join,basename}from'node:path';globalThis.ImageData=class{constructor(data,width,height){Object.assign(this,{data,width,height})}};const assets=${JSON.stringify(paths)},root=${JSON.stringify(root)};globalThis.fetch=async url=>{const key=basename(new URL(url).pathname);if(!assets[key])throw Error('Unexpected codec request');return new Response(await readFile(join(root,'node_modules',assets[key])))};globalThis.postMessage=(r,transfer)=>parentPort.postMessage(r,transfer||[]);let ready=false;const queued=[];parentPort.on('message',data=>ready?globalThis.onmessage({data}):queued.push(data));await import('./image-worker.mjs');ready=true;for(const data of queued)globalThis.onmessage({data});`)
 await build({stdin:{contents:"export * from './src/storage/store';export {storeFile,prepareStagedAttachment,rasterMime} from './src/shared/common';export {inspectRaster} from './src/features/media/raster-inspect';export {createImageCodecs} from './src/features/media/image-codecs';",resolveDir:root,loader:'tsx'},platform:'node',bundle:true,format:'esm',packages:'external',outfile:bundle,jsx:'automatic',logLevel:'error'})
 m=await import(pathToFileURL(bundle).href);await m.init()
 const codecs=m.createImageCodecs(async k=>WebAssembly.compile(await readFile(join(root,'node_modules',paths[k]))))
 const decoded=await codecs.png(new Blob([valid]).arrayBuffer?await new Blob([valid]).arrayBuffer():valid.buffer)
 assert.equal(decoded.width,1);assert.equal(decoded.height,1);assert.deepEqual([...decoded.data],[12,34,56,255]);console.log('PASS real pinned PNG WASM decodes valid metadata-bearing fixture exactly')
 for(const [name,mime,bytes] of malformed){
  const file=new File([bytes],name,{type:mime});assert.equal(await m.rasterMime(file),mime);assert.deepEqual(m.inspectRaster(new Uint8Array(bytes),mime),{eligible:false,reason:'invalid'})
  const before=await m.db.assets.count(),workerBefore=replies.length
  if(baseline){const staged=await m.prepareStagedAttachment(file,true);assert.deepEqual(Buffer.from(await staged.blob.arrayBuffer()),bytes);const id=await m.storeFile(file,true);const stored=await m.db.assets.get(id);assert.deepEqual(Buffer.from(await stored.blob.arrayBuffer()),bytes);assert.equal(await m.db.assets.count(),before+1);assert.equal(replies.at(-1)?.reason,'invalid');console.log('REPRO invalid keep persisted',name,bytes.length)}
  else{await assert.rejects(m.prepareStagedAttachment(file,true),/invalid or damaged image/i);await assert.rejects(m.storeFile(file,true),/invalid or damaged image/i);assert.equal(await m.db.assets.count(),before);if(bytes.length>=45&&mime==='image/png'||bytes.length>=8&&mime==='image/jpeg')assert.ok(replies.length>workerBefore&&replies.at(-1)?.reason==='invalid');console.log('PASS invalid upload refused',name,bytes.length)}
  await m.flushWrites()
 }
 const original=new File([valid],'valid-metadata.png',{type:'image/png'}),staged=await m.prepareStagedAttachment(original,true);assert.deepEqual(Buffer.from(await staged.blob.arrayBuffer()),valid);const id=await m.storeFile(original,true);assert.deepEqual(Buffer.from(await (await m.db.assets.get(id)).blob.arrayBuffer()),valid);assert.equal(replies.at(-1)?.reason,'metadata');console.log('PASS valid metadata image retained exactly with production worker')
 // Existing historical bytes are not subject to the new ingestion check.
 await m.saveAsset({id:'old-damaged-image',name:'old.png',blob:new Blob([sig],{type:'image/png'})});assert.deepEqual(Buffer.from(await (await m.db.assets.get('old-damaged-image')).blob.arrayBuffer()),sig)
 // No available decoder: retain valid original fallback; tiny impossible raster
 // lengths must never rely on worker availability.
 delete globalThis.Worker
 const fallback=await m.prepareStagedAttachment(original,true);assert.deepEqual(Buffer.from(await fallback.blob.arrayBuffer()),valid)
 if(!baseline)for(const [name,mime,bytes] of malformed.slice(0,2))await assert.rejects(m.prepareStagedAttachment(new File([bytes],name,{type:mime}),true),/invalid or damaged image/i)
 console.log('PASS worker-unavailable valid fallback and old damaged asset bytes unchanged')
}finally{for(const worker of workers)await worker.terminate();m?.db.close();dom.window.close();await rm(temp,{recursive:true,force:true});process.exitCode??=0}
