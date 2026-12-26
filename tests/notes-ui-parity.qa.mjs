import {collectionSearchDOM} from './collection-search-helper.mjs'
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
 const previewCard=notesRoot.querySelector('[aria-label="Open note Note 48"]').closest('.notes-card'),excerpt=previewCard.querySelector('.notes-excerpt');assert.equal(excerpt.textContent,'தமிழ் network needle next line');assert.ok(excerpt.matches('[data-study-readable]')&&!excerpt.closest('button'),'Saved preview must be selectable outside Open control')
 console.log('PASS full filtered topic count across initial page, paragraph/inline-aware Tamil preview')
 await pause(100);await click(notesRoot,'Show more notes');await until(()=>notesRoot.querySelectorAll('.notes-card').length===49,'expanded page');assert.match(count(),/\(49\)/)
 await input(await collectionSearchDOM(notesRoot,'Search notes',until),'needle')
 await until(()=>notesRoot.querySelectorAll('.notes-card').length===2,'search results');assert.match(count(),/\(2\)/)
 console.log('PASS Show more retains full count; search heading reflects matched rows only')
 const autoCard=stickyRoot.querySelector('[data-sticky-id="'+auto.id+'"] .sticky-collection-hit'),namedCard=stickyRoot.querySelector('[data-sticky-id="'+named.id+'"] .sticky-collection-hit')
 assert.ok(autoCard);assert.equal(autoCard.querySelector(':scope>strong'),null);assert.equal(autoCard.closest('[data-sticky-id]').querySelector('button[aria-label^="Edit sticky:"]').getAttribute('aria-label'),'Edit sticky: Recall this');assert.ok(autoCard.hasAttribute('data-study-readable'));assert.equal(autoCard.textContent.match(/Recall this/g)?.length,1)
 assert.equal(namedCard.querySelector(':scope>strong').textContent,'Explicit title')
 assert.equal((await s.db.entries.get(auto.id)).name,'Recall this')
 console.log('PASS auto-title displayed once, distinct explicit title retained, saved name/accessibility unchanged')
 await click(notesRoot,'Open note Note 48')
 const reader=await until(()=>notesRoot.querySelector('.notes-reading'),'reader')
 const heading=reader.querySelector('.notes-reader-heading'),body=reader.querySelector('.notes-reader-body')
 assert.equal(heading.querySelector('h1').textContent,'Note 48');assert.equal(heading.querySelector('button'),null)
 assert.equal(reader.querySelector('.notes-reader-disclosure'),null);assert.ok(body.querySelector('.rich'));assert.equal(body.hidden,false)
 assert.deepEqual([...reader.querySelectorAll('.notes-reader-body .rich>p')].map(p=>p.textContent),['தமிழ்','network needle','nextline']);assert.equal(reader.querySelectorAll('.notes-reader-body .rich br').length,1)
 const original=await s.db.entries.get(notes[48].id)
 heading.querySelector('h1').click();await pause(40)
 assert.equal(body.hidden,false);assert.equal(body.querySelector('.rich').textContent,original.html.replace(/<[^>]+>/g,''));assert.equal(heading.querySelector('h1').textContent,'Note 48')
 assert.deepEqual(await s.db.entries.get(notes[48].id),original)
 assert.equal(reader.querySelectorAll('[aria-label="Export"]').length,0);assert.deepEqual([...reader.querySelectorAll('[aria-label="Export this note"] button')].map(b=>b.textContent.trim()),['PDF','PNG','HTML']);assert.ok([...reader.querySelectorAll('[aria-label="Export this note"] button')].every(b=>!b.disabled));assert.ok(reader.querySelector('[aria-label="Linked sticky notes"]'))
 await click(notesRoot,'Large reading text')
 assert.equal(reader.dataset.readingScale,'large')
 assert.equal(localStorage.getItem('study-reading-scale'),'large')
 await click(notesRoot,'Edit note')
 await until(()=>notesRoot.querySelector('[aria-label="Rich text content"]'),'actual editor before preview')
 await until(()=>!notesRoot.querySelector('[aria-label="Preview draft"]').disabled,'Preview ready')
 await click(notesRoot,'Preview draft')
 const preview=await until(()=>notesRoot.querySelector('.notes-draft-preview'),'draft preview')
 assert.equal(preview.dataset.readingScale,'large')
 assert.ok(preview.querySelector('.rich').textContent.includes('needle'))
 await click(notesRoot,'Edit draft')
 await click(notesRoot,'Cancel note editing')
 await until(()=>notesRoot.querySelector('.notes-reading'),'reader after unchanged draft')
 await click(notesRoot,'Compact reading text')
 assert.equal(notesRoot.querySelector('.notes-reading').dataset.readingScale,'compact')
 await click(notesRoot,'Standard reading text')
 assert.equal(notesRoot.querySelector('.notes-reading').dataset.readingScale,'comfortable')
 assert.deepEqual(await s.db.entries.get(notes[48].id),original)
 console.log('PASS Wave4 reader scale survives editor preview, no authored changes')
 await click(notesRoot,'All notes');await input(await collectionSearchDOM(notesRoot,'Search notes',until),'')
 const other={...s.fresh('note',n.id,'Ungrouped note'),html:'<p>misc</p>',updated:Date.now()+1000};await s.put(other)
 await until(()=>notesRoot.querySelector('[aria-label="New note in Other notes"]'),'ungrouped add');await click(notesRoot,'New note in Other notes');assert.equal(notesRoot.querySelector('[aria-label="Topic / tags"]').value,'')
 const noteEdit=notesRoot.querySelector('.notes-edit'),header=noteEdit.querySelector('.notes-editor-header')
 assert.deepEqual([...header.querySelectorAll('button')].map(b=>b.getAttribute('aria-label')),['Cancel note editing','Save note'])
 assert.ok(header.querySelector('.notes-title-input'))
 assert.ok(noteEdit.querySelector('.notes-page-heading [aria-label="Topic / tags"]'))
 await until(()=>noteEdit.querySelector('[aria-label="Rich text content"]'),'actual editor')
 const newTitle=noteEdit.querySelector('[aria-label="Note title"]')
 await input(newTitle,'Keyboard saved note')
 assert.equal(await s.db.entries.where('parentId').equals(n.id).filter(e=>e.name==='Keyboard saved note').count(),0)
 await until(()=>!notesRoot.querySelector('[aria-label="Save note"]').disabled,'Save ready')
 const saveKey=new KeyboardEvent('keydown',{key:'s',ctrlKey:true,bubbles:true,cancelable:true})
 newTitle.dispatchEvent(saveKey)
 assert.equal(saveKey.defaultPrevented,true)
 await until(()=>notesRoot.querySelector('.notes-reading'),'explicit keyboard save')
 assert.equal(await s.db.entries.where('parentId').equals(n.id).filter(e=>e.name==='Keyboard saved note').count(),1)
 console.log('PASS Wave4 explicit Ctrl+S commits once only after the user action')
 console.log('PASS Notes title and Save/Cancel share persistent writing header, compact topic and writing canvas')
 console.log('PASS Other notes group offers direct Add without forced topic')
 console.log('PASS note title is plain text; content remains visible and saved data unchanged')
 unmount();s.db.close()
}finally{await rm(bundleDir,{recursive:true,force:true});dom.window.close()}
