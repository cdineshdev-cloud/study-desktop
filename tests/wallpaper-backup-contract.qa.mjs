import {openDesktopActionsDOM,openSettingsTileDOM} from './desktop-actions-helper.mjs'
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
const simulateReload=()=>locks.clear() // Browser navigation releases Web Locks.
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
const revokeUrl=URL.revokeObjectURL.bind(URL);URL.revokeObjectURL=url=>{revokeUrl(url)}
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
async function click(label,scope=document){if(label==='Desktop actions'){openDesktopActionsDOM();await new Promise(r=>setTimeout(r,50));return}const b=await until(()=>{const x=button(label,scope);return x&&!x.disabled&&x},label);b.click();await sleep(45)}
async function menu(label){const item=await until(()=>[...document.querySelectorAll('[role=menuitem]')].find(el=>el.textContent===label),label);item.click();await sleep(45)}
const dialog=()=>document.querySelector('dialog[open]')
function setValue(input,value){const proto=input.tagName==='TEXTAREA'?dom.window.HTMLTextAreaElement.prototype:dom.window.HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(proto,'value').set.call(input,value);input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}))}
async function submit(text){const d=await until(dialog,'dialog');const b=await until(()=>[...d.querySelectorAll('button')].find(x=>x.textContent===text&&!x.disabled),text);b.click();await sleep(60)}
async function selectFile(file){
 const pick=await until(()=>document.querySelector('input[type=file]'),'file picker')
 Object.defineProperty(pick,'files',{value:[file],configurable:true})
 pick.dispatchEvent(new Event('change',{bubbles:true}));await sleep(60)
}
async function backupPanel(){await click('Desktop actions');await openSettingsTileDOM('Backup & Restore',until);await until(dialog,'backup panel')}
const imageBytes=pngFixture()
const allModules=[]
let reloadBundle
async function freshStore(label){
 if(!reloadBundle){reloadBundle=join(bundleDir,'reload.mjs');await build({stdin:{contents:"export * from './src/storage/store';export * from './src/storage/library-pointer';export {wallpaper} from './src/shared/common';",resolveDir:checkout,loader:'tsx',sourcefile:'qa-portable-reload-entry.tsx'},bundle:true,platform:'node',format:'esm',outfile:reloadBundle,logLevel:'error'})}
 const m=await import(pathToFileURL(reloadBundle).href+'?'+label);allModules.push(m);return m
}
const panel=()=>dialog()
async function portableReady(){await until(()=>button('Export Study Desktop backup',panel()),'portable backup panel loaded')}
try{
 const exactWebp=await installWebpFixture(checkout)
 await build({stdin:{contents:"import './src/app/main';export * from './src/storage/store';export * from './src/backup/portable-backup';export {wallpaper} from './src/shared/common';",resolveDir:checkout,loader:'tsx',sourcefile:'qa-portable-app-entry.tsx'},platform:'node',format:'esm',bundle:true,outfile:target,jsx:'automatic',logLevel:'error'})
 module=await import(pathToFileURL(target).href);allModules.push(module)
 const presets=['Lake','Midnight','Ocean','Blue Glass','Flower Meadow','Sand','Paper']
 async function openWallpapers(){
  await click('Desktop actions');await openSettingsTileDOM('Wallpapers',until)
  return until(()=>dialog()?.getAttribute('aria-label')==='Wallpapers'&&dialog(),'Wallpapers dialog')
 }
 async function selectWallpaper(name){
  const d=await openWallpapers(),radio=d.querySelector('input[name=wall][value='+JSON.stringify(name)+']')
  assert.ok(radio);radio.click();await submit('Apply');await until(()=>!d.isConnected,'wallpaper applied')
 }
 async function exportArchive(){
  await backupPanel();await portableReady();downloaded=undefined
  await click('Export Study Desktop backup',panel())
  const archive=await until(()=>downloaded?.filename?.endsWith('.dc')&&downloaded.blob,'wallpaper archive',120000)
  await click('Close dialog',panel());await until(()=>!panel(),'backup closed')
  return archive
 }
 async function verifyArchive(selected,custom){
  await selectWallpaper(selected)
  assert.equal(await module.db.assets.count(),custom?1:0)
  const archive=await exportArchive(),prepared=await module.preparePortableImport(archive,new AbortController().signal,()=>{})
  try{
   assert.equal(prepared.report.verified,true)
   const prefs=await prepared.stage.get('preferences','prefs')
   assert.equal(prefs.wall,selected);if(custom)assert.equal(prefs.custom,custom.id);else assert.ok(!prefs.custom)
   assert.equal(prepared.report.counts.assets,custom?1:0)
   if(custom){
    const asset=await prepared.stage.getAsset(custom.id)
    assert.equal(asset.blob.type,'image/webp')
    assert.deepEqual(new Uint8Array(await asset.blob.arrayBuffer()),custom.bytes)
   }
   console.log('WALLPAPER_ARCHIVE',JSON.stringify({selected,archiveBytes:archive.size,assets:prepared.report.counts.assets}))
  }finally{await prepared.stage.dispose()}
  return archive
 }
 let custom
 await test('Each built-in preset exports its selection but zero binary wallpaper assets',async()=>{
  await until(()=>document.querySelector('#desktop .finder-desktop[role="region"]'),'desktop ready')
  const d=await openWallpapers()
  assert.deepEqual([...d.querySelectorAll('input[name=wall]')].map(x=>x.value),presets)
  await click('Cancel',d);await until(()=>!d.isConnected,'cancelled')
  for(const selected of presets)await verifyArchive(selected)
 })
 await test('Duplicate custom image upload retains one pixel-exact canonical WebP',async()=>{
  async function upload(){
   const d=await openWallpapers();await click('Upload & apply image',d)
   await selectFile(new File([imageBytes],'wallpaper-fixture.png',{type:'image/png'}))
   await until(()=>!d.isConnected,'custom wallpaper saved')
   return module.db.preferences.get('prefs')
  }
  const prefs=await upload(),id=prefs.custom
  assert.equal(prefs.wall,'Custom');assert.ok(id);assert.equal(await module.db.assets.count(),1)
  const asset=await module.db.assets.get(id);await exactWebp(imageBytes,asset.blob)
  custom={id,bytes:new Uint8Array(await asset.blob.arrayBuffer())}
  assert.equal((await upload()).custom,id);assert.equal(await module.db.assets.count(),1)
 })
 await test('All seven built-ins and Custom export the same single retained custom asset',async()=>{
  assert.ok(custom)
  for(const selected of [...presets,'Custom'])await verifyArchive(selected,custom)
 })
 await test('Restore preserves built-in selection, retained custom bytes, and previous library',async()=>{
  assert.ok(custom)
  const archive=await verifyArchive('Flower Meadow',custom)
  const candidate=await module.preparePortableImport(archive,new AbortController().signal,()=>{})
  const previous=module.db;assert.equal(candidate.report.verified,true)
  await module.confirmPortableReplace(candidate,new AbortController().signal)
  simulateReload()
  const fresh=await freshStore('wallpaper-reopened');await fresh.init()
  assert.equal(fresh.prefs.wall,'Flower Meadow');assert.equal(fresh.prefs.custom,custom.id)
  assert.equal(await fresh.db.assets.count(),1);assert.equal(await previous.assets.count(),1)
  const url=await fresh.wallpaper(custom.id);assert.ok(url)
  assert.deepEqual(new Uint8Array(await blobs.get(url).arrayBuffer()),custom.bytes)
  URL.revokeObjectURL(url)
 })
}finally{
 for(const m of allModules)try{m.db.close()}catch{}
 dom.window.close();await rm(bundleDir,{recursive:true,force:true})
 const failed=results.filter(x=>x.status==='FAIL').length
 console.log(JSON.stringify({environment:'Actual React UI + fake IndexedDB/jsdom + real local ZSTD WASM, synthetic storage only',results,passed:results.length-failed,failed},null,2))
 process.exit(failed?1:0)
}
