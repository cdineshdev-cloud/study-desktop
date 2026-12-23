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
 await build({stdin:{contents:"export * from './src/storage/store';export {storeFile,prepareStagedAttachment,rasterMime,assertNewWebpSize,MAX_NEW_WEBP_BYTES} from './src/shared/common';export {inspectRaster} from './src/features/media/raster-inspect';export {createImageCodecs} from './src/features/media/image-codecs';",resolveDir:root,loader:'tsx'},platform:'node',bundle:true,format:'esm',packages:'external',outfile:bundle,jsx:'automatic',logLevel:'error'})
 m=await import(pathToFileURL(bundle).href);await m.init()
 const codecs=m.createImageCodecs(async k=>WebAssembly.compile(await readFile(join(root,'node_modules',paths[k]))))
 globalThis.createImageBitmap=async blob=>{const decoded=await codecs.webp(await blob.arrayBuffer());return {width:decoded.width,height:decoded.height,close(){}}}
 const plain=Buffer.concat([sig,chunk('IHDR',hdr),data,end]),file=new File([plain],'new.png',{type:'image/png'})
 const staged=await m.prepareStagedAttachment(file,true);assert.equal(staged.blob.type,'image/webp');assert.equal(await m.db.assets.count(),0)
 const converted=await codecs.webp(await staged.blob.arrayBuffer());assert.deepEqual([...converted.data],[12,34,56,255])
 const id=await m.storeFile(file,true);assert.equal((await m.db.assets.get(id)).blob.type,'image/webp');assert.equal(await m.db.assets.count(),1)
 const webpFile=new File([staged.blob],'existing.webp',{type:'image/webp'}),verified=await m.prepareStagedAttachment(webpFile,true);assert.deepEqual(Buffer.from(await verified.blob.arrayBuffer()),Buffer.from(await staged.blob.arrayBuffer()))
 const old=new Blob([plain],{type:'image/png'});await m.saveAsset({id:'historical-png',name:'old.png',blob:old})
 for(const [name,mime,bytes] of [...malformed,['metadata.png','image/png',valid],['animated.png','image/png',Buffer.concat([sig,chunk('IHDR',hdr),chunk('acTL',Buffer.alloc(8)),data,end])],['non-image.txt','text/plain',Buffer.from('text')]]){
  const before=await m.db.assets.count(),f=new File([bytes],name,{type:mime})
  await assert.rejects(m.prepareStagedAttachment(f,true));await assert.rejects(m.storeFile(f,true));assert.equal(await m.db.assets.count(),before);await m.flushWrites()
 }
 // Independently prove exact integer byte boundary used by both upload callers.
 assert.equal(m.MAX_NEW_WEBP_BYTES,300000);assert.doesNotThrow(()=>m.assertNewWebpSize(300000));assert.throws(()=>m.assertNewWebpSize(300001),/300 KB/)
 const w=384,h=384,largeHdr=Buffer.alloc(13);largeHdr.writeUInt32BE(w);largeHdr.writeUInt32BE(h,4);largeHdr[8]=8;largeHdr[9]=6
 const raw=Buffer.alloc(h*(w*4+1));let seed=0x28105
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){const p=y*(w*4+1)+1+x*4;for(let k=0;k<3;k++){seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;raw[p+k]=seed>>>24}raw[p+3]=255}
 const hardPng=Buffer.concat([sig,chunk('IHDR',largeHdr),chunk('IDAT',deflateSync(raw)),end])
 const hardWebp=await codecs.encode(await codecs.png(await new Blob([hardPng]).arrayBuffer()));assert.ok(hardWebp.byteLength>300000)
 const priorCount=await m.db.assets.count()
 for(const [name,mime,bytes] of [['entropy.png','image/png',hardPng],['entropy.webp','image/webp',hardWebp]]){
  const f=new File([bytes],name,{type:mime});await assert.rejects(m.prepareStagedAttachment(f,true),/300 KB/);await assert.rejects(m.storeFile(f,true),/300 KB/);assert.equal(await m.db.assets.count(),priorCount);await m.flushWrites()
 }
 // Explicit HD in collection staging must remain full-resolution and
 // lossless even when compressed uploads are refused by the hard cap.
 const beforeHD=await m.db.assets.count(),hd=await m.prepareStagedAttachment(new File([hardPng],'selected-hd.png',{type:'image/png'}),true,'hd')
 assert.equal(hd.blob.type,'image/webp');assert.ok(hd.blob.size>300000);assert.equal(await m.db.assets.count(),beforeHD)
 const hdDecoded=await codecs.webp(await hd.blob.arrayBuffer()),sourceDecoded=await codecs.png(await new Blob([hardPng]).arrayBuffer())
 assert.deepEqual([hdDecoded.width,hdDecoded.height],[sourceDecoded.width,sourceDecoded.height]);assert.deepEqual(hdDecoded.data,sourceDecoded.data)
 console.log('PASS explicit HD path remains full-resolution exact WebP with no default cap or durable pre-save mutation')
 // Old >cap asset is not subject to new-upload policy, even in archive round trip.
 await m.saveAsset({id:'old-big-webp',name:'old-large.webp',blob:new Blob([hardWebp],{type:'image/webp'})})
 const row=m.fresh('note','','Legacy over-cap image');await m.put({...row,html:'<figure data-asset="old-big-webp" data-media="image"></figure>'})
 set('FileReader',class{async readAsDataURL(blob){try{this.result='data:'+blob.type+';base64,'+Buffer.from(await blob.arrayBuffer()).toString('base64');this.onload?.()}catch(e){this.onerror?.(e)}}})
 const archive=await m.makeBackup();assert.equal(archive.assets.find(a=>a.id==='old-big-webp').data,Buffer.from(hardWebp).toString('base64'))
 console.log('PASS cap boundary 300000/300001, actual high-entropy PNG/WebP over-cap rejected before stage/save, old >cap archived byte-exact '+hardWebp.byteLength)
 // Worker unavailable means refuse instead of keeping an unconverted original.
 delete globalThis.Worker
 const count=await m.db.assets.count();await assert.rejects(m.prepareStagedAttachment(file,true));await assert.rejects(m.storeFile(file,true));assert.equal(await m.db.assets.count(),count)
 assert.deepEqual(Buffer.from(await (await m.db.assets.get('historical-png')).blob.arrayBuffer()),plain)
 const restore=await m.readBackup(new File([JSON.stringify(archive)],'legacy-over-cap.json',{type:'application/json'}));await restore.restore();assert.deepEqual(Buffer.from(await (await m.db.assets.get('old-big-webp')).blob.arrayBuffer()),Buffer.from(hardWebp));console.log('PASS historical over-cap image exact after actual JSON restore')
 console.log('PASS actual worker/client/shared ingestion: only WebP stored, staging no write, exact decoded pixels, verified WebP identity, invalid/metadata/animation/nonimage/worker missing reject without write, historical PNG unchanged')
}finally{for(const worker of workers)await worker.terminate();m?.db.close();dom.window.close();await rm(temp,{recursive:true,force:true});process.exitCode??=0}
