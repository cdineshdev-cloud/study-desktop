/** Real app Trash + shared modal focus regression; synthetic JSDOM/IDB. */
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
// Emulate native implicit focus restoration and asynchronous close events.
// All focus calls use real JSDOM elements; no focus state is injected.
const origins=new WeakMap();let closeQueue=[],immediate=false,implicitConnected=false
dom.window.HTMLDialogElement.prototype.showModal=function(){origins.set(this,document.activeElement);this.setAttribute('open','');this.querySelector('button:not(:disabled)')?.focus()}
dom.window.HTMLDialogElement.prototype.close=function(){
 this.removeAttribute('open');const origin=origins.get(this);implicitConnected=!!origin?.isConnected
 if(origin?.isConnected)origin.focus();else if(this.contains(document.activeElement))document.activeElement.blur()
 const deliver=()=>this.dispatchEvent(new Event('close'));if(immediate)deliver();else closeQueue.push({dialog:this,deliver})
}
set('FileReader',class{ async readAsDataURL(blob){try{this.result='data:'+blob.type+';base64,'+Buffer.from(await blob.arrayBuffer()).toString('base64');this.onload?.()}catch(e){this.error=e;this.onerror?.()}}})
set('innerWidth',1280);set('innerHeight',800)
const media=()=>({matches:false,addEventListener(){},removeEventListener(){},addListener(){},removeListener(){}})
set('matchMedia',media);dom.window.matchMedia=media
set('CSS',{escape:s=>String(s).replace(/[^a-zA-Z0-9_-]/g,'\\$&')})
dom.window.HTMLElement.prototype.scrollTo=function(){}

set('BroadcastChannel',dom.window.BroadcastChannel)


const dir=await mkdtemp(join(tmpdir(),'trash-focus-')),root=resolve(dirname(fileURLToPath(import.meta.url)),'..'),target=join(dir,'bundle.mjs')
let m
try{
 await build({stdin:{contents:"export * from './src/storage/store';export {modal} from './src/shared/common';export const startApp=()=>import('./src/app/main');",resolveDir:root,loader:'tsx',sourcefile:'trash-focus.ts',},platform:'node',format:'esm',bundle:true,outfile:target,logLevel:'error'})
 m=await import(pathToFileURL(target).href);await m.startApp()
 const sleep=ms=>new Promise(r=>setTimeout(r,ms)),until=async(fn,label)=>{const start=Date.now();while(Date.now()-start<15000){const value=fn();if(value)return value;await sleep(20)}throw Error('Timed out '+label+' '+document.body.textContent.slice(-300))}
 const btn=(scope,name)=>scope.querySelector('button[aria-label="'+name+'"]:not(:disabled)')
 const focusClick=(b)=>{assert.ok(b);b.focus();assert.equal(document.activeElement,b);b.click()}
 const desktop=await until(()=>document.querySelector('#desktop .finder-desktop[role="region"]'),'desktop')
 await sleep(100)
 const rowA={...m.fresh('note','','Focus delete A'),trash:10},rowB={...m.fresh('note','','Focus delete B'),trash:9},survivor={...m.fresh('note','','Focus surviving C'),trash:8}
 await m.put(rowA,rowB,survivor)
 const desktopTrash=btn(document.querySelector('#dock-shell'),'Trash')
 focusClick(desktopTrash)
 const trash=await until(()=>document.querySelector('.window[data-system-window="Trash"]'),'Trash')
 const closeTrash=btn(trash,'Close window')
 assert.ok(closeTrash)
 async function confirm(name){
  const origin=btn(trash,'Permanently delete '+name)
  focusClick(origin)
  const dialog=await until(()=>document.querySelector('dialog[open][aria-label="Permanently delete?"]'),'confirm')
  assert.ok(dialog.contains(document.activeElement))
  return {dialog,origin}
 }
 function deliver(dialog){const i=closeQueue.findIndex(e=>e.dialog===dialog);assert.ok(i>=0,'delayed close pending');closeQueue.splice(i,1)[0].deliver()}
 function confirmAction(d){const submit=[...d.querySelectorAll('button')].find(b=>b.textContent==='Delete permanently');focusClick(submit)}
 // Cancellation and allowed Escape must restore the exact surviving origin.
 let {dialog,origin}=await confirm(rowA.name)
 focusClick(btn(dialog,'Cancel'));deliver(dialog)
 assert.equal(document.activeElement,origin);assert.ok(await m.db.entries.get(rowA.id))
 ;({dialog,origin}=await confirm(rowA.name))
 const cancel=new Event('cancel',{cancelable:true});assert.equal(dialog.dispatchEvent(cancel),true);dialog.close();deliver(dialog)
 assert.equal(document.activeElement,origin);assert.ok(await m.db.entries.get(rowA.id))
 console.log('PASS nested cancel and Escape restore exact origin without delete')
 // Failed action remains open; Cancel after visible error still restores origin.
 ;({dialog,origin}=await confirm(rowA.name))
 const originalDelete=m.db.entries.bulkDelete;m.db.entries.bulkDelete=()=>Promise.reject(new Error('QA refuse delete'))
 try{confirmAction(dialog);await until(()=>dialog.querySelector('[role=alert]')?.textContent.includes('QA refuse delete'),'visible failure')}finally{m.db.entries.bulkDelete=originalDelete}
 assert.ok(dialog.open);assert.ok(origin.isConnected);assert.ok(await m.db.entries.get(rowA.id))
 focusClick(btn(dialog,'Cancel'));deliver(dialog);assert.equal(document.activeElement,origin)
 console.log('PASS failed permanent delete remains open and cancel restores origin')
 // The native close event can arrive after React removes the originating row.
 ;({dialog,origin}=await confirm(rowA.name))
 confirmAction(dialog)
 await until(()=>!dialog.open&&!origin.isConnected&&closeQueue.some(e=>e.dialog===dialog),'deleted row / pending native close')
 assert.equal(await m.db.entries.get(rowA.id),undefined)
 assert.ok(document.activeElement===closeTrash,'focus designated surviving control immediately, before queued native close')
 deliver(dialog)
 console.log('TRASH_SUCCESS_FOCUS',document.activeElement?.getAttribute('aria-label'),document.activeElement?.tagName)
 assert.ok(document.activeElement===closeTrash,'successful deletion must focus surviving Trash close control')
 assert.ok(trash.isConnected&&!trash.hidden)
 // Do not steal focus from a newer deliberate surviving control acquired
 // after native close but before its delayed event.
 ;({dialog,origin}=await confirm(rowB.name));confirmAction(dialog)
 await until(()=>!dialog.open&&!origin.isConnected&&closeQueue.some(e=>e.dialog===dialog),'second delete / pending close')
 assert.ok(document.activeElement===closeTrash,'second successful deletion restores focus before queued event')
 const surviving=btn(trash,'Restore '+survivor.name);surviving.focus();assert.equal(document.activeElement,surviving)
 deliver(dialog);assert.equal(document.activeElement,surviving)
 assert.ok(trash.isConnected&&!trash.hidden);assert.ok(await m.db.entries.get(survivor.id))
 console.log('PASS later surviving focus is never stolen by delayed confirmation close')
 // Native close may restore the soon-to-be-removed opener before React's
 // update. Use an actual nested common modal and remove only a synthetic
 // temporary opener after its synchronous close event. The success target
 // must already survive when the opener disappears.
 const temporary=document.createElement('button');temporary.type='button';temporary.textContent='Temporary synthetic opener';trash.append(temporary);temporary.focus()
 immediate=true
 m.modal('Early close fixture',null,'Confirm',()=>{setTimeout(()=>temporary.remove(),0)},false,'',undefined,closeTrash)
 const early=await until(()=>document.querySelector('dialog[open][aria-label="Early close fixture"]'),'early close fixture')
 focusClick([...early.querySelectorAll('button')].find(b=>b.textContent==='Confirm'))
 await until(()=>!temporary.isConnected&&!early.isConnected,'early close and removed opener')
 assert.equal(implicitConnected,true,'native implicit restoration had a connected origin at close')
 assert.ok(document.activeElement===closeTrash,'successful early close must focus surviving control')
 immediate=false
 // Observe the actual React DOM removal before the next animation frame.
 // Native keyboard users must regain focus with the committed window close,
 // not spend a frame on body (or unrelated controls) awaiting a timer.
 const closeCommit=new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>{observer.disconnect();reject(Error('Trash close did not commit'))},15000)
  const observer=new MutationObserver(()=>{if(!trash.isConnected){observer.disconnect();clearTimeout(timer);resolve(document.activeElement)}})
  observer.observe(document.body,{subtree:true,childList:true})
 })
 focusClick(closeTrash);assert.ok((await closeCommit)===desktopTrash,'closing Trash must restore desktop opener in the same committed update before a frame');assert.equal(document.activeElement,desktopTrash)
 console.log('PASS successful early implicit restoration redirects before opener disappears; parent close returns to desktop Trash')
 // A visible background Settings window must not steal focus from a
 // desktop launch button merely because it becomes the next active window.
 focusClick(btn(desktop,'Open System'));const sysDlg=await until(()=>document.querySelector('dialog[open][aria-label="System"]'),'System dialog');const settingsButton=btn(sysDlg,'Open Settings');focusClick(settingsButton)
 const settings=await until(()=>document.querySelector('.window[data-system-window="Settings"]'),'Settings')
 await until(()=>document.activeElement===settings.querySelector('header'),'Settings focused')
 focusClick(desktopTrash);const secondTrash=await until(()=>document.querySelector('.window[data-system-window="Trash"]'),'Trash reopened')
 const commitWithFocus=win=>new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>{observer.disconnect();reject(Error('System window close did not commit'))},15000)
  const observer=new MutationObserver(()=>{if(!win.isConnected){observer.disconnect();clearTimeout(timer);resolve(document.activeElement)}})
  observer.observe(document.body,{subtree:true,childList:true})
 })
 let closing=commitWithFocus(secondTrash);focusClick(btn(secondTrash,'Close window'))
 assert.ok((await closing)===desktopTrash,'exact available desktop opener must beat surviving Settings header')
 assert.ok(settings.isConnected&&!settings.hidden)
 // Opening Shortcuts from its actual Settings tile restores that precise
 // tile if present. If the launcher disappears before close, restore the
 // surviving Settings header (never body or a stale detached tile).
 const shortcutsTile=[...settings.querySelectorAll('.system-settings-tile')].find(el=>el.textContent.trim()==='Shortcuts')
 focusClick(shortcutsTile);let shortcuts=await until(()=>document.querySelector('.window[data-system-window="Shortcuts"]'),'Shortcuts')
 closing=commitWithFocus(shortcuts);focusClick(btn(shortcuts,'Close window'));assert.ok((await closing)===shortcutsTile,'Settings tile opener must be restored')
 focusClick(shortcutsTile);shortcuts=await until(()=>document.querySelector('.window[data-system-window="Shortcuts"]'),'Shortcuts reopened')
 // Simulate an opener becoming unavailable while its window remains.
 shortcutsTile.setAttribute('hidden','');closing=commitWithFocus(shortcuts);focusClick(btn(shortcuts,'Close window'));assert.ok((await closing)===settings.querySelector('header'),'unavailable opener must leave focus on usable active header');shortcutsTile.removeAttribute('hidden')
 closing=commitWithFocus(settings);focusClick(btn(settings,'Close window'));await closing
 console.log('PASS same-commit exact desktop and Settings tile restoration; unavailable opener falls back to surviving header')
 focusClick(desktopTrash);const thirdTrash=await until(()=>document.querySelector('.window[data-system-window="Trash"]'),'Trash for newer focus test')
 await until(()=>document.activeElement===thirdTrash.querySelector('header'),'Trash opened and settled')
 const newer=btn(desktop,'Open System');closing=commitWithFocus(thirdTrash);focusClick(btn(thirdTrash,'Close window'));newer.focus()
 assert.ok((await closing)===newer,'deliberate newer desktop focus must survive close commit');await sleep(50);assert.ok(document.activeElement===newer,'no delayed frame may steal newer focus')
 console.log('PASS newer deliberate focus survives normal system close without delayed focus theft')


}finally{m?.db.close();dom.window.close();await rm(dir,{recursive:true,force:true})}
