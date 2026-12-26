import {openNewFilesDOM,openDesktopActionsDOM,openSettingsTileDOM} from './desktop-actions-helper.mjs'
/** Actual React UI integration with synthetic JSDOM + fake IndexedDB. */
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {resolve,join,dirname} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {build} from 'esbuild'
import {installWebpFixture,pngFixture} from './webp-ui-fixture.mjs'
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
const blobs=new Map(),revoked=[];let downloaded
const createUrl=URL.createObjectURL.bind(URL);URL.createObjectURL=blob=>{const url=createUrl(blob);blobs.set(url,blob);return url}
const revokeUrl=URL.revokeObjectURL.bind(URL);URL.revokeObjectURL=url=>{revoked.push(url);revokeUrl(url)}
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
const imageBytes=pngFixture()
let archive,initialNote,oldSecond,previous,restoredName,latest
const allModules=[]
let reloadBundle
async function freshStore(label){
 if(!reloadBundle){reloadBundle=join(bundleDir,'reload.mjs');await build({stdin:{contents:"export * from './src/storage/store';export * from './src/storage/library-pointer';export {wallpaper} from './src/shared/common';",resolveDir:checkout,loader:'tsx',sourcefile:'qa-portable-reload-entry.tsx'},bundle:true,platform:'node',format:'esm',outfile:reloadBundle,logLevel:'error'})}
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
 const exactWebp=await installWebpFixture(checkout)
 await build({stdin:{contents:"import './src/app/main';export * from './src/storage/store';export * from './src/shared/editor/drafts';export * from './src/storage/library-pointer';export * from './src/backup/portable-backup';export * from './src/backup/sdesk';export {wallpaper} from './src/shared/common';",resolveDir:checkout,loader:'tsx',sourcefile:'qa-portable-app-entry.tsx'},platform:'node',format:'esm',bundle:true,outfile:target,jsx:'automatic',logLevel:'error'})
 module=await import(pathToFileURL(target).href);allModules.push(module)
 const openAppearance=async(name='Wallpapers')=>{await click('Desktop actions');await openSettingsTileDOM(name,until);return until(()=>dialog()?.getAttribute('aria-label')===name&&dialog(),name+' dialog')}
 const select=(input,value)=>{input.value=value;input.dispatchEvent(new Event('change',{bubbles:true}))}
 const applyAppearance=async({wall,theme}={})=>{for(const [name,key,value] of [['Wallpapers','wall',wall],['Themes','theme',theme]])if(value){const d=await openAppearance(name);assert.equal(d.querySelectorAll('input[name='+ (key==='wall'?'theme':'wall') +']').length,0);d.querySelector('input[name='+key+'][value='+JSON.stringify(value)+']').click();await submit('Apply');await until(()=>!d.isConnected,'appearance saved')}}
 const currentUrl=()=>[...blobs.keys()].find(url=>document.body.style.backgroundImage.includes(url))
 let wallpaperId,wallpaperBlob
 await test('Gallery shows preset radio previews; selecting and Cancel leaves persisted and visible wallpaper unchanged',async()=>{
  await until(()=>document.querySelector('#desktop .finder-desktop[role="region"]'),'desktop ready')
  const before=document.body.style.backgroundImage,persisted=(await module.db.preferences.get('prefs'))?.wall
  const d=await openAppearance(),radios=[...d.querySelectorAll('input[type=radio][name=wall]')]
  assert.deepEqual(radios.map(x=>x.value),['Lake','Midnight','Ocean','Blue Glass','Flower Meadow','Sand','Paper']);assert.equal(radios.filter(x=>x.checked).length,1);assert.equal(d.querySelectorAll('.wallpaper-thumb').length,7)
  d.querySelector('input[name=wall][value=Ocean]').click();assert.equal(radios.filter(x=>x.checked).length,1);assert.equal(radios.find(x=>x.value==='Ocean').checked,true)
  assert.equal(document.body.style.backgroundImage,before);assert.equal((await module.db.preferences.get('prefs'))?.wall,persisted)
  await click('Cancel',d);await until(()=>!d.isConnected,'cancelled');assert.equal(document.body.style.backgroundImage,before);assert.equal((await module.db.preferences.get('prefs'))?.wall,persisted)
 })
 await test('Blue Glass original preset is opt-in, backed up as an existing preference, not a duplicate asset',async()=>{
  const prior=(await module.db.preferences.get('prefs')).wall,priorImage=document.body.style.backgroundImage,assets=await module.db.assets.count()
  const d=await openAppearance(),radio=d.querySelector('input[name=wall][value="Blue Glass"]')
  assert.equal(radio.closest('label').querySelector('.wallpaper-thumb').style.backgroundImage,'url("blue-glass.svg")')
  radio.click();assert.equal(document.body.style.backgroundImage,priorImage);assert.equal((await module.db.preferences.get('prefs')).wall,prior)
  await submit('Apply');await until(()=>!d.isConnected,'preset applied')
  assert.equal((await module.db.preferences.get('prefs')).wall,'Blue Glass');assert.ok(document.body.style.backgroundImage.includes('blue-glass.svg'));assert.equal(await module.db.assets.count(),assets)
  await backupPanel();await portableReady();downloaded=undefined;await click('Export Study Desktop backup',panel());await until(()=>downloaded?.filename?.endsWith('.dc'),'preset archive',120000)
  const prepared=await module.preparePortableImport(downloaded.blob,new AbortController().signal,()=>{})
  try{assert.equal(prepared.report.verified,true);assert.equal((await prepared.stage.get('preferences','prefs')).wall,'Blue Glass');assert.equal(prepared.report.counts.assets,assets)}finally{await prepared.stage.dispose()}
  await click('Close dialog',panel());await until(()=>!panel(),'backup closed');downloaded=undefined
  await applyAppearance({wall:'Flower Meadow'});assert.ok(document.body.style.backgroundImage.includes('flower-meadow.svg'));assert.equal(await module.db.assets.count(),assets);assert.equal((await module.db.preferences.get('prefs')).wall,'Flower Meadow');await applyAppearance({wall:prior});assert.equal(document.body.style.backgroundImage,priorImage);assert.equal(await module.db.assets.count(),assets)
 })
 await test('Actual wallpaper upload stores one pixel-exact capped WebP, holds ingestion until prefs commit, reuses active URL',async()=>{
  await until(()=>document.querySelector('#desktop .finder-desktop[role="region"]'),'desktop ready');const d=await openAppearance(),beforePrefs=await module.db.preferences.get('prefs'),beforeBackground=document.body.style.backgroundImage;let release,blocked=false;const gate=new Promise(r=>release=r),original=module.db.transaction
  // The wallpaper now writes only wall/custom in a real preference transaction.
  // Hold that transaction before opening it; never mock successful persistence.
  module.db.transaction=function(...args){if(!blocked&&args[0]==='rw'&&(args[1]===module.db.preferences||Array.isArray(args[1])&&args[1].includes(module.db.preferences))){blocked=true;return gate.then(()=>original.apply(this,args))}return original.apply(this,args)}
  try{
   assert.equal(button('Upload & apply image',d).textContent,'Upload & apply image');await click('Upload & apply image',d);await selectFile(new File([imageBytes],'custom-wallpaper.png',{type:'image/png'}));await until(()=>blocked,'wallpaper preference transaction blocked')
   assert.equal(document.body.hasAttribute('data-attachment-busy'),true);assert.equal(button('Saving wallpaper…',d).disabled,true);assert.equal(button('Saving wallpaper…',d).textContent,'Saving wallpaper…');await submit('Apply');await until(()=>d.textContent.includes('Wait for the wallpaper to finish saving.'),'apply safely blocked');assert.equal(await module.db.assets.count(),1)
   assert.equal(module.prefs.wall,'Custom');const pendingCustomId=module.prefs.custom;assert.ok(pendingCustomId);assert.equal((await module.db.assets.get(pendingCustomId)).name,'custom-wallpaper.png');assert.deepEqual(await module.db.preferences.get('prefs'),beforePrefs);assert.equal(document.body.style.backgroundImage,beforeBackground);assert.equal(module.unsaved(),true)
   console.log('WALLPAPER_PENDING_PREFS_UNCHANGED '+JSON.stringify({wall:beforePrefs.wall,custom:beforePrefs.custom,pendingCustomId,assets:await module.db.assets.count(),busy:document.body.hasAttribute('data-attachment-busy')}))
   release();await until(()=>!d.isConnected,'wallpaper saved');await until(currentUrl,'custom background URL');assert.deepEqual(await module.db.preferences.get('prefs'),{...beforePrefs,wall:'Custom',custom:pendingCustomId})
  }finally{release();module.db.transaction=original}
  const prefs=await module.db.preferences.get('prefs');assert.equal(prefs.wall,'Custom');wallpaperId=prefs.custom;const asset=await module.db.assets.get(wallpaperId);wallpaperBlob=asset.blob;assert.equal(asset.name,'custom-wallpaper.png');await exactWebp(imageBytes,asset.blob);assert.equal(asset.blob.type,'image/webp');assert.ok(asset.blob.size<=300000);assert.equal(await module.db.assets.count(),1);assert.equal(document.body.hasAttribute('data-attachment-busy'),false)
  const url=currentUrl();const second=await openAppearance();await click('Upload & apply image',second);await selectFile(new File([imageBytes],'custom-wallpaper.png',{type:'image/png'}));await until(()=>!second.isConnected,'same wallpaper saved');assert.equal((await module.db.preferences.get('prefs')).custom,wallpaperId);assert.equal(await module.db.assets.count(),1);assert.equal(currentUrl(),url)
  await applyAppearance({theme:'Dark'});assert.equal(currentUrl(),url);assert.equal(revoked.includes(url),false)
 })
 await test('Overlapping custom wallpaper reads cannot replace latest background or leak generated URLs',async()=>{
  const old=currentUrl();await applyAppearance({wall:'Midnight'});assert.ok(revoked.includes(old));assert.equal(currentUrl(),undefined)
  const previewDialog=await openAppearance();const thumb=await until(()=>previewDialog.querySelector('[data-preview=ready]'),'custom preview ready');const previewUrl=[...blobs.keys()].find(u=>thumb.style.backgroundImage.includes(u));assert.ok(previewUrl);assert.equal(await module.db.assets.count(),1);await click('Cancel',previewDialog);await until(()=>revoked.includes(previewUrl),'preview URL revoked');assert.equal(currentUrl(),undefined)
  const first=await openAppearance();await until(()=>first.querySelector('[data-preview=ready]'),'preview ready before delay')
  let release,blocked=false;const gate=new Promise(r=>release=r),original=module.db.assets.get
  module.db.assets.get=function(...args){if(args[0]===wallpaperId&&!blocked){blocked=true;return gate.then(()=>original.apply(this,args))}return original.apply(this,args)}
  try{
   first.querySelector('input[name=wall][value=Custom]').click();await submit('Apply');await until(()=>!first.isConnected,'appearance saved');await until(()=>blocked,'first wallpaper display query delayed');assert.equal(currentUrl(),undefined)
   await applyAppearance({theme:'Retro'});const latestUrl=await until(currentUrl,'latest display query completed');const count=blobs.size;release();await until(()=>blobs.size>count,'stale URL created for same asset');await until(()=>[...blobs.keys()].slice(count).some(u=>revoked.includes(u)),'stale display URL revoked');assert.equal(currentUrl(),latestUrl);assert.equal(revoked.includes(latestUrl),false)
   await applyAppearance({theme:'Light'});assert.equal(currentUrl(),latestUrl);assert.equal(await module.db.assets.count(),1)
  }finally{release();module.db.assets.get=original}
 })
 await test('Portable backup restores wallpaper preference and exact single binary into selected library',async()=>{
  await backupPanel();await portableReady();await click('Export Study Desktop backup',panel());await until(()=>downloaded?.filename?.endsWith('.dc'),'wallpaper portable download',120000);const archive=downloaded.blob
  const candidate=await module.preparePortableImport(archive,new AbortController().signal,()=>{});assert.equal(candidate.report.verified,true);const prefs=await candidate.stage.get('preferences','prefs');assert.equal(prefs.wall,'Custom');assert.equal(prefs.custom,wallpaperId);const saved=await candidate.stage.getAsset(wallpaperId);assert.equal(saved.blob.type,wallpaperBlob.type);assert.deepEqual(new Uint8Array(await saved.blob.arrayBuffer()),new Uint8Array(await wallpaperBlob.arrayBuffer()));assert.equal(candidate.report.counts.assets,1)
  previous=module.db;await module.confirmPortableReplace(candidate,new AbortController().signal);simulateReload();latest=await freshStore('wallpaper-reopened');await latest.init();assert.equal(latest.prefs.custom,wallpaperId);assert.equal(latest.prefs.wall,'Custom');assert.equal(await latest.db.assets.count(),1);assert.equal(await previous.assets.count(),1);const url=await latest.wallpaper(wallpaperId);assert.ok(url);assert.deepEqual(new Uint8Array(await blobs.get(url).arrayBuffer()),new Uint8Array(await wallpaperBlob.arrayBuffer()));URL.revokeObjectURL(url)
 })

}finally{
 for(const m of allModules)try{m.db.close()}catch{}
 dom.window.close();await rm(bundleDir,{recursive:true,force:true})
 const failed=results.filter(x=>x.status==='FAIL').length
 console.log(JSON.stringify({environment:'Actual React UI + fake IndexedDB/jsdom + real local ZSTD WASM, synthetic storage only',results,passed:results.length-failed,failed},null,2))
 process.exit(failed?1:0)
}
