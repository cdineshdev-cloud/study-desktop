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
const imageBytes=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aHmQAAAAASUVORK5CYII=','base64')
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
 await build({stdin:{contents:"import './src/app/main';export * from './src/storage/store';export * from './src/shared/editor/drafts';export * from './src/storage/library-pointer';export * from './src/backup/portable-backup';export * from './src/backup/sdesk';export {wallpaper} from './src/shared/common';",resolveDir:checkout,loader:'tsx',sourcefile:'qa-portable-app-entry.tsx'},platform:'node',format:'esm',bundle:true,outfile:target,jsx:'automatic',logLevel:'error'})
 module=await import(pathToFileURL(target).href);allModules.push(module)
 await test('Previously accepted legacy SVG and mislabeled raster bytes round-trip portable archive without inline active content',async()=>{
  await until(()=>document.querySelector('#desktop .finder-desktop[role="region"]'),'desktop ready')
  initialNote=module.fresh('note','','Legacy attachment QA')
  const svg=Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><script>alert(1)</script></svg>','utf8'),spoof=Buffer.from('not a PNG; preserve these bytes','utf8')
  const fixtures=[{id:'legacy-svg',name:'original.svg',mime:'image/svg+xml',bytes:svg},{id:'legacy-spoof',name:'mislabeled.png',mime:'image/png',bytes:spoof}]
  for(const f of fixtures)await module.saveAsset({id:f.id,name:f.name,blob:new Blob([f.bytes],{type:f.mime})})
  await module.put({...initialNote,html:'<p>Legacy files</p><figure data-asset="legacy-svg" data-media="image"></figure><figure data-asset="legacy-spoof" data-media="image"></figure>'});await module.flushWrites()
  const legacy=await module.makeBackup();assert.equal((await module.readBackup(new File([JSON.stringify(legacy)],'legacy.json'))).count,1)
  button('Legacy attachment QA — Note').dispatchEvent(new MouseEvent('dblclick',{bubbles:true,cancelable:true,detail:2}));await until(editor,'legacy note editor')
  const download=await until(()=>[...active().querySelectorAll('figure a')].find(a=>a.download==='original.svg'),'safe SVG download')
  assert.equal(blobs.get(download.href)?.type,'application/octet-stream');const mislabeled=await until(()=>[...active().querySelectorAll('figure a')].find(a=>a.download==='mislabeled.png'),'safe mismatched PNG download');assert.equal(blobs.get(mislabeled.href)?.type,'application/octet-stream');assert.equal(active().querySelector('figure svg,figure script,figure iframe,figure img'),null)
  await closeActive();await backupPanel();await portableReady();await click('Export Study Desktop backup',panel());await until(()=>downloaded?.filename?.endsWith('.dc'),'portable download',120000);archive=downloaded.blob
  const candidate=await module.preparePortableImport(archive,new AbortController().signal,()=>{})
  try{assert.equal(candidate.report.verified,true);for(const f of fixtures){const restored=await candidate.stage.getAsset(f.id);assert.equal(restored.name,f.name);assert.equal(restored.blob.type,f.mime);assert.deepEqual(Buffer.from(await restored.blob.arrayBuffer()),f.bytes)}}finally{await candidate.stage.dispose()}
  assert.equal((await portableNames()).length,0);assert.equal(await module.db.assets.count(),2);assert.equal(localStorage.getItem(SELECTION),null)
 })
 await test('Mislabeled wallpaper exact bytes and original preference survive staging; old library untouched',async()=>{
  module.prefs.custom='legacy-spoof';module.prefs.wall='Custom';await module.setPrefs();await module.flushWrites();assert.equal(await module.wallpaper(),'');assert.equal(module.prefs.custom,'legacy-spoof')
  downloaded=null;await click('Export Study Desktop backup',panel());await until(()=>downloaded?.filename?.endsWith('.dc'),'legacy wallpaper portable download',120000)
  const candidate=await module.preparePortableImport(downloaded.blob,new AbortController().signal,()=>{})
  assert.equal(candidate.report.verified,true);assert.equal((await candidate.stage.get('preferences','prefs')).custom,'legacy-spoof');const asset=await candidate.stage.getAsset('legacy-spoof');assert.equal(asset.blob.type,'image/png');assert.equal(await asset.blob.text(),'not a PNG; preserve these bytes')
  assert.equal(localStorage.getItem(SELECTION),null);previous=module.db;assert.equal(await previous.assets.count(),2)
  const chosen=await module.confirmPortableReplace(candidate,new AbortController().signal);assert.equal(chosen.active.name,candidate.stage.name);simulateReload();latest=await freshStore('legacy-mime-reopened');await latest.init()
  assert.equal(latest.prefs.custom,'legacy-spoof');assert.equal(latest.prefs.wall,'Custom');assert.equal(await latest.wallpaper(),'');const restored=await latest.db.assets.get('legacy-spoof');assert.equal(restored.blob.type,'image/png');assert.equal(await restored.blob.text(),'not a PNG; preserve these bytes');assert.equal(await previous.assets.count(),2)

 })
}finally{
 for(const m of allModules)try{m.db.close()}catch{}
 dom.window.close();await rm(bundleDir,{recursive:true,force:true})
 const failed=results.filter(x=>x.status==='FAIL').length
 console.log(JSON.stringify({environment:'Actual React UI + fake IndexedDB/jsdom + real local ZSTD WASM, synthetic storage only',results,passed:results.length-failed,failed},null,2))
 process.exit(failed?1:0)
}
