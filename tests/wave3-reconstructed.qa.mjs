/** Actual React UI integration with synthetic JSDOM + fake IndexedDB. */
import assert from 'node:assert/strict'
import {installWebpFixture,pngFixture} from './webp-ui-fixture.mjs'
import {createRequire} from 'node:module'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {resolve,join,dirname} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {build} from 'esbuild'
import {openNewFilesDOM,openDesktopActionsDOM,openSettingsTileDOM} from './desktop-actions-helper.mjs'
const qaDeps=process.argv[2];if(!qaDeps)throw Error('Pass absolute test-only node_modules')
const req=createRequire(join(resolve(qaDeps),'..','package.json'))
const {JSDOM,VirtualConsole}=req('jsdom')
const fake=req('fake-indexeddb')
const dom=new JSDOM('<!doctype html><html><body><div id="root"></div><div id="warning" hidden></div><div id="toast" hidden></div></body></html>',{url:'https://qa-study-desktop.invalid/',pretendToBeVisual:true,virtualConsole:new VirtualConsole()})
const set=(k,v)=>Object.defineProperty(globalThis,k,{value:v,writable:true,configurable:true})
set('window',dom.window);set('document',dom.window.document);set('navigator',dom.window.navigator);set('localStorage',dom.window.localStorage);set('location',dom.window.location)
// Match the JSDOM realm: native Node BroadcastChannel cannot dispatch its
// Event objects. This single-realm reopen fixture uses Dexie's DOM/localStorage fallback.
set('BroadcastChannel',dom.window.BroadcastChannel)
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
async function click(label,scope=document){if(label==='Desktop actions'){openDesktopActionsDOM();await sleep(50);return}const b=await until(()=>{const x=button(label,scope);return x&&!x.disabled&&x},label);b.click();await sleep(45)}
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
try{
 await installWebpFixture(checkout)
 console.log('Bundling actual React application and store')
 await build({stdin:{contents:"import './src/app/main';export * from './src/storage/store';export * from './src/shared/editor/drafts';export * from './src/backup/parquet';export * from './src/recovery/notes-recovery';export * from './src/desktop/collection-routing';export * from './src/backup/portable-backup';export * from './src/storage/library-pointer';export {prepareLegacyStagedAttachment} from './src/shared/common';",resolveDir:checkout,loader:'tsx',sourcefile:'qa-app-entry.tsx'},platform:'node',format:'esm',bundle:true,outfile:target,jsx:'automatic',logLevel:'error'})
 module=await import(pathToFileURL(target).href)


 const ctl=()=>new AbortController().signal,no=()=>{}
 const make=async requested=>{const result=await module.exportPortable({kind:'download',name:'verified-clear.dc'},ctl(),no,requested);assert.ok(downloaded?.blob);return {result,archive:downloaded.blob}}
 const open=async seed=>{const tile=await until(()=>document.querySelector('[data-file-id="'+seed.id+'"] .file-tile'),'legacy tile');tile.dispatchEvent(new MouseEvent('dblclick',{bubbles:true,cancelable:true,detail:2}));return await until(()=>active()?.dataset.entryId===seed.id&&active(),'legacy window')}
 const action=(win,label)=>[...win.querySelectorAll('button')].find(b=>b.textContent===label&&!b.disabled)
 const checkpoint=async(seed,fields,assets=new Map())=>{
  const base=module.get(seed.id),row={...base,...fields},html=row.html??''
  const journal=module.createStudyRecoveryJournal(seed.id,base,()=>({base,row,html,assets,queued:[]}),()=>{})
  const ok=await journal.checkpoint();journal.abandon();return ok
 }
 let rootSticky
 await test('Legacy journal existing standalone canonical WebP restores unsaved; explicit Save reuses exact committed image',async()=>{
  await until(()=>document.querySelector('#desktop .finder-desktop[role="region"]'),'desktop ready')
  const note={...module.fresh('note','','Recovered legacy note'),html:'<p>Original தமிழ்</p>'};await module.put(note)
  const file=new File([pngFixture()],'legacy-recovery.png',{type:'image/png'}),staged=await module.prepareLegacyStagedAttachment(file,true,new Map())
  assert.equal(staged.blob.type,'image/webp');assert.ok(staged.blob.size<=300000)
  assert.equal(await module.saveUploadedAsset(staged.name,staged.blob,true),staged.id)
  const html='<p>Recovered தமிழ்</p><figure data-asset="'+staged.id+'" data-media="image"></figure>'
  assert.equal(await checkpoint(note,{name:'Recovered legacy title',html},new Map([[staged.id,staged]])),true)
  const offer=await module.studyRecoveryOffer(note.id);assert.ok(offer?.restorable);assert.equal(offer.summary.ownerId,note.id);assert.equal(offer.summary.childId,note.id)
  assert.deepEqual(await module.db.entries.get(note.id),note);assert.equal(await module.db.assets.count(),1)
  const win=await open(note);const restore=await until(()=>action(win,'Restore recovery draft'),'review available');assert.equal(win.querySelector('[aria-label="Note title"]').disabled,true);restore.click()
  await until(()=>win.querySelector('[aria-label="Note title"]').value==='Recovered legacy title','unsaved title')
  await until(()=>win.querySelector('.editor.tiptap')?.editor?.getHTML().includes(staged.id),'restored media')
  assert.deepEqual(await module.db.entries.get(note.id),note);assert.equal(await module.db.assets.count(),1)
  assert.equal(await module.saveCollectionDraft(note.id),true);assert.equal((await module.db.entries.get(note.id)).name,'Recovered legacy title');assert.equal(await module.db.assets.count(),1)
  assert.deepEqual(new Uint8Array(await (await module.db.assets.get(staged.id)).blob.arrayBuffer()),new Uint8Array(await staged.blob.arrayBuffer()))
  assert.equal(await module.studyRecoveryOffer(note.id),undefined);await closeActive()
 })
 await test('Legacy Concept and Flowchart checkpoint and explicit cancel/save, no timer commit',async()=>{
  for(const type of ['concept','flowchart']){
   const seed=module.fresh(type,'','Legacy '+type);await module.put(seed);const win=await open(seed)
   const label=type==='concept'?'Concept title':'Flowchart title',field=await until(()=>{const el=win.querySelector('[aria-label="'+label+'"]');return el&&!el.disabled&&el},'recovery ready')
   setValue(field,'Draft '+type)
   if(type==='concept'){const ed=await until(()=>win.querySelector('.editor.tiptap')?.editor,'concept editor');ed.commands.setContent('<p>தமிழ் checkpoint</p>',{emitUpdate:true})}
   else setValue(win.querySelector('[aria-label="Flowchart code"]'),'flowchart TD; X-->Y')
   await until(()=>win.textContent.includes('Recovery checkpoint kept locally'),'checkpoint');assert.ok((await module.studyRecoveryOffer(seed.id)).restorable);assert.deepEqual(await module.db.entries.get(seed.id),seed)
   dom.window.confirm=()=>true;action(win,'Cancel').click();await until(()=>field.value===seed.name,'Cancel restores saved name')
   assert.equal(await module.studyRecoveryOffer(seed.id),undefined);assert.deepEqual(await module.db.entries.get(seed.id),seed)
   setValue(field,'Final '+type);await until(()=>action(win,'Save'),'Save enabled');assert.equal(await module.saveCollectionDraft(seed.id),true);assert.equal((await module.db.entries.get(seed.id)).name,'Final '+type);assert.equal(await module.studyRecoveryOffer(seed.id),undefined);await closeActive()
  }
 })
 await test('Root sticky checkpoint, layout preservation, dirty alternate open blocked, explicit Review opens one full editor',async()=>{
  rootSticky={...module.fresh('note','','Root recovery sticky'),label:module.STICKY_LABEL,html:'<p>Saved original தமிழ்</p>',color:'yellow',symbol:'sticky:0:0',slot:0};await module.put(rootSticky)
  const card=await until(()=>document.querySelector('[data-sticky="'+rootSticky.id+'"]'),'root board')
  const body=await until(()=>{const e=card.querySelector('textarea');return e&&!e.disabled&&e},'inline ready'),name=card.querySelector('[aria-label="Sticky note title"]')
  setValue(body,'தமிழ் inline checkpoint');setValue(name,'Inline draft title');await until(()=>card.textContent.includes('Recovery kept · Unsaved'),'inline checkpoint')
  assert.ok((await module.studyRecoveryOffer(rootSticky.id)).restorable);assert.deepEqual(await module.db.entries.get(rootSticky.id),rootSticky);await assert.rejects(make(true),/unsaved/i)
  const color=card.querySelector('select');color.value='mint';color.dispatchEvent(new Event('change',{bubbles:true}));await until(()=>module.get(rootSticky.id).color==='mint','color')
  button('Move sticky note (arrow keys or drag)',card).dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true,cancelable:true}));await until(()=>module.get(rootSticky.id).symbol==='sticky:0:16','position')
  await click('Open full sticky note',card);assert.equal(document.querySelectorAll('[data-entry-id="'+rootSticky.id+'"]').length,0)
  dom.window.confirm=()=>true;await click('Cancel sticky edits',card);await until(()=>!button('Save sticky edits',card),'Cancel complete')
  assert.equal(await module.studyRecoveryOffer(rootSticky.id),undefined);assert.equal(body.value,'Saved original தமிழ்')
  const current=module.get(rootSticky.id);assert.equal(current.color,'mint');assert.equal(current.symbol,'sticky:0:16')
  assert.equal(await checkpoint(current,{name:'Recovered root sticky',html:'<p>தமிழ் restored checkpoint</p>'}),true)
  window.dispatchEvent(new Event('study-recovery-resolved'))
  await until(()=>button('Review sticky recovery',card),'explicit review');assert.equal(body.disabled,true);assert.equal(name.disabled,true)
  await click('Review sticky recovery',card);const win=await until(()=>active()?.dataset.entryId===rootSticky.id&&active(),'one full window')
  assert.equal(document.querySelectorAll('[data-entry-id="'+rootSticky.id+'"]').length,1)
  const restore=await until(()=>action(win,'Restore recovery draft'),'restore');restore.click()
  await until(()=>win.querySelector('.editor.tiptap')?.editor?.getHTML().includes('தமிழ் restored checkpoint'),'restored body')
  assert.equal((await module.db.entries.get(rootSticky.id)).html,rootSticky.html);assert.ok(module.unsaved());assert.equal(await module.saveCollectionDraft(rootSticky.id),true)
  const saved=await module.db.entries.get(rootSticky.id);assert.equal(saved.html,'<p>தமிழ் restored checkpoint</p>');assert.equal(saved.color,'mint');assert.equal(saved.symbol,'sticky:0:16');assert.equal(await module.studyRecoveryOffer(rootSticky.id),undefined)
  await closeActive();await until(()=>{const e=card.querySelector('textarea');return e&&!e.disabled&&e.value==='தமிழ் restored checkpoint'},'root unlocked')
 })
 await test('Stale standalone ID, move, trash and malicious canonical collision refuse recovery without overwrite',async()=>{
  const folder=module.fresh('folder','','Legacy recovery folder');await module.put(folder)
  for(const action of ['rename','move','trash']){
   const note={...module.fresh('note','','Stale '+action),html:'<p>Saved</p>'};await module.put(note);assert.equal(await checkpoint(note,{html:'<p>Draft</p>'}),true)
   if(action==='move')await module.transfer([note.id],folder.id);else if(action==='trash')await module.patch(note.id,{trash:Date.now()});else await module.patch(note.id,{name:'Changed saved name'})
   const stale=await module.studyRecoveryOffer(note.id);assert.equal(stale.restorable,false);await assert.rejects(module.restoreStudyRecovery(stale));assert.equal((await module.db.entries.get(note.id)).html,'<p>Saved</p>');await module.discardStudyRecovery(stale.summary)
  }
  const note={...module.fresh('note','','Poison recovery'),html:'<p>Original</p>'};await module.put(note)
  const staged=await module.prepareLegacyStagedAttachment(new File([pngFixture()],'poison.png',{type:'image/png'}),true,new Map())
  assert.equal(await checkpoint(note,{html:'<figure data-asset="'+staged.id+'"></figure>'},new Map([[staged.id,staged]])),true)
  const poison=new Blob(['forged'],{type:'image/webp'});await module.saveAsset({id:staged.id,name:staged.name,blob:poison})
  const stale=await module.studyRecoveryOffer(note.id);assert.equal(stale.restorable,false);await assert.rejects(module.restoreStudyRecovery(stale));assert.deepEqual(new Uint8Array(await (await module.db.assets.get(staged.id)).blob.arrayBuffer()),new Uint8Array(await poison.arrayBuffer()));await module.discardStudyRecovery(stale.summary)
 })
 await test('Composed journal modes are disjoint; verified portable clear refuses unresolved linked-only modern recovery',async()=>{
  const source={...module.fresh('note','','Legacy cannot impersonate modern'),html:'<p>Legacy saved</p>'},owner=module.fresh('notes','','Composed modern notes'),dest=module.fresh('stickies','','Composed sticky destination')
  const note={...module.fresh('note',owner.id,'Modern saved note'),html:'<p>Modern saved exact</p>'};await module.put(source,owner,dest,note)
  const nested={destination:dest.id,destinationBase:module.canonicalRecoveryEntry(module.get(dest.id)),name:'Composed sticky draft',colour:'mint',html:'<p>Unsaved modern sticky</p>'}
  const stickyId=module.fresh('note',dest.id,'').id
  const legacy=module.get(source.id)
  const rejected=module.createStudyRecoveryJournal(source.id,legacy,()=>({base:legacy,row:{...legacy},html:legacy.html,assets:new Map(),queued:[],queueOpen:true,nestedSticky:nested,linkedOnly:true,stickyId}),()=>{})
  assert.equal(await rejected.checkpoint(),false);rejected.abandon();assert.equal(await module.studyRecoveryOffer(source.id),undefined)
  const modern=module.get(note.id),journal=module.createStudyRecoveryJournal(owner.id,module.get(owner.id),()=>({base:modern,row:{...modern},html:modern.html,assets:new Map(),queued:[],queueOpen:true,nestedSticky:nested,linkedOnly:true,stickyId}),()=>{})
  assert.equal(await journal.checkpoint(),true);journal.abandon();const offer=await module.studyRecoveryOffer(owner.id);assert.ok(offer?.restorable)
  const original=await module.db.entries.toArray(),count=await module.db.assets.count()
  const exported=await make(true),proof=await module.verifyPortableClearFile(exported.archive,exported.result.clearReceipt,ctl(),no)
  await assert.rejects(module.clearAfterPortableExport(proof,'CLEAR',ctl(),no),/unresolved Recovery drafts/)
  assert.deepEqual(await module.db.entries.toArray(),original);assert.equal(await module.db.assets.count(),count);assert.equal(await module.db.entries.get(stickyId),undefined);assert.equal((await module.studyRecoveryOffer(owner.id)).summary.revision,offer.summary.revision)
  await module.discardStudyRecovery(offer.summary);assert.equal(await module.studyRecoveryOffer(owner.id),undefined);assert.deepEqual(await module.db.entries.toArray(),original)
 })
 await test('.dc exact verified receipts: default off, stale/corrupt proof denied, unresolved root journal refused and active-only exact clear',async()=>{
  const initial=await make(false);assert.equal(initial.result.clearReceipt,undefined)
  const yes=await make(true);const bytes=new Uint8Array(await yes.archive.arrayBuffer());bytes[bytes.length-2]^=1;await assert.rejects(module.verifyPortableClearFile(new Blob([bytes]),yes.result.clearReceipt,ctl(),no))
  const proof=await module.verifyPortableClearFile(yes.archive,yes.result.clearReceipt,ctl(),no);await assert.rejects(module.clearAfterPortableExport(proof,'clear',ctl(),no),/type CLEAR/)
  await module.patch(rootSticky.id,{name:'Changed after export'});await assert.rejects(module.clearAfterPortableExport(proof,'CLEAR',ctl(),no),/changed after export/)
  const current=module.get(rootSticky.id);assert.equal(await checkpoint(current,{html:'<p>Uncommitted root recovery</p>'}),true)
  const draft=await module.studyRecoveryOffer(rootSticky.id);const next=await make(true),nextProof=await module.verifyPortableClearFile(next.archive,next.result.clearReceipt,ctl(),no)
  const rows=await module.db.entries.toArray(),count=await module.db.assets.count()
  await assert.rejects(module.clearAfterPortableExport(nextProof,'CLEAR',ctl(),no),/unresolved Recovery drafts/)
  assert.deepEqual(await module.db.entries.toArray(),rows);assert.equal(await module.db.assets.count(),count);assert.deepEqual((await module.studyRecoveryOffer(rootSticky.id)).summary,draft.summary)
  await module.discardStudyRecovery(draft.summary)
  const final=await make(true),finalProof=await module.verifyPortableClearFile(final.archive,final.result.clearReceipt,ctl(),no)
  const stage=await module.preparePortableImport(final.archive,ctl(),no),retained=stage.stage.retainForActivation()
  assert.ok(await module.inspectExistingLibrary(retained.name,retained))
  assert.ok((await module.searchTitlePreview('Modern saved note')).some(x=>x.name==='Modern saved note'),'title index contains the verified active workspace note')
  await module.clearAfterPortableExport(finalProof,'CLEAR',ctl(),no);assert.equal(await module.db.entries.count(),0);assert.equal(await module.db.assets.count(),0)
  assert.equal(module.items.size,0,'verified .dc active clear removes committed entry map');await assert.rejects(()=>module.searchTitlePreview('Modern saved note'),{name:'AbortError'},'search must stop during clear/reload transition rather than show stale titles')
  assert.ok(await module.inspectExistingLibrary(retained.name,retained));await assert.rejects(module.clearAfterPortableExport(finalProof,'CLEAR',ctl(),no),/type CLEAR/)
  // The deliberately unactivated sealed orphan must not cause a fresh boot
  // to silently choose a library or create an empty one.
  module.db.close()
  const reopenedTarget=join(bundleDir,'reopened-store.mjs')
  await build({stdin:{contents:"export * from './src/storage/store';export * from './src/storage/library-pointer';export * from './src/backup/portable-backup';",resolveDir:checkout,loader:'ts',sourcefile:'qa-reopen.ts'},platform:'node',format:'esm',bundle:true,outfile:reopenedTarget,logLevel:'error'})
  const freshStore=phase=>import(pathToFileURL(reopenedTarget).href+'?phase='+phase)
  const reopened=await freshStore('orphan')
  await assert.rejects(()=>reopened.init(),/verified local library exists but its selection is missing/)
  assert.ok(await reopened.inspectExistingLibrary(retained.name,retained))
  // Recreate the ordinary selected-library path using the real explicit
  // startup recovery and activation APIs, not a fabricated pointer.
  await reopened.recoverLibraryAtStartup(retained.name);reopened.db.close()
  const selected=await freshStore('selected')
  await selected.init()
  assert.equal(selected.db.name,retained.name)
  const retainedBefore=await selected.describeLibrary(retained);assert.ok(retainedBefore.entries>0)
  assert.ok((await selected.searchTitlePreview('Modern saved note')).some(x=>x.name==='Modern saved note'))
  const second=await selected.preparePortableImport(final.archive,ctl(),no)
  const selection=await selected.activatePortableStage(second.stage,ctl());assert.notEqual(selection.active.name,retained.name);selected.db.close()
  const active=await freshStore('active')
  await active.init();assert.equal(active.db.name,selection.active.name);assert.ok((await active.searchTitlePreview('Modern saved note')).length>0)
  const exactPointer=active.selectionRaw(),exported=await active.exportPortable({kind:'download',name:'selected-clear.dc'},ctl(),no,true),savedArchive=downloaded.blob
  const verified=await active.verifyPortableClearFile(savedArchive,exported.clearReceipt,ctl(),no)
  await active.clearAfterPortableExport(verified,'CLEAR',ctl(),no);assert.equal(await active.db.entries.count(),0);assert.equal(await active.db.assets.count(),0);assert.equal(active.selectionRaw(),exactPointer)
  await assert.rejects(()=>active.searchTitlePreview('Modern saved note'),{name:'AbortError'})
  assert.deepEqual(await active.describeLibrary(retained),retainedBefore);active.db.close()
  const fresh=await freshStore('after-clear')
  try{await fresh.init();assert.equal(fresh.db.name,selection.active.name);assert.equal(await fresh.db.entries.count(),0);assert.equal((await fresh.searchTitlePreview('Modern saved note')).length,0,'normal fresh boot must not show cleared title');assert.deepEqual(await fresh.describeLibrary(retained),retainedBefore);assert.equal(fresh.selectionRaw(),exactPointer)}finally{fresh.db.close()}

 })
}finally{
 module?.db.close();dom.window.close();await rm(bundleDir,{recursive:true,force:true})
 const failed=results.filter(x=>x.status==='FAIL').length
 console.log(JSON.stringify({environment:'Actual React UI + jsdom/fake-indexeddb; synthetic origin and files only',results,passed:results.length-failed,failed},null,2))
 if(failed)process.exitCode=1
 // Application export uses 30s Blob cleanup; synthetic process can end now.
 process.exit(failed?1:0)
}
