import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {deflateSync} from 'node:zlib'

const sha=b=>createHash('sha256').update(b).digest('hex')
const ms=start=>Math.round((performance.now()-start)*100)/100
function pngFixture(){
 const chunk=(type,data)=>{const body=Buffer.concat([Buffer.from(type),data]);let crc=0xffffffff;for(const b of body){crc^=b;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0)}const len=Buffer.alloc(4),tail=Buffer.alloc(4);len.writeUInt32BE(data.length);tail.writeUInt32BE((crc^0xffffffff)>>>0);return Buffer.concat([len,body,tail])}
 const hdr=Buffer.alloc(13);hdr.writeUInt32BE(1,0);hdr.writeUInt32BE(1,4);hdr[8]=8;hdr[9]=6
 return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',hdr),chunk('IDAT',deflateSync(Buffer.from([0,20,110,180,255]))),chunk('IEND',Buffer.alloc(0))])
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
   const exactAssets=await Promise.all(assets.map(async a=>{const bytes=new Uint8Array(await a.blob.arrayBuffer()),digest=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));return {id:a.id,name:a.name,mime:a.blob.type,size:bytes.length,hash:Array.from(digest,x=>x.toString(16).padStart(2,'0')).join(''),base64:btoa(String.fromCharCode(...bytes))}}))
   return {dbName,entries:entries.sort((a,b)=>a.id.localeCompare(b.id)),assets:exactAssets.sort((a,b)=>a.id.localeCompare(b.id))}
  } finally {db.close()}
 })
}
async function reloadClick(page,action){
 const nav=page.waitForEvent('framenavigated',{predicate:frame=>frame===page.mainFrame(),timeout:45000})
 await action();await nav;await page.getByRole('button',{name:'Create or manage desktop',exact:true}).waitFor({state:'visible',timeout:30000})
}
export async function runSdeskGate({page,phone,label,folder,note,deck,question,answer,noteText,create,activeNamed,active,btn,click,wait,closeWindow,writeNote}){
 const name='QA binary '+label,asset='original-'+label+'.png',sentinel='QA after backup '+label,png=pngFixture()
 const current=active(page)
 if(await current.count()){
  const dock=page.locator('#dock')
  if(!await dock.isVisible()){
   if(phone)await click(current.locator('header'),'Show open windows');else await click(page.locator('#dock-shell'),'Show open windows')
  }
  const windows=await page.locator('[data-win]').count()
  await click(dock,'Show desktop');await current.waitFor({state:'hidden'})
  assert.equal(await page.locator('[data-win]').count(),windows,'Show desktop must preserve open windows')
  assert.equal(await page.locator('.window:not([hidden])').count(),0)
  console.log('PASS Show desktop minimizes without closing open windows '+label)
 }
 await create(page,'Note',name,true)
 const binary=await activeNamed(page,name)
 await writeNote(page,binary,'தமிழ் image attachment '+label)
 const choose=page.waitForEvent('filechooser')
 await click(binary,'Insert image')
 await (await choose).setFiles({name:asset,mimeType:'image/png',buffer:png})
 const image=await wait(binary.locator('img[alt='+JSON.stringify(asset)+']'))
 await image.evaluate(img=>img.decode());assert.equal(await image.evaluate(img=>img.naturalWidth),1)
 await binary.getByText('Saved locally',{exact:false}).waitFor({state:'visible',timeout:30000})
 await closeWindow(binary)
 const before=await snapshot(page),original=before.assets.find(a=>a.name===asset)
 assert.ok(original);assert.equal(original.mime,'image/png');assert.equal(original.hash,sha(png));assert.equal(original.base64,png.toString('base64'))
 assert.ok(before.entries.some(e=>e.name===note&&e.html.includes(noteText)));assert.ok(before.entries.some(e=>e.type==='card'&&e.name===question&&e.answer===answer))
 assert.ok(before.entries.some(e=>e.name===name&&e.html.includes(original.id)))
 const openBackup=async()=>{
  await click(page,'Create or manage desktop');await page.getByRole('menuitem',{name:'Backup & Restore',exact:true}).click()
  const dlg=page.locator('dialog[open]').last()
  await wait(dlg.getByRole('heading',{name:'Portable Study Desktop backup (.sdesk)',exact:true}));return dlg
 }
 const closeBackup=async dlg=>{await click(dlg,'Close dialog');await dlg.waitFor({state:'hidden'})}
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
 await dlg.getByRole('heading',{name:'Portable Study Desktop backup (.sdesk)',exact:true}).waitFor()
 assert.equal(await page.evaluate(()=>typeof window.showSaveFilePicker),'undefined')
 assert.equal(await page.evaluate(()=>typeof navigator.storage.getDirectory),'function')
 const download=page.waitForEvent('download',{timeout:45000}),exportStart=workerURLs.length,exportTimer=performance.now()
 await click(dlg,'Export Study Desktop backup')
 const file=await download;assert.match(file.suggestedFilename(),/\.sdesk$/);assert.equal(await file.failure(),null)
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
 await create(page,'Note',sentinel,true);await closeWindow(await activeNamed(page,sentinel))
 const live=await snapshot(page),oldPointer=await pointer(page);assert.ok(live.entries.some(e=>e.name===sentinel))
 dlg=await openBackup()
 async function importBytes(bytes){
  const picker=page.waitForEvent('filechooser');await click(dlg,'Import Study Desktop backup');await (await picker).setFiles({name:'qa-backup.sdesk',mimeType:'application/octet-stream',buffer:bytes})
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
 console.log('PASS worker .sdesk exact Tamil records and original PNG bytes SHA-256 '+original.hash+' '+label)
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
