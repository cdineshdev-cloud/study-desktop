import {openNewFilesDOM,openDesktopActionsDOM,openDesktopSpotlightDOM,openSettingsTileDOM} from './desktop-actions-helper.mjs'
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
Object.defineProperty(navigator,'locks',{value:{request:(_name,_opts,fn)=>Promise.resolve(fn({name:_name}))}})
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
const until=async(fn,label='',ms=10000)=>{const start=Date.now();while(Date.now()-start<ms){const result=fn();if(result)return result;await sleep(25)}throw Error('Timed out waiting for '+label+'; visible: '+document.body.textContent.slice(-650))}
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
try{
 console.log('Bundling actual React application and store')
 await build({stdin:{contents:"export * from './src/storage/store';export * from './src/shared/editor/drafts';export const startApp=()=>import('./src/app/main');",resolveDir:checkout,loader:'tsx',sourcefile:'qa-app-entry.tsx'},platform:'node',format:'esm',bundle:true,outfile:target,jsx:'automatic',logLevel:'error'})
 module=await import(pathToFileURL(target).href)



 const base={updated:1700000000000,order:1,parentId:''},folder={...base,id:'folder',type:'folder',name:'Nested'},rootFile={...base,id:'file',type:'notes',name:'Root notes'},nestedFile={...base,id:'nested-file',parentId:'folder',type:'notes',name:'Nested notes'};await module.db.open();await module.db.entries.bulkPut([folder,rootFile,nestedFile]);await module.db.preferences.put({...module.prefs});module.db.close();await module.startApp();await until(()=>document.querySelector('#desktop .finder-desktop[role="region"]'),'cold startup')
 const desktop=()=>document.querySelector('#desktop'),buttons=(scope)=>[...scope.querySelectorAll('.app-group-tile')],names=(scope)=>buttons(scope).map(b=>b.querySelector('.app-group-tile-name')?.textContent?.trim()??b.title),meta=()=>{const key=Object.keys(localStorage).find(k=>k.startsWith('study.desktop.app-groups.v1:'));assert.ok(key);return JSON.parse(localStorage.getItem(key)).groups},durable=async()=>await module.db.entries.toArray(),plain=(d,t)=>[...d.querySelectorAll('button')].find(b=>b.textContent.trim()===t),current=()=>active()
 const original=await durable();async function openNested(){const tile=await until(()=>desktop().querySelector('[data-file-id="folder"] .file-tile'));tile.dispatchEvent(new MouseEvent('dblclick',{bubbles:true}));return until(()=>current()?.dataset.entryId==='folder'&&current(),'nested Finder')}
 async function createEmpty(scope,label){if(scope===desktop())openDesktopActionsDOM();else await click('Create item',scope);await menu('Create App Group');const d=await until(dialog,'New App Group dialog');assert.equal(d.querySelectorAll('input[type="checkbox"]').length,0,'empty group creator must have no checkboxes');assert.ok(!/shortcut/i.test(d.textContent||''),'no shortcut wording in group creator');setValue(d.querySelector('input[aria-label="App Group name"]'),label);plain(d,'Create').click();await until(()=>!dialog(),'saved');await until(()=>names(scope).includes(label),'tile '+label)}
 async function openGroup(scope,name){const b=await until(()=>buttons(scope).find(b=>b.getAttribute('aria-label')==='Open '+name),'group tile '+name);b.click();return until(dialog,'group view '+name)}
 await test('default System group at top-left, empty creation, inline Pencil rename, safe delete, zero shortcut wording and db.assets backup mirror',async()=>{
  await until(()=>names(desktop()).includes('System'),'default System group created')
  const sys=meta().find(g=>g.name==='System');assert.ok(sys&&sys.parentId==='');assert.deepEqual(sys.pos,{x:14,y:14});assert.equal(sys.shortcuts.length,6)
  await createEmpty(desktop(),'Root A');let w=await openNested();await createEmpty(w,'Nested X');await closeActive();await createEmpty(desktop(),'Root B')
  const before=meta();assert.deepEqual(names(desktop()),['System','Root A','Root B'])
  const a=await openGroup(desktop(),'Root A');assert.ok(button('Rename group',a),'Pencil rename button present');assert.ok(button('Delete group',a),'Trash delete button present');assert.ok(!/Move earlier|Move later|local to this device/i.test(a.textContent||''),'legacy buttons removed');assert.ok(!/shortcut/i.test((a.textContent||'').replace(/\bShortcuts\b/g,'')),'no shortcut wording')
  await click('Rename group',a);setValue(a.querySelector('input[aria-label="App Group name"]'),'Root Renamed');await click('Save name',a);await until(()=>names(desktop()).includes('Root Renamed'),'renamed tile');await click('Close dialog',a);await until(()=>!dialog())
  const sysPopup=await openGroup(desktop(),'System');await click('Delete group',sysPopup);await until(()=>/All 6 items inside will move back outside first/i.test(sysPopup.textContent||''),'safe release warning');plain(sysPopup,'Delete').click();await until(()=>!dialog(),'deleted System group')
  await until(()=>!names(desktop()).includes('System'),'System tile removed');assert.ok(desktop().querySelector('.desktop-system-shortcuts'),'all 6 system apps returned outside safely')
  await module.db.open();let parsed
  const deadline=Date.now()+4000;while(Date.now()<deadline){const a=await module.db.assets.get('study-desktop-app-groups-v1');if(a){const p=JSON.parse(await a.blob.text());if(p.groups.some(g=>g.name==='Root Renamed')&&p.groups.some(g=>g.name==='Nested X')&&!p.groups.some(g=>g.name==='System')){parsed=p;break}}await sleep(40)}
  assert.ok(parsed,'App Groups mirrored in db.assets backup slot with latest state')
  assert.deepEqual(await durable(),original);console.log('GROUP_REDESIGN_PERSISTED',JSON.stringify({names:names(desktop()),backupGroups:parsed.groups.map(g=>g.name),sameRecords:true}))
 })
 }finally{console.log(JSON.stringify({results,passed:results.filter(x=>x.status==='PASS').length,failed:results.filter(x=>x.status==='FAIL').length}));dom.window.close();await rm(bundleDir,{recursive:true,force:true});process.exitCode=results.some(x=>x.status==='FAIL')?1:0}
