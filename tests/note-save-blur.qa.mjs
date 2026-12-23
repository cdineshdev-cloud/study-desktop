import {openDesktopActionsDOM} from './desktop-actions-helper.mjs'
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
 await build({stdin:{contents:"import React,{useState} from 'react';import {createRoot} from 'react-dom/client';import Notes from './src/features/notes/notes-collection';import {init,fresh,put} from './src/storage/store';export * from './src/storage/store';await init();export const owner=fresh('notes','','QA Notes');await put(owner);function App(){const [childId,setChildId]=useState<string>();return <Notes id={owner.id} childId={childId} onOpenChild={setChildId}/>};createRoot(document.getElementById('root')!).render(<App/>);",resolveDir:checkout,loader:'tsx',sourcefile:'qa-note-blur-save.tsx'},platform:'node',format:'esm',bundle:true,outfile:target,jsx:'automatic',logLevel:'error'})
 module=await import(pathToFileURL(target).href)
 const ed=()=>document.querySelector('.editor.tiptap')?.editor
 await test('Final editor transaction delivered during Save blur is included in durable note HTML (synthetic composition-like event)',async()=>{
  await click('New note');await until(ed,'Editor')
  setValue(document.querySelector('[aria-label="Note title"]'),'Tamil final transaction')
  ed().commands.setContent('<p>Before blur தமிழ்</p>',{emitUpdate:true})
  const surface=document.querySelector('.editor.tiptap');surface.focus();assert.equal(document.activeElement,surface)
  let delivered=false
  const expected='<p>Final தமிழ் எழுத்து <strong>exact</strong></p>'
  surface.addEventListener('blur',()=>{ed().commands.setContent(expected,{emitUpdate:true});delivered=true;assert.equal(ed().getHTML(),expected)},{once:true})
  assert.equal(module.kids(module.owner.id).length,0);assert.equal(await module.db.entries.count(),1)
  // Directly invoke actual Save while editor still focused, as an Island
  // save/keyboard/programmatic action may do; Save itself blurs the editor.
  const save=await until(()=>{const b=button('Save note');return b&&!b.disabled&&b},'Save enabled',5000);save.click()
  await until(()=>document.querySelector('.notes-reading'),'saved reader',5000)
  assert.equal(delivered,true,'Save really delivered final blur transaction')
  const row=module.kids(module.owner.id)[0]
  assert.equal((await module.db.entries.get(row.id)).html,expected,'durable HTML includes final blur transaction')
  assert.equal(module.unsaved(),false)
 })
 await test('Failed explicit Save retains the final blur transaction and deliberate retry commits the exact same HTML',async()=>{
  const row=module.kids(module.owner.id)[0],before=await module.db.entries.get(row.id)
  await click('Edit note');await until(ed,'editor reopened')
  ed().commands.setContent('<p>Intermediate change</p>',{emitUpdate:true})
  const surface=document.querySelector('.editor.tiptap'),expected='<p>தமிழ் retry <em>final</em></p>'
  surface.focus();assert.equal(document.activeElement,surface)
  let delivered=false;surface.addEventListener('blur',()=>{ed().commands.setContent(expected,{emitUpdate:true});delivered=true},{once:true})
  const put=module.db.entries.put;module.db.entries.put=async()=>{throw Error('Synthetic durable write refusal')}
  try{const save=await until(()=>{const b=button('Save note');return b&&!b.disabled&&b},'retry Save enabled',5000);save.click();await until(()=>document.querySelector('[role=alert].notes-error')?.textContent.includes('Synthetic durable write refusal'),'retained save error',5000)}
  finally{module.db.entries.put=put}
  assert.equal(delivered,true);assert.equal(ed().getHTML(),expected);assert.deepEqual(await module.db.entries.get(row.id),before);assert.equal(module.unsaved(),true)
  await click('Save note');await until(()=>document.querySelector('.notes-reading'),'retry reader',5000)
  assert.equal((await module.db.entries.get(row.id)).html,expected);assert.equal(module.kids(module.owner.id).length,1);assert.equal(module.unsaved(),false)
 })
 await test('Cancel after final editor transaction leaves the committed note unchanged',async()=>{
  const row=module.kids(module.owner.id)[0],before=await module.db.entries.get(row.id)
  await click('Edit note');await until(ed,'editor reopened')
  ed().commands.setContent('<p>Unsaved before final input</p>',{emitUpdate:true})
  const surface=document.querySelector('.editor.tiptap');surface.focus()
  let delivered=false;surface.addEventListener('blur',()=>{ed().commands.setContent('<p>தமிழ் discard final</p>',{emitUpdate:true});delivered=true},{once:true});surface.blur()
  assert.equal(delivered,true);assert.equal(module.unsaved(),true);assert.deepEqual(await module.db.entries.get(row.id),before)
  window.confirm=()=>true;await click('Cancel note editing');await until(()=>document.querySelector('.notes-reading'),'cancel reader',5000)
  assert.deepEqual(await module.db.entries.get(row.id),before);assert.equal(module.unsaved(),false);assert.equal(module.kids(module.owner.id).length,1)
 })
}finally{console.log(JSON.stringify(results,null,2));module?.db.close();dom.window.close();await rm(bundleDir,{recursive:true,force:true});process.exit(results.some(r=>r.status==='FAIL')?1:0)}
