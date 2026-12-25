import {assertCompactToolbar} from './compact-toolbar-helper.mjs'
import {openNewFilesDOM,openDesktopActionsDOM,openSettingsTileDOM} from './desktop-actions-helper.mjs'
/** Actual React UI integration with synthetic JSDOM + fake IndexedDB. */
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {resolve,join,dirname} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {build} from 'esbuild'
import {installWebpFixture,pngFixture} from './webp-ui-fixture.mjs'
const qaDeps=process.argv[2];if(!qaDeps)throw Error('Pass absolute test-only node_modules')
const req=createRequire(join(resolve(qaDeps),'..','package.json'))
const {JSDOM,VirtualConsole}=req('jsdom')
const fake=req('fake-indexeddb')
const dom=new JSDOM('<!doctype html><html><body><main id="root"></main><div id="warning" hidden></div><div id="toast" hidden></div></body></html>',{url:'https://qa-study-desktop.invalid/',pretendToBeVisual:true,virtualConsole:new VirtualConsole()})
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
 await menu('New '+kind)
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

let unmount
const ed=()=>document.querySelector('.sticky-collection-editor')?.editor
async function mount(owner){unmount=module.mount(owner.id);await until(()=>button('Add sticky'),'sticky mounted')}
async function lost(){unmount?.();unmount=undefined;await until(()=>!document.querySelector('.sticky-collection'),'sticky unmounted')}
function noTitle(){assert.equal(document.querySelector('[aria-label="Sticky title"]'),null);assertCompactToolbar(document.querySelector('.sticky-collection[aria-label="Sticky editor"]'))}
function beforeUnload(){const e=new Event('beforeunload',{cancelable:true});window.dispatchEvent(e);return e.defaultPrevented}
async function save(){const b=await until(()=>{const x=document.querySelector('.sticky-collection-form button[type=submit]');return x&&!x.disabled&&x},'sticky Save');b.click()}
async function chooseSavedNote(note){
 await click('Choose linked note')
 if(button('Open find saved notes'))await click('Open find saved notes')
 const input=await until(()=>document.querySelector('input[aria-label="Find saved notes"]'),'saved-note tree search')
 setValue(input,note.name)
 const leaf=await until(()=>document.querySelector('[role=tree][aria-label="Saved note tree"] [data-note-id='+JSON.stringify(note.id)+']'),'exact saved-note tree leaf')
 assert.equal(leaf.getAttribute('aria-selected'),'false','search must not silently select a note')
 leaf.querySelector(':scope > .saved-note-tree-row').click()
 await until(()=>leaf.getAttribute('aria-selected')==='true','explicit exact note selection')
 assert.match(button('Choose linked note').textContent,new RegExp(note.name))
}
async function checkpoint(owner,name){let item;const end=Date.now()+20000;while(Date.now()<end){item=await module.studyRecoveryOffer(owner.id);if(item?.summary.title===name&&document.body.textContent.includes('Recovery checkpoint kept locally'))return item;await sleep(50)}throw Error('Checkpoint unavailable '+name+' '+document.body.textContent.slice(-400))}
try{
 await build({stdin:{contents:`import React,{useState} from 'react';import{createRoot}from'react-dom/client';import Sticky from './src/features/sticky/sticky-collection';import './src/shared/editor/drafts';export {default as Dexie} from 'dexie';export * from './src/storage/store';export * from './src/recovery/notes-recovery';export {prepareNoteExport} from './src/features/notes/note-export';export function mount(id){const root=createRoot(document.getElementById('root'));function App(){const [child,setChild]=useState();return <Sticky id={id} childId={child} onOpenChild={setChild}/>};root.render(<App/>);return ()=>root.unmount()}`,resolveDir:checkout,loader:'tsx'},bundle:true,platform:'node',format:'esm',outfile:target,logLevel:'error'})
 module=await import(pathToFileURL(target).href);await module.init();dom.window.confirm=()=>true;const verifyWebp=await installWebpFixture(checkout)
 const owner=module.fresh('stickies','','Recovery Sticky'),notes=module.fresh('notes','','Linked Notes'),note={...module.fresh('note',notes.id,'Saved linked note'),html:'<p>Committed note body</p>'};await module.put(owner,notes,note)
 let savedId
 await test('Sticky new title, rich text, colour and exact linked note recover; beforeunload dirty warns/clean does not; no committed or archive data',async()=>{
  await mount(owner);assert.equal(beforeUnload(),false);await click('Add sticky');await until(ed,'sticky editor')
  noTitle();ed().commands.setContent('<h2>தமிழ் sticky recovery</h2><p>தமிழ் <strong>bold</strong> <em>italic</em></p>',{emitUpdate:true});await click('pink sticky colour');await chooseSavedNote(note)
  assert.equal(beforeUnload(),true);const item=await checkpoint(owner,'தமிழ் sticky recovery');savedId=item.summary.childId;assert.equal(await module.db.entries.count(),3);assert.equal(module.get(savedId),undefined)
  await lost();await until(()=>!module.unsaved(),'no active draft after simulated close');assert.equal(beforeUnload(),false)
  const backup=await module.makeBackup();assert.doesNotMatch(JSON.stringify(backup),/sticky recovery/);assert.equal(await module.db.assets.count(),0)
  await mount(owner);await click('Restore recovery draft');await until(ed,'restored sticky editor')
  noTitle();assert.match(ed().getHTML(),/<h2>தமிழ் sticky recovery<\/h2>/);assert.match(ed().getHTML(),/<strong>bold<\/strong>/);assert.match(ed().getHTML(),/<em>italic<\/em>/);assert.equal(button('pink sticky colour').getAttribute('aria-pressed'),'true');assert.match(button('Choose linked note').textContent,/Saved linked note/);assert.equal(module.get(savedId),undefined);assert.equal(beforeUnload(),true)
  await save();await until(()=>module.get(savedId)&&button('Add sticky'),'explicit sticky Save');await until(()=>!module.unsaved(),'settled manual Save')
  const saved=module.get(savedId);assert.equal(saved.name,'தமிழ் sticky recovery');assert.equal(saved.color,'pink');assert.equal(module.stickyLinkedNoteId(saved),note.id);assert.match(saved.html,/<strong>bold<\/strong>/);assert.equal(await module.studyRecoveryOffer(owner.id),undefined);assert.equal(beforeUnload(),false);await lost()
 })
 await test('Existing sticky recovery Cancel preserves linked ID, colour and exact rich committed source',async()=>{
  const committed=module.get(savedId),snapshot=module.canonicalRecoveryEntry(committed)
  await mount(owner);await click('Edit sticky: தமிழ் sticky recovery');await until(ed,'existing sticky');ed().commands.setContent('<p>Changed draft only</p>');await click('periwinkle sticky colour');await checkpoint(owner,committed.name);await lost();await mount(owner);await click('Restore recovery draft');await until(ed,'existing recovered sticky');assert.match(ed().getHTML(),/Changed draft only/);assert.equal(button('periwinkle sticky colour').getAttribute('aria-pressed'),'true');await click('Cancel sticky');await until(()=>button('Add sticky'),'cancel complete')
  assert.equal(module.canonicalRecoveryEntry(module.get(savedId)),snapshot);assert.equal(await module.studyRecoveryOffer(owner.id),undefined);assert.equal(beforeUnload(),false);await lost()
 })
 await test('A newer editor change racing explicit Save remains unsaved and gets new exact-base checkpoint',async()=>{
  await mount(owner);await click('Add sticky');await until(ed,'new sticky editor');noTitle();ed().commands.setContent('<h2>Race sticky</h2><p>First committed body</p>');await checkpoint(owner,'Race sticky')
  const add=module.db.entries.add.bind(module.db.entries);let release,held=false
  module.db.entries.add=async row=>{if(!held&&row.name==='Race sticky'){held=true;await module.Dexie.waitFor(new Promise(r=>release=r))}return add(row)}
  try{await save();await until(()=>release,'actual durable save transaction held');ed().commands.setContent('<p>Newer unsaved body</p>');release();await until(()=>document.body.textContent.includes('Newer changes are still unsaved'),'newer draft preserved')}
  finally{module.db.entries.add=add}
  const first=module.kids(owner.id).find(x=>x.name==='Race sticky');assert.match(first.html,/First committed body/);assert.doesNotMatch(first.html,/Newer unsaved body/)
  const recovered=await checkpoint(owner,'Race sticky');assert.equal(recovered.summary.childId,first.id);assert.equal(beforeUnload(),true);await lost();await mount(owner);await click('Restore recovery draft');await until(ed,'race recovered');assert.match(ed().getHTML(),/Newer unsaved body/);assert.match(module.get(first.id).html,/First committed body/);await save();await until(()=>module.get(first.id).html.includes('Newer unsaved body'),'second explicit Save');await until(()=>button('Add sticky'),'list');assert.equal(module.kids(owner.id).filter(x=>x.name==='Race sticky').length,1);assert.equal(await module.studyRecoveryOffer(owner.id),undefined);await until(()=>!module.unsaved(),'settled');assert.equal(beforeUnload(),false);await lost()
 })

 await test('Rich Sticky upload is staged, recovers exact pixels, and commits only on explicit Save; Cancel adds nothing',async()=>{
  const bytes=pngFixture(),file=new File([bytes],'sticky-pixel.png',{type:'image/png'}),before=await module.db.assets.count()
  const insert=async()=>{
   document.querySelector('.sticky-rich-fieldset .editor-surface').dispatchEvent(new CustomEvent('insert-study-file',{detail:file}))
   await until(()=>ed()?.getHTML().includes('data-asset')&&!document.querySelector('.rich-editor[data-attachment-busy]'),'staged WebP')
   const t=document.createElement('template');t.innerHTML=ed().getHTML();return t.content.querySelector('figure[data-asset]').dataset.asset
  }
  await mount(owner);await click('Add sticky');await until(ed,'new rich sticky')
  noTitle();ed().commands.setContent('<h2>Cancelled image sticky</h2><h2>தமிழ் <strong>example</strong></h2><ul><li><p>bullet</p></li></ul>')
  const cancelled=await insert();assert.equal(await module.db.assets.count(),before);assert.equal(await module.db.assets.get(cancelled),undefined)
  await click('Cancel sticky');await until(()=>button('Add sticky'),'cancelled list');assert.equal(module.kids(owner.id).some(x=>x.name==='Cancelled image sticky'),false);assert.equal(await module.db.assets.count(),before)
  await click('Add sticky');await until(ed,'another rich sticky');noTitle();ed().commands.setContent('<h2>Recovered image sticky</h2><h2>தமிழ் <strong>example</strong></h2><ul><li><p>bullet</p></li></ul><ul data-type="taskList"><li data-type="taskItem" data-checked="true"><p>checked task</p></li></ul>')
  const id=await insert(),expected=ed().getHTML();assert.equal(await module.db.assets.count(),before)
  await chooseSavedNote(note)
  const recovery=await checkpoint(owner,'Recovered image sticky');assert.equal(await module.db.assets.get(id),undefined)
  await lost();await mount(owner);await click('Restore recovery draft');await until(ed,'restored rich sticky')
  assert.equal(ed().getHTML(),expected);assert.equal(await module.db.assets.get(id),undefined)
  await until(()=>document.querySelector('.sticky-rich-fieldset figure img[alt="sticky-pixel.png"]'),'restored staged preview')
  await save();await until(()=>module.get(recovery.summary.childId)&&button('Add sticky'),'image committed')
  const row=module.get(recovery.summary.childId),asset=await module.db.assets.get(id),persisted=module.clean(expected)
  assert.equal(row.html,persisted);assert.match(row.html,/data-checked="true"/);assert.equal(module.stickyLinkedNoteId(row),note.id);assert.equal(await module.db.assets.count(),before+1);await verifyWebp(bytes,asset.blob)
  const exported=await module.prepareNoteExport(note,[row]);assert.equal(exported.images,1);assert.equal(exported.nonVisual,0);assert.match(exported.article.querySelector('.linked-paper img').dataset.exportSource,/^data:image\/webp;base64,/);assert.match(exported.article.textContent,/தமிழ் example/)
  const backup=await module.makeBackup(),data=typeof backup==='string'?JSON.parse(backup):backup;assert.equal(data.entries.find(x=>x.id===row.id).html,persisted);assert.ok(data.assets.some(x=>x.id===id&&x.mime==='image/webp'));await until(()=>document.querySelector('[data-sticky-id="'+row.id+'"] .sticky-paper-preview img'),'committed paper preview');const paper=document.querySelector('[data-sticky-id="'+row.id+'"] .sticky-paper-preview');assert.equal(paper.querySelectorAll('input,button,a[href]').length,0);assert.match(paper.textContent,/checked task/)
  await click('Edit sticky: '+row.name);await until(ed,'reopened rich Sticky');assert.equal(ed().getHTML(),expected);assert.equal(document.querySelector('.sticky-rich-fieldset input[type=checkbox]')?.checked,true);await click('mint sticky colour');await save();await until(()=>module.get(row.id).color==='mint'&&button('Add sticky'),'metadata saved');assert.equal(module.get(row.id).html,persisted);assert.equal(await module.db.assets.count(),before+1);await lost()
 })
 await test('Sticky recovery rejects unsupported staged image types and requires explicit restoration reservation',async()=>{
  const row={...module.fresh('note',owner.id,'Unsupported recovery'),label:module.STICKY_LABEL,html:'<p>Sticky</p>'},asset={id:module.uid(),name:'unsupported.png',blob:new Blob([pngFixture()],{type:'image/png'})};let message=''
  const journal=module.createStudyRecoveryJournal(owner.id,module.get(owner.id),()=>({row,html:row.html,assets:new Map([[asset.id,asset]]),queued:[]}),status=>message=status)
  assert.equal(await journal.checkpoint(),false);assert.match(message,/Unsupported staged recovery attachment for Sticky/);journal.abandon();assert.equal(await module.studyRecoveryOffer(owner.id),undefined)
  assert.throws(()=>module.createStudyRecoveryJournal(owner.id,module.get(owner.id),()=>null,()=>{},1),/reservation/)
 })
}finally{unmount?.();console.log(JSON.stringify({results,passed:results.filter(x=>x.status==='PASS').length,failed:results.filter(x=>x.status==='FAIL').length},null,2));module?.db.close();dom.window.close();await rm(bundleDir,{recursive:true,force:true});process.exit(results.some(r=>r.status==='FAIL')?1:0)}
