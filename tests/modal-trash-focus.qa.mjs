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
 const desktopTrash=btn(desktop,'Trash')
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
 assert.equal(document.activeElement,document.body,'old implicit focus target has disappeared')
 deliver(dialog)
 console.log('TRASH_SUCCESS_FOCUS',document.activeElement?.getAttribute('aria-label'),document.activeElement?.tagName)
 assert.ok(document.activeElement===closeTrash,'successful deletion must focus surviving Trash close control')
 assert.ok(trash.isConnected&&!trash.hidden)
 // Do not steal focus from a newer deliberate surviving control acquired
 // after native close but before its delayed event.
 ;({dialog,origin}=await confirm(rowB.name));confirmAction(dialog)
 await until(()=>!dialog.open&&!origin.isConnected&&closeQueue.some(e=>e.dialog===dialog),'second delete / pending close')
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
 focusClick(closeTrash);await until(()=>!trash.isConnected,'Trash closed');await until(()=>document.activeElement===desktopTrash,'desktop Trash focus restored');assert.equal(document.activeElement,desktopTrash)
 console.log('PASS successful early implicit restoration redirects before opener disappears; parent close returns to desktop Trash')
}finally{m?.db.close();dom.window.close();await rm(dir,{recursive:true,force:true})}
