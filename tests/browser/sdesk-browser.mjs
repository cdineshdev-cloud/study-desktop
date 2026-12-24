import {closeSettingsWindow,openDesktopActions,openSettingsTile} from '../desktop-actions-helper.mjs'
import {legacyCommitted,saveLegacyDraft} from './manual-legacy-save.mjs'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {deflateSync} from 'node:zlib'

const sha=b=>createHash('sha256').update(b).digest('hex')
const ms=start=>Math.round((performance.now()-start)*100)/100
function pngFixture(historical=false){
 const chunk=(type,data)=>{const body=Buffer.concat([Buffer.from(type),data]);let crc=0xffffffff;for(const b of body){crc^=b;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0)}const len=Buffer.alloc(4),tail=Buffer.alloc(4);len.writeUInt32BE(data.length);tail.writeUInt32BE((crc^0xffffffff)>>>0);return Buffer.concat([len,body,tail])}
 const hdr=Buffer.alloc(13);hdr.writeUInt32BE(1,0);hdr.writeUInt32BE(1,4);hdr[8]=8;hdr[9]=6
 return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',hdr),...(historical?[chunk('tEXt',Buffer.from('Description\0Preserve historical metadata'))]:[]),chunk('IDAT',deflateSync(Buffer.from([0,20,110,180,255]))),chunk('IEND',Buffer.alloc(0))])
}
// Metadata-free opaque pattern: independent PNG bytes with correct CRCs.
function smartPngFixture(){
 const chunk=(type,data)=>{const body=Buffer.concat([Buffer.from(type),data]);let crc=0xffffffff;for(const b of body){crc^=b;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0)}const len=Buffer.alloc(4),tail=Buffer.alloc(4);len.writeUInt32BE(data.length);tail.writeUInt32BE((crc^0xffffffff)>>>0);return Buffer.concat([len,body,tail])}
 const w=512,h=384,hdr=Buffer.alloc(13);hdr.writeUInt32BE(w);hdr.writeUInt32BE(h,4);hdr[8]=8;hdr[9]=6
 const rows=Buffer.alloc(h*(w*4+1));for(let y=0;y<h;y++)for(let x=0;x<w;x++){const p=y*(w*4+1)+1+x*4;rows[p]=(x%3)*100;rows[p+1]=(y%5)*40;rows[p+2]=80;rows[p+3]=255}
 return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',hdr),chunk('IDAT',deflateSync(rows)),chunk('IEND',Buffer.alloc(0))])
}
async function verifyPixelEquality(page,filename,png){
 return page.evaluate(async({filename,base64})=>{
  const pointer=JSON.parse(localStorage.getItem('study.desktop.active-library.v1')||'null'),name=pointer?.active.name||'study-desktop'
  const db=await new Promise((resolve,reject)=>{const r=indexedDB.open(name);r.onerror=()=>reject(r.error);r.onsuccess=()=>resolve(r.result);r.onupgradeneeded=()=>{r.transaction.abort();reject(Error('Unexpected DB creation'))}})
  try {
   const assets=await new Promise((resolve,reject)=>{const r=db.transaction('assets','readonly').objectStore('assets').getAll();r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)})
   const asset=assets.find(a=>a.name===filename);if(!asset)throw Error('Missing image')
   const source=new Blob([Uint8Array.from(atob(base64),c=>c.charCodeAt(0))],{type:'image/png'})
   const pixels=async blob=>{const bitmap=await createImageBitmap(blob,{premultiplyAlpha:'none',colorSpaceConversion:'none'});try{const canvas=new OffscreenCanvas(bitmap.width,bitmap.height),ctx=canvas.getContext('2d');ctx.drawImage(bitmap,0,0);return {width:bitmap.width,height:bitmap.height,data:ctx.getImageData(0,0,bitmap.width,bitmap.height).data}}finally{bitmap.close()}}
   const a=await pixels(source),b=await pixels(asset.blob)
   const data=new Uint8Array(await asset.blob.arrayBuffer())
   return {mime:asset.blob.type,bytes:asset.blob.size,width:b.width,height:b.height,pixelExact:a.width===b.width&&a.height===b.height&&a.data.every((v,i)=>v===b.data[i]),vp8l:String.fromCharCode(...data.subarray(12,16))==='VP8L'}
  }finally{db.close()}
 },{filename,base64:png.toString('base64')})
}
function photoFixture(){
 const chunk=(type,data)=>{const body=Buffer.concat([Buffer.from(type),data]);let crc=0xffffffff;for(const b of body){crc^=b;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0)}const len=Buffer.alloc(4),tail=Buffer.alloc(4);len.writeUInt32BE(data.length);tail.writeUInt32BE((crc^0xffffffff)>>>0);return Buffer.concat([len,body,tail])}
 const w=2048,h=512,hdr=Buffer.alloc(13);hdr.writeUInt32BE(w);hdr.writeUInt32BE(h,4);hdr[8]=8;hdr[9]=6
 const rows=Buffer.alloc(h*(w*4+1));let seed=123456
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){seed=(Math.imul(seed,1664525)+1013904223)>>>0;const p=y*(w*4+1)+1+x*4,j=(seed>>>24)%17-8;rows[p]=Math.max(0,Math.min(255,30+x/w*180+j));rows[p+1]=Math.max(0,Math.min(255,30+y/h*180+j));rows[p+2]=Math.max(0,Math.min(255,120+Math.sin((x+y)/60)*80+j));rows[p+3]=255}
 return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',hdr),chunk('IDAT',deflateSync(rows)),chunk('IEND',Buffer.alloc(0))])
}
async function photoQualityProof(page,filename,source){
 return page.evaluate(async({filename,base64})=>{
  const pointer=JSON.parse(localStorage.getItem('study.desktop.active-library.v1')||'null'),dbName=pointer?.active.name||'study-desktop'
  const db=await new Promise((resolve,reject)=>{const r=indexedDB.open(dbName);r.onerror=()=>reject(r.error);r.onsuccess=()=>resolve(r.result);r.onupgradeneeded=()=>{r.transaction.abort();reject(Error('Unexpected DB creation'))}})
  try {
   const all=await new Promise((resolve,reject)=>{const r=db.transaction('assets','readonly').objectStore('assets').getAll();r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)})
   const matches=all.filter(a=>a.name===filename);if(matches.length!==1)throw Error('Expected one compact photo asset')
   const asset=matches[0],src=new Blob([Uint8Array.from(atob(base64),c=>c.charCodeAt(0))],{type:'image/png'})
   const input=await createImageBitmap(src,{premultiplyAlpha:'none',colorSpaceConversion:'none'}),stored=await createImageBitmap(asset.blob,{premultiplyAlpha:'none',colorSpaceConversion:'none'})
   try{
    const canvas=new OffscreenCanvas(stored.width,stored.height),ctx=canvas.getContext('2d',{willReadFrequently:true,colorSpace:'srgb'})
    ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';ctx.drawImage(input,0,0,stored.width,stored.height);const a=ctx.getImageData(0,0,stored.width,stored.height).data
    ctx.clearRect(0,0,stored.width,stored.height);ctx.drawImage(stored,0,0);const b=ctx.getImageData(0,0,stored.width,stored.height).data
    let sum=0,square=0,count=0,opaque=true;for(let i=0;i<a.length;i+=4){if(b[i+3]!==255)opaque=false;for(let k=0;k<3;k++){const e=Math.abs(a[i+k]-b[i+k]);sum+=e;square+=e*e;count++}}
    const bytes=new Uint8Array(await asset.blob.arrayBuffer())
    return {id:asset.id,mime:asset.blob.type,bytes:bytes.length,width:stored.width,height:stored.height,sourceWidth:input.width,sourceHeight:input.height,opaque,mae:sum/count,psnr:square===0?99:10*Math.log10(255*255/(square/count)),vp8:String.fromCharCode(...bytes.subarray(12,16))==='VP8 '}
   }finally{input.close();stored.close()}
  }finally{db.close()}
 },{filename,base64:source.toString('base64')})
}
const pointer=page=>page.evaluate(()=>JSON.parse(localStorage.getItem('study.desktop.active-library.v1')||'null'))
// Read-only browser IDB inspection for exact binary and record integrity. No test writes bypass the UI.
async function snapshot(page){
 return page.evaluate(async()=>{
  const pointer=JSON.parse(localStorage.getItem('study.desktop.active-library.v1')||'null')
  const dbName=pointer?.active.name||'study-desktop'
  const names=await indexedDB.databases();if(!names.some(x=>x.name===dbName))throw Error('Active database absent')
  const db=await new Promise((resolve,reject)=>{const r=indexedDB.open(dbName);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);r.onupgradeneeded=()=>{r.transaction.abort();reject(Error('Unexpected schema creation'))}})
  try{
   const [entries,assets]=await Promise.all(['entries','assets'].map(name=>new Promise((resolve,reject)=>{const t=db.transaction(name,'readonly'),r=t.objectStore(name).getAll();r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)})))
   const exactAssets=await Promise.all(assets.map(async a=>{const bytes=new Uint8Array(await a.blob.arrayBuffer()),digest=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));return {id:a.id,name:a.name,mime:a.blob.type,size:bytes.length,hash:Array.from(digest,x=>x.toString(16).padStart(2,'0')).join(''),base64:btoa(Array.from({length:Math.ceil(bytes.length/32768)},(_,i)=>String.fromCharCode(...bytes.subarray(i*32768,(i+1)*32768))).join(''))}}))
   return {dbName,entries:entries.sort((a,b)=>a.id.localeCompare(b.id)),assets:exactAssets.sort((a,b)=>a.id.localeCompare(b.id))}
  } finally {db.close()}
 })
}
async function reloadClick(page,action){
 const nav=page.waitForEvent('framenavigated',{predicate:frame=>frame===page.mainFrame(),timeout:45000})
 await action();await nav;await page.locator('#desktop .finder-desktop[role="region"]').waitFor({state:'visible',timeout:30000})
}
export async function runSdeskGate({page,phone,label,folder,note,deck,question,answer,noteText,create,activeNamed,active,btn,click,wait,closeWindow,writeNote}){
 const name='QA binary '+label,asset='original-'+label+'.png',sentinel='QA after backup '+label,png=pngFixture()
 const current=active(page)
 if(await current.count()){
  const dock=page.locator('#dock')
  if(!await dock.isVisible()){
   if(phone)await click(page.locator('#dock-shell'),'Show open windows');else await click(page.locator('#dock-shell'),'Show open windows')
  }
  const windows=await page.locator('[data-win]').count()
  await click(page.locator('#dock-shell'),'Show desktop');await current.waitFor({state:'hidden'})
  assert.equal(await page.locator('[data-win]').count(),windows,'Show desktop must preserve open windows')
  assert.equal(await page.locator('.window:not([hidden])').count(),0)
  console.log('PASS Show desktop minimizes without closing open windows '+label)
 }
 // Explicitly seed an old-format historical PNG and referencing legacy row
 // before the existing create helper reloads. New UI uploads must be WebP,
 // but archive compatibility must still preserve the old original bytes.
 const historicalPng=pngFixture(true),historicalAsset='historical-'+label+'.png'
 await page.evaluate(async({base64,filename})=>{
  const pointer=JSON.parse(localStorage.getItem('study.desktop.active-library.v1')||'null'),db=await new Promise((resolve,reject)=>{const r=indexedDB.open(pointer?.active.name||'study-desktop');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);r.onupgradeneeded=()=>{r.transaction.abort();reject(Error('Unexpected DB creation'))}})
  try{const id=crypto.randomUUID(),rowId=crypto.randomUUID(),now=Date.now(),blob=new Blob([Uint8Array.from(atob(base64),c=>c.charCodeAt(0))],{type:'image/png'});await new Promise((resolve,reject)=>{const tx=db.transaction(['entries','assets'],'readwrite');tx.objectStore('assets').add({id,name:filename,blob});tx.objectStore('entries').add({id:rowId,type:'note',parentId:'',name:'Historical PNG '+filename,order:now,updated:now,html:'<figure data-asset="'+id+'" data-media="image"></figure>'});tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error)})}finally{db.close()}
 },{base64:historicalPng.toString('base64'),filename:historicalAsset})
 await create(page,'Note',name,true)
 const binary=await activeNamed(page,name)
 await writeNote(page,binary,'தமிழ் image attachment '+label)
 const beforeFirst=await legacyCommitted(binary),choose=page.waitForEvent('filechooser')
 await click(binary,'Insert image')
 await (await choose).setFiles({name:asset,mimeType:'image/png',buffer:png});await page.getByRole('dialog',{name:'Insert image',exact:true}).getByRole('button',{name:'Save',exact:true}).click()
 const image=await wait(binary.locator('img[alt='+JSON.stringify(asset)+']'))
 await image.evaluate(img=>img.decode());assert.equal(await image.evaluate(img=>img.naturalWidth),1)
 await saveLegacyDraft(binary,beforeFirst)
 const firstProof=await verifyPixelEquality(page,asset,png);assert.equal(firstProof.mime,'image/webp');assert.ok(firstProof.pixelExact&&firstProof.vp8l&&firstProof.bytes<=300000)
 // Real browser is already offline, with all lazy chunks + WASM in verified cache.
 const cached=await page.evaluate(async()=>{const names=await caches.keys();const paths=(await Promise.all(names.map(async n=>(await (await caches.open(n)).keys()).map(r=>new URL(r.url).pathname)))).flat();return paths})
 for(const file of ['image-optimizer-worker.js','image-webp_enc.wasm','image-webp_enc_simd.wasm','image-webp_dec.wasm','image-squoosh_png_bg.wasm'])assert.ok(cached.some(p=>p.endsWith('/'+file)),'Offline codec missing '+file)
 const smart=smartPngFixture(),smartName='smart-'+label+'.png',workerUrls=[]
 const onWorker=w=>workerUrls.push(w.url());page.on('worker',onWorker)
 const smartStart=performance.now()
 // Select the first atom exactly as a real user can by clicking/tapping its
 // caption (not its preview button). This used to make the next upload replace it.
 const originalFigure=image.locator('xpath=ancestor::figure')
 const caption=originalFigure.locator('figcaption')
 if(phone)await caption.tap();else await caption.click()
 console.log('MEDIA_SELECTION before second upload '+label+' '+await originalFigure.evaluate(el=>el.classList.contains('ProseMirror-selectednode')))
 const beforeSmart=await legacyCommitted(binary),upload=page.waitForEvent('filechooser');await click(binary,'Insert image');await (await upload).setFiles({name:smartName,mimeType:'image/png',buffer:smart});await page.getByRole('dialog',{name:'Insert image',exact:true}).getByRole('button',{name:'Save',exact:true}).click()
 const optimized=await wait(binary.locator('img[alt='+JSON.stringify(smartName)+']'))
 await optimized.evaluate(img=>img.decode());await saveLegacyDraft(binary,beforeSmart)
 const proof=await verifyPixelEquality(page,smartName,smart)
 assert.equal(proof.mime,'image/webp',JSON.stringify(proof));assert.ok(proof.bytes<smart.length);assert.ok(proof.vp8l);assert.ok(proof.pixelExact);assert.deepEqual([proof.width,proof.height],[512,384])
 assert.ok(workerUrls.some(u=>u.endsWith('/image-optimizer-worker.js'))||page.workers().some(w=>w.url().endsWith('/image-optimizer-worker.js')),'Actual optimizer worker absent')
 assert.equal(await binary.locator('a[download='+JSON.stringify(smartName.replace('.png','.webp'))+']').count(),1)
 assert.equal(await image.count(),1,'Uploading a second image must not replace the selected original image')
 assert.match(await binary.locator('.editor.tiptap').innerText(),/தமிழ் image attachment/)
 page.off('worker',onWorker)
 console.log('PASS offline real WebP ingestion and exact browser-decoded pixels '+label+' '+JSON.stringify({...proof,sourceBytes:smart.length,ms:ms(smartStart)}))
 // Real same-name, same-MIME, same-byte upload after the distinct WebP.
 // Wait on the committed note, not only the potentially stale Saved label.
 const beforeDuplicate=await legacyCommitted(binary),duplicate=page.waitForEvent('filechooser');await click(binary,'Insert image');await (await duplicate).setFiles({name:asset,mimeType:'image/png',buffer:png});await page.getByRole('dialog',{name:'Insert image',exact:true}).getByRole('button',{name:'Save',exact:true}).click()
 await binary.locator('img[alt='+JSON.stringify(asset)+']').nth(1).waitFor({state:'attached',timeout:60000});await saveLegacyDraft(binary,beforeDuplicate)
 await page.waitForFunction(async({name,asset,smartName})=>{
  const pointer=JSON.parse(localStorage.getItem('study.desktop.active-library.v1')||'null'),dbName=pointer?.active.name||'study-desktop'
  const db=await new Promise((resolve,reject)=>{const r=indexedDB.open(dbName);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);r.onupgradeneeded=()=>{r.transaction.abort();reject(Error('Unexpected schema creation'))}})
  try{
   const tx=db.transaction(['entries','assets'],'readonly')
   const read=store=>new Promise((resolve,reject)=>{const r=tx.objectStore(store).getAll();r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)})
   const [entries,assets]=await Promise.all([read('entries'),read('assets')])
   const originals=assets.filter(a=>a.name===asset),smart=assets.filter(a=>a.name===smartName),row=entries.find(e=>e.name===name)
   if(originals.length!==1||smart.length!==1||!row?.html)return false
   const html=new DOMParser().parseFromString(row.html,'text/html'),refs=[...html.querySelectorAll('figure[data-asset]')].map(f=>f.dataset.asset)
   return refs.filter(id=>id===originals[0].id).length===2&&refs.filter(id=>id===smart[0].id).length===1&&html.body.textContent.includes('தமிழ் image attachment')
  }finally{db.close()}
 },{name,asset,smartName},{polling:100,timeout:30000})
 const originalsInline=binary.locator('img[alt='+JSON.stringify(asset)+']')
 await originalsInline.nth(1).waitFor({state:'attached',timeout:30000})
 assert.equal(await originalsInline.count(),2)
 for(let i=0;i<2;i++){const preview=originalsInline.nth(i);await preview.scrollIntoViewIfNeeded();await preview.evaluate(img=>img.decode());assert.equal(await preview.evaluate(img=>img.naturalWidth),1)}
 assert.equal(await binary.locator('a[download='+JSON.stringify(asset.replace('.png','.webp'))+']').count(),2)
 assert.equal(await optimized.count(),1);assert.match(await binary.locator('.editor.tiptap').innerText(),/தமிழ் image attachment/)
 console.log('PASS offline same-name exact duplicate shares one committed asset and preserves two inline references, original text and distinct WebP '+label)
 const photo=photoFixture(),photoName='photo-'+label+'.png'
 const beforePhoto=await legacyCommitted(binary),photoPicker=page.waitForEvent('filechooser');await click(binary,'Insert image');await(await photoPicker).setFiles({name:photoName,mimeType:'image/png',buffer:photo});await page.getByRole('dialog',{name:'Insert image',exact:true}).getByRole('button',{name:'Save',exact:true}).click()
 const photoPreview=binary.locator('img[alt='+JSON.stringify(photoName)+']')
 await photoPreview.waitFor({state:'attached',timeout:30000})
 await photoPreview.scrollIntoViewIfNeeded();await photoPreview.evaluate(img=>img.decode());await saveLegacyDraft(binary,beforePhoto)
 const photoStored=await photoQualityProof(page,photoName,photo)
 assert.equal(photoStored.mime,'image/webp',JSON.stringify(photoStored));assert.ok(photoStored.bytes<photo.length*.9&&photoStored.bytes<=300000);assert.ok(photoStored.vp8&&photoStored.opaque)
 assert.deepEqual([photoStored.sourceWidth,photoStored.sourceHeight],[2048,512]);assert.deepEqual([photoStored.width,photoStored.height],[1920,480])
 assert.ok(photoStored.psnr>=32&&photoStored.mae<=6,JSON.stringify(photoStored))
 assert.equal(await binary.locator('a[download='+JSON.stringify(photoName.replace('.png','.webp'))+']').count(),1)
 assert.match(await binary.locator('.editor.tiptap').innerText(),/தமிழ் image attachment/)
 console.log('PASS offline actual worker compact photo and independent pixel quality check '+label+' '+JSON.stringify({...photoStored,sourceBytes:photo.length}))
 await closeWindow(binary)
 const before=await snapshot(page),original=before.assets.find(a=>a.name===asset)
 const finalPhoto=before.assets.find(a=>a.name===photoName);assert.ok(finalPhoto&&finalPhoto.id===photoStored.id&&finalPhoto.size===photoStored.bytes&&finalPhoto.mime==='image/webp');assert.ok(before.entries.some(e=>e.name===name&&e.html.includes(finalPhoto.id)))
 assert.ok(original);assert.equal(original.mime,'image/webp');assert.equal(original.size,firstProof.bytes);assert.ok(original.size<=300000);const historical=before.assets.find(a=>a.name===historicalAsset);assert.ok(historical);assert.equal(historical.mime,'image/png');assert.equal(historical.hash,sha(historicalPng));assert.equal(historical.base64,historicalPng.toString('base64'))
 assert.equal(before.assets.filter(a=>a.name===asset).length,1)
 const savedBinary=before.entries.find(e=>e.name===name);assert.ok(savedBinary)
 const savedRefs=await page.evaluate(html=>[...new DOMParser().parseFromString(html,'text/html').querySelectorAll('figure[data-asset]')].map(f=>f.dataset.asset),savedBinary.html)
 assert.equal(savedRefs.filter(id=>id===original.id).length,2,'Both independent references must survive close before backup')

 assert.ok(before.entries.some(e=>e.name===note&&e.html.includes(noteText)));assert.ok(before.entries.some(e=>e.type==='card'&&e.name===question&&e.answer===answer))
 assert.ok(before.entries.some(e=>e.name===name&&e.html.includes(original.id)));const smartStored=before.assets.find(a=>a.name===smartName);assert.ok(smartStored&&smartStored.mime==='image/webp'&&smartStored.size===proof.bytes);assert.ok(before.entries.some(e=>e.name===name&&e.html.includes(smartStored.id)))
 const openBackup=async()=>{
  await openDesktopActions(page);await openSettingsTile(page,'Backup & Restore')
  const dlg=page.locator('dialog[open]').last()
  await wait(dlg.getByRole('heading',{name:'Portable Study Desktop backup (.dc)',exact:true}));return dlg
 }
 const closeBackup=async dlg=>{await click(dlg,'Close dialog');await dlg.waitFor({state:'hidden'});await closeSettingsWindow(page)}
 // Disable ONLY native save picker in this isolated page. Never disable workers or integrity checks.
 await page.evaluate(()=>Object.defineProperty(window,'showSaveFilePicker',{value:undefined,configurable:true}))
 const workerURLs=[],observe=w=>workerURLs.push(w.url())
 page.on('worker',observe)
 await page.evaluate(()=>{
  window.__studyQAFallback=[]
  const inspect=()=>{for(const el of document.querySelectorAll('[role=status]')){
   const text=el.textContent||''
   if(/Compatibility (compression|decompression)|Writing backup \(compatibility mode\)|Verifying and staging \(compatibility mode\)/.test(text))window.__studyQAFallback.push(text)
  }}
  new MutationObserver(inspect).observe(document.body,{subtree:true,childList:true,characterData:true})
 })
 let dlg=await openBackup()
 await dlg.getByRole('heading',{name:'Portable Study Desktop backup (.dc)',exact:true}).waitFor()
 assert.equal(await page.evaluate(()=>typeof window.showSaveFilePicker),'undefined')
 assert.equal(await page.evaluate(()=>typeof navigator.storage.getDirectory),'function')
 const download=page.waitForEvent('download',{timeout:45000}),exportStart=workerURLs.length,exportTimer=performance.now()
 await click(dlg,'Export Study Desktop backup')
 const file=await download;assert.match(file.suggestedFilename(),/\.dc$/);assert.equal(await file.failure(),null)
 const data=await readFile(await file.path());assert.equal(data.subarray(0,8).toString(),'SDESK01\n')
 await dlg.getByText(/Temporary backup prepared\. Download offered/).waitFor({state:'visible',timeout:45000})
 const exportMs=ms(exportTimer)
 const opfs=await page.evaluate(async()=>{
  const root=await navigator.storage.getDirectory(),dir=await root.getDirectoryHandle('study-desktop-portable-downloads-v1')
  const pairs=[]
  for await(const [name,h] of dir.entries())if(name.endsWith('.ready.json')){
   const marker=JSON.parse(await (await h.getFile()).text());if(!/^backup-[0-9a-f-]{36}$/.test(marker.id)||name!==marker.id+'.ready.json')throw Error('Unexpected OPFS marker identity')
   const archive=await (await dir.getFileHandle(marker.id+'.sdesk')).getFile()
   const bytes=new Uint8Array(await archive.arrayBuffer()),digest=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))
   pairs.push({marker,bytes:bytes.length,hash:Array.from(digest,x=>x.toString(16).padStart(2,'0')).join('')})
  }
  return pairs
 })
 assert.equal(opfs.length,1);assert.equal(opfs[0].marker.status,'complete');assert.equal(opfs[0].marker.bytes,data.length);assert.equal(opfs[0].bytes,data.length);assert.equal(opfs[0].hash,sha(data))
 console.log('PASS OPFS temporary file and downloaded archive SHA-256 match '+label)
 assert.ok(workerURLs.slice(exportStart).some(u=>new URL(u).pathname.endsWith('/backup-worker.js')),'Export did not start real backup worker')
 await closeBackup(dlg)
 // This marker was not in exported snapshot, so successful selection must visibly differ;
 // failed verification cannot change it or the selected pointer.
 // Create a real collection marker without reloading: the worker/fallback observer
 // intentionally spans both export and import in this exact document.
 await create(page,'Notes File (.notes)',sentinel,true);await closeWindow(await activeNamed(page,sentinel+'.notes'))
 const live=await snapshot(page),oldPointer=await pointer(page);assert.ok(live.entries.some(e=>e.name===sentinel))
 dlg=await openBackup()
 async function importBytes(bytes){
  const picker=page.waitForEvent('filechooser');await click(dlg,'Import Study Desktop backup');await (await picker).setFiles({name:'qa-backup.dc',mimeType:'application/octet-stream',buffer:bytes})
 }
 const bad=Buffer.from(data);bad[bad.length-1]^=0x01
 await importBytes(bad)
 const error=dlg.locator('.backup-receipt').first().getByRole('alert').filter({hasText:/\S/})
 await error.waitFor({state:'visible',timeout:45000})
 assert.equal(await btn(dlg,'Replace with verified backup').count(),0)
 assert.deepEqual(await pointer(page),oldPointer);assert.deepEqual(await snapshot(page),live)
 console.log('PASS corrupt .sdesk rejected without replacing current library '+label)
 const importStart=workerURLs.length,importTimer=performance.now()
 await importBytes(data)
 await dlg.getByText('Backup verified.',{exact:true}).waitFor({state:'visible',timeout:45000})
 const importVerifiedMs=ms(importTimer)
 assert.ok(workerURLs.slice(importStart).some(u=>new URL(u).pathname.endsWith('/backup-worker.js')),'Import did not start real backup worker')
 const replace=btn(dlg,'Replace with verified backup'),confirmation=dlg.getByRole('textbox',{name:'Confirm verified backup replacement',exact:true})
 assert.equal(await replace.isEnabled(),false);await confirmation.fill('replace');assert.equal(await replace.isEnabled(),false)
 assert.deepEqual(await pointer(page),oldPointer);assert.deepEqual(await snapshot(page),live)
 assert.deepEqual(await page.evaluate(()=>window.__studyQAFallback),[],'Backup used compatibility compression instead of worker')
 await confirmation.fill('REPLACE');assert.equal(await replace.isEnabled(),true)
 const activateTimer=performance.now()
 await reloadClick(page,()=>replace.click())
 const activateAndReloadMs=ms(activateTimer)
 const restored=await snapshot(page),selected=await pointer(page)
 assert.notEqual(restored.dbName,live.dbName);assert.equal(selected.active.name,restored.dbName)
 assert.deepEqual(restored.entries,before.entries);assert.deepEqual(restored.assets,before.assets)
 assert.ok(!(restored.entries.some(e=>e.name===sentinel)))
 console.log('PASS worker .sdesk exact Tamil records, new WebP bytes and seeded historical PNG SHA-256 '+historical.hash+' '+label)
 console.log('BACKUP_SAMPLE '+JSON.stringify({label,transport:'OPFS-backed download, picker intentionally absent',offline:true,entries:before.entries.length,assets:before.assets.length,mediaBytes:original.size,archiveBytes:data.length,exportMs,importVerifiedMs,activateAndReloadMs,importStagePlusActivateMs:Math.round((importVerifiedMs+activateAndReloadMs)*100)/100,disclaimer:'Tiny fixture single sample; import sum excludes manual confirmation delay; not 1GB/1000 image or physical phone benchmark'}))
 // Select the untouched previous library through real retention UI, then select
 // the verified exported library again for the remaining offline browser tests.
 async function chooseRetained(target){
  const modal=await openBackup(),select=modal.getByRole('combobox',{name:'Choose retained library',exact:true})
  await select.waitFor({state:'visible',timeout:30000});await select.selectOption(target)
  await click(modal,'Open retained library')
  const confirm=page.locator('dialog[open]').last();await confirm.getByRole('heading',{name:'Open retained library?',exact:true}).waitFor()
  await reloadClick(page,()=>click(confirm,'Open library'))
 }
 await chooseRetained(live.dbName)
 assert.deepEqual(await snapshot(page),live)
 await chooseRetained(restored.dbName)
 assert.deepEqual(await snapshot(page),restored)
 // OPFS temporary copy must survive verified library pointer switches and reload;
 // offer download again without generating different archive contents.
 dlg=await openBackup()
 await dlg.getByRole('heading',{name:'Temporary backup downloads',exact:true}).waitFor({state:'visible',timeout:30000})
 const again=page.waitForEvent('download',{timeout:45000})
 await click(dlg,'Download temporary backup again')
 const repeated=await again;assert.equal(await repeated.failure(),null)
 assert.deepEqual(await readFile(await repeated.path()),data)
 await closeBackup(dlg)
 console.log('PASS OPFS temporary archive re-download after reload is byte-identical '+label)
 page.off('worker',observe)
 console.log('PASS explicit REPLACE, reload, retained previous library reopen and verified restore reselect '+label)
}
