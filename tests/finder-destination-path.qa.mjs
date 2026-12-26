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
Object.defineProperty(navigator,'locks',{value:{request:(_name,_opts,fn)=>Promise.resolve(fn({name:_name}))}})
dom.window.HTMLElement.prototype.scrollIntoView=function(){}
if(!dom.window.Range.prototype.getClientRects)dom.window.Range.prototype.getClientRects=function(){return []}
if(!dom.window.Range.prototype.getBoundingClientRect)dom.window.Range.prototype.getBoundingClientRect=function(){return new DOMRect()}
if(!dom.window.document.elementFromPoint)dom.window.document.elementFromPoint=()=>document.body
if(!dom.window.HTMLDialogElement.prototype.showModal)dom.window.HTMLDialogElement.prototype.showModal=function(){this.setAttribute('open','')}
if(!dom.window.HTMLDialogElement.prototype.close)dom.window.HTMLDialogElement.prototype.close=function(){this.removeAttribute('open');this.dispatchEvent(new Event('close'))}
set('FileReader',class{ async readAsDataURL(blob){try{this.result='data:'+blob.type+';base64,'+Buffer.from(await blob.arrayBuffer()).toString('base64');this.onload?.()}catch(e){this.error=e;this.onerror?.()}}})
set('innerWidth',1280);set('innerHeight',800);dom.window.innerWidth=1280;dom.window.innerHeight=800
const media=q=>({matches:innerWidth<=650&&/max-width|pointer:coarse/.test(q||''),addEventListener(){},removeEventListener(){},addListener(){},removeListener(){}})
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
function setValue(input,value){const proto=input.tagName==='TEXTAREA'?dom.window.HTMLTextAreaElement.prototype:input.tagName==='SELECT'?dom.window.HTMLSelectElement.prototype:dom.window.HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(proto,'value').set.call(input,value);input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}))}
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
 await build({stdin:{contents:"import './src/app/main';export * from './src/storage/store';export * from './src/shared/editor/drafts';",resolveDir:checkout,loader:'tsx',sourcefile:'qa-app-entry.tsx'},platform:'node',format:'esm',bundle:true,outfile:target,jsx:'automatic',logLevel:'error'})
 module=await import(pathToFileURL(target).href)
 await test('Nested Move destination path disambiguation and deleted-choice safety',async()=>{
  await until(()=>document.querySelector('#desktop .finder-desktop[role="region"]'),'desktop ready')
  const row=(id,parentId,name,type='folder',extra={})=>({id,parentId,name,type,updated:1,order:1,...extra})
  const source=row('source','','Move source'),sourceChild=row('source-child','source','Preserve child','notes')
  const a=row('cyber','','Cyber Security'),b=row('foundation','cyber','தமிழ் Foundation'),c=row('cyber-module','foundation','Module 1'),d=row('network','','Networking'),e=row('net-module','network','Module 1')
  await module.put(source,sourceChild,a,b,c,d,e)
  const tile=await until(()=>button('Move source — Folder'),'source folder')
  tile.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:20,clientY:100}))
  await menu('Move to…')
  const picker=await until(()=>dialog()?.querySelector('input[aria-label="Search destination folders"]'),'destination search')
  const labels=()=>[...dialog().querySelectorAll('.finder-destination-list button')].map(b=>b.textContent)
  setValue(picker,'Module 1');await until(()=>labels().length===2,'original terminal-name matches')
  setValue(picker,'Desktop');await until(()=>labels().length===1&&labels()[0].includes('DesktopRoot'),'Desktop name matches only root')
  setValue(picker,'Cyber Security → தமிழ் Foundation → Module 1')
  await sleep(100)
  assert.equal(labels().length,1,'Nested path must narrow two identically named folders: '+JSON.stringify(labels()))
  assert.match(labels()[0],/Cyber Security/)
  dialog().querySelector('.finder-destination-list button').click()
  await sleep(50)
  assert.equal(dialog().querySelector('input[name=destination]').value,'cyber-module')
  // Simulate a committed mutation while the dialog is open using disposable
  // IndexedDB only. No production records or protected storage format touched.
  await module.put({...module.get('cyber-module'),trash:Date.now()})
  await module.purge('cyber-module')
  await until(()=>!labels().length,'removed destination filtered')
  assert.match(dialog().textContent,/Selected destination unavailable/)
  await submit('Move')
  await until(()=>dialog()?.textContent.includes('The source or destination changed. Choose an available folder.')&&module.get('source').parentId==='','revalidation refuses stale target')
  assert.equal(module.get('source-child').parentId,'source')
  setValue(picker,'Networking / Module 1')
  await until(()=>labels().length===1,'second nested target')
  assert.match(labels()[0],/Networking/)
  dialog().querySelector('.finder-destination-list button').click();await sleep(50)
  await submit('Move');await until(()=>!dialog(),'move completed')
  assert.equal(module.get('source').parentId,'net-module')
  assert.equal(module.get('source-child').parentId,'source')
  assert.equal((await module.db.entries.get('source')).parentId,'net-module')
  assert.equal((await module.db.entries.get('source-child')).parentId,'source')
 })
 await test('Bulk Move rejects a missing source rather than silently moving the surviving subset',async()=>{
  const row=(id,name)=>({id,parentId:'',name,type:'folder',updated:1,order:1})
  await module.put(row('bulk-a','Bulk A'),row('bulk-b','Bulk B'))
  const a=await until(()=>button('Bulk A — Folder'),'first synthetic source'),b=await until(()=>button('Bulk B — Folder'),'second synthetic source')
  a.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:20,clientY:100}));await menu('Select')
  await until(()=>a.getAttribute('aria-checked')==='true','first selected')
  b.click();await until(()=>b.getAttribute('aria-checked')==='true','second selected')
  await click('Selected item actions',document.querySelector('#desktop .finder-desktop'));await menu('Move to…')
  const picker=await until(()=>dialog()?.querySelector('input[aria-label="Search destination folders"]'),'bulk destination search')
  setValue(picker,'Networking / Module 1')
  const dest=await until(()=>[...(dialog()?.querySelectorAll('.finder-destination-list button')??[])].find(b=>b.querySelector('span')?.firstChild?.textContent==='Module 1'&&b.textContent.includes('Networking')),'bulk destination');dest.click();await sleep(50)
  assert.equal(dialog().querySelector('input[name=destination]').value,'net-module')
  await module.put({...module.get('bulk-b'),trash:Date.now()});await module.purge('bulk-b')
  await submit('Move')
  await until(()=>dialog()?.textContent.includes('The source or destination changed. Choose an available folder.'),'bulk missing source refuses entire move')
  assert.equal(module.get('bulk-a').parentId,'');assert.equal((await module.db.entries.get('bulk-a')).parentId,'')
  assert.equal(module.get('bulk-b'),undefined);assert.equal(await module.db.entries.get('bulk-b'),undefined)
  await click('Cancel',dialog());await until(()=>!dialog(),'bulk dialog canceled')
 })
}finally{module?.db.close();dom.window.close();await rm(bundleDir,{recursive:true,force:true})}
console.log(JSON.stringify(results,null,2));process.exit(results.every(x=>x.status==='PASS')?0:1)
