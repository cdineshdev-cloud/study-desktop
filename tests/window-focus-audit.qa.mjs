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
let phoneMode=false;const media=q=>({matches:phoneMode&&/max-width|pointer:coarse/.test(q||''),addEventListener(){},removeEventListener(){},addListener(){},removeListener(){}})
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
async function click(label,scope=document){const b=await until(()=>{const x=button(label,scope);return x&&!x.disabled&&x},label);b.click();await sleep(45)}
async function menu(label){const item=await until(()=>[...document.querySelectorAll('[role=menuitem]')].find(el=>el.textContent===label),label);item.click();await sleep(45)}
const dialog=()=>document.querySelector('dialog[open]')
function setValue(input,value){const proto=input.tagName==='TEXTAREA'?dom.window.HTMLTextAreaElement.prototype:dom.window.HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(proto,'value').set.call(input,value);input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}))}
async function submit(text){const d=await until(dialog,'dialog');const b=await until(()=>[...d.querySelectorAll('button')].find(x=>x.textContent===text&&!x.disabled),text);b.click();await sleep(60)}
async function create(kind,name,root=false){
 await sleep(250)
 if(kind==='Note'){
  const parentId=root?'':active()?.getAttribute('data-entry-id')||'';
  const row=module.fresh('note',parentId,name);await module.put(row);
  const tile=await until(()=>document.querySelector('[data-file-id="'+row.id+'"] .file-tile'),'legacy note fixture tile');tile.click();
  await until(()=>active()?.getAttribute('data-entry-id')===row.id,'legacy note open');return;
 }
 const parent=root?document:await until(active,'active folder')
 await click(root?'Create or manage desktop':'Create item',parent)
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
async function backupPanel(){await click('Create or manage desktop');await menu('Backup & Restore');await until(dialog,'backup panel')}
try{
 console.log('Bundling actual React application and store')
 await build({stdin:{contents:"import './src/app/main';export * from './src/storage/store';export * from './src/shared/editor/drafts';",resolveDir:checkout,loader:'tsx',sourcefile:'qa-app-entry.tsx'},platform:'node',format:'esm',bundle:true,outfile:target,jsx:'automatic',logLevel:'error'})
 module=await import(pathToFileURL(target).href)

 const current=()=>active()?.getAttribute('aria-label')||null
 const focusInfo=()=>{const e=document.activeElement;return {tag:e?.tagName,aria:e?.getAttribute('aria-label'),active:current(),hidden:!!e?.closest('[hidden]'),insideActive:!!active()?.contains(e),connected:e?.isConnected}}
 await test('Desktop keyboard close of active window restores focus to remaining active window',async()=>{
  await until(()=>button('Create or manage desktop'),'ready')
  const a=module.fresh('folder','','Focus A'),b=module.fresh('folder','','Focus B');await module.put(a,b)
  await click('Focus A — Folder',document.querySelector('#desktop'));await until(()=>current()==='Focus A','A open')
  await click('Focus B — Folder',document.querySelector('#desktop'));await until(()=>current()==='Focus B','B open')
  const win=active(),close=button('Close window',win);close.focus();assert.equal(document.activeElement,close);close.click();await until(()=>!win.isConnected&&current()==='Focus A','B closed, A restored')
  await sleep(80);console.log('DESKTOP_CLOSE_FOCUS',JSON.stringify(focusInfo()));assert.ok(active()?.contains(document.activeElement),'focus must move to remaining active window')
 })
 await test('Mobile keyboard minimize hides active window, restores focus to desktop or Dock',async()=>{
  phoneMode=true;set('innerWidth',390);set('innerHeight',844);dom.window.innerWidth=390;dom.window.innerHeight=844;window.dispatchEvent(new Event('resize'));await sleep(100)
  const win=await until(active,'mobile A open'),min=win.querySelector('.phone-minimize');assert.ok(min);min.focus();assert.equal(document.activeElement,min);min.click();await until(()=>!active(),'A minimized');await sleep(80)
  console.log('MOBILE_MIN_FOCUS',JSON.stringify(focusInfo()));assert.ok(!document.activeElement.closest('[hidden]')&&(document.querySelector('#dock-shell')?.contains(document.activeElement)||document.querySelector('#desktop')?.contains(document.activeElement)),'focus must reach visible desktop or Dock')
 })
 await test('Mobile keyboard close of last window restores focus to desktop',async()=>{
  await click('Show Focus A',document.querySelector('#dock'));await until(()=>current()==='Focus A','A restored');const win=active(),close=win.querySelector('.phone[aria-label="Close window"]');close.focus();close.click();await until(()=>!win.isConnected,'last close');await sleep(80)
  console.log('MOBILE_LAST_CLOSE_FOCUS',JSON.stringify(focusInfo()));assert.ok(document.querySelector('#desktop').contains(document.activeElement),'focus must restore to visible desktop')
 })
 await test('Mixed touch/keyboard: after long-press menu Escape, first keyboard activation restores Dock window',async()=>{
  await click('Focus A — Folder',document.querySelector('#desktop'));await until(()=>current()==='Focus A','A open')
  await click('Minimize window',active());await until(()=>!active(),'A minimized')
  await click('Focus B — Folder',document.querySelector('#desktop'));await until(()=>current()==='Focus B','B open')
  await click('Show open windows',document.querySelector('#dock-shell'))
  const target=button('Show Focus A',document.querySelector('#dock'));assert.ok(target)
  const synth=(type,x,y)=>{const e=new MouseEvent(type,{bubbles:true,cancelable:true,clientX:x,clientY:y,button:0});Object.defineProperties(e,{pointerId:{value:7},pointerType:{value:'touch'},isPrimary:{value:true}});target.dispatchEvent(e)}
  synth('pointerdown',30,800);await until(()=>document.querySelector('.dock-context-menu'),'long press context');synth('pointerup',30,800)
  document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));await until(()=>!document.querySelector('.dock-context-menu'),'menu dismissed')
  assert.equal(document.activeElement,target);target.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true,detail:0}));await sleep(80)
  console.log('LONGPRESS_KEYBOARD_ACTIVATION',JSON.stringify({active:current(),focused:document.activeElement?.getAttribute('aria-label'),dockHidden:document.querySelector('#dock').hidden}))
  assert.equal(current(),'Focus A','keyboard click after dismissed touch menu must restore on first activation')
 })

 await test('Closing a slow-saving window never steals a newer focus in another open window',async()=>{
  phoneMode=false;set('innerWidth',1280);set('innerHeight',800);dom.window.innerWidth=1280;dom.window.innerHeight=800;window.dispatchEvent(new Event('resize'));await sleep(100)
  await create('Note','Slow focus QA',true);const row=[...module.items.values()].find(x=>x.name==='Slow focus QA'),win=active();assert.ok(row&&win)
  let release;const gate=new Promise(r=>release=r),original=module.db.transaction;let delayed=false
  module.db.transaction=function(...args){if(!delayed){delayed=true;return gate.then(()=>original.apply(this,args))}return original.apply(this,args)}
  try{
   module.schedule(row.id,{html:'<p>Pending close save</p>'});const close=button('Close window',win);close.focus();close.click();await until(()=>delayed,'close write blocked')
   const other=document.querySelector('.window[aria-label="Focus B"]'),newFocus=button('Create item',other);assert.ok(newFocus);newFocus.focus();await until(()=>current()==='Focus B','user moved focus to other window')
   release();await until(()=>!win.isConnected,'slow window closed');await sleep(80)
   assert.equal(document.activeElement,newFocus,'close completion must not steal newer focus');assert.equal(module.get(row.id).html,'<p>Pending close save</p>')
  }finally{release();module.db.transaction=original}
 })

}finally{
 module?.db.close();dom.window.close();await rm(bundleDir,{recursive:true,force:true})
 const failed=results.filter(x=>x.status==='FAIL').length
 console.log(JSON.stringify({environment:'Actual React UI + jsdom/fake-indexeddb; synthetic origin and files only',results,passed:results.length-failed,failed},null,2))
 if(failed)process.exitCode=1
 // Application export uses 30s Blob cleanup; synthetic process can end now.
 process.exit(failed?1:0)
}
