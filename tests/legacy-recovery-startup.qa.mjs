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
// Match the JSDOM realm: its Event objects cannot be delivered through Node's
// native BroadcastChannel EventTarget. This single-realm reload fixture does
// not emulate cross-tab transport; Dexie uses its DOM/localStorage fallback.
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


try{
 const seed=join(bundleDir,'seed.mjs')
 await build({stdin:{contents:"export * from './src/storage/store';export * from './src/recovery/notes-recovery'",resolveDir:checkout,loader:'tsx'},bundle:true,platform:'node',format:'esm',outfile:seed,logLevel:'error'})
 const old=await import(pathToFileURL(seed).href);await old.init()
 const note={...old.fresh('note','','Legacy valid root'),html:'<p>Saved baseline தமிழ்</p>'},folder=old.fresh('folder','','Parent legacy folder')
 const concept={...old.fresh('concept',folder.id,'Legacy nested concept'),html:'<p>Old concept</p>'},flow={...old.fresh('flowchart','','Legacy root flow'),answer:'flowchart TD; A-->B'}
 const trashed={...old.fresh('note','','Legacy trashed draft'),html:'<p>Old trashed</p>'}
 const unavailableParent=old.fresh('folder','','Trashed parent'),unavailableChild={...old.fresh('note',unavailableParent.id,'Legacy unavailable parent draft'),html:'<p>Old nested</p>'}
 await old.put(note,folder,concept,flow,trashed,unavailableParent,unavailableChild)
 const checkpoints=[note,concept,flow,trashed,unavailableChild]
 for(const row of checkpoints){
  const base=old.get(row.id),draft={...base,html:'<p>Unsaved recovery தமிழ் '+row.name+'</p>'}
  const j=old.createStudyRecoveryJournal(row.id,base,()=>({base,row:draft,html:draft.html,assets:new Map(),queued:[]}),()=>{})
  assert.equal(await j.checkpoint(),true,row.name);j.abandon()
 }
 await old.put({...old.get(trashed.id),trash:Date.now()},{...old.get(unavailableParent.id),trash:Date.now()});old.db.close()
 await build({stdin:{contents:"import './src/app/main';export * from './src/storage/store';export * from './src/recovery/notes-recovery';",resolveDir:checkout,loader:'tsx'},bundle:true,platform:'node',format:'esm',outfile:target,logLevel:'error'})
 module=await import(pathToFileURL(target).href);dom.window.confirm=()=>true
 await test('Actual startup Review exposes valid standalone Note/Concept/Flowchart only, refuses trashed owner/ancestor, restores unsaved then explicit Save',async()=>{
  const modal=await until(()=>document.querySelector('dialog[aria-label="Recovery drafts"][open]'),'startup Recovery dialog')
  console.log('legacy review modal visible');const reviewLabel=row=>'Review recovery '+row.name
  for(const row of [note,concept,flow])assert.ok(button(reviewLabel(row),modal),row.name)
  for(const row of [trashed,unavailableChild]){
   assert.equal(button(reviewLabel(row),modal),null);const section=[...modal.querySelectorAll('section')].find(s=>s.querySelector('strong')?.textContent===row.name);assert.ok(section);assert.match(section.textContent,/Original study file unavailable/)
  }
  assert.deepEqual(await module.db.entries.get(note.id),note);assert.equal(await module.db.assets.count(),0)
  console.log('legacy review visible availability verified');const summaries=await module.currentRecoverySummaries(),byId=id=>summaries.find(s=>s.ownerId===id);assert.equal(summaries.length,5)
  for(const row of [note,concept,flow])assert.equal(await module.confirmRecoveryReviewOwner(byId(row.id)),row.id)
  for(const row of [trashed,unavailableChild])await assert.rejects(module.confirmRecoveryReviewOwner(byId(row.id)),/changed or is unavailable/)
  console.log('legacy review valid/trashed routes verified');const valid=byId(note.id),key=(scope,id)=>JSON.stringify([scope,id]),wrongScope=JSON.stringify(['other library',0])
  const foreign={...valid,scope:wrongScope,key:key(wrongScope,note.id)}
  assert.equal(module.recoveryReviewOwner(foreign),undefined);await assert.rejects(module.confirmRecoveryReviewOwner(foreign),/another library/)
  const wrongType={...valid,ownerId:folder.id,childId:folder.id,key:key(valid.scope,folder.id)};assert.equal(module.recoveryReviewOwner(wrongType),undefined);await assert.rejects(module.confirmRecoveryReviewOwner(wrongType),/changed or is unavailable/)
  const wrongChild={...valid,childId:concept.id};assert.equal(module.recoveryReviewOwner(wrongChild),undefined);await assert.rejects(module.confirmRecoveryReviewOwner(wrongChild),/changed or is unavailable/)
  await assert.rejects(module.confirmRecoveryReviewOwner({...valid,revision:valid.revision+1}),/changed or is unavailable/)
  console.log('legacy review scope/identity/revision verified');const event=new Event('beforeunload',{cancelable:true});window.dispatchEvent(event);assert.equal(event.defaultPrevented,false)
  console.log('legacy review opening');await click(reviewLabel(note),modal);await until(()=>!modal.isConnected&&active()?.dataset.entryId===note.id,'legacy owner opened')
  console.log('legacy review owner opened');const restore=await until(()=>[...active().querySelectorAll('button')].find(b=>b.textContent==='Restore recovery draft'&&!b.disabled),'explicit Restore recovery draft');restore.click();await until(()=>editor()?.getHTML().includes('Unsaved recovery தமிழ் Legacy valid root'),'restored unsaved')
  assert.deepEqual(await module.db.entries.get(note.id),note);assert.equal(await module.db.assets.count(),0)
  console.log('legacy review restored');const dirty=new Event('beforeunload',{cancelable:true});window.dispatchEvent(dirty);assert.equal(dirty.defaultPrevented,true)
  console.log('legacy review committed guard');const save=await until(()=>[...active().querySelectorAll('.legacy-manual-actions button')].find(b=>b.textContent==='Save'&&!b.disabled),'explicit Save');save.click()
  await until(()=>active()?.querySelector('.legacy-manual-actions')?.textContent.includes('Saved ·'),'legacy committed')
  assert.match((await module.db.entries.get(note.id)).html,/Unsaved recovery தமிழ்/);assert.equal(await module.studyRecoveryOffer(note.id),undefined)
  assert.ok((await module.currentRecoverySummaries()).some(s=>s.ownerId===concept.id));assert.deepEqual(await module.db.entries.get(concept.id),concept);assert.deepEqual(await module.db.entries.get(flow.id),flow)
 })
}finally{console.log(JSON.stringify({results,passed:results.filter(x=>x.status==='PASS').length,failed:results.filter(x=>x.status==='FAIL').length},null,2));module?.db.close();dom.window.close();await rm(bundleDir,{recursive:true,force:true});process.exit(results.some(r=>r.status==='FAIL')?1:0)}
