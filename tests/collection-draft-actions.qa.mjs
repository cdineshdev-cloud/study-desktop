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
 const source="import React,{useState} from 'react';import {createRoot} from 'react-dom/client';import {flushSync} from 'react-dom';import Deck from './src/features/terms/deck';export * from './src/storage/store';export * from './src/desktop/collection-routing';export {openUnsavedReview} from './src/pwa/restart-review';const root=createRoot(document.getElementById('root'));function Harness({id}){const [child,setChild]=useState();const [active,setActive]=useState(true);return <><button id='restore' onClick={()=>setActive(true)}>Restore</button><Deck id={id} childId={child} onOpenChild={setChild} active={active} onMinimize={()=>setActive(false)}/></>;}export function mount(id){flushSync(()=>root.render(<Harness id={id}/>))}"
 await build({stdin:{contents:source,resolveDir:checkout,loader:'tsx',sourcefile:'terms-same-tick-entry.tsx'},platform:'node',format:'esm',bundle:true,outfile:target,jsx:'automatic',logLevel:'error'})
 module=await import(pathToFileURL(target).href);await module.init()
 const a=module.fresh('deck','','QA Terms');await module.put(a);module.mount(a.id)
 const dialog=()=>document.querySelector('dialog.term-editor-dialog[open]')
 const setValue=(input,value)=>{const proto=input.tagName==='TEXTAREA'?dom.window.HTMLTextAreaElement.prototype:dom.window.HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(proto,'value').set.call(input,value);input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}))}
 assert.equal(document.querySelector('button[aria-label="Add term"]').disabled,true,"Add must be blocked while recovery lookup is pending")
 ;(await until(()=>document.querySelector('button[aria-label="Add term"]:enabled'),'Add term enabled after recovery lookup')).click()
 await until(()=>dialog()?.querySelector('.editor.tiptap')?.editor,'editor');await sleep(40)
 setValue(dialog().querySelector('[aria-label="Text"]'),'Race தமிழ்')
 setValue(dialog().querySelector('[aria-label="Meaning"]'),'Meaning')
 await sleep(40)
 const rows=module.getCollectionDraftActionsSnapshot()
 assert.equal(rows.length,1);assert.equal(rows[0].ownerId,a.id);assert.equal(rows[0].name,'QA Terms.terms');assert.equal(rows[0].childName,'Race தமிழ்')
 assert.equal(module.getCollectionDraftActionsSnapshot(),rows)
 assert.equal(await module.saveCollectionDraft(a.id),false)
 await until(()=>dialog().querySelector('[role=alert]'),'validation')
 assert.equal(await module.db.entries.count(),1)
 assert.equal(module.getCollectionDraftActionsSnapshot().length,1)
 setValue(dialog().querySelector('[aria-label="Memory Trick"]'),'Hook')
 await sleep(60)
 assert.equal(await module.db.entries.count(),1)
 const editor=dialog().querySelector('.editor.tiptap').editor
 const save=[...dialog().querySelectorAll('button')].find(b=>b.textContent.trim()==='Save')
 assert.ok(save&&!save.disabled)
 const expected='<p><strong>Extra தமிழ் exact</strong></p>'
 editor.commands.setContent(expected,{emitUpdate:true})
 assert.match(editor.getHTML(),/Extra தமிழ் exact/)
 // Reproduce CI same-tick race: no sleep, no await, no React flush between
 // synchronous Tiptap onUpdate and explicit Save click.
 dialog().querySelector('[aria-label="Minimize Terms window"]').click()
 await until(()=>!dialog(),'minimized')
 assert.equal(module.getCollectionDraftActionsSnapshot().length,1)
 assert.equal(await module.db.entries.count(),1)
 const p=module.saveCollectionDraft(a.id),q=module.saveCollectionDraft(a.id);assert.equal(p,q)
 assert.equal(await p,true)
 assert.equal(module.getCollectionDraftActionsSnapshot().length,0)
 await until(()=>!dialog(),'saved')
 const term=module.kids(a.id).find(c=>c.name==='Race தமிழ்');assert.ok(term)
 assert.equal(term.html,expected,'Manual Save must persist current rich editor HTML even on same event-loop tick')
 assert.equal((await module.db.entries.get(term.id)).html,expected)
 assert.equal(module.kids(a.id).length,1)
 // Exact per-row discard is the editor's real recovery-cleanup/close
 // action. Replacing a registration, even with identical displayed labels,
 // must invalidate yesterday's review row and cannot discard the new draft.
 let calls=0
 const data={name:'Same label',childId:'same-child',childName:'Same child'}
 const oldAction=module.registerCollectionDraftActions('qa-stale',{getDraft:()=>data,save:async()=>false,discard:async()=>{calls++;return true}})
 const stale=module.getCollectionDraftActionsSnapshot().find(r=>r.ownerId==='qa-stale')
 const newAction=module.registerCollectionDraftActions('qa-stale',{getDraft:()=>data,save:async()=>false,discard:async()=>{calls++;return true}})
 assert.equal(module.canDiscardCollectionDraft(stale),false);assert.equal(await module.discardCollectionDraft(stale),false);assert.equal(calls,0);oldAction();newAction()
 document.querySelector('#restore').click();await sleep(40)
 ;(await until(()=>document.querySelector('button[aria-label="Add term"]:enabled'),'Add second term')).click()
 await until(()=>dialog()?.querySelector('.editor.tiptap')?.editor,'second editor')
 setValue(dialog().querySelector('[aria-label="Text"]'),'Discard exact term')
 await sleep(40)
 const discardRow=module.getCollectionDraftActionsSnapshot().find(r=>r.ownerId===a.id);assert.ok(discardRow&&module.canDiscardCollectionDraft(discardRow))
 const confirmedRevision=module.collectionDraftRevision(discardRow);assert.ok(confirmedRevision)
 // Actual mounted body-only update preserves the displayed row identity,
 // but must invalidate the earlier confirmation, without autosaving.
 const laterBody='<p>Newer unsaved body தமிழ்</p>'
 dialog().querySelector('.editor.tiptap').editor.commands.setContent(laterBody,{emitUpdate:true})
 assert.equal(module.getCollectionDraftActionsSnapshot().find(r=>r.ownerId===a.id),discardRow)
 assert.notEqual(module.collectionDraftRevision(discardRow),confirmedRevision)
 assert.equal(await module.discardCollectionDraft(discardRow,confirmedRevision),false)
 assert.ok(dialog());assert.equal(dialog().querySelector('.editor.tiptap').editor.getHTML(),laterBody)
 assert.equal(module.kids(a.id).length,1);assert.equal((await module.db.entries.get(term.id)).html,expected)
 const freshRevision=module.collectionDraftRevision(discardRow)
 // A content notification even in the same microtask interval after the
 // confirmed request must stop before the owning asynchronous discard.
 const pendingDiscard=module.discardCollectionDraft(discardRow,freshRevision)
 module.notifyCollectionDraftActions(a.id);assert.equal(await pendingDiscard,false);assert.ok(dialog())
 assert.equal(dialog().querySelector('.editor.tiptap').editor.getHTML(),laterBody)
 const revisedRow=module.getCollectionDraftActionsSnapshot().find(r=>r.ownerId===a.id)
 assert.equal(await module.discardCollectionDraft(revisedRow,module.collectionDraftRevision(revisedRow)),true);await until(()=>!dialog(),'discarded editor closed')
 assert.equal(module.getCollectionDraftActionsSnapshot().length,0);assert.equal(module.kids(a.id).length,1);assert.equal((await module.db.entries.get(term.id)).html,expected)
 // Mount the actual restart-review modal. The confirmed operation must not
 // expose the underlying editor while its owning journal cleanup is pending.
 let releaseDiscard,discardCalls=0,saveCalls=0,unregister
 unregister=module.registerCollectionDraftActions('qa-modal-discard',{getDraft:()=>({name:'Pending synthetic cleanup',childId:'child',childName:'Exact child'}),save:async()=>{saveCalls++;return false},discard:async()=>{discardCalls++;await new Promise(ok=>{releaseDiscard=ok});unregister();return true}})
 const oldConfirm=window.confirm;window.confirm=()=>true
 try{
  module.openUnsavedReview()
  const review=await until(()=>document.querySelector('dialog[open][aria-label="Unsaved files"]'),'mounted review')
  const control=()=>review.querySelector('button[aria-label="Discard Pending synthetic cleanup · Exact child"]')
  ;(await until(()=>control()&&!control().disabled&&control(),'exact discard control')).click()
  await until(()=>typeof releaseDiscard==='function','owning cleanup pending')
  assert.equal(review.open,true);assert.equal(discardCalls,1);assert.equal(saveCalls,0)
  assert.equal(review.querySelector('button[aria-label="Open Pending synthetic cleanup · Exact child"]').disabled,true)
  assert.equal(review.querySelector('button[aria-label="Save Pending synthetic cleanup · Exact child"]').disabled,true)
  assert.equal([...review.querySelectorAll('button')].find(b=>b.textContent.trim()==='Cancel').disabled,true)
  review.querySelector('button[aria-label="Close dialog"]').click();assert.equal(review.open,true,'outer close must not release the underlying editor')
  const escape=new Event('cancel',{cancelable:true});review.dispatchEvent(escape);assert.equal(escape.defaultPrevented,true)
  releaseDiscard()
  await until(()=>review.textContent.includes('No unsaved files.')&&[...review.querySelectorAll('button')].some(b=>b.textContent.trim()==='Continue'&&!b.disabled),'cleanup complete within same review')
  assert.equal(review.open,true);assert.equal(saveCalls,0)
  ;[...review.querySelectorAll('button')].find(b=>b.textContent.trim()==='Cancel').click()
  await until(()=>!review.open,'review closed after cleanup')
 }finally{window.confirm=oldConfirm;unregister()}
 assert.equal(module.kids(a.id).length,1);assert.equal((await module.db.entries.get(term.id)).html,expected)
 console.log('PASS stale body/revision refuses discard; confirmed owning cleanup stays within modal and never autosaves; exact saved rows preserved')
 console.log('PASS stable dirty registry, validation retention, minimization, explicit coalesced Save, exact rich Extra and no pre-Save durable record')
}finally{module?.db.close();dom.window.close();await rm(bundleDir,{recursive:true,force:true})}
