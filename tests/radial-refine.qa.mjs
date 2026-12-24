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
 await build({stdin:{contents:"import './src/app/main';export * from './src/storage/store';export * from './src/shared/editor/drafts';",resolveDir:checkout,loader:'tsx',sourcefile:'qa-app-entry.tsx'},platform:'node',format:'esm',bundle:true,outfile:target,jsx:'automatic',logLevel:'error'})
 module=await import(pathToFileURL(target).href)

 phoneMode=true;set('innerWidth',390);set('innerHeight',844);window.innerWidth=390;window.innerHeight=844;window.dispatchEvent(new Event('resize'))
 // JSDOM has no CSS layout; the actual mobile geometry is independently
 // verified in native radial-layout. Give the synthetic handle its normal
 // safe-area rectangle so center-vs-side touch routing is meaningful here.
 const getRect=dom.window.HTMLElement.prototype.getBoundingClientRect
 dom.window.HTMLElement.prototype.getBoundingClientRect=function(){return this.id==='dock-trigger'?new DOMRect(6,794,378,44):getRect.call(this)}
 const dock=()=>document.querySelector('#dock'),dash=()=>document.querySelector('#dock-trigger'),windows=()=>[...document.querySelectorAll('section[data-win]')]
 const open=async()=>{if(dock()?.hidden){await sleep(520);await click('Show open windows');await until(()=>!dock().hidden,'dock open')}}
 const synth=(el,type,x,y,id=7)=>{const ev=new MouseEvent(type,{bubbles:true,cancelable:true,clientX:x,clientY:y,button:0});Object.defineProperty(ev,'pointerId',{value:id});Object.defineProperty(ev,'pointerType',{value:'touch'});el.dispatchEvent(ev)}
 const swipe=(dx,dy)=>{const d=dash();assert.ok(d);synth(d,'pointerdown',195,824);synth(d,'pointerup',195+dx,824+dy)}
 await test('One actual open window exactly one Dock icon and separate Desktop control, dash is sole fallback',async()=>{
  await until(()=>document.querySelector('#desktop .finder-desktop[role="region"]'),'desktop ready')
  await module.put(...Array.from({length:5},(_,i)=>({id:'folder-'+i,parentId:'',name:'Dock '+i,type:'folder',order:i,updated:i})))
  await click('Dock 0 — Folder',document.querySelector('#desktop'));await until(()=>windows().length===1,'first window')
  assert.equal(document.querySelectorAll('.corner-gesture,.corner-switcher,.window-switch-button').length,0)
  assert.ok(dash()?.querySelector('.dock-handle-dash'));assert.equal(dash().querySelector('svg'),null)
  const geom=active().getAttribute('style');await open();assert.equal(dock().querySelectorAll('.dock-window').length,1);assert.equal(dock().querySelectorAll('.dock-items>button').length,1);assert.equal(button('Show desktop',dock()),null);assert.ok(button('Show desktop',document.querySelector('#dock-shell'))?.closest('.dock-shell-actions'));assert.equal(dash(),null);assert.equal(active().getAttribute('style'),geom)
 })
 await test('Mobile upward release never activates the newly exposed Dock controls; fresh touch and keyboard remain usable',async()=>{
  const dismiss=()=>button('Hide open windows',document.querySelector('#dock-shell'))
  const activeIdentity=active()?.dataset.win;assert.ok(activeIdentity);assert.equal(windows().length,1)
  dismiss().click();await until(()=>dock().hidden,'dismiss before gesture')
  const orig=dash();synth(orig,'pointerdown',195,824);synth(orig,'pointerup',195,764);await until(()=>!dock().hidden,'opening from upward swipe')
  // Some touch backends deliver a trailing compatibility click after the old
  // handle has unmounted, retargeting it to a newly exposed control.
  const trailing=new MouseEvent('click',{bubbles:true,cancelable:true,detail:1})
  assert.equal(dismiss().dispatchEvent(trailing),false,'trailing release click must be consumed')
  await sleep(30);assert.equal(dock().hidden,false);assert.equal(active()?.dataset.win,activeIdentity);assert.equal(windows().length,1)
  synth(dismiss(),'pointerdown',205,735);synth(dismiss(),'pointerup',205,735);dismiss().dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true,detail:1}));await until(()=>dock().hidden,'fresh intentional touch')
  const cancelled=dash();synth(cancelled,'pointerdown',195,824);synth(cancelled,'pointercancel',195,774);synth(cancelled,'pointerup',195,764);await sleep(30);assert.equal(dock().hidden,true);assert.equal(active()?.dataset.win,activeIdentity)
  swipe(0,-60);await until(()=>!dock().hidden,'open again');dismiss().click();await until(()=>dock().hidden,'keyboard/programmatic activation is not suppressed')
 })
 await test('Five files produce five distinct window icons, select restores and closes floating overlay',async()=>{
  for(let i=1;i<5;i++){await open();await click('Show desktop',document.querySelector('#dock-shell'));await click('Dock '+i+' — Folder',document.querySelector('#desktop'));await until(()=>windows().length===i+1,'window count')}
  await open();assert.equal(dock().querySelectorAll('.dock-window').length,5);assert.equal(dock().querySelectorAll('.dock-items>button').length,5);assert.equal(dock().querySelectorAll('.dock-desktop').length,0);assert.equal(new Set([...dock().querySelectorAll('.dock-window')].map(x=>x.getAttribute('aria-label'))).size,5)
  button('Show desktop',document.querySelector('#dock-shell')).dispatchEvent(new MouseEvent('click',{bubbles:true,detail:0}));await until(()=>!active(),'keyboard desktop');await until(()=>document.activeElement?.classList.contains('dock-window'),'keyboard focus restored');assert.equal(windows().length,5);assert.equal(button('Show desktop',document.querySelector('#dock-shell')),null);
  await click('Show Dock 1',dock());await until(()=>active()?.dataset.entryId==='folder-1','selected file');assert.equal(dock().hidden,true);assert.ok(dash());assert.equal(windows().length,5)
 })
 await test('Right and left handle swipes cycle in stable displayed order and wrap, up opens without layout shift',async()=>{
  swipe(55,0);await until(()=>active()?.dataset.entryId==='folder-2','right neighbor')
  swipe(-55,0);await until(()=>active()?.dataset.entryId==='folder-1','left neighbor')
  swipe(-55,0);await until(()=>active()?.dataset.entryId==='folder-0','left first')
  swipe(-55,0);await until(()=>active()?.dataset.entryId==='folder-4','left wraps')
  const geometry=active().getAttribute('style');swipe(0,-60);await until(()=>!dock().hidden,'up opens');assert.equal(dash(),null);assert.equal(active().getAttribute('style'),geometry);assert.equal(windows().length,5)
 })
 await test('Delayed same-swipe click suppressed; fresh touch and keyboard activation open immediately',async()=>{
  // A real new touch begins with pointerdown. Do not wait out suppression;
  // only the click generated by the same completed swipe may be ignored.
  if(!dock().hidden)await click('Hide open windows',document.querySelector('#dock-shell'));
  const original=dash();swipe(55,0);await sleep(650)
  // Even after >500ms of main-thread contention, the same sequence's
  // delayed pointer click must be consumed; the next pointerdown clears it.
  original.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true,detail:1}));await sleep(15);assert.equal(dock().hidden,true,'trailing click from swipe should not open Dock')
  const fresh=dash();synth(fresh,'pointerdown',195,824);synth(fresh,'pointerup',195,824);fresh.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true,detail:1}))
  await until(()=>!dock().hidden,'fresh immediate touch tap opens');await click('Show Dock 1',dock())
  swipe(0,-55);await until(()=>!dock().hidden,'swipe up');await click('Show Dock 2',dock())
  const handle=dash();synth(handle,'pointerdown',195,824);synth(handle,'pointerup',195,824);handle.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true,detail:1}))
  await until(()=>!dock().hidden,'fresh tap after upward swipe and selection')
  assert.equal(windows().length,5);await click('Hide open windows',document.querySelector('#dock-shell'))
  swipe(55,0);await sleep(15);dash().dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true,detail:0}))
  await until(()=>!dock().hidden,'keyboard activation is not suppressed after swipe');await click('Hide open windows',document.querySelector('#dock-shell'))
  const cancelled=dash();synth(cancelled,'pointerdown',195,824);synth(cancelled,'pointercancel',195,824);assert.equal(dock().hidden,true,'cancelled sequence must not reveal Dock')
  synth(cancelled,'pointerdown',195,824);synth(cancelled,'pointerup',195,824);cancelled.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true,detail:1}));await until(()=>!dock().hidden,'fresh tap after cancellation');await click('Hide open windows',document.querySelector('#dock-shell'))
 })
 await test('Escape and outside pointer dismiss, short or outside gesture does not open Dock',async()=>{
  window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));await until(()=>dock().hidden,'Escape')
  swipe(2,3);await sleep(40);assert.equal(dock().hidden,true)
  synth(active().querySelector('.panel'),'pointerdown',10,800);synth(active().querySelector('.panel'),'pointerup',10,730);await sleep(40);assert.equal(dock().hidden,true)
  await open();document.body.dispatchEvent(new Event('pointerdown',{bubbles:true}));await until(()=>dock().hidden,'outside');assert.ok(dash());assert.equal(windows().length,5)
 })
}finally{console.log(JSON.stringify({results,passed:results.filter(r=>r.status==='PASS').length,failed:results.filter(r=>r.status==='FAIL').length},null,2));dom.window.close();await rm(bundleDir,{recursive:true,force:true});process.exitCode=results.some(r=>r.status==='FAIL')?1:0}
