import {closeSettingsWindowDOM,openNewFilesDOM,openDesktopActionsDOM,openSettingsTileDOM} from './desktop-actions-helper.mjs'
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
 await build({stdin:{contents:"import './src/app/main';import Dexie from 'dexie';export const holdTransaction=promise=>Dexie.waitFor(promise);export * from './src/shared/manual-save-progress';export * from './src/storage/store';export * from './src/shared/editor/drafts';export * from './src/shared/operation-progress';export * from './src/desktop/collection-routing';",resolveDir:checkout,loader:'tsx',sourcefile:'qa-island-entry.tsx'},platform:'node',format:'esm',bundle:true,outfile:target,jsx:'automatic',logLevel:'error'})
 module=await import(pathToFileURL(target).href)
 const pill=()=>document.querySelector('.island-pill'),icon=(name)=>document.querySelector('button[aria-label="'+name+'"]')
 let owner
 await test('Idle cat motion pauses immediately for a quick invisible operation and resumes without a status flash',async()=>{
  await until(()=>pill()?.querySelector('.island-idle-cat[data-motion="running"]'),'idle motion running')
  const handle=module.beginDelayedOperationProgress('prepare','Preparing highlights','Synthetic.notes',10000)
  try{await until(()=>pill()?.querySelector('.island-idle-cat[data-motion="paused"]'),'quick invisible operation freezes cat');assert.equal(module.getOperationProgress(),null);assert.equal(pill().getAttribute('aria-label'),'Dynamic Island: Focus')}
  finally{handle.end()}
  await until(()=>pill()?.querySelector('.island-idle-cat[data-motion="running"]'),'idle motion resumes after quick operation');assert.equal(module.getOperationProgress(),null)
 })
 await test('Real toast status updates only transient Island clearance, uses latest wrapped height and clears on hidden',async()=>{
  await until(pill,'island ready')
  const toastEl=document.getElementById('toast'),island=document.querySelector('.dynamic-island'),original=toastEl.getBoundingClientRect,originalIsland=island.getBoundingClientRect
  let h=40,ih=34
  island.getBoundingClientRect=()=>new DOMRect(80,24,120,ih)
  toastEl.getBoundingClientRect=()=>new DOMRect(80,56,220,h)
  try{
   module.toast('Saved locally.')
   await until(()=>island.style.getPropertyValue('--island-toast-height')==='40px','toast exact height')
   assert.equal(toastEl.style.getPropertyValue('--toast-island-height'),'34px')
   ih=66;window.dispatchEvent(new Event('resize'))
   await until(()=>toastEl.style.getPropertyValue('--toast-island-height')==='66px','measured taller Island')
   ih=34;window.dispatchEvent(new Event('resize'))
   await until(()=>toastEl.style.getPropertyValue('--toast-island-height')==='34px','measured restored Island')
   h=88;module.toast('Longer wrapped synthetic status')
   await until(()=>island.style.getPropertyValue('--island-toast-height')==='88px','replacement height')
   assert.equal(toastEl.textContent,'Longer wrapped synthetic status')
   toastEl.hidden=true
   await until(()=>!island.style.getPropertyValue('--island-toast-height')&&!toastEl.style.getPropertyValue('--toast-dock-offset')&&!toastEl.style.getPropertyValue('--toast-island-height'),'toast clearance removed')
   assert.ok(!island.classList.contains('expanded'))
  }finally{toastEl.hidden=true;toastEl.getBoundingClientRect=original;island.getBoundingClientRect=originalIsland}
 })
 await test('Real measured progress updates own pill, unknown stage stays indeterminate',async()=>{
  await until(pill,'island ready')
  const announcement=()=>document.querySelector('.dynamic-island > [aria-live="polite"]')?.textContent
  const op=module.beginOperationProgress('export','Exporting media');await until(()=>pill().textContent.includes('Export…'),'indeterminate export');assert.equal(announcement(),'Export: Exporting media')
  pill().click();await until(()=>document.querySelector('.island-operation progress'),'expanded progress')
  assert.equal(document.querySelector('.island-operation progress').hasAttribute('value'),false)
  op.update('Exporting media',1,4);await until(()=>pill().textContent.includes('Media 25%'),'true byte progress')
  assert.equal(document.querySelector('.island-operation progress').value,25);assert.equal(announcement(),'Export: Exporting media','do not announce each percentage')
  op.update('Finalizing archive');await until(()=>!document.querySelector('.island-operation progress').hasAttribute('value'),'indeterminate seal');assert.equal(announcement(),'Export: Finalizing archive')
  op.end();await until(()=>!document.querySelector('.island-operation'),'operation ended')
  pill().click()
 })
 await test('Concurrent operations show count and individual actual phase, filename and measured percentage',async()=>{
  const a=module.beginOperationProgress('compress','Converting WebP','Diagram.png'),b=module.beginOperationProgress('export','Preparing backup','Study.dc'),c=module.beginOperationProgress('prepare','Preparing highlights','Networks.notes')
  try{
   b.update('Exporting media',1,4)
   await until(()=>pill().getAttribute('aria-label').includes('3 active tasks')&&pill().querySelector('.island-task-count')?.textContent==='3','all operation count')
   pill().click()
   const list=await until(()=>document.querySelector('[aria-label="Active operations"]'),'active dropdown')
   assert.equal(list.querySelectorAll('.island-task').length,3)
   assert.match(list.textContent,/Diagram.png/);assert.match(list.textContent,/Study.dc/);assert.match(list.textContent,/Networks.notes/)
   const rows=[...list.querySelectorAll('.island-task')]
   assert.equal(rows[0].querySelector('progress').value,25)
   assert.equal(rows[1].querySelector('progress').hasAttribute('value'),false)
   a.end();await until(()=>pill().getAttribute('aria-label').includes('2 active tasks')&&pill().querySelector('.island-task-count')?.textContent==='2','individual completion')
   assert.doesNotMatch(list.textContent,/Diagram.png/)
   a.update('stale',1,1);assert.equal(module.getOperationTasks().length,2)
   c.end();await until(()=>pill().textContent.includes('Media 25%'),'remaining measured task')
   pill().click();await until(()=>!document.querySelector('.island-panel'),'collapsed');assert.equal(pill().querySelector('.island-task-count'),null)
  }finally{a.end();b.end();c.end()}
  await until(()=>!module.getOperationTasks().length,'all finished')
 })
 await test('Native backup dialog receives same measured and indeterminate operation snapshot',async()=>{
  await click('Desktop actions');await openSettingsTileDOM('Backup & Restore',until)
  const d=await until(()=>dialog()?.getAttribute('aria-label')==='Backups & storage'&&dialog(),'backup dialog')
  assert.ok(d.hasAttribute('data-operation-dialog'))
  const op=module.beginOperationProgress('import','Reading and staging backup file')
  try{const badge=await until(()=>d.querySelector('.dialog-operation-island'),'dialog operation pill');assert.equal(badge.querySelector('progress').hasAttribute('value'),false);assert.match(badge.textContent,/Import/)
   op.update('Reading and staging backup file',3,4);await until(()=>badge.textContent.includes('75%'),'visible dialog measured progress');assert.equal(badge.querySelector('progress').value,75)
   const compress=module.beginOperationProgress('compress','Checking WebP','Dialog image.png')
   try{const toggle=await until(()=>badge.querySelector('.dialog-task-toggle'),'native multi-task count');assert.equal(toggle.textContent,'2');assert.equal(toggle.getAttribute('aria-label'),'2 active tasks');toggle.click();await until(()=>badge.textContent.includes('Dialog image.png'),'expanded native dialog tasks');assert.equal(badge.querySelectorAll('progress').length,2);assert.equal(badge.querySelectorAll('progress')[1].hasAttribute('value'),false)}
   finally{compress.end()}
   await until(()=>badge.querySelectorAll('progress').length===1,'native independent done')
   op.update('Verifying manifest');await until(()=>!badge.querySelector('progress').hasAttribute('value'),'dialog no invented percentage')
  }finally{op.end()}
  await until(()=>!d.querySelector('.dialog-operation-island'),'dialog progress cleanup');await click('Close dialog',d);await until(()=>!d.isConnected,'backup dialog closed');await closeSettingsWindowDOM(until)
 })
 await test('Pomodoro timer Start/Pause, offline session persistence, mode and Reset',async()=>{
  pill().click();await until(()=>icon('Start timer'),'timer control')
  assert.equal(document.querySelector('.island-time').textContent,'25:00')
  await click('Start timer');await until(()=>icon('Pause timer'),'running timer')
  const key='study.desktop.focus-timer.v1';await until(()=>JSON.parse(localStorage.getItem(key))?.deadline,'deadline stored')
  const alongside=module.beginOperationProgress('compress','Checking WebP','Timer image.png')
  try{await until(()=>pill().querySelector('.island-task-count')?.textContent==='2','timer and operation count');assert.match(document.querySelector('.island-timer').textContent,/Pomodoro · Running/);assert.match(document.querySelector('[aria-label="Active operations"]').textContent,/Timer image.png/)}
  finally{alongside.end()}
  await until(()=>!pill().querySelector('.island-task-count'),'timer alone no count')
  await click('Pause timer');await until(()=>JSON.parse(localStorage.getItem(key)).deadline===null,'pause stored')
  const resume=await until(()=>document.querySelector('.island-timer-row button.island-action'),'paused timer control')
  const resumeEvidence={caption:resume.textContent.trim(),name:resume.getAttribute('aria-label')}
  resume.click();await until(()=>icon('Pause timer'),'resumed timer')
  await click('Pause timer');await until(()=>JSON.parse(localStorage.getItem(key)).deadline===null,'pause again')
  const mode=[...document.querySelectorAll('.island-modes button')].find(b=>b.textContent==='Break 5m');mode.click();await until(()=>document.querySelector('.island-time').textContent==='05:00','break mode')
  await click('Start timer');await until(()=>dialog()?.classList.contains('focus-break-overlay'),'manual break overlay');await click('Stop break',dialog());await until(()=>!dialog()&&document.querySelector('.island-time').textContent==='25:00'&&JSON.parse(localStorage.getItem(key)).deadline===null,'stop break resets focus')
  pill().click()
  assert.deepEqual(resumeEvidence,{caption:'Resume',name:'Resume timer'},'accessible name must match the visible Resume action')
 })
 await test('Actual manual Notes draft appears and invalid Save retains it; selected Save commits exactly without auto-save',async()=>{
  await click('Desktop actions');await menu('New Notes File (.notes)')
  const input=await until(()=>dialog()?.querySelector('input[name=name]'),'new notes filename');setValue(input,'QA Island');await submit('Create')
  owner=await until(()=>[...module.items.values()].find(e=>e.type==='notes'&&e.name==='QA Island'),'owner')
  await click('New note',await until(active,'notes owner'))
  const ed=await until(editor,'editor');ed.commands.setContent('<p>தமிழ் unsaved</p>',{emitUpdate:true})
  await until(()=>pill().textContent.includes('1 unsaved'),'draft count');assert.equal(module.kids(owner.id).length,0)
  pill().click();await until(()=>document.querySelector('.island-unsaved-actions button.primary'),'island Save')
  const list=document.querySelector('.island-unsaved-list'),row=list.querySelector('li');assert.equal(list.querySelectorAll('li').length,1);assert.match(row.textContent,/QA Island.notes/);assert.equal(document.querySelector('.island-unsaved select'),null);const firstSave=()=>row.querySelector('button.primary');const choiceEvidence={open:row.querySelector('button').getAttribute('aria-label'),save:firstSave().getAttribute('aria-label')}
  firstSave().click();await until(()=>document.querySelector('.island-unsaved')?.textContent.includes('Not saved'),'invalid save refused')
  assert.equal(module.kids(owner.id).length,0);assert.equal(module.getCollectionDraftActionsSnapshot().length,1)
  setValue(active().querySelector('[aria-label="Note title"]'),'QA Tamil')
  await until(()=>module.getCollectionDraftActionsSnapshot()[0]?.childName==='QA Tamil','draft renamed')
  // Changing title by typing outside panel does not necessarily dispatch pointerdown in JSDOM.
  if(!document.querySelector('.island-panel'))pill().click()
  const other=module.fresh('deck','','Concurrent save');await module.put(other)
  let release,entered=false;const gate=new Promise(resolve=>release=resolve),add=module.db.entries.add
  module.db.entries.add=function(...args){entered=true;return module.holdTransaction(gate).then(()=>add.apply(this,args))}
  let second
  try{
   await click('Save QA Island.notes · QA Tamil');await until(()=>entered,'actual held IDB Save')
   assert.equal(module.kids(owner.id).length,0)
   await until(()=>module.getOperationProgress()?.savingFiles?.includes('QA Island.notes'),'delayed actual filename')
   assert.match(pill().getAttribute('aria-label'),/Saving · QA Island.notes/)
   assert.equal(module.getOperationProgress().percent,null)
   second=module.saveCollectionItemWithProgress({...module.fresh('card',other.id,'Concurrent term'),trick:'Hook'})
   await until(()=>module.getOperationProgress()?.savingFiles?.length===2,'two real Save promises pending')
   assert.deepEqual(module.getOperationProgress().savingFiles,['QA Island.notes','Concurrent save.terms'])
   assert.match(pill().getAttribute('aria-label'),/2 active tasks/)
   if(!document.querySelector('.island-panel'))pill().click()
   await until(()=>document.querySelector('[aria-label="Active operations"]')?.textContent.includes('Concurrent save.terms'),'expanded saving filenames')
   assert.equal(document.querySelector('.island-operation progress').hasAttribute('value'),false)
   const compress=module.beginOperationProgress('compress','Checking WebP','Concurrent image.png')
   try{await until(()=>pill().getAttribute('aria-label').includes('3 active tasks')&&pill().querySelector('.island-task-count')?.textContent==='3','actual pending saves plus compression status');assert.match(document.querySelector('[aria-label="Active operations"]').textContent,/Concurrent image.png/)}
   finally{compress.end()}
   await until(()=>pill().getAttribute('aria-label').includes('2 active tasks')&&pill().querySelector('.island-task-count')?.textContent==='2','compression removed only')
  }finally{release();if(second)await second;module.db.entries.add=add}
  await until(()=>module.kids(owner.id).some(x=>x.name==='QA Tamil'),'saved via island')
  await until(()=>!module.getOperationProgress(),'save progress cleared')
  assert.equal(module.kids(other.id).length,1)
  await until(()=>module.getCollectionDraftActionsSnapshot().length===0,'draft cleared')
  assert.match((await module.db.entries.get(module.kids(owner.id)[0].id)).html,/தமிழ் unsaved/)
  assert.equal(module.unsaved(),false)
  assert.deepEqual(choiceEvidence,{open:'Open QA Island.notes · Untitled note',save:'Save QA Island.notes · Untitled note'},'direct row accessible names identify the file and child')
 })
 await test('Actual delayed failure clears filename and preserves no-write error; quick operation never flashes',async()=>{
  const before=module.kids(owner.id).length,add=module.db.entries.add
  let rejectGate,entered=false;const gate=new Promise((_,reject)=>rejectGate=reject)
  module.db.entries.add=function(){entered=true;return module.holdTransaction(gate)}
  const failed=module.saveCollectionItemWithProgress(module.fresh('note',owner.id,'Failed note'))
  // Attach rejection observer before releasing the injected transaction.
  const outcome=assert.rejects(failed,/synthetic delayed failure/)
  try{
   await until(()=>entered,'failed save entered actual transaction');await until(()=>module.getOperationProgress()?.savingFiles?.includes('QA Island.notes'),'failure is still genuinely saving')
   rejectGate(Error('synthetic delayed failure'));await outcome
   await until(()=>!module.getOperationProgress(),'failed save cleared')
   assert.equal(module.kids(owner.id).length,before);assert.equal((await module.db.entries.toArray()).filter(row=>row.name==='Failed note').length,0)
  }finally{module.db.entries.add=add}
  const seen=[],off=module.subscribeOperationProgress(()=>seen.push(module.getOperationProgress()))
  try{const instant=module.beginDelayedOperationProgress('save','Saving locally','Fast.notes',30);instant.end();await sleep(60);assert.deepEqual(seen,[])}finally{off()}
 })
}finally{console.log(JSON.stringify(results,null,2));dom.window.close();await rm(bundleDir,{recursive:true,force:true});process.exit(results.some(r=>r.status==='FAIL')?1:0)}
