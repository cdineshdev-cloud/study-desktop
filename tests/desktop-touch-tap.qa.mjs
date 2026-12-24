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
// Synthetic PointerEvents cannot establish native pointer capture in JSDOM.
dom.window.HTMLElement.prototype.setPointerCapture=function(){}
if(!dom.window.Range.prototype.getClientRects)dom.window.Range.prototype.getClientRects=function(){return []}
if(!dom.window.Range.prototype.getBoundingClientRect)dom.window.Range.prototype.getBoundingClientRect=function(){return new DOMRect()}
if(!dom.window.document.elementFromPoint)dom.window.document.elementFromPoint=()=>document.body
if(!dom.window.HTMLDialogElement.prototype.showModal)dom.window.HTMLDialogElement.prototype.showModal=function(){this.setAttribute('open','')}
if(!dom.window.HTMLDialogElement.prototype.close)dom.window.HTMLDialogElement.prototype.close=function(){this.removeAttribute('open');this.dispatchEvent(new Event('close'))}
set('FileReader',class{ async readAsDataURL(blob){try{this.result='data:'+blob.type+';base64,'+Buffer.from(await blob.arrayBuffer()).toString('base64');this.onload?.()}catch(e){this.error=e;this.onerror?.()}}})
set('innerWidth',390);set('innerHeight',844);dom.window.innerWidth=390;dom.window.innerHeight=844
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
 await build({stdin:{contents:"import './src/app/main';export * from './src/storage/store';export {suppressDirectTouchClick} from './src/desktop/finder';",resolveDir:checkout,loader:'tsx',sourcefile:'qa-app-entry.tsx'},platform:'node',format:'esm',bundle:true,outfile:target,jsx:'automatic',logLevel:'error'})
 module=await import(pathToFileURL(target).href)
 await until(()=>document.querySelector('#desktop .finder-desktop[role="region"]'),'desktop ready')
 const folder=module.fresh('folder','','Touch QA');await module.put(folder)
 const tile=await until(()=>document.querySelector('[data-file-id="'+folder.id+'"] .file-tile'),'file tile')
 assert.ok(tile.closest('.desktop-slot-grid'),'Manual desktop slot grid precondition')
 let hit=tile;document.elementFromPoint=()=>hit
 const ptr=(type,id,x=50,y=90,ctrlKey=false)=>{const ev=new MouseEvent(type,{bubbles:true,cancelable:true,clientX:x,clientY:y,button:0,ctrlKey});Object.defineProperties(ev,{pointerType:{value:'touch'},pointerId:{value:id},isPrimary:{value:true}});tile.dispatchEvent(ev)}
 await test('Document-capture guard consumes trusted same-point compatibility mouse click only until a new pointer gesture',async()=>{
  // JSDOM cannot generate trusted DOM input. Observe the actual guard's
  // registration/removal and invoke its click listener with event-shaped
  // inputs to exercise native trust classification independently. Real
  // trusted WebKit input is covered by desktop-touch-activation.mjs.
  const add=document.addEventListener,remove=document.removeEventListener
  const capture=new Set()
  document.addEventListener=function(type,listener,options){if(type==='click'&&options===true)capture.add(listener);return add.call(this,type,listener,options)}
  document.removeEventListener=function(type,listener,options){if(type==='click'&&options===true)capture.delete(listener);return remove.call(this,type,listener,options)}
  const arm=(trusted=true)=>module.suppressDirectTouchClick({nativeEvent:{isTrusted:trusted},pointerType:'touch',clientX:148,clientY:132})
  const click=(overrides={})=>{
   const result={prevented:false,stopped:false},event={isTrusted:true,pointerType:'mouse',detail:1,button:0,clientX:148,clientY:132,preventDefault(){result.prevented=true},stopImmediatePropagation(){result.stopped=true},...overrides}
   for(const listener of [...capture])listener(event)
   return result
  }
  try{
   arm(false);assert.equal(capture.size,0,'synthetic touch must not arm a native guard')
   arm();assert.equal(capture.size,1)
   assert.deepEqual(click({detail:0}),{prevented:false,stopped:false},'keyboard click must be untouched')
   assert.deepEqual(click({isTrusted:false}),{prevented:false,stopped:false},'untrusted click must be untouched')
   assert.deepEqual(click({clientX:200}),{prevented:false,stopped:false},'nonmatching coordinates must be untouched')
   assert.deepEqual(click(),{prevented:true,stopped:true},'trusted WebKit compatibility mouse click must be suppressed')
   assert.equal(capture.size,0,'guard must be single-use')
   arm();document.dispatchEvent(new MouseEvent('pointerdown',{bubbles:true,clientX:148,clientY:132}))
   assert.equal(capture.size,0,'fresh pointerdown clears guard before an intentional mouse click')
   assert.deepEqual(click(),{prevented:false,stopped:false})
   arm();document.dispatchEvent(new Event('pointercancel',{bubbles:true}))
   assert.equal(capture.size,0,'pointer cancellation clears guard')
  }finally{
   document.dispatchEvent(new Event('pointercancel',{bubbles:true}))
   document.addEventListener=add;document.removeEventListener=remove
  }
 })
 await test('A short fresh touch opens from pointerup even with no compatibility click',async()=>{
  ptr('pointerdown',1);ptr('pointerup',1)
  await until(()=>active()?.dataset.entryId===folder.id,'short touch activation',3000)
  tile.dispatchEvent(new MouseEvent('click',{bubbles:true,detail:1}))
  assert.equal(document.querySelectorAll('[data-entry-id="'+folder.id+'"]').length,1)
  await closeActive()
 })
 await test('Scroll, cancelled and off-tile touches do not activate; fresh short tap works immediately',async()=>{
  ptr('pointerdown',2);ptr('pointermove',2,50,120);ptr('pointerup',2,50,120)
  tile.dispatchEvent(new MouseEvent('click',{bubbles:true,detail:1}));await sleep(50);assert.equal(active(),null)
  ptr('pointerdown',3);ptr('pointercancel',3);tile.dispatchEvent(new MouseEvent('click',{bubbles:true,detail:1}));await sleep(50);assert.equal(active(),null)
  hit=document.body;ptr('pointerdown',4);ptr('pointerup',4);tile.dispatchEvent(new MouseEvent('click',{bubbles:true,detail:1}));await sleep(50);assert.equal(active(),null)
  hit=tile;ptr('pointerdown',5);ptr('pointerup',5);await until(()=>active()?.dataset.entryId===folder.id,'fresh short touch after suppression',3000);await closeActive()
 })
 await test('Modified short tap toggles selection exactly once even with native compatibility click',async()=>{
  const before=tile.getAttribute('aria-pressed')
  ptr('pointerdown',7,50,90,true);ptr('pointerup',7,50,90,true)
  await until(()=>tile.getAttribute('aria-pressed')!==before,'selection changes once',3000)
  tile.dispatchEvent(new MouseEvent('click',{bubbles:true,detail:1,ctrlKey:true}));await sleep(50)
  assert.notEqual(tile.getAttribute('aria-pressed'),before);assert.equal(active(),null)
 })
 await test('An outside touch dismisses Finder menu only; a fresh tap opens the tile',async()=>{
  const action=tile.parentElement.querySelector('.file-actions')
  action.click();await until(()=>document.querySelector('.finder-menu'),'file context menu')
  const dismiss=document.querySelector('.finder-menu-dismiss-shield')||tile
  // JSDOM cannot hit-test fixed overlays. Simulate screen routing to the
  // dismissal layer if present; otherwise the actual underlying tile.
  const dispatch=(target,type,id)=>{const ev=new MouseEvent(type,{bubbles:true,cancelable:true,clientX:50,clientY:90,button:0,detail:type==='click'?1:0});Object.defineProperties(ev,{pointerType:{value:'touch'},pointerId:{value:id},isPrimary:{value:true}});target.dispatchEvent(ev)}
  dispatch(dismiss,'pointerdown',11);await sleep(30)
  dispatch(dismiss,'pointerup',11);dispatch(dismiss,'click',11)
  await until(()=>!document.querySelector('.finder-menu'),'outside menu dismissed')
  await sleep(80)
  assert.equal(active()?.dataset.entryId??null,null,'dismissal tap must not open underlying file')
  ptr('pointerdown',12);ptr('pointerup',12);await until(()=>active()?.dataset.entryId===folder.id,'fresh tap after dismissal',3000);await closeActive()
 })
 await test('A fresh nested Finder overflow touch after outside dismissal must open without a compatibility click',async()=>{
  const nested=module.fresh('folder',folder.id,'Nested overflow QA');await module.put(nested)
  hit=tile;ptr('pointerdown',13);ptr('pointerup',13);await until(()=>active()?.dataset.entryId===folder.id,'folder open')
  const nestedTile=await until(()=>active()?.querySelector('[data-file-id="'+nested.id+'"] .file-tile'),'nested file tile')
  const action=nestedTile.parentElement.querySelector('.file-actions')
  const dispatch=(target,type,id,x=50,y=90)=>{const ev=new MouseEvent(type,{bubbles:true,cancelable:true,clientX:x,clientY:y,button:0,detail:type==='click'?1:0});Object.defineProperties(ev,{pointerType:{value:'touch'},pointerId:{value:id},isPrimary:{value:true}});target.dispatchEvent(ev)}
  action.click();await until(()=>document.querySelector('.finder-menu'),'first menu')
  const grid=nestedTile.closest('.finder-grid'),commands=await until(()=>active()?.querySelector('.finder-selection'),'selected commands')
  assert.ok(grid.compareDocumentPosition(commands)&Node.DOCUMENT_POSITION_FOLLOWING,'Nested selected actions must follow the file viewport in DOM order, not shift its start')
  assert.equal(commands.querySelector('[aria-label="Selected item actions"]').textContent,'Actions')
  const shield=document.querySelector('.finder-menu-dismiss-shield')
  dispatch(shield,'pointerdown',14);dispatch(shield,'pointerup',14);dispatch(shield,'click',14)
  await until(()=>!document.querySelector('.finder-menu'),'outside dismissal')
  assert.equal(active()?.dataset.entryId,folder.id,'dismissal must not navigate')
  // Chromium may omit the synthetic compatibility click. A genuinely new
  // stationary touch is already an activation, independently of that event.
  hit=action;dispatch(action,'pointerdown',15);dispatch(action,'pointerup',15)
  await until(()=>document.querySelector('.finder-menu'),'fresh overflow touch without compatibility click',3000)
  assert.equal(nestedTile.getAttribute('aria-pressed'),'true')
  assert.equal(active()?.dataset.entryId,folder.id,'overflow must not navigate')
  document.querySelector('.finder-menu').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));await until(()=>!document.querySelector('.finder-menu'),'menu closed')
  dispatch(action,'pointerdown',16);dispatch(action,'pointermove',16,50,120);dispatch(action,'pointerup',16,50,120)
  assert.equal(document.querySelector('.finder-menu'),null,'scroll must not activate overflow')
  dispatch(action,'pointerdown',17);dispatch(action,'pointercancel',17)
  assert.equal(document.querySelector('.finder-menu'),null,'cancel must not activate overflow')
  hit=nestedTile;dispatch(action,'pointerdown',18);dispatch(action,'pointerup',18)
  assert.equal(document.querySelector('.finder-menu'),null,'off-button release must not activate overflow')
  hit=action;dispatch(action,'pointerdown',19);dispatch(action,'pointerup',19)
  await until(()=>document.querySelector('.finder-menu'),'fresh touch after rejected gestures')
  document.querySelector('.finder-menu').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));await until(()=>!document.querySelector('.finder-menu'),'menu closed')
  await closeActive();hit=tile
 })
 await test('Keyboard compatibility activation continues after most recent touch token',async()=>{
  ptr('pointerdown',6);ptr('pointercancel',6)
  tile.click();await until(()=>active()?.dataset.entryId===folder.id,'keyboard click',3000);await closeActive()
 })
}catch(e){console.error(e);results.push({name:'Setup',status:'FAIL',error:String(e.stack||e)})}finally{
 module?.db.close();dom.window.close();await rm(bundleDir,{recursive:true,force:true})
 const failed=results.filter(x=>x.status==='FAIL').length;console.log(JSON.stringify({results,passed:results.length-failed,failed},null,2));process.exit(failed?1:0)
}
