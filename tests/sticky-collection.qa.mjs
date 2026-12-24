import {assertCompactToolbar} from './compact-toolbar-helper.mjs'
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
const bundleDir=await mkdtemp(join(tmpdir(),'study-sticky-collection-')),checkout=resolve(dirname(fileURLToPath(import.meta.url)),'..'),target=join(bundleDir,'app.mjs')
const pause=ms=>new Promise(r=>setTimeout(r,ms))
const until=async(fn,label)=>{let start=Date.now();while(Date.now()-start<30000){const value=fn();if(value)return value;await pause(25)}throw Error('Timeout '+label+' '+document.body.textContent.slice(-600))}
const click=async(scope,label)=>{const b=await until(()=>scope.querySelector('button[aria-label="'+label+'"]:enabled'),label+' enabled');b.click();await pause(60)}
// TipTap's editor reference appears during its mount effect; the enclosing
// React Save control is enabled by the subsequent editorReady commit. A
// native click on an actually disabled button is a no-op, not a save request.
const clickSave=async(scope)=>{
 const button=await until(()=>scope.querySelector('form button[type=submit]:enabled'),'Save sticky enabled')
 assert.equal(button.textContent,'Save sticky')
 button.click()
}
const setInput=async(input,value)=>{Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype,'value').set.call(input,value);input.dispatchEvent(new Event('input',{bubbles:true}));await pause(40)}
dom.window.confirm=()=>true
let app
try{
 await build({stdin:{contents:`import React,{useState} from 'react';import {createRoot} from 'react-dom/client';import {flushSync} from 'react-dom';import StickyCollection from './src/features/sticky/sticky-collection';import * as store from './src/storage/store';export {store};export function mount(ids){function File({id}){const [child,setChild]=useState();return React.createElement('div',{'data-collection':id},React.createElement(StickyCollection,{id,childId:child,onOpenChild:setChild}))}const root=createRoot(document.querySelector('#root'));flushSync(()=>root.render(React.createElement(React.Fragment,null,...ids.map(id=>React.createElement(File,{id,key:id})))));return ()=>root.unmount()}`,resolveDir:checkout,loader:'tsx'},bundle:true,platform:'node',format:'esm',outfile:target,logLevel:'error'})
 app=await import(pathToFileURL(target).href);const s=app.store
 await s.init();const a=s.fresh('stickies','','File A'),b=s.fresh('stickies','','File B');await s.put(a,b)
 const unmount=app.mount([a.id,b.id])
 assert.equal(document.querySelector('[data-collection="'+a.id+'"] button[aria-label="Add sticky"]').disabled,true,"Add must be blocked while recovery lookup is pending")
 const rootA=await until(()=>document.querySelector('[data-collection="'+a.id+'"]'),'File A'),rootB=await until(()=>document.querySelector('[data-collection="'+b.id+'"]'),'File B')
 await click(rootA,'Add sticky')
 let e=await until(()=>rootA.querySelector('.sticky-collection-editor')?.editor,'TipTap A');assertCompactToolbar(rootA)
 // The rich formatting panel can be taller than the narrow screen. Keep the
 // real form submit/cancel controls outside its scrolling/stacking surface.
 const form=rootA.querySelector('form.sticky-collection-form'),fields=form.querySelector('.sticky-collection-fields.scroll'),footer=form.querySelector('.sticky-collection-actions')
 assert.ok(fields&&footer,'Sticky form requires distinct scrolling content and normal-flow action footer')
 assert.equal(fields.parentElement,form);assert.equal(footer.parentElement,form)
 assert.ok(fields.contains(rootA.querySelector('.sticky-rich-fieldset')))
 assert.ok(!fields.contains(footer)&&footer.contains(form.querySelector('button[type=submit]')))

 e.commands.setContent('<p>தமிழ் <strong>memory</strong></p><p>Second line</p>')
 await pause(1500)
 assert.equal(s.kids(a.id).length,0);assert.equal(await s.db.entries.count(),2);assert.ok(s.unsaved(),'unsaved marker blocks backup')
 await click(rootA,'Cancel sticky');await until(()=>rootA.querySelector('[aria-label="Add sticky"]'),'cancel list')
 assert.equal(s.kids(a.id).length,0);assert.equal(await s.db.entries.count(),2);assert.equal(s.unsaved(),false)
 console.log('PASS explicit Cancel: no autosave, zero child records created')
 await click(rootA,'Add sticky');e=await until(()=>rootA.querySelector('.sticky-collection-editor')?.editor,'TipTap add')
 e.commands.setContent('<p>தமிழ் <strong>memory</strong> <em>example</em> <u>underline</u> <mark>highlight</mark></p><p>Second line</p>')
 await click(rootA,'pink sticky colour')
 const originalCount=await s.db.entries.count();assert.equal(originalCount,2)
 await clickSave(rootA)
 await until(()=>s.kids(a.id).length===1,'save A')
 const first=s.kids(a.id)[0],html=first.html;assert.equal(first.color,'pink');for(const part of ['தமிழ்','<strong>memory</strong>','<em>example</em>','<u>underline</u>','<mark','Second line'])assert.ok(html.includes(part),part)
 assert.equal(s.kids(b.id).length,0);assert.equal(await s.db.entries.count(),3)
 console.log('PASS Save A: exact formatted Tamil and colour retained, B untouched')
 await click(rootB,'Add sticky');e=await until(()=>rootB.querySelector('.sticky-collection-editor')?.editor,'TipTap B')
 e.commands.setContent('<p>Separate collection B</p>');await clickSave(rootB)
 await until(()=>s.kids(b.id).length===1,'save B');assert.equal(s.kids(a.id).length,1)
 await click(rootA,'Edit sticky: '+s.title(first));e=await until(()=>rootA.querySelector('.sticky-collection-editor')?.editor,'Edit sticky A')
 e.commands.setContent('<p>discard this edit</p>');await pause(900);assert.equal(s.get(first.id).html,html)
 await click(rootA,'Cancel sticky');await until(()=>rootA.querySelector('[aria-label="Add sticky"]'),'cancel edit');assert.equal(s.get(first.id).html,html)
 console.log('PASS independent files and edit Cancel preserves original committed HTML')
 await click(rootA,'Edit sticky: '+s.title(first));e=await until(()=>rootA.querySelector('.sticky-collection-editor')?.editor,'Reopen sticky')
 e.commands.setContent('<p>Updated தமிழ்</p><p>Second line</p>');await clickSave(rootA)
 await until(()=>s.get(first.id)?.html?.includes('Updated தமிழ்'),'save edit');assert.equal(s.get(first.id).parentId,a.id);assert.equal(s.kids(a.id).length,1);assert.equal((await s.db.entries.get(first.id)).html,'<p>Updated தமிழ்</p><p>Second line</p>');assert.equal((await s.db.entries.get(s.kids(b.id)[0].id)).html,'<p>Separate collection B</p>')
 console.log('PASS edit Save preserves ID and parent; no duplicate')
 const exportData=await s.makeBackup(),json=typeof exportData==='string'?JSON.parse(exportData):exportData
 const record=json.entries.find(x=>x.id===first.id);assert.equal(record.parentId,a.id);assert.equal(record.html,s.get(first.id).html);assert.equal(record.label,'Study Desktop Sticky Note v1')
 const restore=await s.readBackup(new File([JSON.stringify(json)],'sticky.json',{type:'application/json'}));assert.equal(restore.count,4)
 await restore.restore();assert.equal((await s.db.entries.get(first.id)).html,record.html);assert.equal((await s.db.entries.get(first.id)).parentId,a.id)
 console.log('PASS actual JSON restore retains independent sticky file membership, identity and text')
 unmount();s.db.close()
}finally{await rm(bundleDir,{recursive:true,force:true});dom.window.close()}
