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
async function mount(owner){unmount=module.mount(owner.id);await until(()=>button('New note'),'notes mounted')}
async function simulateClose(){unmount?.();unmount=undefined;await until(()=>!document.querySelector('.notes-collection'),'notes closed')}
const ed=()=>document.querySelector('.editor.tiptap')?.editor
const checkpoint=()=>until(()=>document.body.textContent.includes('Recovery checkpoint kept locally'),'recovery checkpoint')
async function offer(owner){return module.noteRecoveryOffer(owner.id)}
async function inspectRecovery(item){const draft=await module.restoreNotesRecovery(item);module.releaseRecoveryReservation(draft);return draft}
async function waitOffer(owner){let record;const end=Date.now()+15000;while(Date.now()<end){record=await offer(owner);if(record)return record;await sleep(40)}throw Error('Checkpoint unavailable for '+owner.name)}
try{
 const exact=await installWebpFixture(checkout),png=pngFixture()
 const harness=`import React,{useState} from 'react';import{createRoot}from'react-dom/client';import Notes from './src/features/notes/notes-collection';export * from './src/storage/store';export * from './src/recovery/notes-recovery';export * from './src/backup/sdesk';export {IdbSdeskStage} from './src/backup/idb-stage';export {sourceFromFrozenIdb} from './src/backup/idb-source';export {portableHtmlRefs} from './src/backup/portable-backup';export function mount(id){const root=createRoot(document.getElementById('root'));function App(){const [child,setChild]=useState();return <Notes id={id} childId={child} onOpenChild={setChild}/>};root.render(<App/>);return ()=>root.unmount()}`
 await build({stdin:{contents:harness,resolveDir:checkout,loader:'tsx'},bundle:true,platform:'node',format:'esm',outfile:target,logLevel:'error'})
 module=await import(pathToFileURL(target).href);await module.init();dom.window.confirm=()=>true
 const owner=module.fresh('notes','','Recovery Notes'),old={...module.fresh('note',owner.id,'Existing saved note'),html:'<p>Original committed text</p>'};await module.put(owner,old)
 let firstRecovery
 await test('Actual Notes rich text and staged WebP checkpoint persists separately; reopen does not auto-commit; archive and replacement gates',async()=>{
  await mount(owner);await click('New note');await until(ed,'note editor')
  setValue(document.querySelector('[aria-label="Note title"]'),'தமிழ் recovered note')
  ed().commands.setContent('<p>தமிழ் recovery <strong>bold</strong></p>',{emitUpdate:true})
  document.querySelector('.editor-surface').dispatchEvent(new CustomEvent('insert-study-file',{detail:new File([png],'recovery-original.png',{type:'image/png'})}))
  await until(()=>ed()?.getHTML().includes('recovery-original.png'),'staged image')
  await checkpoint();firstRecovery=await waitOffer(owner);assert.ok(firstRecovery.restorable);assert.equal(await module.db.assets.count(),0);assert.equal(module.kids(owner.id).length,1);await assert.rejects(()=>module.discardNotesRecovery(firstRecovery.summary),/open in an editor/);assert.equal((await offer(owner)).summary.revision,firstRecovery.summary.revision)
  // A component/application loss, not user-approved Cancel. The separate DB
  // remains; no in-memory draft is committed by cleanup.
  await simulateClose();assert.equal(module.unsaved(),false);assert.equal((await inspectRecovery(firstRecovery)).assets.size,1)
  const backup=await module.makeBackup();assert.equal(backup.entries.length,2);assert.equal(backup.assets.length,0);assert.doesNotMatch(JSON.stringify(backup),/recovered note|recovery-original/)
  const file=new File([JSON.stringify(backup)],'before.json',{type:'application/json'}),legacy=await module.readBackup(file)
  await assert.rejects(()=>legacy.restore(),/Recovery drafts/);assert.equal(await module.db.entries.count(),2);assert.equal(await module.db.assets.count(),0)
  const receipt=await module.exportBackupReceipt('json');const verified=await module.verifyBackupReceipt(new File([downloaded.blob],receipt.filename),receipt)
  await assert.rejects(()=>module.clearWorkspace(verified),/Recovery drafts/);assert.equal(await module.db.entries.count(),2)
  const frozen=await module.freezePortableSnapshot(),source=await module.sourceFromFrozenIdb(frozen.connection,frozen.check),writer={chunks:[],write(x){this.chunks.push(new Uint8Array(x))},close(){},abort(){this.chunks=[]}}
  try{assert.ok(![...frozen.connection.objectStoreNames].includes('drafts'));await module.exportSdesk(source,writer)}finally{frozen.release()}
  const stage=new module.IdbSdeskStage({htmlRefs:module.portableHtmlRefs,enforceQuota:false})
  try{const report=await module.importSdesk(new Blob(writer.chunks),stage);assert.equal(report.verified,true);assert.equal(await stage.get('entries',firstRecovery.summary.childId),undefined);assert.equal((await stage.get('entries',old.id)).html,old.html)
   const pointer=localStorage.getItem('study.desktop.active-library.v1');await assert.rejects(()=>module.activatePortableStage(stage),/Recovery drafts/);assert.equal(localStorage.getItem('study.desktop.active-library.v1'),pointer);assert.equal(await module.db.entries.count(),2)
  }finally{await stage.dispose()}
 })
 await test('Explicit Restore rehydrates same child ID, exact staged pixels and manual Save only; recovery removed afterward',async()=>{
  await mount(owner);await until(()=>button('Restore recovery draft'),'restore offered');assert.equal(ed(),undefined);assert.equal(await module.db.assets.count(),0)
  assert.equal(button('New note').disabled,true);await click('Restore recovery draft');await until(ed,'recovered editor')
  assert.equal(document.querySelector('[aria-label="Note title"]').value,'தமிழ் recovered note');assert.match(ed().getHTML(),/தமிழ் recovery/);assert.match(ed().getHTML(),/<strong>bold<\/strong>/);assert.match(ed().getHTML(),/recovery-original.png/)
  assert.equal(module.kids(owner.id).length,1);assert.equal(await module.db.assets.count(),0);assert.equal(module.unsaved(),true)
  await click('Save note');await until(()=>button('Edit note'),'manual Save complete')
  const committed=module.get(firstRecovery.summary.childId);assert.equal(committed.name,'தமிழ் recovered note');assert.match(committed.html,/recovery-original.png/);const assets=await module.db.assets.toArray();assert.equal(assets.length,1);await exact(png,assets[0].blob);assert.equal(await offer(owner),undefined)
  await simulateClose()
 })
 await test('Discard recovery does not create new note, and late checkpoint cannot resurrect deleted recovery',async()=>{
  await mount(owner);await click('New note');await until(ed,'new editor');setValue(document.querySelector('[aria-label="Note title"]'),'discard recovery');ed().commands.setContent('<p>discard body</p>')
  await checkpoint();const item=await waitOffer(owner);await simulateClose();await mount(owner);await click('Discard recovery draft');await until(()=>!button('Restore recovery draft'),'discarded');assert.equal(module.get(item.summary.childId),undefined);assert.equal(await offer(owner),undefined);assert.equal(module.kids(owner.id).length,2);await simulateClose()
  const row=module.fresh('note',owner.id,'late'),draft={row,html:'<p>late</p>',assets:new Map(),queued:[]}
  const j=module.createNotesRecoveryJournal(owner.id,module.get(owner.id),()=>draft,()=>{});await j.checkpoint();j.schedule();await j.finish();await sleep(700);assert.equal(await offer(owner),undefined)
 })
 await test('Exact base changes and new child ID collisions fail closed; no final overwrite',async()=>{
  const base=module.get(old.id),draft={base,row:{...base,name:'Uncommitted name'},html:'<p>Uncommitted</p>',assets:new Map(),queued:[]}
  let j=module.createNotesRecoveryJournal(owner.id,module.get(owner.id),()=>draft,()=>{});assert.equal(await j.checkpoint(),true);j.abandon()
  await module.patch(old.id,{html:'<p>New committed text</p>'})
  let stale=await offer(owner);assert.equal(stale.restorable,false);await assert.rejects(()=>module.restoreNotesRecovery(stale),/changed/);assert.equal(module.get(old.id).html,'<p>New committed text</p>');await module.discardNotesRecovery(stale.summary)
  const row=module.fresh('note',owner.id,'Collision');j=module.createNotesRecoveryJournal(owner.id,module.get(owner.id),()=>({row,html:'<p>Recovery</p>',assets:new Map(),queued:[]}),()=>{});assert.equal(await j.checkpoint(),true);j.abandon();await module.put({...row,html:'<p>Committed collision</p>'})
  stale=await offer(owner);assert.equal(stale.restorable,false);await assert.rejects(()=>module.restoreNotesRecovery(stale),/changed|already used/);assert.equal(module.get(row.id).html,'<p>Committed collision</p>');await module.discardNotesRecovery(stale.summary)
 })
 await test('Recovery epoch prevents a late journal from crossing same-DB replacement; bounds refuse partial checkpoint',async()=>{
  const row=module.fresh('note',owner.id,'Old epoch'),draft={row,html:'<p>Old scope</p>',assets:new Map(),queued:[]};let messages=[]
  let j=module.createNotesRecoveryJournal(owner.id,module.get(owner.id),()=>draft,x=>messages.push(x));await sleep(100)
  await module.prepareRecoveryReplacement(localStorage.getItem('study.desktop.active-library.v1'),true);assert.equal(await j.checkpoint(),false);assert.ok(messages.some(x=>/scope|replaced/i.test(x)));j.abandon();assert.equal(await offer(owner),undefined)
  j=module.createNotesRecoveryJournal(owner.id,module.get(owner.id),()=>({...draft,html:'x'.repeat(8*1024*1024+1)}),x=>messages.push(x));assert.equal(await j.checkpoint(),false);j.abandon();assert.equal(await offer(owner),undefined);assert.ok(messages.some(x=>/limits|16 MiB/i.test(x)))
 })

 await test('Closed queued sticky restores atomically with manual Note Save; open nested editor retains last complete checkpoint',async()=>{
  const stickyOwner=module.fresh('stickies','','Recovery sticky file');await module.put(stickyOwner)
  const row=module.fresh('note',owner.id,'Queued recovery'),sticky={...module.fresh('note',stickyOwner.id,'Queued recovery sticky'),label:module.STICKY_LABEL,trick:module.stickyNoteMarker(row.id),html:'<p>தமிழ் queued sticky</p>'}
  let draft={row,html:'<p>Queued note body</p>',assets:new Map(),queued:[sticky]}
  let statuses=[];const j=module.createNotesRecoveryJournal(owner.id,module.get(owner.id),()=>draft,x=>statuses.push(x));assert.equal(await j.checkpoint(),true)
  draft={...draft,queueOpen:true,row:{...row,name:'Uncaptured nested editor'}};assert.equal(await j.checkpoint(),false);assert.ok(statuses.some(x=>/paused/.test(x)));j.abandon()
  const item=await offer(owner);assert.equal(item.summary.title,'Queued recovery');assert.equal((await inspectRecovery(item)).queued.length,1)
  await mount(owner);await click('Restore recovery draft');await until(ed,'queued recovery editor');assert.match(document.body.textContent,/Queued recovery sticky/);assert.equal(module.get(sticky.id),undefined);assert.equal(module.get(row.id),undefined)
  await click('Save note');await until(()=>button('Edit note'),'queued note committed');assert.equal(module.get(row.id).name,'Queued recovery');assert.match(module.get(sticky.id).html,/தமிழ் queued sticky/);assert.equal(await offer(owner),undefined);await simulateClose()
 })

 await test('Open nested sticky survives component loss and reopens unsaved; exact parent Save queues atomically',async()=>{
  const dest=module.fresh('stickies','','Recovery Notes');await module.put(dest)
  const existing=module.kids(owner.id).length
  await mount(owner);await click('New note');await until(ed,'note editor');setValue(document.querySelector('[aria-label="Note title"]'),'Nested parent தமிழ்');ed().commands.setContent('<p>Parent draft</p>')
  await click('Add sticky (queued linked draft)')
  await until(()=>document.querySelector('.sticky-linked-dialog-fields'),'simple sticky form');assert.equal(document.querySelector('[aria-label="Queued sticky title"]'),null);assert.deepEqual([...document.querySelectorAll('.sticky-linked-dialog-fields select')].map(x=>x.getAttribute('aria-label')),['Heading'])
  const nestedEd=()=>document.querySelector('.sticky-collection-editor')?.editor
  await until(nestedEd,'sticky body');assertCompactToolbar(document.querySelector('.sticky-linked-dialog-fields'),{linked:true})
  nestedEd().commands.setContent('<h2>Nested title தமிழ்</h2><p>தமிழ் nested <strong>sticky body</strong></p>',{emitUpdate:true})
  await checkpoint();const record=await waitOffer(owner);assert.equal(record.restorable,true)
  await simulateClose();const draft=await inspectRecovery(record);assert.equal(draft.queueOpen,true);assert.equal(draft.nestedSticky.destination,'');assert.equal(draft.nestedSticky.name,'');assert.match(draft.nestedSticky.html,/<h2>Nested title தமிழ்<\/h2>/);assert.ok(['yellow','pink','mint','blue','lavender'].includes(draft.nestedSticky.colour));const draftColour=draft.nestedSticky.colour;assert.match(draft.nestedSticky.html,/sticky body/)
  assert.equal(module.kids(owner.id).length,existing);assert.equal(module.kids(dest.id).length,0);assert.equal(module.get(record.summary.childId),undefined)
  const backup=await module.makeBackup();assert.doesNotMatch(JSON.stringify(backup),/Nested title|sticky body|Nested parent/)
  await mount(owner);await click('Restore recovery draft');await until(nestedEd,'open nested editor restored')
  assert.equal(document.querySelector('[aria-label="Note title"]').value,'Nested parent தமிழ்');assert.equal(document.querySelector('[aria-label="Queued sticky title"]'),null);assert.deepEqual([...document.querySelectorAll('.sticky-linked-dialog-fields select')].map(x=>x.getAttribute('aria-label')),['Heading']);assert.match(nestedEd().getHTML(),/<h2>Nested title தமிழ்<\/h2>/);assert.match(nestedEd().getHTML(),/<strong>sticky body<\/strong>/)
  assert.equal(button('Save note').disabled,true);await click('Queue sticky');await until(()=>button('Save note')&&!button('Save note').disabled,'parent save available')
  assert.equal(module.kids(dest.id).length,0);assert.equal(module.get(record.summary.childId),undefined)
  await click('Save note');await until(()=>button('Edit note'),'parent saved');assert.equal(module.get(record.summary.childId).name,'Nested parent தமிழ்');const sticky=module.kids(dest.id)[0];assert.equal(sticky.name,'Nested title தமிழ்');assert.equal(sticky.color,draftColour);assert.equal(module.stickyLinkedNoteId(sticky),record.summary.childId);assert.match(sticky.html,/sticky body/);assert.equal(await offer(owner),undefined);await simulateClose()
 })
 await test('Cancel nested edit or discard entire recovery never creates child; stale open destination refused',async()=>{
  const dest=module.fresh('stickies','','Nested discard destination');await module.put(dest)
  const row=module.fresh('note',owner.id,'Parent cancel');let draft={row,html:'<p>Parent kept</p>',assets:new Map(),queued:[],queueOpen:true,nestedSticky:{destination:dest.id,destinationBase:module.canonicalRecoveryEntry(dest),name:'Nested discard',colour:'blue',html:'<p>Do not commit</p>'}}
  let j=module.createNotesRecoveryJournal(owner.id,module.get(owner.id),()=>draft,()=>{});assert.equal(await j.checkpoint(),true);j.abandon()
  await mount(owner);await click('Restore recovery draft');await until(()=>button('Cancel queued sticky'),'open nested restored');await click('Cancel queued sticky');await until(()=>!button('Cancel queued sticky'),'nested canceled');await checkpoint();await simulateClose()
  let item=await offer(owner);assert.equal((await inspectRecovery(item)).nestedSticky,undefined);assert.equal(module.kids(dest.id).length,0)
  await mount(owner);await click('Discard recovery draft');await until(()=>!button('Restore recovery draft'),'discarded');assert.equal(module.get(row.id),undefined);assert.equal(module.kids(dest.id).length,0);await simulateClose()
  j=module.createNotesRecoveryJournal(owner.id,module.get(owner.id),()=>draft,()=>{});assert.equal(await j.checkpoint(),true);j.abandon();await module.patch(dest.id,{name:'Changed destination'})
  item=await offer(owner);assert.equal(item.restorable,false);await assert.rejects(()=>module.restoreNotesRecovery(item),/destination changed/);await module.discardNotesRecovery(item.summary);assert.equal(module.get(row.id),undefined);assert.equal(module.kids(dest.id).length,0)
 })

 await test('Saved-note linked sticky modal recovery uses one owner journal and only commits the sticky',async()=>{
  const source={...module.fresh('note',owner.id,'Direct linked saved note'),html:'<p>Committed parent stays exact தமிழ்</p>'},dest=module.kids('').find(x=>x.type==='stickies'&&x.name==='Recovery Notes');await module.put(source);const destCount=module.kids(dest.id).length
  const original=await module.db.entries.get(source.id)
  const modal=()=>document.querySelector('dialog[open][aria-label="Add linked sticky"]')
  const body=()=>modal()?.querySelector('.sticky-collection-editor')?.editor
  async function open(){await mount(owner);await click('Open note Direct linked saved note');await click('Add sticky (linked to this note)');await until(modal,'linked modal');assert.equal(modal().querySelector('[aria-label="Linked sticky title"]'),null);assert.deepEqual([...modal().querySelectorAll('select')].map(x=>x.getAttribute('aria-label')),['Heading']);await until(body,'linked body');assertCompactToolbar(modal(),{linked:true});body().commands.setContent('<h2>Direct linked தமிழ்</h2><p><strong>Direct recovered தமிழ்</strong></p>');await until(()=>modal()?.textContent.includes('Draft protected · Unsaved'),'linked sticky recovery checkpoint')}
  await open();const item=await waitOffer(owner);assert.equal(item.restorable,true);await assert.rejects(()=>module.discardNotesRecovery(item.summary),/open in an editor/)
  assert.equal(module.kids(dest.id).length,destCount);assert.deepEqual(await module.db.entries.get(source.id),original);await simulateClose()
  const captured=await inspectRecovery(item);assert.equal(captured.linkedOnly,true);assert.equal(captured.row.id,source.id);assert.equal(captured.nestedSticky.destination,'');assert.equal(captured.nestedSticky.name,'');assert.match(captured.nestedSticky.html,/<h2>Direct linked தமிழ்<\/h2>/);assert.ok(captured.stickyId)
  const backup=await module.makeBackup();assert.doesNotMatch(JSON.stringify(backup),/Direct recovered/);assert.ok(!backup.entries.some(e=>e.id===captured.stickyId))
  await mount(owner);await click('Restore recovery draft');await until(body,'restored linked modal');assert.equal(modal().querySelector('[aria-label="Linked sticky title"]'),null);assert.match(body().getHTML(),/<h2>Direct linked தமிழ்<\/h2>/);assert.match(body().getHTML(),/<strong>Direct recovered தமிழ்<\/strong>/);assert.equal(module.get(captured.stickyId),undefined);assert.equal(button('Save note'),null)
  // A real cleanup failure after sticky commit must not permit duplicate Save
  // from the prior journal since parent Note itself does not change.
  const originalDelete=fake.IDBObjectStore.prototype.delete;let injected=false
  fake.IDBObjectStore.prototype.delete=function(key){if(!injected&&this.transaction.db.name===module.RECOVERY_DB&&this.name==='drafts'){injected=true;throw Error('Injected direct linked recovery cleanup failure')}return originalDelete.call(this,key)}
  try{await click('Save sticky',modal());await until(()=>!modal(),'sticky saved dialog closed');await until(()=>module.get(captured.stickyId),'sticky committed')}finally{fake.IDBObjectStore.prototype.delete=originalDelete}
  assert.equal(injected,true);assert.equal(module.kids(dest.id).length,destCount+1);assert.equal(module.stickyLinkedNoteId(module.get(captured.stickyId)),source.id);assert.match(module.get(captured.stickyId).html,/Direct recovered தமிழ்/);assert.deepEqual(await module.db.entries.get(source.id),original)
  const stale=await offer(owner);assert.equal(stale.restorable,false);await assert.rejects(()=>module.restoreNotesRecovery(stale),/already committed/);await simulateClose()
  await mount(owner);await click('Discard recovery draft');await until(()=>!button('Discard recovery draft'),'old checkpoint discarded');assert.equal(module.kids(dest.id).length,destCount+1);assert.deepEqual(await module.db.entries.get(source.id),original);await simulateClose()
  // Explicit Cancel after a new recovered modal discards the entire draft.
  await open();const cancelItem=await waitOffer(owner);await simulateClose();await mount(owner);await click('Restore recovery draft');await until(body,'cancel recovered modal');await click('Cancel',modal());await until(()=>!modal(),'cancel linked modal');assert.equal(await offer(owner),undefined);assert.equal(module.kids(dest.id).length,destCount+1);await simulateClose()
  // A stale durable destination with unchanged in-memory map also fails the
  // final transaction precondition and retains all content/no child commit.
  await open();const latest=module.get(dest.id),base=module.get(source.id),newId=module.fresh('note',dest.id,'Guarded direct').id
  const guarded={...module.fresh('note',dest.id,'Guarded direct'),id:newId,label:module.STICKY_LABEL,trick:module.stickyNoteMarker(source.id),html:'<p>Guard</p>'}
  await module.db.entries.put({...latest,name:'Externally changed destination'})
  try{await assert.rejects(()=>module.saveCollectionItemManual(guarded,[],undefined,[],{note:base,destination:latest}),/destination changed/);assert.equal(await module.db.entries.get(newId),undefined);assert.equal(module.kids(dest.id).length,destCount+1)}finally{await module.db.entries.put(latest)}
  await click('Cancel',modal());await until(()=>!modal(),'stale guard modal canceled');assert.equal(await offer(owner),undefined);assert.deepEqual(await module.db.entries.get(source.id),original);await simulateClose()
 })

 await test('Active recovery global Discard refusal; injected cleanup failure retains exact record and live checkpoint, retry succeeds',async()=>{
  let row=module.fresh('note',owner.id,'Retry cleanup'),draft={row,html:'<p>Before cleanup</p>',assets:new Map(),queued:[]},statuses=[]
  const j=module.createNotesRecoveryJournal(owner.id,module.get(owner.id),()=>draft,x=>statuses.push(x));assert.equal(await j.checkpoint(),true);let item=await offer(owner);await assert.rejects(()=>module.discardNotesRecovery(item.summary),/open in an editor/)
  const before=item.summary.revision,originalDelete=fake.IDBObjectStore.prototype.delete;let injected=false
  fake.IDBObjectStore.prototype.delete=function(key){if(!injected&&this.transaction.db.name===module.RECOVERY_DB&&this.name==='drafts'){injected=true;throw Error('Injected cleanup failure')}return originalDelete.call(this,key)}
  try{await assert.rejects(()=>j.finish(),/Injected cleanup failure/)}finally{fake.IDBObjectStore.prototype.delete=originalDelete}
  assert.equal(injected,true);assert.equal((await offer(owner)).summary.revision,before);await assert.rejects(()=>module.discardNotesRecovery(item.summary),/open in an editor/)
  draft={...draft,html:'<p>Continued after failure</p>'};assert.equal(await j.checkpoint(),true);item=await offer(owner);assert.ok(item.summary.revision>before);await j.finish();assert.equal(await offer(owner),undefined);assert.equal(module.get(row.id),undefined)
 })
 await test('Concurrent Restore/Discard serialized reservation and final latest equivalent immutable child base',async()=>{
  const original=module.get(old.id),draft={base:original,row:{...original,name:'Restore reservation'},html:'<p>Recovered text</p>',assets:new Map(),queued:[]};const j=module.createNotesRecoveryJournal(owner.id,module.get(owner.id),()=>draft,()=>{})
  assert.equal(await j.checkpoint(),true);j.abandon();const item=await offer(owner)
  const bulkGet=module.db.entries.bulkGet.bind(module.db.entries);let release,held=false
  module.db.entries.bulkGet=async ids=>{const values=await bulkGet(ids);if(!held&&ids.includes(old.id)){held=true;await new Promise(r=>release=r)}return values}
  let restored
  try{
   const pending=module.restoreNotesRecovery(item);await until(()=>release,'restore base validation in flight')
   const discard=assert.rejects(()=>module.discardNotesRecovery(item.summary),/open in an editor/)
   await module.put({...original});const latest=module.get(old.id);assert.notEqual(latest,original);assert.equal(module.canonicalRecoveryEntry(latest),module.canonicalRecoveryEntry(original));release()
   restored=await pending;await discard;assert.equal(restored.base,latest);assert.equal((await offer(owner)).summary.revision,item.summary.revision)
  }finally{module.db.entries.bulkGet=bulkGet}
  module.releaseRecoveryReservation(restored);await module.discardNotesRecovery(item.summary);assert.equal(await offer(owner),undefined)
  const newer={...draft,base:module.get(old.id)};const k=module.createNotesRecoveryJournal(owner.id,module.get(owner.id),()=>newer,()=>{});assert.equal(await k.checkpoint(),true);k.abandon();const second=await offer(owner)
  const removing=module.discardNotesRecovery(second.summary),late=assert.rejects(()=>module.restoreNotesRecovery(second),/changed/);await removing;await late;assert.equal(await offer(owner),undefined)
 })
 await test('Generation mismatch refuses stale writer; approved in-place restore succeeds only after recovery is resolved',async()=>{
  const row=module.fresh('note',owner.id,'Generation mismatch'),draft={row,html:'<p>Stale</p>',assets:new Map(),queued:[]};const j=module.createNotesRecoveryJournal(owner.id,module.get(owner.id),()=>draft,()=>{});await sleep(60)
  const storageKey='study.desktop.active-library.v1',raw=localStorage.getItem(storageKey)
  localStorage.setItem(storageKey,JSON.stringify({version:1,generation:999,active:{name:'study-desktop',transcript:null},retained:[]}))
  assert.equal(await j.checkpoint(),false);j.abandon();if(raw===null)localStorage.removeItem(storageKey);else localStorage.setItem(storageKey,raw)
  assert.equal(await offer(owner),undefined)
  const backup=await module.makeBackup(),rows=await module.db.entries.toArray(),assets=await module.db.assets.count()
  const legacy=await module.readBackup(new File([JSON.stringify(backup)],'resolved.json',{type:'application/json'}));await legacy.restore()
  assert.equal(await module.db.entries.count(),rows.length);assert.equal(await module.db.assets.count(),assets);assert.equal((await module.db.entries.get(old.id)).html,'<p>New committed text</p>')
 })
}finally{unmount?.();console.log(JSON.stringify({results,passed:results.filter(r=>r.status==='PASS').length,failed:results.filter(r=>r.status==='FAIL').length},null,2));module?.db.close();dom.window.close();await rm(bundleDir,{recursive:true,force:true});process.exit(results.some(r=>r.status==='FAIL')?1:0)}
