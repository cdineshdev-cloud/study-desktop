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
 const desktop=()=>document.querySelector('#desktop'),buttons=(scope)=>[...scope.querySelectorAll('.app-group-tile')],names=(scope)=>buttons(scope).map(b=>b.title),meta=()=>{const key=Object.keys(localStorage).find(k=>k.startsWith('study.desktop.app-groups.v1:'));assert.ok(key);return JSON.parse(localStorage.getItem(key)).groups},durable=async()=>await module.db.entries.toArray(),plain=(d,t)=>[...d.querySelectorAll('button')].find(b=>b.textContent.trim()===t),current=()=>active()
 const original=await durable();async function openNested(){const tile=await until(()=>desktop().querySelector('[data-file-id="folder"] .file-tile'));tile.dispatchEvent(new MouseEvent('dblclick',{bubbles:true}));return until(()=>current()?.dataset.entryId==='folder'&&current(),'nested Finder')}
 async function create(scope,label,member){if(scope===desktop())openDesktopActionsDOM();else await click('Create item',scope);await menu('Create App Group');const d=await until(dialog,'App Group editor');setValue(d.querySelector('input[aria-label="App Group name"]'),label);const c=d.querySelector('input[aria-label="'+member+'"]');assert.ok(c&&!c.disabled);c.click();assert.ok(c.checked);plain(d,'Create App Group').click();await until(()=>!dialog(),'saved');await until(()=>names(scope).includes(label),'tile '+label)}
 async function openGroup(scope,name){const b=await until(()=>buttons(scope).find(b=>b.title===name),'group tile '+name);b.click();return until(dialog,'group view '+name)}
 const move=(d,dir)=>[...d.querySelectorAll('button')].find(b=>{const label=b.getAttribute('aria-label')||b.textContent.trim();return label==='Move App Group '+dir||label==='Move '+dir});const stateNoOrder=g=>Object.fromEntries(g.map(x=>[x.id,x]));const nestedKeys=g=>g.filter(x=>x.parentId==='folder').map(x=>x.id)
 await test('actual sibling group reorder earlier/later, boundaries, membership and local metadata persistence',async()=>{await create(desktop(),'Root A','Settings');let w=await openNested();await create(w,'Nested X','Favourites');await closeActive();await create(desktop(),'Root B','Trash');w=await openNested();await create(w,'Nested Y','Shortcuts');await closeActive();await create(desktop(),'Root C','Pod');const before=meta();assert.deepEqual(before.map(x=>x.name),['Root A','Nested X','Root B','Nested Y','Root C']);assert.deepEqual(names(desktop()),['Root A','Root B','Root C']);console.log('GROUP_REORDER_BEFORE',JSON.stringify(before));const a=await openGroup(desktop(),'Root A');assert.ok(move(a,'earlier'),'earlier control missing');assert.ok(move(a,'earlier').disabled,'first sibling earlier disabled');assert.ok(!move(a,'later').disabled);await click('Close dialog',a);await until(()=>!dialog());let b=await openGroup(desktop(),'Root B');assert.ok(move(b,'earlier')&&!move(b,'earlier').disabled);move(b,'earlier').click();await until(()=>names(desktop()).join('|')==='Root B|Root A|Root C','earlier visual order');assert.deepEqual(meta().map(x=>x.name),['Root B','Nested X','Root A','Nested Y','Root C']);assert.deepEqual(stateNoOrder(meta()),stateNoOrder(before));assert.deepEqual(nestedKeys(meta()),nestedKeys(before));if(dialog()){b=dialog();assert.ok(move(b,'earlier').disabled);await click('Close dialog',b);await until(()=>!dialog())}let a2=await openGroup(desktop(),'Root A');assert.ok(move(a2,'later')&&!move(a2,'later').disabled);move(a2,'later').click();await until(()=>names(desktop()).join('|')==='Root B|Root C|Root A','later visual order');const after=meta();assert.deepEqual(after.map(x=>x.name),['Root B','Nested X','Root C','Nested Y','Root A']);assert.deepEqual(stateNoOrder(after),stateNoOrder(before));assert.deepEqual(nestedKeys(after),nestedKeys(before));if(dialog()){a2=dialog();assert.ok(move(a2,'later').disabled);await click('Close dialog',a2);await until(()=>!dialog())}w=await openNested();assert.deepEqual(names(w),['Nested X','Nested Y']);await closeActive();assert.deepEqual(names(desktop()),['Root B','Root C','Root A']);assert.deepEqual(meta(),after);assert.deepEqual(await durable(),original);console.log('GROUP_REORDER_AFTER',JSON.stringify(after));console.log('GROUP_REORDER_EXACT_MEMBERSHIP_DURABLE_PERSISTED',JSON.stringify({names:names(desktop()),nested:nestedKeys(after),sameRecords:true}))})
 }finally{console.log(JSON.stringify({results,passed:results.filter(x=>x.status==='PASS').length,failed:results.filter(x=>x.status==='FAIL').length}));dom.window.close();await rm(bundleDir,{recursive:true,force:true});process.exitCode=results.some(x=>x.status==='FAIL')?1:0}
