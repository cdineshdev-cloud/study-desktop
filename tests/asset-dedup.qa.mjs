import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {mkdtemp,rm,readFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {resolve,join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {build} from 'esbuild'
import {deflateSync} from 'node:zlib'
import {Zstd} from '@hpcc-js/wasm-zstd'
const qaDeps=process.argv[2],req=createRequire(join(resolve(qaDeps),'..','package.json')),fake=req('fake-indexeddb')
const {JSDOM,VirtualConsole}=req('jsdom'),dom=new JSDOM('<!doctype html><html><body><div id="warning" hidden></div><div id="toast" hidden></div></body></html>',{url:'https://qa-dedup.invalid/',virtualConsole:new VirtualConsole()})
const set=(k,v)=>Object.defineProperty(globalThis,k,{value:v,writable:true,configurable:true})
for(const k of ['window','document','localStorage','location','CustomEvent','Event'])set(k,k==='window'?dom.window:dom.window[k])
for(const k of ['indexedDB','IDBKeyRange','IDBCursor','IDBDatabase','IDBIndex','IDBObjectStore','IDBRequest','IDBTransaction','IDBOpenDBRequest'])set(k,fake[k])
const locks=new Set()
set('navigator',{userAgent:dom.window.navigator.userAgent,locks:{request(name,_opts,cb){if(locks.has(name))return Promise.resolve(cb(null));locks.add(name);return Promise.resolve(cb({name})).finally(()=>locks.delete(name))}}})
set('FileReader',class{async readAsDataURL(blob){try{this.result='data:'+blob.type+';base64,'+Buffer.from(await blob.arrayBuffer()).toString('base64');this.onload?.()}catch(e){this.error=e;this.onerror?.()}}})
const temp=await mkdtemp(join(tmpdir(),'study-dedup-')),bundle=join(temp,'bundle.mjs')
let m,reopened
try{
 await build({stdin:{contents:"export * from './src/storage/store';export * from './src/backup/sdesk';export * from './src/backup/idb-stage';export * from './src/backup/idb-source';export * from './src/storage/asset-dedup';export {storeFile} from './src/shared/common';export {createImageCodecs} from './src/features/media/image-codecs';",resolveDir:process.cwd(),loader:'tsx'},platform:'node',bundle:true,format:'esm',outfile:bundle,jsx:'automatic',logLevel:'error'})
 m=await import(pathToFileURL(bundle).href);await m.init()
 // Actual pinned WASM encoding generates valid WebP bytes from a synthetic
 // source PNG. Test-only worker transport returns that verified conversion;
 // the native worker/client conversion is independently tested elsewhere.
 globalThis.ImageData??=class{constructor(data,width,height){Object.assign(this,{data,width,height})}}
 const paths={'image-webp_enc.wasm':'@jsquash/webp/codec/enc/webp_enc.wasm','image-webp_enc_simd.wasm':'@jsquash/webp/codec/enc/webp_enc_simd.wasm','image-webp_dec.wasm':'@jsquash/webp/codec/dec/webp_dec.wasm','image-squoosh_png_bg.wasm':'@jsquash/png/codec/pkg/squoosh_png_bg.wasm'}
 const codecs=m.createImageCodecs(async key=>WebAssembly.compile(await readFile(resolve('node_modules',paths[key]))))
 const chunk=(type,bytes)=>{const body=Buffer.concat([Buffer.from(type),Buffer.from(bytes)]),size=Buffer.alloc(4),crc=Buffer.alloc(4);size.writeUInt32BE(bytes.length);let c=0xffffffff;for(const n of body){c^=n;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0)}crc.writeUInt32BE((c^0xffffffff)>>>0);return Buffer.concat([size,body,crc])}
 const hdr=Buffer.alloc(13);hdr.writeUInt32BE(1);hdr.writeUInt32BE(1,4);hdr[8]=8;hdr[9]=6
 const png=Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',hdr),chunk('IDAT',deflateSync(Buffer.from([0,12,34,56,255]))),chunk('IEND',[])])
 const sourcePixels=await codecs.png(await new Blob([png]).arrayBuffer()),webp=Buffer.from(await codecs.encode(sourcePixels))
 assert.deepEqual([...((await codecs.webp(await new Blob([webp]).arrayBuffer())).data)],[12,34,56,255])
 set('Worker',class{postMessage({id}){queueMicrotask(()=>this.onmessage?.({data:{id,result:{kind:'optimized',bytes:new Uint8Array(webp).buffer,width:1,height:1,needsRenderCheck:false,mode:'lossless'}}}))}terminate(){}})
 const blob=new Blob([webp],{type:'image/webp'}),name='அறிவு.png'
 const upload=()=>m.storeFile(new File([png],name,{type:'image/png'}),true)
 const [a,b]=await Promise.all([upload(),upload()]);const c=await upload()
 assert.equal(a,b);assert.equal(a,c);assert.match(a,/^asset-sha256-[a-f0-9]{64}$/);assert.equal(await m.db.assets.count(),1)
 const one=m.fresh('note','','one'),two=m.fresh('note','','two')
 await m.put({...one,html:'<p>தமிழ் one</p><figure data-asset="'+a+'" data-media="image" data-caption="First caption"></figure>'},{...two,html:'<p>தமிழ் two</p><figure data-asset="'+b+'" data-media="image" data-caption="Second caption"></figure>'})
 assert.equal((await m.db.assets.get(a)).name,name);assert.deepEqual(Buffer.from(await (await m.db.assets.get(a)).blob.arrayBuffer()),webp)
 console.log('PASS concurrent actual storeFile uploads share one exact stored asset; distinct captions and refs')
 const otherName=await m.storeFile(new File([png],'other.png',{type:'image/png'}),true)
 const otherMime=await m.saveUploadedAsset(name,new Blob([png],{type:'image/jpeg'}),true)
 assert.notEqual(otherName,a);assert.notEqual(otherMime,a);assert.notEqual(otherMime,otherName)
 assert.equal((await m.db.assets.get(otherName)).name,'other.png');assert.equal((await m.db.assets.get(otherMime)).blob.type,'image/jpeg')
 const altered=Buffer.from(webp);altered[altered.length-1]^=1
 const different=await m.saveUploadedAsset(name,new Blob([altered],{type:'image/webp'}),true);assert.notEqual(different,a)
 const poisonName='collision.png',poisonId=await m.rasterIdentity(poisonName,blob)
 await m.saveAsset({id:poisonId,name:poisonName,blob:new Blob([altered],{type:'image/webp'})})
 const fallback=await m.saveUploadedAsset(poisonName,blob,true);assert.notEqual(fallback,poisonId);assert.match(fallback,/^[0-9a-f-]{36}$/)
 assert.deepEqual(Buffer.from(await (await m.db.assets.get(poisonId)).blob.arrayBuffer()),altered)
 assert.deepEqual(Buffer.from(await (await m.db.assets.get(fallback)).blob.arrayBuffer()),webp)
 console.log('PASS different name/MIME/bytes remain separate, malicious same-size candidate ID cannot overwrite or misassociate')
 await m.saveAsset({id:'legacy-plain-image',name,blob:new Blob([png],{type:'image/png'})})
 const repeat=await upload();assert.equal(repeat,a);assert.ok(await m.db.assets.get('legacy-plain-image'))
 const big=new Blob([new Uint8Array(m.DEDUP_MAX_BYTES+1)],{type:'image/png'})
 assert.equal(await m.rasterIdentity(name,big),null)
 const generic=new Blob([png],{type:'application/octet-stream'})
 assert.notEqual(await m.saveUploadedAsset(name,generic,false),await m.saveUploadedAsset(name,generic,false))
 console.log('PASS legacy UUID/opaque assets untouched; oversized and generic uploads not content-addressed')
 await m.flushWrites()
 const oldCount=await m.db.assets.count(),source=await m.sourceFromFrozenIdb(m.db.backendDB(),()=>{}),parts=[],zstd=await Zstd.load()
 const exported=await m.exportSdesk(source,{write(b){parts.push(new Uint8Array(b))},close(){}},{codec:zstd}),archive=new Blob(parts)
 const stage=new m.IdbSdeskStage({htmlRefs:html=>[...html.matchAll(/data-asset="([\w-]+)"/g)].map(x=>x[1]),enforceQuota:false})
 try{
  const result=await m.importSdesk(archive,stage,{codec:zstd});assert.equal(result.transcript,exported.transcript)
  assert.equal(result.counts.assets,oldCount)
  const restored=await stage.getAsset(a);assert.equal(restored.name,name);assert.equal(restored.blob.type,'image/webp');assert.deepEqual(Buffer.from(await restored.blob.arrayBuffer()),webp);const historic=await stage.getAsset('legacy-plain-image');assert.equal(historic.blob.type,'image/png');assert.deepEqual(Buffer.from(await historic.blob.arrayBuffer()),png)
  assert.match((await stage.get('entries',one.id)).html,new RegExp(a));assert.match((await stage.get('entries',two.id)).html,new RegExp(a))
  assert.match((await stage.get('entries',one.id)).html,/First caption/);assert.match((await stage.get('entries',two.id)).html,/Second caption/)
 }finally{await stage.dispose()}
 const legacy=await m.makeBackup();assert.equal(legacy.assets.find(x=>x.id===a).data,webp.toString('base64'));assert.equal(legacy.assets.find(x=>x.id==='legacy-plain-image').data,png.toString('base64'))
 // Simulate reload using new store module and same synthetic storage profile.
 m.db.close();locks.clear();reopened=await import(pathToFileURL(bundle).href+'?reopen');await reopened.init()
 const again=await reopened.storeFile(new File([png],name,{type:'image/png'}),true);assert.equal(again,a);assert.equal(await reopened.db.assets.count(),oldCount)
 assert.match((await reopened.db.entries.get(one.id)).html,new RegExp(a));assert.match((await reopened.db.entries.get(two.id)).html,new RegExp(a))
 console.log('PASS exact v1 .sdesk and legacy JSON round-trip, both ref captions, reload duplicate reuses same ID')
}finally{reopened?.db.close();m?.db.close();dom.window.close();await rm(temp,{recursive:true,force:true})}
