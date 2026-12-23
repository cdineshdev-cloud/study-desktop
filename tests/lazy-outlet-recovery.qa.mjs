import {openDesktopActionsDOM} from './desktop-actions-helper.mjs'
/** Actual React UI integration with synthetic JSDOM + fake IndexedDB. */
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {mkdtemp,rm,readFile} from 'node:fs/promises'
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
const until=async(fn,label='',ms=60000)=>{const start=Date.now();while(Date.now()-start<ms){const result=fn();if(result)return result;await sleep(25)}throw Error('Timed out waiting for '+label+'; visible: '+document.body.textContent.slice(-650))}
let module
const results=[]
async function test(name,fn){console.log('RUN',name);try{await fn();results.push({name,status:'PASS'});console.log('PASS',name)}catch(e){results.push({name,status:'FAIL',error:e.stack||String(e)});console.log('FAIL',name,e.message)}}
const button=(label,scope=document)=>scope.querySelector('button[aria-label="'+label+'"]')
const active=()=>document.querySelector('.window.active:not([hidden])')
const editor=()=>active()?.querySelector('.editor.tiptap')?.editor
async function click(label,scope=document){if(label==='Desktop actions'){openDesktopActionsDOM();await new Promise(r=>setTimeout(r,50));return}const b=await until(()=>{const x=button(label,scope);return x&&!x.disabled&&x},label);b.click();await sleep(45)}
async function menu(label){const item=await until(()=>[...document.querySelectorAll('[role=menuitem]')].find(el=>el.textContent===label),label);item.click();await sleep(45)}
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
async function backupPanel(){await click('Desktop actions');await menu('Backup & Restore');await until(dialog,'backup panel')}
try{
 console.log('Bundling actual React application and store')
 await build({stdin:{contents:"import './src/app/main';export * from './src/storage/store';export * from './src/shared/editor/drafts';",resolveDir:checkout,loader:'tsx',sourcefile:'qa-app-entry.tsx'},platform:'node',format:'esm',bundle:true,outfile:target,jsx:'automatic',logLevel:'error',plugins:[{name:'simulate-rejected-deferred-module',setup(build){
  build.onLoad({filter:/[\/]study-files\.tsx$/},async args=>{const raw=await readFile(args.path,'utf8'),token="const Editor=lazy(()=>import('../../shared/editor/editor'))";assert.ok(raw.includes(token));return {contents:raw.replace(token,"const Editor=lazy(()=>new Promise((_,reject)=>{globalThis.__rejectConceptEditor=reject}))"),loader:'tsx',resolveDir:dirname(args.path)}})
  build.onLoad({filter:/[\/]main\.tsx$/},async args=>{const raw=await readFile(args.path,'utf8'),token="const PortableBackupPanel=lazy(()=>import('../backup/portable-backup-panel').then(m=>({default:m.PortableBackupPanel})))";assert.ok(raw.includes(token));return {contents:raw.replace(token,"const PortableBackupPanel=lazy(()=>new Promise((_,reject)=>{globalThis.__rejectPortableBackup=reject}))"),loader:'tsx',resolveDir:dirname(args.path)}})
 }}]})
 module=await import(pathToFileURL(target).href)
 let folder,note,deck,card
 await test('Rejected Concept lazy module leaves another dirty note, desktop shell and committed library intact',async()=>{
  await until(()=>document.querySelector('#desktop .finder-desktop[role="region"]'),'desktop ready')
  const concept=module.fresh('concept','','Missing concept chunk');await module.put(concept);(await until(()=>button('Missing concept chunk — Concept'),'legacy concept tile')).dispatchEvent(new MouseEvent('dblclick',{bubbles:true,cancelable:true,detail:2}));const cwin=await until(()=>document.querySelector('[data-entry-id="'+concept.id+'"]'),'concept window');await until(()=>typeof globalThis.__rejectConceptEditor==='function','deferred concept import')
  const note=module.fresh('note','','Healthy dirty note');await module.put(note);(await until(()=>button('Healthy dirty note — Note'),'legacy note tile')).dispatchEvent(new MouseEvent('dblclick',{bubbles:true,cancelable:true,detail:2}));const nwin=await until(()=>document.querySelector('[data-entry-id="'+note.id+'"]'),'note window'),ed=await until(()=>nwin.querySelector('.editor.tiptap')?.editor,'actual note editor')
  let release,blocked=false;const gate=new Promise(r=>release=r),original=module.db.transaction
  module.db.transaction=function(...args){if(!blocked){blocked=true;return gate.then(()=>original.apply(this,args))}return original.apply(this,args)}
  try{
   ed.commands.setContent('<p>தமிழ் unsaved note across unavailable chunk</p>',{emitUpdate:true});const saving=module.flushAll();await until(()=>blocked,'delayed local write');assert.match(module.draft.get(note.id).html,/unsaved note/)
   globalThis.__rejectConceptEditor(new TypeError('Simulated offline lazy module fetch failure'))
   const fallback=await until(()=>cwin.querySelector('[role=alert][aria-label="Concept editor unavailable"]'),'isolated editor fallback')
   assert.match(fallback.textContent,/Reconnect/);assert.match(fallback.textContent,/Do not clear browser data/);assert.ok(document.getElementById('desktop'));assert.ok(nwin.isConnected&&cwin.isConnected);assert.equal(nwin.querySelector('.editor.tiptap')?.editor,ed);assert.match(ed.getHTML(),/unsaved note/);assert.match(module.draft.get(note.id).html,/unsaved note/)
   release();await saving;await until(()=>nwin.querySelector('.save-note')?.textContent.includes('Saved locally'),'saved after isolated rejection');assert.match((await module.db.entries.get(note.id)).html,/தமிழ் unsaved note/);assert.equal(await module.db.entries.count(),2);assert.ok(await module.db.entries.get(concept.id))
  }finally{release();module.db.transaction=original}
  // The failed window's title remains available and the ordinary close path works.
  const title=cwin.querySelector('input[aria-label="Concept title"]');assert.ok(title);setValue(title,'Concept still recoverable');await module.flushAll();assert.equal((await module.db.entries.get(concept.id)).name,'Concept still recoverable')
  await click('Close window',cwin);await until(()=>!cwin.isConnected,'failed concept closed');assert.ok(nwin.isConnected);assert.equal(nwin.querySelector('.editor.tiptap')?.editor,ed)
 })
 await test('Rejected portable backup lazy module keeps modal legacy export and existing dirty note available',async()=>{
  const nwin=await until(active,'healthy window'),noteId=nwin.dataset.entryId,ed=await until(()=>nwin.querySelector('.editor.tiptap')?.editor,'note editor');assert.ok(ed)
  await backupPanel();const modal=dialog();await until(()=>typeof globalThis.__rejectPortableBackup==='function','deferred backup module')
  let release,blocked=false;const gate=new Promise(r=>release=r),original=module.db.transaction;module.db.transaction=function(...args){if(!blocked){blocked=true;return gate.then(()=>original.apply(this,args))}return original.apply(this,args)}
  try{
   ed.commands.setContent('<p>தமிழ் latest note during unavailable backup</p>',{emitUpdate:true});const saving=module.flushAll();await until(()=>blocked,'delayed note write')
   globalThis.__rejectPortableBackup(new TypeError('Simulated missing offline backup chunk'))
   await until(()=>modal.querySelector('[role=alert][aria-label="Portable backup tools unavailable"]'),'isolated backup fallback');assert.ok(modal.isConnected&&nwin.isConnected);assert.equal(nwin.querySelector('.editor.tiptap')?.editor,ed);assert.match(module.draft.get(noteId).html,/latest note/);assert.ok(button('Export JSON backup',modal));assert.equal(button('Export JSON backup',modal).disabled,false)
   release();await saving;assert.match((await module.db.entries.get(noteId)).html,/latest note/);assert.equal(await module.db.entries.count(),2)
   await click('Export JSON backup',modal);await until(()=>downloaded?.blob&&downloaded.filename.endsWith('.json'),'legacy backup remains usable');const data=JSON.parse(await downloaded.blob.text());assert.equal(data.entries.length,2);assert.match(data.entries.find(x=>x.id===noteId).html,/latest note/)
  }finally{release();module.db.transaction=original}
 })
}finally{
 module?.db.close();dom.window.close();await rm(bundleDir,{recursive:true,force:true})
 const failed=results.filter(x=>x.status==='FAIL').length
 console.log(JSON.stringify({environment:'Actual React UI + jsdom/fake-indexeddb; synthetic origin and files only',results,passed:results.length-failed,failed},null,2))
 if(failed)process.exitCode=1
 // Application export uses 30s Blob cleanup; synthetic process can end now.
 process.exit(failed||results.length!==2?1:0)
}
