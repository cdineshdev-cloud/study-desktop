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
const bundleDir=await mkdtemp(join(tmpdir(),'legacy-inline-sticky-qa-')),checkout=resolve(dirname(fileURLToPath(import.meta.url)),'..'),target=join(bundleDir,'app.mjs')
const pause=ms=>new Promise(r=>setTimeout(r,ms)),until=async(fn,label)=>{let start=Date.now();while(Date.now()-start<30000){const result=fn();if(result)return result;await pause(20)}throw Error('Timeout '+label+' '+document.body.textContent.slice(-500))}
const click=async(scope,label)=>{const b=await until(()=>scope.querySelector('button[aria-label="'+label+'"]'),label);b.click();await pause(40)}
const setValue=async(el,value)=>{const proto=el.tagName==='TEXTAREA'?dom.window.HTMLTextAreaElement.prototype:dom.window.HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(proto,'value').set.call(el,value);el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));await pause(50)}
dom.window.confirm=()=>true
document.body.insertAdjacentHTML('beforeend','<div id="windows"></div>')
try{
 await build({stdin:{contents:`import React,{useEffect,useState} from 'react';import {createRoot} from 'react-dom/client';import StickyBoard,{isSticky,isInlineStickyDraftOwner} from './src/features/sticky/sticky';import * as store from './src/storage/store';import * as routes from './src/desktop/collection-routing';export {store,routes,isInlineStickyDraftOwner};export const opened=[];export function mount(){function Board(){const [rev,set]=useState(0);useEffect(()=>{const f=()=>set(n=>n+1);window.addEventListener('study-change',f);return()=>window.removeEventListener('study-change',f)},[]);return React.createElement(StickyBoard,{entries:store.kids('').filter(isSticky),focusId:'',onOpen:id=>{opened.push(id);const el=document.createElement('section');el.dataset.entryId=id;document.querySelector('#windows').append(el)}})}const root=createRoot(document.querySelector('#root'));root.render(React.createElement(Board));return ()=>root.unmount()}`,resolveDir:checkout,loader:'tsx'},bundle:true,platform:'node',format:'esm',outfile:target,logLevel:'error'})
 const m=await import(pathToFileURL(target).href),s=m.store,r=m.routes
 await s.init()
 const originalHtml='<p>Original &amp; note</p><p>தமிழ்</p>',legacy={...s.fresh('note','','Quick sticky'),label:s.STICKY_LABEL,html:originalHtml,color:'yellow',symbol:'sticky:0:0',slot:0}
 const richHtml='<p><strong>Rich sticky</strong></p>',rich={...s.fresh('note','','Rich legacy'),label:s.STICKY_LABEL,html:richHtml,color:'blue',symbol:'sticky:100:0',slot:1}
 const destination=s.fresh('folder','','Synthetic destination'),unrelated=s.fresh('folder','','Unrelated folder'),archived={...s.fresh('folder','','Unrelated Trash'),trash:Date.now()}
 await s.put(legacy,rich,destination,unrelated,archived)
 const beforeBackup=await s.makeBackup(),beforeCount=await s.db.entries.count()
 const unmount=m.mount(),card=()=>document.querySelector('[data-sticky="'+legacy.id+'"]'),richCard=()=>document.querySelector('[data-sticky="'+rich.id+'"]'),rows=()=>r.getCollectionDraftActionsSnapshot()
 await until(card,'legacy board card');await pause(100)
 const body=()=>card().querySelector('textarea'),name=()=>card().querySelector('[aria-label="Sticky note title"]')
 await setValue(body(),'தமிழ் unsaved & <text>');await setValue(name(),'Draft title');body().blur();name().blur();await pause(1000)
 assert.equal((await s.db.entries.get(legacy.id)).html,originalHtml);assert.equal((await s.db.entries.get(legacy.id)).name,legacy.name)
 assert.ok(m.isInlineStickyDraftOwner(legacy.id));assert.ok(rows().some(row=>row.ownerId===legacy.id&&row.name==='Draft title'));assert.ok(s.unsaved())
 await assert.rejects(s.makeBackup(),/save or cancel|manual|unsaved/i)
 await assert.rejects(s.transfer([legacy.id],destination.id),/unsaved/i)
 await assert.rejects(s.patch(legacy.id,{trash:Date.now()}),/save the open draft/i)
 await assert.rejects(s.purge(legacy.id),/unsaved/i)
 await assert.rejects(s.restoreTrash(archived.id),/unsaved/i)
 await assert.rejects(s.transfer([unrelated.id],destination.id),/unsaved/i)
 assert.equal((await s.db.entries.get(legacy.id)).parentId,'');assert.equal((await s.db.entries.get(legacy.id)).trash,undefined);assert.equal(await s.db.entries.count(),beforeCount)
 console.log('PASS dirty legacy move/Trash/purge refused; unrelated transfer/restore currently conservatively blocked')
 const oldTheme=s.prefs.theme;s.prefs.theme=oldTheme==='Dark'?'Light':'Dark';await s.setPrefs();s.changed();await pause(100)
 assert.equal(name().value,'Draft title');assert.equal(body().value,'தமிழ் unsaved & <text>');assert.ok(m.isInlineStickyDraftOwner(legacy.id));assert.equal((await s.db.preferences.get('prefs')).theme,s.prefs.theme)
 s.pos({id:'desktop',x:1,y:2,w:300,h:220,max:false});await pause(100);assert.equal((await s.db.positions.get('desktop')).w,300);assert.equal((await s.db.entries.get(legacy.id)).html,originalHtml)
 console.log('PASS explicit theme and window layout changes persist while inline draft remains intact')
 await assert.rejects(s.freezePortableSnapshot(),/unsaved/i)
 const restore=await s.readBackup(new File([JSON.stringify(beforeBackup)],'synthetic-before.json',{type:'application/json'}));await assert.rejects(restore.restore(),/unsaved/i)
 const unload=new Event('beforeunload',{cancelable:true});window.dispatchEvent(unload);assert.ok(unload.defaultPrevented)
 window.dispatchEvent(new Event('pagehide'));window.dispatchEvent(new Event('study-flush'));Object.defineProperty(document,'hidden',{value:true,configurable:true});document.dispatchEvent(new Event('visibilitychange'));delete document.hidden;await pause(200)
 assert.equal((await s.db.entries.get(legacy.id)).html,originalHtml);assert.equal(body().value,'தமிழ் unsaved & <text>');assert.ok(s.unsaved())
 console.log('PASS dirty portable snapshot and JSON restore refused; synthetic reload/visibility/pagehide guard prompts without committing draft')

 assert.equal(await r.canLeaveCollection(legacy.id),false)
 await click(card(),'Open full sticky note');assert.equal(m.opened.length,0);assert.equal((await s.db.entries.get(legacy.id)).html,originalHtml)
 window.dispatchEvent(new CustomEvent('study-focus-inline-sticky',{detail:{ownerId:legacy.id}}));await until(()=>document.activeElement===body(),'focus inline existing board editor')
 console.log('PASS input/blur/elapsed debounce never commits, dirty registered, backup and full open blocked, existing board focus')
 await click(card(),'Cancel sticky edits');await until(()=>rows().length===0,'cancel clears')
 assert.equal(body().value,'Original & note\nதமிழ்');assert.equal(name().value,'Quick sticky');assert.equal((await s.db.entries.get(legacy.id)).html,originalHtml);assert.equal(s.unsaved(),false);assert.equal(m.isInlineStickyDraftOwner(legacy.id),false)
 console.log('PASS Cancel restores exact original title/body without writing')
 await setValue(body(),'தமிழ் committed & <safe>\nSecond line');await setValue(name(),'Study prompt')
 const select=card().querySelector('select');select.value='mint';select.dispatchEvent(new Event('change',{bubbles:true}))
 const grip=card().querySelector('[aria-label="Move sticky note (arrow keys or drag)"]');grip.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true,cancelable:true}))
 await until(()=>s.get(legacy.id).color==='mint'&&s.get(legacy.id).symbol==='sticky:0:16','persist layout independently')
 assert.equal(s.get(legacy.id).html,originalHtml)
 await click(card(),'Save sticky edits');await until(()=>s.get(legacy.id).name==='Study prompt','explicit save')
 const saved=await s.db.entries.get(legacy.id);assert.equal(saved.id,legacy.id);assert.equal(saved.color,'mint');assert.equal(saved.symbol,'sticky:0:16');assert.equal(saved.html,'<p>தமிழ் committed &amp; &lt;safe&gt;</p><p>Second line</p>');assert.equal(rows().length,0)
 console.log('PASS explicit Save keeps original ID, exact escaped Tamil and concurrent explicit layout changes')
 await setValue(body(),'Island draft');const put=s.db.entries.put.bind(s.db.entries);s.db.entries.put=()=>Promise.reject(new Error('synthetic quota error'))
 try{assert.equal(await r.saveCollectionDraft(legacy.id),false)}finally{s.db.entries.put=put}
 assert.equal((await s.db.entries.get(legacy.id)).html,saved.html);assert.ok(m.isInlineStickyDraftOwner(legacy.id));assert.ok(rows().some(x=>x.ownerId===legacy.id))
 assert.equal(await r.saveCollectionDraft(legacy.id),true);assert.equal((await s.db.entries.get(legacy.id)).html,'<p>Island draft</p>')
 assert.equal(rows().length,0);assert.equal(s.unsaved(),false)
 console.log('PASS Island manual write failure retains draft and exact previous content; explicit retry succeeds')
 const richName=richCard().querySelector('[aria-label="Sticky note title"]');assert.equal(richCard().querySelector('textarea'),null)
 await setValue(richName,'Rich renamed');await click(richCard(),'Save sticky edits');await until(()=>s.get(rich.id).name==='Rich renamed','rich title save');assert.equal((await s.db.entries.get(rich.id)).html,richHtml)
 await click(card(),'Open full sticky note');await until(()=>m.opened.includes(legacy.id),'full editor open');await until(()=>!body(),'inline editing locked by full window')
 assert.ok(card().querySelector('select').disabled);assert.ok(card().querySelector('.sticky-grip').disabled)
 document.querySelector('#windows [data-entry-id="'+legacy.id+'"]').remove();await until(body,'inline editor restored after close')
 assert.equal(body().value,'Island draft')
 console.log('PASS rich title-only Save preserves exact HTML; clean full-editor handoff and return retain data')
 await click(card(),'Move sticky note to Trash');await until(()=>!card(),'board trash');assert.ok((await s.db.entries.get(legacy.id)).trash)
 await s.restoreTrash(legacy.id);await until(card,'board restore');assert.equal(body().value,'Island draft')
 const backup=await s.makeBackup();const record=backup.entries.find(x=>x.id===legacy.id);assert.equal(record.id,legacy.id);assert.equal(record.html,'<p>Island draft</p>');assert.equal(record.symbol,'sticky:0:16')
 console.log('PASS recoverable Trash/restore and backup retain legacy ID, text and layout')
 unmount();s.db.close()
}finally{await rm(bundleDir,{recursive:true,force:true});dom.window.close()}
