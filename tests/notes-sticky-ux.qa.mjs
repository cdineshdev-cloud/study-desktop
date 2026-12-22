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
const bundleDir=await mkdtemp(join(tmpdir(),'notes-sticky-ux-qa-')),checkout=resolve(dirname(fileURLToPath(import.meta.url)),'..'),target=join(bundleDir,'app.mjs')
const pause=ms=>new Promise(r=>setTimeout(r,ms)),until=async(fn,label)=>{let start=Date.now();while(Date.now()-start<30000){const result=fn();if(result)return result;await pause(20)}throw Error('Timeout '+label+' '+document.body.textContent.slice(-500))}
const click=async(scope,label)=>{const b=await until(()=>scope.querySelector('button[aria-label="'+label+'"]'),label);b.click();await pause(40)}
const input=async(el,value)=>{Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype,'value').set.call(el,value);el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));await pause(40)}
try{
 await build({stdin:{contents:`import React,{useState} from 'react';import {createRoot} from 'react-dom/client';import Notes from './src/features/notes/notes-collection';import Sticky from './src/features/sticky/sticky-collection';import * as store from './src/storage/store';export {store};export * from './src/backup/parquet';export * from './src/backup/sdesk';export {IdbSdeskStage} from './src/backup/idb-stage';export {sourceFromFrozenIdb} from './src/backup/idb-source';export function mount(n,s){function File({id,Component}){const [child,setChild]=useState();return React.createElement('div',{'data-owner':id},React.createElement(Component,{id,childId:child,onOpenChild:setChild}))}const root=createRoot(document.querySelector('#root'));root.render(React.createElement(React.Fragment,null,React.createElement(File,{id:n,Component:Notes}),React.createElement(File,{id:s,Component:Sticky})));return ()=>root.unmount()}`,resolveDir:checkout,loader:'tsx'},bundle:true,platform:'node',format:'esm',outfile:target,logLevel:'error'})
 const m=await import(pathToFileURL(target).href),s=m.store
 await s.init()
 const n=s.fresh('notes','','Notes file'),st=s.fresh('stickies','','Sticky file'),time=Date.now()
 const notes=Array.from({length:49},(_,i)=>({...s.fresh('note',n.id,'Note '+i),label:i%2?'networking, TCP':'Networking, TCP',html:i===48?'<p>தமிழ்</p><p>net<strong>work</strong> needle</p><p>next<br>line</p>':i===47?'<p>needle</p>':'<p>other</p>',updated:time+i,order:i}))
 const auto={...s.fresh('note',st.id,'Recall this'),label:s.STICKY_LABEL,html:'<p>Recall this</p><p>தமிழ் line</p>',color:'yellow'},named={...s.fresh('note',st.id,'Explicit title'),label:s.STICKY_LABEL,html:'<p>Different body</p>',color:'pink'}
 await s.put(n,st,...notes,auto,named)
 const unmount=m.mount(n.id,st.id),notesRoot=await until(()=>document.querySelector('[data-owner="'+n.id+'"] .notes-collection'),'notes'),stickyRoot=await until(()=>document.querySelector('[data-owner="'+st.id+'"] .sticky-collection'),'stickies')
 const count=()=>notesRoot.querySelector('.notes-topic-heading>button:first-child')?.textContent
 assert.equal(notesRoot.querySelectorAll('.notes-card').length,48);assert.match(count(),/\(49\)/)
 const excerpt=notesRoot.querySelector('[aria-label="Open note Note 48"] .notes-excerpt');assert.equal(excerpt.textContent,'தமிழ் network needle next line')
 console.log('PASS full filtered topic count across initial page, paragraph/inline-aware Tamil preview')
 await pause(100);await click(notesRoot,'Show more notes');await until(()=>notesRoot.querySelectorAll('.notes-card').length===49,'expanded page');assert.match(count(),/\(49\)/)
 await input(notesRoot.querySelector('[aria-label="Search notes"]'),'needle')
 await until(()=>notesRoot.querySelectorAll('.notes-card').length===2,'search results');assert.match(count(),/\(2\)/)
 console.log('PASS Show more retains full count; search heading reflects matched rows only')
 const autoCard=stickyRoot.querySelector('[data-sticky-id="'+auto.id+'"] .sticky-collection-hit'),namedCard=stickyRoot.querySelector('[data-sticky-id="'+named.id+'"] .sticky-collection-hit')
 assert.ok(autoCard);assert.equal(autoCard.querySelector(':scope>strong'),null);assert.equal(autoCard.getAttribute('aria-label'),'Edit sticky: Recall this');assert.equal(autoCard.textContent.match(/Recall this/g)?.length,1)
 assert.equal(namedCard.querySelector(':scope>strong').textContent,'Explicit title')
 assert.equal((await s.db.entries.get(auto.id)).name,'Recall this')
 console.log('PASS auto-title displayed once, distinct explicit title retained, saved name/accessibility unchanged')
 unmount()
 // Association capability proof only: no linked-sticky product implementation.
 // Reserve a hypothetical string marker in a field already carried by all
 // backup formats. Test current copy behavior to identify required remap.
 const folder=s.fresh('folder','','Link fixture'),nf=s.fresh('notes',folder.id,'Notes links'),sf=s.fresh('stickies',folder.id,'Sticky links')
 const note={...s.fresh('note',nf.id,'Linked note'),html:'<p>Tamil note</p>'},link='study-note-link:v1:'+note.id
 const linked={...s.fresh('note',sf.id,'Linked sticky'),label:s.STICKY_LABEL,html:'<p>Linked text</p>',trick:link}
 await s.put(folder,nf,sf,note,linked)
 const copied=await s.transfer([folder.id],'',true),copiedNote=copied.find(x=>x.type==='note'&&x.label!==s.STICKY_LABEL),copiedSticky=copied.find(x=>x.type==='note'&&x.label===s.STICKY_LABEL)
 assert.notEqual(copiedNote.id,note.id);assert.equal(copiedSticky.trick,link);assert.notEqual(copiedSticky.trick,'study-note-link:v1:'+copiedNote.id)
 console.log('PROOF proposed marker is preserved but current subtree copy does NOT remap linked note ID (mandatory fix before enabling linking)')
 await s.patch(note.id,{trash:Date.now()});assert.equal(s.trashed(note.id),true);assert.equal(s.get(linked.id).trick,link);await s.restoreTrash(note.id);assert.equal(s.trashed(note.id),false);assert.equal(s.get(linked.id).trick,link)
 const backup=await s.makeBackup(),record=backup.entries.find(x=>x.id===linked.id);assert.equal(record.trick,link)
 const pq=await m.decodeParquet(new Blob([m.encodeParquet(backup)]));assert.equal(pq.entries.find(x=>x.id===linked.id).trick,link)
 const frozen=await s.freezePortableSnapshot(),source=await m.sourceFromFrozenIdb(frozen.connection,frozen.check),writer={chunks:[],write(chunk){this.chunks.push(new Uint8Array(chunk))},close(){},abort(){this.chunks=[]}}
 try{await m.exportSdesk(source,writer)}finally{frozen.release()}
 const stage=new m.IdbSdeskStage({htmlRefs:()=>[],enforceQuota:false})
 try{await m.importSdesk(new Blob(writer.chunks),stage);const rows=[];for await(const row of stage.rows('entries'))rows.push(row);assert.equal(rows.find(x=>x.id===linked.id).trick,link)}finally{await stage.dispose()}
 await s.patch(note.id,{trash:Date.now()});await s.purge(note.id);assert.equal(s.get(note.id),undefined);assert.equal(s.get(linked.id).trick,link)
 const restore=await s.readBackup(new File([JSON.stringify(backup)],'synthetic-link.json',{type:'application/json'}));await restore.restore()
 assert.equal((await s.db.entries.get(note.id)).id,note.id);assert.equal((await s.db.entries.get(linked.id)).trick,link)
 console.log('PROOF existing marker survives Parquet, raw portable SDESK stage, Trash/restore, note purge without cascade, actual JSON restore; no new codec field')
 s.db.close()
}finally{await rm(bundleDir,{recursive:true,force:true});dom.window.close()}
