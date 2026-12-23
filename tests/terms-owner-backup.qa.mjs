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
const width=Number(process.argv[3]||1280);set('innerWidth',width);set('innerHeight',width<=650?720:800)
const media=q=>({matches:width<=650&&q.includes('max-width:650px'),addEventListener(){},removeEventListener(){},addListener(){},removeListener(){}})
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
try{
 const source="import React,{useState} from 'react';import {createRoot} from 'react-dom/client';import Deck from './src/features/terms/deck';export * from './src/storage/store';const root=createRoot(document.getElementById('root'));let toggle;export function setActive(v){toggle(v)}function Harness({id}){const [child,setChild]=useState(),[active,setActive]=useState(true);toggle=setActive;return <Deck id={id} childId={child} onOpenChild={setChild} active={active}/>;}export function mount(id){root.render(<Harness id={id}/>)}"
 await build({stdin:{contents:source,resolveDir:checkout,loader:'tsx',sourcefile:'terms-owner-qa-entry.tsx'},platform:'node',format:'esm',bundle:true,outfile:target,jsx:'automatic',logLevel:'error'})
 module=await import(pathToFileURL(target).href);await module.init()
 const a=module.fresh('deck','','QA Terms');await module.put(a);module.mount(a.id)
 const dialog=()=>document.querySelector('dialog.term-editor-dialog[open]')
 const setValue=(input,value)=>{const proto=input.tagName==='TEXTAREA'?dom.window.HTMLTextAreaElement.prototype:dom.window.HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(proto,'value').set.call(input,value);input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}))}
 const clickText=async t=>{const b=await until(()=>[...dialog().querySelectorAll('button')].find(x=>x.textContent.trim()===t&&!x.disabled),t);b.click();await sleep(40)}
 const open=async()=>{(await until(()=>document.querySelector('button[aria-label="Add term"]:enabled'),'Add term enabled after recovery lookup')).click();await until(()=>dialog()?.querySelector('.editor.tiptap'),'ready')}
 async function freezeOK(){const f=await module.freezePortableSnapshot();f.release()}
 await freezeOK();await open();setValue(dialog().querySelector('[aria-label="Text"]'),'Pending owner தமிழ்')
 await assert.rejects(module.freezePortableSnapshot(),/unsaved/i);assert.equal(await module.db.entries.count(),1)
 module.setActive(false);await until(()=>!dialog(),'minimized');await assert.rejects(module.freezePortableSnapshot(),/unsaved/i)
 module.setActive(true);await until(dialog,'restored');assert.equal(dialog().querySelector('[aria-label="Text"]').value,'Pending owner தமிழ்')
 await clickText('Cancel');await clickText('Discard');await until(()=>!dialog(),'cancel');await freezeOK();assert.equal(await module.db.entries.count(),1)
 await open();setValue(dialog().querySelector('[aria-label="Text"]'),'Saved owner');setValue(dialog().querySelector('[aria-label="Memory Trick"]'),'Hook')
 await assert.rejects(module.freezePortableSnapshot(),/unsaved/i)
 await clickText('Save');await until(()=>!dialog(),'saved');await freezeOK();assert.equal(await module.db.entries.count(),2)
 console.log('PASS dirty new Terms blocks real portable freeze while visible/minimized; deliberate Cancel and successful Save unblock, no blank entry')
}finally{module?.db.close();dom.window.close();await rm(bundleDir,{recursive:true,force:true})}
