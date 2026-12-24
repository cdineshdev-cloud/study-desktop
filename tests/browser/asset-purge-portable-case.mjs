import {closeSettingsWindow,openDesktopActions,openSettingsTile} from '../desktop-actions-helper.mjs'
/** Native Chromium exact portable legacy archive round trip, followed by actual Trash UI purge and restore. */
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile,stat} from 'node:fs/promises'
import {resolve,join,extname} from 'node:path'
import {createRequire} from 'node:module'
const require=createRequire(import.meta.url),{chromium}=require(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const dist=resolve(process.argv[2]||'dist'),prefix='/study-desktop/',mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.wasm':'application/wasm','.woff2':'font/woff2'}
await stat(join(dist,'index.html'));const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://localhost'),leaf=decodeURIComponent(u.pathname.slice(prefix.length))||'index.html';if(req.method!=='GET'||!u.pathname.startsWith(prefix)||leaf.includes('/')||leaf.includes('\\')||leaf==='.'||leaf==='..'){res.writeHead(404);return res.end('not found')}const data=await readFile(join(dist,leaf));res.writeHead(200,{'Content-Type':mime[extname(leaf)]||'application/octet-stream','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'});res.end(data)}catch{if(!res.headersSent)res.writeHead(404);res.end('not found')}})
await new Promise((ok,bad)=>server.listen(0,'127.0.0.1',ok).once('error',bad));const url='http://127.0.0.1:'+server.address().port+prefix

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

const btn=(scope,name)=>scope.getByRole('button',{name,exact:true})
const desktop=page=>page.locator('#desktop .finder-desktop[role="region"]')
const a='qa-case-shared-upper',b='qa-case-shared-mixed',c='qa-case-exclusive-upper'
const upper=id=>'<FIGURE DATA-ASSET="'+id+'" DATA-MEDIA="image"></FIGURE>'
const mixed=id=>'<FiGuRe DaTa-AsSeT="'+id+'" DaTa-MeDiA="image"></FiGuRe>'
const lower=id=>'<figure data-asset="'+id+'" data-media="image"></figure>'
const row=(id,name,html,extra={})=>({id,parentId:'',type:'note',name,html,updated:1,order:1,...extra})
const keepUpper=row('qa-retained-upper','Retained exact upper HTML',upper(a))
const keepMixed=row('qa-retained-mixed','Retained mixed-case HTML',mixed(b),{trash:3})
const goneLower=row('qa-trashed-lower','Trash shared lowercase',lower(a)+lower(b),{trash:3})
const goneUpper=row('qa-trashed-upper','Trash unique uppercase',upper(c),{trash:3})
const rows=[keepUpper,keepMixed,goneLower,goneUpper]
// Valid 1×1 lossless WebP, RGB(37,79,127), generated offline.
const base64='UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQp5b0r/+BiOh/AAA='
let browser,context
try{
 browser=await chromium.launch({headless:true})
 context=await browser.newContext({viewport:{width:1280,height:800},acceptDownloads:true,reducedMotion:'reduce'})
 const page=await context.newPage();page.setDefaultTimeout(45000)
 await page.goto(url);await desktop(page).waitFor()
 await page.waitForFunction(()=>document.documentElement.dataset.studyOffline==='ready'&&!!navigator.serviceWorker.controller,undefined,{timeout:120000})
 const originalDecode=await page.evaluate(async base64=>{const bitmap=await createImageBitmap(new Blob([Uint8Array.from(atob(base64),x=>x.charCodeAt(0))],{type:'image/webp'}));try{const canvas=document.createElement('canvas');canvas.width=bitmap.width;canvas.height=bitmap.height;const ctx=canvas.getContext('2d');ctx.drawImage(bitmap,0,0);return {width:bitmap.width,height:bitmap.height,rgba:[...ctx.getImageData(0,0,1,1).data]}}finally{bitmap.close()}},base64)
 assert.deepEqual(originalDecode,{width:1,height:1,rgba:[37,79,127,255]},'Synthetic fixture must decode before any app operation')
 // ONLY the initial synthetic legacy rows are seeded. Normal editors normalize
 // attribute casing; portable import deliberately preserves historical raw HTML.
 // No direct writes occur after this seed; export/import/replace/purge/restore
 // all use real application UI and native IndexedDB.
 await page.evaluate(async({rows,ids,base64})=>{
  const pointer=JSON.parse(localStorage.getItem('study.desktop.active-library.v1')||'null')
  const db=await new Promise((resolve,reject)=>{const r=indexedDB.open(pointer?.active.name||'study-desktop');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);r.onupgradeneeded=()=>{r.transaction.abort();reject(Error('Unexpected DB creation'))}})
  try{
   await new Promise((resolve,reject)=>{
    const t=db.transaction(['entries','assets'],'readwrite');t.oncomplete=resolve;t.onerror=()=>reject(t.error);t.onabort=()=>reject(t.error)
    for(const row of rows)t.objectStore('entries').add(row)
    for(const id of ids)t.objectStore('assets').add({id,name:id+'.webp',blob:new Blob([Uint8Array.from(atob(base64),ch=>ch.charCodeAt(0))],{type:'image/webp'})})
   })
  }finally{db.close()}
 },{rows,ids:[a,b,c],base64})
 await page.reload({waitUntil:'domcontentloaded'});await desktop(page).waitFor()
 await context.setOffline(true)
 const before=await snapshot(page)
 assert.deepEqual(before.entries,rows.slice().sort((a,b)=>a.id.localeCompare(b.id)))
 assert.equal(before.assets.length,3);for(const asset of before.assets)assert.equal(asset.base64,base64)
 const openBackup=async()=>{
  await openDesktopActions(page);await openSettingsTile(page,'Backup & Restore')
  const d=page.getByRole('dialog',{name:'Backups & storage',exact:true});await d.getByRole('heading',{name:'Portable Study Desktop backup (.dc)',exact:true}).waitFor();return d
 }
 // Use the existing supported OPFS/download fallback (browser save picker
 // deliberately disabled, no codec, worker, storage or verification bypass).
 await page.evaluate(()=>Object.defineProperty(window,'showSaveFilePicker',{value:undefined,configurable:true}))
 let dlg=await openBackup()
 const workerUrls=[];page.on('worker',w=>workerUrls.push(w.url()))
 const download=page.waitForEvent('download',{timeout:45000});await btn(dlg,'Export Study Desktop backup').click()
 const file=await download;assert.match(file.suggestedFilename(),/\.dc$/);assert.equal(await file.failure(),null)
 const archive=await readFile(await file.path());assert.equal(archive.subarray(0,8).toString(),'SDESK01\n')
 await dlg.getByText(/Temporary backup prepared\. Download offered/).waitFor()
 assert.ok(workerUrls.some(u=>new URL(u).pathname.endsWith('/backup-worker.js')))
 await btn(dlg,'Close dialog').click();await dlg.waitFor({state:'hidden'});await closeSettingsWindow(page)
 dlg=await openBackup();const importStart=workerUrls.length
 const picker=page.waitForEvent('filechooser');await btn(dlg,'Import Study Desktop backup').click()
 await (await picker).setFiles({name:'legacy-attributes.dc',mimeType:'application/octet-stream',buffer:archive})
 await dlg.getByText('Backup verified.',{exact:true}).waitFor({timeout:45000})
 assert.ok(workerUrls.slice(importStart).some(u=>new URL(u).pathname.endsWith('/backup-worker.js')))
 const replace=btn(dlg,'Replace with verified backup');assert.equal(await replace.isEnabled(),false)
 await dlg.getByRole('textbox',{name:'Confirm verified backup replacement',exact:true}).fill('REPLACE')
 assert.equal(await replace.isEnabled(),true)
 await reloadClick(page,()=>replace.click())
 const restored=await snapshot(page);assert.notEqual(restored.dbName,before.dbName)
 assert.deepEqual(restored.entries,before.entries);assert.deepEqual(restored.assets,before.assets)
 await btn(desktop(page),'Trash').click()
 const trash=page.getByRole('region',{name:'Trash',exact:true});await trash.waitFor()
 async function purge(entry){
  const trigger=btn(trash,'Permanently delete '+entry.name);await trigger.click()
  const confirm=page.getByRole('dialog',{name:'Permanently delete?',exact:true});await confirm.waitFor()
  await btn(confirm,'Delete permanently').click();await confirm.waitFor({state:'hidden'});await trigger.waitFor({state:'hidden'})
 }
 await purge(goneLower)
 const afterShared=await snapshot(page)
 assert.deepEqual(afterShared.entries,restored.entries.filter(x=>x.id!==goneLower.id))
 assert.deepEqual(afterShared.assets,restored.assets,'Every surviving reference, including separately trashed mixed-case HTML, protects exact asset bytes')
 await btn(trash,'Restore '+keepMixed.name).click();await btn(trash,'Restore '+keepMixed.name).waitFor({state:'hidden'})
 await purge(goneUpper)
 const afterUnique=await snapshot(page)
 assert.deepEqual(afterUnique.assets,restored.assets.filter(x=>x.id!==c),'Unique uppercase-only last reference must reclaim the exact asset; no collateral bytes mutate')
 assert.equal(afterUnique.entries.length,2)
 const byId=id=>afterUnique.entries.find(x=>x.id===id)
 assert.deepEqual(byId(keepUpper.id),keepUpper)
 assert.equal(byId(keepMixed.id).html,keepMixed.html);assert.ok(!byId(keepMixed.id).trash)
 await btn(trash,'Close window').click();await trash.waitFor({state:'hidden'})
 // Native browser decodes both exact restored asset streams after purge.
 const decode=await page.evaluate(async(ids)=>{
  const pointer=JSON.parse(localStorage.getItem('study.desktop.active-library.v1'))
  const db=await new Promise((resolve,reject)=>{const r=indexedDB.open(pointer.active.name);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)})
  try{
   const out=[]
   for(const id of ids){const asset=await new Promise((resolve,reject)=>{const r=db.transaction('assets','readonly').objectStore('assets').get(id);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});const image=await createImageBitmap(asset.blob);out.push([image.width,image.height]);image.close()}
   return out
  }finally{db.close()}
 },[a,b])
 assert.deepEqual(decode,[[1,1],[1,1]])
 console.log('PORTABLE_CASE_PURGE_NATIVE '+JSON.stringify({archiveBytes:archive.length,exactRows:true,exactRetainedBytes:true,recoveredMixedTrash:true,uniqueReclaimed:true,browserDecoded:decode,offline:true}))
}finally{await context?.close();await browser?.close();server.closeAllConnections?.();await new Promise(ok=>server.close(ok))}
