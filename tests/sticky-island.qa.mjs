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
const bundleDir=await mkdtemp(join(tmpdir(),'sticky-island-qa-')),checkout=resolve(dirname(fileURLToPath(import.meta.url)),'..'),target=join(bundleDir,'app.mjs')
const pause=ms=>new Promise(r=>setTimeout(r,ms)),until=async(fn,label)=>{let started=Date.now();while(Date.now()-started<30000){const value=fn();if(value)return value;await pause(20)}throw Error('Timeout '+label+' '+document.body.textContent.slice(-500))}
const click=async(root,label)=>{const button=await until(()=>root.querySelector('button[aria-label="'+label+'"]:enabled'),label+' enabled');button.click();await pause(40)}
dom.window.confirm=()=>true
try{
 await build({stdin:{contents:`import React,{useState} from 'react';import {createRoot} from 'react-dom/client';import StickyCollection from './src/features/sticky/sticky-collection';import * as store from './src/storage/store';import * as routes from './src/desktop/collection-routing';export {store,routes};export function mount(ids){function File({id}){const [child,setChild]=useState();return React.createElement('div',{'data-collection':id},React.createElement(StickyCollection,{id,childId:child,onOpenChild:async target=>{if(await routes.canLeaveCollection(id))setChild(target)}}))}const root=createRoot(document.querySelector('#root'));root.render(React.createElement(React.Fragment,null,...ids.map(id=>React.createElement(File,{id,key:id}))));return ()=>root.unmount()}`,resolveDir:checkout,loader:'tsx'},bundle:true,platform:'node',format:'esm',outfile:target,logLevel:'error'})
 const {store:s,routes:r,mount}=await import(pathToFileURL(target).href)
 await s.init();const a=s.fresh('stickies','','Math'),b=s.fresh('stickies','','தமிழ்');await s.put(a,b)
 const unmount=mount([a.id,b.id]),rootA=await until(()=>document.querySelector('[data-collection="'+a.id+'"]'),'A'),rootB=await until(()=>document.querySelector('[data-collection="'+b.id+'"]'),'B')
 const snapshot=()=>r.getCollectionDraftActionsSnapshot(),editor=async root=>await until(()=>root.querySelector('.sticky-collection-editor')?.editor,'editor')
 await click(rootA,'Add sticky');let ea=await editor(rootA);ea.commands.setContent('<p>தமிழ் <strong>save</strong></p>')
 await click(rootB,'Add sticky');let eb=await editor(rootB);eb.commands.setContent('<p>Other file remains dirty</p>')
 await until(()=>snapshot().length===2,'two draft rows')
 assert.deepEqual(snapshot().map(x=>x.name).sort(),['Math.sticky','தமிழ்.sticky'].sort())
 assert.equal(await s.db.entries.count(),2);assert.ok(s.unsaved())
 console.log('PASS two dirty owner filenames registered, no committed children')
 rootA.style.display='none'
 assert.equal(snapshot().length,2)
 {const saved=await r.saveCollectionDraft(a.id);if(!saved){await pause(100);console.log("Unexpected A Save",rootA.textContent,s.kids(a.id).length,snapshot())}assert.equal(saved,true)}
 assert.equal(s.kids(a.id).length,1);assert.ok(s.kids(a.id)[0].html.includes('தமிழ் <strong>save</strong>'));assert.equal(s.kids(b.id).length,0)
 assert.deepEqual(snapshot().map(x=>x.ownerId),[b.id]);assert.ok(s.unsaved())
 rootA.style.display=''
 console.log('PASS explicit Island Save commits only selected hidden owner, other draft retained')
 eb.commands.setContent('<p></p>')
 assert.equal(await r.saveCollectionDraft(b.id),false)
 assert.equal(s.kids(b.id).length,0);assert.ok(snapshot().some(x=>x.ownerId===b.id));assert.ok(rootB.querySelector('.sticky-collection-editor'))
 console.log('PASS invalid Save retains dirty editor and registry row')
 eb.commands.setContent('<p>Retry after failure தமிழ்</p>')
 const add=s.db.entries.add.bind(s.db.entries);s.db.entries.add=()=>Promise.reject(new Error('synthetic quota failure'))
 try{assert.equal(await r.saveCollectionDraft(b.id),false)}finally{s.db.entries.add=add}
 assert.equal(s.kids(b.id).length,0);assert.ok(snapshot().some(x=>x.ownerId===b.id));assert.ok(s.unsaved())
 assert.equal(await r.saveCollectionDraft(b.id),true);assert.equal(s.kids(b.id).length,1);assert.equal(snapshot().length,0);assert.equal(s.unsaved(),false)
 console.log('PASS failure retains draft, explicit retry commits once')
 const entry=s.kids(a.id)[0],prior=entry.html
 await click(rootA,'Edit sticky: '+s.title(entry));ea=await editor(rootA);ea.commands.setContent('<p>Discard this edit</p>')
 await until(()=>snapshot()[0]?.childId===entry.id,'existing child registration')
 await click(rootA,'Cancel sticky');await until(()=>snapshot().length===0,'cancel clears registry')
 assert.equal(s.get(entry.id).html,prior);assert.equal(s.unsaved(),false)
 console.log('PASS Cancel clears only selected draft, no implicit commit')
 unmount();s.db.close()
}finally{await rm(bundleDir,{recursive:true,force:true});dom.window.close()}
