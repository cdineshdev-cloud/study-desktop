import {openNewFilesDOM,openDesktopActionsDOM,openSettingsTileDOM} from './desktop-actions-helper.mjs'
/** Actual React UI integration with synthetic JSDOM + fake IndexedDB. */
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {resolve,join,dirname} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {build} from 'esbuild'
const qaDeps=process.argv[2];if(!qaDeps)throw Error('Pass absolute test-only node_modules')
const req=createRequire(join(resolve(qaDeps),'..','package.json'))
const {JSDOM,VirtualConsole}=req('jsdom')
const fake=req('fake-indexeddb')
const dom=new JSDOM('<!doctype html><html><body><div id="root"></div><div id="warning" hidden></div><div id="toast" hidden></div></body></html>',{url:'https://qa-study-desktop.invalid/',pretendToBeVisual:true,virtualConsole:new VirtualConsole()})
const set=(k,v)=>Object.defineProperty(globalThis,k,{value:v,writable:true,configurable:true})
set('window',dom.window);set('document',dom.window.document);set('navigator',dom.window.navigator);set('localStorage',dom.window.localStorage);set('location',dom.window.location)
for(const k of ['HTMLElement','HTMLInputElement','HTMLSelectElement','Element','Text','Node','DOMParser','MutationObserver','CustomEvent','Event','MouseEvent','KeyboardEvent','Range','Selection','FormData','DOMRect','HTMLDialogElement'])set(k,dom.window[k])
for(const k of ['getSelection','getComputedStyle','requestAnimationFrame','cancelAnimationFrame'])set(k,dom.window[k].bind(dom.window))
for(const k of ['indexedDB','IDBKeyRange','IDBCursor','IDBDatabase','IDBIndex','IDBObjectStore','IDBRequest','IDBTransaction','IDBOpenDBRequest'])set(k,fake[k])
const locks=new Set()
Object.defineProperty(navigator,'locks',{value:{request:(name,_opts,fn)=>{
 if(locks.has(name))return Promise.resolve(fn(null))
 locks.add(name);return Promise.resolve(fn({name})).finally(()=>locks.delete(name))
}}})
const simulateReload=()=>locks.clear() // Test-only release: browser navigation would release Web Locks.
dom.window.HTMLElement.prototype.scrollIntoView=function(){}
if(!dom.window.Range.prototype.getClientRects)dom.window.Range.prototype.getClientRects=function(){return []}
if(!dom.window.Range.prototype.getBoundingClientRect)dom.window.Range.prototype.getBoundingClientRect=function(){return new DOMRect()}
if(!dom.window.document.elementFromPoint)dom.window.document.elementFromPoint=()=>document.body
if(!dom.window.HTMLDialogElement.prototype.showModal)dom.window.HTMLDialogElement.prototype.showModal=function(){this.setAttribute('open','')}
if(!dom.window.HTMLDialogElement.prototype.close)dom.window.HTMLDialogElement.prototype.close=function(){this.removeAttribute('open');this.dispatchEvent(new Event('close'))}
set('FileReader',class{ async readAsDataURL(blob){try{this.result='data:'+blob.type+';base64,'+Buffer.from(await blob.arrayBuffer()).toString('base64');this.onload?.()}catch(e){this.error=e;this.onerror?.()}}})
set('innerWidth',1280);set('innerHeight',800)
const media=()=>({matches:false,addEventListener(){},removeEventListener(){},addListener(){},removeListener(){}})
set('matchMedia',media);dom.window.matchMedia=media
set('CSS',{escape:s=>String(s).replace(/[^a-zA-Z0-9_-]/g,'\\$&')})
dom.window.HTMLElement.prototype.scrollTo=function(){}
const blobs=new Map();let downloaded
const createUrl=URL.createObjectURL.bind(URL);URL.createObjectURL=blob=>{const url=createUrl(blob);blobs.set(url,blob);return url}
dom.window.HTMLAnchorElement.prototype.click=function(){if(this.download)downloaded={blob:blobs.get(this.href),filename:this.download}}
const originalClick=dom.window.HTMLInputElement.prototype.click
dom.window.HTMLInputElement.prototype.click=function(){if(this.type!=='file')originalClick.call(this)}
const bundleDir=await mkdtemp(join(tmpdir(),'study-app-qa-'))
const checkout=resolve(dirname(fileURLToPath(import.meta.url)),'..')
const target=join(bundleDir,'app.mjs')
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
const until=async(fn,label='',ms=60000)=>{const start=Date.now();while(Date.now()-start<ms){const result=fn();if(result)return result;await sleep(25)}throw Error('Timed out waiting for '+label+'; visible: '+document.body.textContent.slice(-650))}
let module
const results=[]
async function test(name,fn){console.log('RUN',name);try{await fn();results.push({name,status:'PASS'});console.log('PASS',name)}catch(e){results.push({name,status:'FAIL',error:e.stack||String(e)});console.log('FAIL',name,e.message)}}
const button=(label,scope=document)=>scope.querySelector('button[aria-label="'+label+'"]')
const active=()=>document.querySelector('.window.active:not([hidden])')
const editor=()=>active()?.querySelector('.editor.tiptap')?.editor
async function click(label,scope=document){if(label==='Desktop actions'){openDesktopActionsDOM();await new Promise(r=>setTimeout(r,50));return}const b=await until(()=>{const x=button(label,scope);return x&&!x.disabled&&x},label);b.click();await sleep(45)}
async function menu(label){label=await openNewFilesDOM(label,until);const item=await until(()=>[...document.querySelectorAll('[role=menuitem]')].find(el=>el.textContent===label),label);item.click();await sleep(45)}
const dialog=()=>document.querySelector('dialog[open]')
function setValue(input,value){const proto=input.tagName==='TEXTAREA'?dom.window.HTMLTextAreaElement.prototype:dom.window.HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(proto,'value').set.call(input,value);input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}))}
async function submit(text){const d=await until(dialog,'dialog');const b=await until(()=>[...d.querySelectorAll('button')].find(x=>x.textContent===text&&!x.disabled),text);b.click();await sleep(60)}
async function create(kind,name,root=false){
 await sleep(250)
 const parent=root?document:await until(active,'active folder')
 await click(root?'Desktop actions':'Create item',parent)
 await menu('New '+kind)
 const input=await until(()=>dialog()?.querySelector('input[name=name]'),'name input')
 setValue(input,name);await submit('Create');await until(()=>!dialog(),'dialog saved')
}
async function selectFile(file){
 const pick=await until(()=>document.querySelector('input[type=file]'),'file picker')
 Object.defineProperty(pick,'files',{value:[file],configurable:true})
 pick.dispatchEvent(new Event('change',{bubbles:true}));await sleep(60)
}
async function closeActive(){const a=await until(active,'active window');await click('Close window',a);await until(()=>!a.isConnected,'window closed')}
async function backupPanel(){await click('Desktop actions');await openSettingsTileDOM('Backup & Restore',until);await until(dialog,'backup panel')}
const SELECTION='study.desktop.active-library.v1'
const fixtureImage=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aHmQAAAAASUVORK5CYII=','base64')
let archive,initialNote,oldSecond,previous,restoredName,latest
const allModules=[]
let reloadBundle
async function freshStore(label){
 if(!reloadBundle){reloadBundle=join(bundleDir,'reload.mjs');await build({stdin:{contents:"export * from './src/storage/store';export * from './src/storage/library-pointer';",resolveDir:checkout,loader:'tsx',sourcefile:'qa-portable-reload-entry.tsx'},bundle:true,platform:'node',format:'esm',outfile:reloadBundle,logLevel:'error'})}
 const m=await import(pathToFileURL(reloadBundle).href+'?'+label);allModules.push(m);return m
}
const currentPointer=()=>JSON.parse(localStorage.getItem(SELECTION))
const portableNames=async()=>(await indexedDB.databases()).map(d=>d.name).filter(n=>n.startsWith('study-desktop-library-'))
const panel=()=>dialog()
async function importUI(file){
 await click('Import Study Desktop backup',panel())
 await selectFile(file)
}
async function portableReady(){await until(()=>button('Export Study Desktop backup',panel()),'portable backup panel loaded')}
async function staged(){return until(()=>panel()?.textContent.includes('Backup verified.')&&panel(),'verified staging',120000)}
async function typeReplace(value){
 const input=await until(()=>panel()?.querySelector('[aria-label="Confirm verified backup replacement"]'),'replace confirmation')
 setValue(input,value);await sleep(50)
}
try{
 await build({stdin:{contents:"import './src/app/main';export * from './src/storage/store';export * from './src/backup/parquet';export * from './src/backup/portable-backup';",resolveDir:checkout,loader:'tsx',sourcefile:'qa-clean-backup-entry.tsx'},platform:'node',format:'esm',bundle:true,outfile:target,jsx:'automatic',logLevel:'error'})
 module=await import(pathToFileURL(target).href);allModules.push(module)
 const format=process.argv[3]||'json'
 const seed={...module.fresh('note','','தமிழ் exact note'),html:'<p>தமிழ் <strong>bold</strong> <em>italic</em></p>'}
 await until(()=>document.querySelector('#desktop .finder-desktop[role="region"]'),'desktop ready')
 await module.put(seed);await module.flushWrites()
 await module.saveAsset({id:'qa-image',name:'wallpaper.png',blob:new Blob([fixtureImage],{type:'image/png'})})
 Object.assign(module.prefs,{wall:'Custom',custom:'qa-image'});await module.setPrefs();await module.flushWrites()
 const snapshot=await module.makeBackup()
 const bytes=format==='json'?JSON.stringify(snapshot):module.encodeParquet(snapshot)
 const fixture=new File([bytes],'old-backup.'+format,{type:format==='json'?'application/json':'application/vnd.apache.parquet'})
 const extra=module.fresh('folder','','Existing current library');await module.put(extra);await module.flushWrites()
 const initial=await module.db.entries.toArray()
 async function openOlder(){
  await until(()=>panel()?.querySelector('details summary'),'older backup disclosure')
  const detail=[...panel().querySelectorAll('details')].find(x=>x.querySelector('summary')?.textContent==='Import older backup')
  assert.ok(detail)
  if(!detail.open)detail.querySelector('summary').click()
  await until(()=>detail.open,'older backup expanded')
  await click('Import older backup',detail)
 }
 await test('Normal backup UI has only .dc export and portable import; legacy hidden by default',async()=>{
  await backupPanel();await portableReady()
  assert.equal(button('Export Study Desktop backup',panel()).textContent.trim(),'Export .dc')
  assert.equal(button('Import Study Desktop backup',panel()).textContent.trim(),'Import backup')
  for(const label of ['Export JSON backup','Export Parquet backup','Import JSON backup','Import Parquet backup'])assert.equal(button(label,panel()),null)
  const older=[...panel().querySelectorAll('details')].find(x=>x.querySelector('summary')?.textContent==='Import older backup');assert.ok(older&&!older.open)
  const offer=panel().querySelector('input[type=checkbox]');assert.ok(offer&&!offer.checked);offer.click()
  await click('Export Study Desktop backup',panel());await until(()=>downloaded?.filename?.endsWith('.dc'),'portable export',120000)
  const prepared=await module.preparePortableImport(downloaded.blob,new AbortController().signal,()=>{})
  try{assert.equal(prepared.report.verified,true);assert.equal((await prepared.stage.get('entries',seed.id)).html,seed.html);assert.equal(prepared.report.counts.assets,1);assert.deepEqual(new Uint8Array(await (await prepared.stage.getAsset('qa-image')).blob.arrayBuffer()),new Uint8Array(fixtureImage))}finally{await prepared.stage.dispose()}
  assert.deepEqual(await module.db.entries.toArray(),initial)
  const exported=downloaded
  await click('Verify saved portable backup for clearing',panel())
  await selectFile(new File(['not the exact file'],'invalid.dc'))
  await until(()=>panel()?.querySelector('[role=alert]')?.textContent?.length,'wrong portable file error')
  assert.deepEqual(await module.db.entries.toArray(),initial)
  await click('Verify saved portable backup for clearing',panel())
  await selectFile(new File([exported.blob],exported.filename,{type:exported.blob.type}))
  const confirm=await until(()=>panel()?.querySelector('[aria-label="Confirm portable backup clearing"]'),'portable confirmation')
  setValue(confirm,'clear');assert.equal(button('Clear verified active local library',panel()).disabled,true)
  assert.deepEqual(await module.db.entries.toArray(),initial)
  await click('Cancel optional portable clearing',panel())
  assert.deepEqual(await module.db.entries.toArray(),initial)
 })
 await test('Invalid legacy file and cancelled confirmation preserve actual existing data',async()=>{
  document.getElementById('toast').textContent='';await openOlder();await selectFile(new File(['malformed'],'bad.'+format,{type:fixture.type}))
  await until(()=>/unsupported older backup|invalid|unexpected|JSON/i.test(document.getElementById('toast').textContent),'invalid file response')
  assert.equal(panel().getAttribute('aria-label'),'Backups & storage');assert.deepEqual(await module.db.entries.toArray(),initial)
  await openOlder();await selectFile(fixture)
  await until(()=>panel()?.getAttribute('aria-label')==='Replace this desktop?','legacy confirmation')
  assert.deepEqual(await module.db.entries.toArray(),initial);assert.equal(await module.db.assets.count(),1)
  await click('Cancel',panel());await until(()=>!panel(),'cancelled replacement')
  assert.deepEqual(await module.db.entries.toArray(),initial)
 })
 await test('Explicit older '+format+' restore preserves exact text, image bytes and preferences',async()=>{
  await backupPanel();await portableReady();await openOlder();await selectFile(fixture)
  await until(()=>panel()?.getAttribute('aria-label')==='Replace this desktop?','legacy confirmation')
  await submit('Replace')
  const max=Date.now()+10000;while(Date.now()<max&&await module.db.entries.get(extra.id))await sleep(50)
  assert.equal(await module.db.entries.get(extra.id),undefined)
  assert.equal((await module.db.entries.get(seed.id)).html,seed.html)
  assert.deepEqual(new Uint8Array(await (await module.db.assets.get('qa-image')).blob.arrayBuffer()),new Uint8Array(fixtureImage))
  const prefs=await module.db.preferences.get('prefs');assert.equal(prefs.wall,'Custom');assert.equal(prefs.custom,'qa-image')
 })
}finally{
 for(const m of allModules)try{m.db.close()}catch{}
 dom.window.close();await rm(bundleDir,{recursive:true,force:true})
 const failed=results.filter(x=>x.status==='FAIL').length
 console.log(JSON.stringify({environment:'Actual React UI + fake IndexedDB/jsdom + real local ZSTD WASM, synthetic storage only',results,passed:results.length-failed,failed},null,2))
 process.exit(failed?1:0)
}
