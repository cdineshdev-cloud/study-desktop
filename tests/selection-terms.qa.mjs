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
for(const k of ['HTMLElement','HTMLInputElement','HTMLTextAreaElement','HTMLSelectElement','Element','Text','Node','DOMParser','MutationObserver','CustomEvent','Event','MouseEvent','KeyboardEvent','Range','Selection','FormData','DOMRect','HTMLDialogElement'])set(k,dom.window[k])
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
const observers=[]
class MockIntersectionObserver{
 constructor(callback){this.callback=callback;this.targets=new Set();observers.push(this)}
 observe(target){this.targets.add(target)}
 unobserve(target){this.targets.delete(target)}
 disconnect(){this.targets.clear()}
 fire(target,isIntersecting){if(this.targets.has(target))this.callback([{target,isIntersecting}])}
}
set('IntersectionObserver',MockIntersectionObserver);dom.window.IntersectionObserver=MockIntersectionObserver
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
 await menu(kind==='Flashcard File'?'New Terms File (.terms)':'New '+kind)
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
 await build({stdin:{contents:"import './src/app/main';export * from './src/storage/store';export {prepareNoteExport} from './src/features/notes/note-export'; export * from './src/shared/operation-progress';",resolveDir:checkout,loader:'tsx',sourcefile:'qa-selection-entry.tsx'},platform:'node',format:'esm',bundle:true,outfile:target,jsx:'automatic',logLevel:'error'})
 module=await import(pathToFileURL(target).href);await until(()=>document.querySelector('#desktop .finder-desktop[role="region"]'),'ready')
 const folder=module.fresh('folder','','Study');await module.put(folder)
 const notes=module.fresh('notes',folder.id,'Selected Notes');await module.put(notes)
 const note={...module.fresh('note',notes.id,'Selection QA'),html:'<p>Networking தமிழ் text</p><pre><code>Networking</code></pre>'};await module.put(note)
 const terms=module.fresh('deck',folder.id,'Selected Terms');await module.put(terms)
 const before=await module.db.entries.get(note.id)
 const open=async(label,scope=document)=>{const b=await until(()=>button(label,scope),label);b.dispatchEvent(new MouseEvent('dblclick',{bubbles:true,cancelable:true,detail:2}));await sleep(100)}
 await open('Study — Folder');await open('Selected Notes.notes — Notes File',active());await click('Open note Selection QA',active())
 const choose=async()=>{
  const text=await until(()=>document.querySelector('.notes-reading .rich p')?.firstChild,'source text');const range=document.createRange();range.setStart(text,0);range.setEnd(text,10);window.getSelection().removeAllRanges();window.getSelection().addRange(range)
  const native=new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:100,clientY:130});text.parentElement.dispatchEvent(native);assert.equal(native.defaultPrevented,false);text.parentElement.dispatchEvent(new KeyboardEvent('keydown',{key:'F10',shiftKey:true,bubbles:true,cancelable:true}))
  const action=await until(()=>[...document.querySelectorAll('.app-context-menu [role=menuitem]')].find(item=>item.textContent.trim()==='Add to Terms'),'Add to Terms');action.click()
  const d=await until(()=>dialog()?.getAttribute('aria-label')==='Add to Terms'&&dialog(),'destination')
  const sel=d.querySelector('select[name=destination]');sel.value=terms.id;sel.dispatchEvent(new Event('change',{bubbles:true}));await submit('Continue')
  const form=await until(()=>document.querySelector('dialog.term-editor-dialog[open]'),'Term form')
  assert.equal(form.querySelector('[aria-label="Text"]').value,'Networking');assert.equal(module.kids(terms.id).length,0);return form
 }
 let form=await choose();[...form.querySelectorAll('button')].find(b=>b.textContent==='Cancel').click();await until(()=>!form.isConnected,'cancel')
 assert.equal(module.kids(terms.id).length,0);assert.deepEqual(await module.db.entries.get(note.id),before)
 await click('Show Selected Notes.notes',document.querySelector('#dock'))
 form=await choose();setValue(form.querySelector('[aria-label="Meaning"]'),'பிணையம்');setValue(form.querySelector('[aria-label="Memory Trick"]'),'Network together')
 const save=await until(()=>[...form.querySelectorAll('button')].find(b=>b.textContent==='Save'&&!b.disabled),'manual Save ready');save.click()
 await until(()=>module.kids(terms.id).length===1,'committed term')
 const term=module.kids(terms.id)[0];assert.equal(term.name,'Networking');assert.equal(term.answer,'பிணையம்');assert.equal(term.trick,'Network together');assert.deepEqual(await module.db.entries.get(note.id),before)
 console.log('PASS selection, existing destination, actual manual Cancel/Save, unchanged original note')
 await click('Show Selected Notes.notes',document.querySelector('#dock'))
 const source=await until(()=>document.querySelector('.notes-reading .rich p')?.firstChild,'read source again');await sleep(400);assert.equal(document.querySelector('.notes-reading .rich pre code')?.textContent,'Networking','zero-relevance syntax never removes authored code')
 Object.defineProperty(document,'caretPositionFromPoint',{configurable:true,value:()=>({offsetNode:source,offset:3})})
 const preview=await until(()=>{const e=new MouseEvent('pointermove',{bubbles:true,clientX:100,clientY:100});Object.defineProperty(e,'pointerType',{value:'mouse'});source.parentElement.dispatchEvent(e);return document.querySelector('.saved-term-preview')},'committed term preview')
 assert.match(preview.textContent,/பிணையம்/);assert.match(preview.textContent,/Network together/);assert.match(preview.textContent,/Selected Terms/)
 assert.deepEqual(await module.db.entries.get(note.id),before);assert.equal(document.querySelector('.notes-reading .rich').innerHTML,before.html)
 const exported=await module.prepareNoteExport(await module.db.entries.get(note.id));assert.equal(exported.article.querySelector('section').innerHTML,before.html);assert.doesNotMatch(exported.article.outerHTML,/Network together|பிணையம்|saved-term-preview|study-saved-term/)
 console.log('PASS automatic committed term preview, actual PDF/PNG preparation and source HTML unchanged')
 await click('Close term preview',preview);await click('Edit note',active());await until(editor,'source editor')
 const editNode=document.querySelector('.editor.tiptap p').firstChild
 Object.defineProperty(document,'caretPositionFromPoint',{configurable:true,value:()=>({offsetNode:editNode,offset:3})})
 const move=new MouseEvent('pointermove',{bubbles:true,clientX:100,clientY:100});Object.defineProperty(move,'pointerType',{value:'mouse'});editNode.parentElement.dispatchEvent(move)
 await sleep(350);assert.equal(document.querySelector('.saved-term-preview'),null,'no preview when editing');assert.deepEqual(await module.db.entries.get(note.id),before)
 console.log('PASS no term preview while editing')
 // Hold the reader's index cursor before entry iteration. An explicit save
 // must commit and publish success independently, and closing cancels the
 // stale reader without a discard warning. Reopen reads newly committed data.
 const where=module.db.entries.where;let scans=0,releaseScan,held=true
 const gate=new Promise(resolve=>releaseScan=resolve)
 module.db.entries.where=function(...args){
  const query=where.apply(this,args)
  if(args[0]==='type'){
   const equals=query.equals.bind(query)
   query.equals=value=>{
    const collection=equals(value)
    if(value==='card'){
     const untilMethod=collection.until.bind(collection)
     collection.until=(...filters)=>{
      const filtered=untilMethod(...filters),each=filtered.each.bind(filtered)
      filtered.each=async fn=>{scans++;if(held)await gate;return each(fn)}
      return filtered
     }
    }
    return collection
   }
  }
  return query
 }
 let confirms=0;const originalConfirm=window.confirm;window.confirm=()=>{confirms++;return false}
 try{
  editor().commands.setContent('<p>Networking TCP durable saved text</p>',{emitUpdate:true})
  await module.put({...module.fresh('card',terms.id,'TCP'),answer:'Transport protocol',trick:'Reliable stream'})
  await sleep(320);assert.equal(scans,0,'no committed term scan while editor open')
  await click('Save note',active());await until(()=>document.querySelector('.notes-reading')?.textContent.includes('durable saved text'),'saved reader')
  assert.match(document.querySelector('#toast').textContent,/Saved locally/);assert.equal(module.unsaved(),false)
  assert.match((await module.db.entries.get(note.id)).html,/TCP durable saved text/)
  await until(()=>scans>0&&module.getOperationTasks().some(t=>t.kind==='prepare'),'reader scan actually held')
  assert.doesNotMatch(document.querySelector('.island-pill').textContent,/Saving/)
  await closeActive();assert.equal(confirms,0,'saved note closes without discard warning')
  await until(()=>!module.getOperationTasks().some(t=>t.kind==='prepare'),'closed reader prep cleared')
  assert.equal(module.unsaved(),false)
  held=false;releaseScan()
  await open('Study — Folder');await open('Selected Notes.notes — Notes File',active());await click('Open note Selection QA',active())
  const text=await until(()=>document.querySelector('.notes-reading .rich p')?.firstChild,'reopened durable note')
  Object.defineProperty(document,'caretPositionFromPoint',{configurable:true,value:()=>({offsetNode:text,offset:12})})
  const popup=await until(()=>{const e=new MouseEvent('pointermove',{bubbles:true,clientX:100,clientY:100});Object.defineProperty(e,'pointerType',{value:'mouse'});text.parentElement.dispatchEvent(e);return document.querySelector('.saved-term-preview')},'reopened current term preview')
  assert.match(popup.textContent,/Transport protocol/);assert.match(popup.textContent,/Reliable stream/);assert.equal(module.unsaved(),false)
  assert.ok(scans>=2,'reopened reader rebuilt cancelled index')
  console.log('PASS durable Saved before held preview mapping; close cancels reader task without warning; reopen rebuilds current committed Terms')
 }finally{held=false;releaseScan();module.db.entries.where=where;window.confirm=originalConfirm}



 // Regression: large single paragraph formerly exceeded the reader projection
 // budget and returned no term preview anywhere. Use the real mounted editor,
 // manual Save, reader, committed Terms index and UI event handlers.
 const oldPopup=document.querySelector('.saved-term-preview');if(oldPopup)await click('Close term preview',oldPopup)
 await click('Edit note',active());await until(editor,'large editor')
 const words='Networking '.repeat(2000),longHtml='<p>'+words+'Net<strong>work</strong>ing</p>'
 editor().commands.setContent(longHtml,{emitUpdate:true});await click('Save note',active())
 const paragraph=await until(()=>{const p=document.querySelector('.notes-reading .rich p');return p?.textContent.length>20000&&p},'large saved reader')
 const durable=await module.db.entries.get(note.id),raw=paragraph.innerHTML,initial=paragraph.firstChild
 assert.equal(raw,longHtml.slice(3,-4));assert.equal(durable.html,longHtml)
 async function previewAt(text,offset,meaning=/பிணையம்/){
  Object.defineProperty(document,'caretPositionFromPoint',{configurable:true,value:()=>({offsetNode:text,offset})})
  const popup=await until(()=>{const e=new MouseEvent('pointermove',{bubbles:true,clientX:100,clientY:100});Object.defineProperty(e,'pointerType',{value:'mouse'});text.parentElement.dispatchEvent(e);return document.querySelector('.saved-term-preview')},'large reader committed term hover',5000)
  assert.match(popup.textContent,meaning);assert.match(popup.textContent,/Network together/);await click('Close term preview',popup)
 }
 for(const offset of [3,11003,21992])await previewAt(initial,offset)
 const strong=paragraph.querySelector('strong').firstChild;await previewAt(strong,2)
 const sel=document.createRange();sel.setStart(initial,11000);sel.setEnd(initial,11010);window.getSelection().removeAllRanges();window.getSelection().addRange(sel)
 paragraph.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',altKey:true,bubbles:true,cancelable:true}))
 const keyboardPopup=await until(()=>document.querySelector('.saved-term-preview'),'long reader keyboard preview');assert.match(keyboardPopup.textContent,/பிணையம்/);await click('Close term preview',keyboardPopup);window.getSelection().removeAllRanges()
 const touch=(type,text)=>{const e=new MouseEvent(type,{bubbles:true,clientX:100,clientY:100});Object.defineProperties(e,{pointerType:{value:'touch'},pointerId:{value:1}});text.parentElement.dispatchEvent(e)}
 Object.defineProperty(document,'caretPositionFromPoint',{configurable:true,value:()=>({offsetNode:initial,offset:8003})})
 touch('pointerdown',initial);touch('pointerup',initial)
 const tapPopup=await until(()=>document.querySelector('.saved-term-preview'),'large reader emulated touch tap');assert.match(tapPopup.textContent,/பிணையம்/);await click('Close term preview',tapPopup)
 touch('pointerdown',initial);await sleep(500);touch('pointerup',initial);await sleep(50);assert.equal(document.querySelector('.saved-term-preview'),null,'stationary long hold does not open lookup')
 assert.equal(paragraph.innerHTML,raw);assert.deepEqual(await module.db.entries.get(note.id),durable)
 await module.put({...await module.db.entries.get(term.id),answer:'Updated committed meaning'})
 await previewAt(initial,8003,/Updated committed meaning/);assert.deepEqual(await module.db.entries.get(note.id),durable)
 console.log('PASS mounted large reader 22010 chars: first/middle/final/rich-inline hover, exact Alt+Enter selection, emulated touch tap and long-hold suppression, committed term refresh; unchanged durable note data')

}finally{try{module?.db.close()}catch{};dom.window.close();await rm(bundleDir,{recursive:true,force:true})}
