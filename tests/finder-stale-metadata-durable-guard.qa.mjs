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
for(const k of ['HTMLElement','HTMLInputElement','HTMLSelectElement','Element','Text','Node','DOMParser','MutationObserver','CustomEvent','Event','MouseEvent','KeyboardEvent','Range','Selection','FormData','DOMRect','HTMLDialogElement'])set(k,dom.window[k])
for(const k of ['getSelection','getComputedStyle','requestAnimationFrame','cancelAnimationFrame'])set(k,dom.window[k].bind(dom.window))
for(const k of ['indexedDB','IDBKeyRange','IDBCursor','IDBDatabase','IDBIndex','IDBObjectStore','IDBRequest','IDBTransaction','IDBOpenDBRequest'])set(k,fake[k])
Object.defineProperty(navigator,'locks',{value:{request:(_name,_opts,fn)=>Promise.resolve(fn({name:_name}))}})
dom.window.HTMLElement.prototype.scrollIntoView=function(){}
// Synthetic PointerEvents cannot establish native pointer capture in JSDOM.
dom.window.HTMLElement.prototype.setPointerCapture=function(){}
if(!dom.window.Range.prototype.getClientRects)dom.window.Range.prototype.getClientRects=function(){return []}
if(!dom.window.Range.prototype.getBoundingClientRect)dom.window.Range.prototype.getBoundingClientRect=function(){return new DOMRect()}
if(!dom.window.document.elementFromPoint)dom.window.document.elementFromPoint=()=>document.body
if(!dom.window.HTMLDialogElement.prototype.showModal)dom.window.HTMLDialogElement.prototype.showModal=function(){this.setAttribute('open','')}
if(!dom.window.HTMLDialogElement.prototype.close)dom.window.HTMLDialogElement.prototype.close=function(){this.removeAttribute('open');this.dispatchEvent(new Event('close'))}
set('FileReader',class{ async readAsDataURL(blob){try{this.result='data:'+blob.type+';base64,'+Buffer.from(await blob.arrayBuffer()).toString('base64');this.onload?.()}catch(e){this.error=e;this.onerror?.()}}})
set('innerWidth',390);set('innerHeight',844);dom.window.innerWidth=390;dom.window.innerHeight=844
const media=q=>({matches:innerWidth<=650&&/max-width|pointer:coarse/.test(q||''),addEventListener(){},removeEventListener(){},addListener(){},removeListener(){}})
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
function setValue(input,value){const proto=input.tagName==='TEXTAREA'?dom.window.HTMLTextAreaElement.prototype:input.tagName==='SELECT'?dom.window.HTMLSelectElement.prototype:dom.window.HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(proto,'value').set.call(input,value);input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}))}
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
 await build({stdin:{contents:"import './src/app/main';export * from './src/storage/store';",resolveDir:checkout,loader:'tsx',sourcefile:'qa-app-entry.tsx'},platform:'node',format:'esm',bundle:true,outfile:target,jsx:'automatic',logLevel:'error'})
 module=await import(pathToFileURL(target).href)
 await until(()=>document.querySelector('#desktop .finder-desktop[role="region"]'),'desktop ready')


 // Each case uses its own isolated note and intentionally mutates only the
 // synthetic durable row while the actual mounted UI still holds the older
 // materialized snapshot (the app's cooperating writer lock remains in place).
 const desktop=()=>document.querySelector('#desktop .finder-desktop'),tile=id=>document.querySelector('[data-file-id="'+id+'"] .file-tile')
 const key=(el,key,extra={})=>{const e=new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true,...extra});el.dispatchEvent(e);return e}
 const openMenu=async(id)=>{const t=await until(()=>tile(id),'fixture tile '+id);t.focus();assert.equal(key(t,'F10',{shiftKey:true}).defaultPrevented,true);return until(()=>document.querySelector('[role="menu"]'),'actual Finder menu')}
 const selectMenu=async(label)=>{const m=await until(()=>document.querySelector('[role="menu"]'),'menu');const item=await until(()=>[...m.querySelectorAll('[role="menuitem"]')].find(x=>x.textContent.trim()===label&&!x.disabled),label);item.click();await sleep(45)}
 const readyToast=()=>{const t=document.querySelector('#toast');t.textContent='';t.hidden=true;return t}
 const outcome=async(d)=>until(()=>{const error=d.querySelector('[role="alert"]')?.textContent.trim();return error?{status:'refused',error}:!d.isConnected||!d.open?{status:'completed'}:null},'operation outcome',15000)
 const toastOutcome=async(t,success)=>until(()=>!t.hidden&&t.textContent.trim()?(t.textContent.includes(success)?{status:'completed',toast:t.textContent}:{status:'refused',error:t.textContent}):null,'new visible operation result',15000)
 const closeDialog=async(d)=>{if(d?.isConnected&&d.open){const b=[...d.querySelectorAll('button')].find(x=>['Cancel','Close dialog'].includes(x.getAttribute('aria-label')||x.textContent.trim()));b?.click();await until(()=>!d.isConnected||!d.open,'dialog closed',5000)}}
 const createRow=async(id,extra={})=>{const entry={...module.fresh('note','',id+' old name'),id,html:'<p>'+id+' old body</p>',...extra};await module.put(entry);return entry}
 const inject=async(entry)=>{const old=module.get(entry.id),external={...old,name:entry.id+' durable name',html:'<p>'+entry.id+' தமிழ் <strong>new durable body</strong></p>',star:!old.star,updated:old.updated+1};await module.db.entries.put(external);assert.deepEqual(await module.db.entries.get(entry.id),external);assert.equal(module.get(entry.id).name,old.name);return {old,external}}
 const record=async(label,entry,expected,outcome)=>{await module.flushWrites();const actual=await module.db.entries.get(entry.id);console.log('STALE_METADATA_RESULT '+JSON.stringify({label,old:expected.old,independentDurable:expected.external,outcome,actual:actual??null}));return actual}
 const preserve=async(label,entry,expected,result,changedFields={})=>{const actual=await record(label,entry,expected,result);if(result.status==='refused')assert.deepEqual(actual,expected.external,label+' refusal must preserve full durable record');else{assert.ok(actual);for(const k of ['name','html','star','id','type'])assert.equal(actual[k],expected.external[k],label+' must preserve unrelated durable '+k);for(const [k,v] of Object.entries(changedFields))assert.equal(actual[k],v,label+' requested field '+k)}}

 const destination={...module.fresh('folder','','Durable move destination'),id:'qa-move-destination'};await module.put(destination)
 const unrelated=await createRow('qa-unrelated-survivor')
 const refuse=async(label,entry,expected,result)=>{assert.equal(result.status,'refused',label+' must visibly refuse stale operation');assert.match(result.error??'',/changed while saving/);await preserve(label,entry,expected,result);assert.deepEqual(await module.db.entries.get(unrelated.id),unrelated)}
 const reset=async(expected)=>{await module.db.entries.put(expected.old);assert.deepEqual(module.get(expected.old.id),expected.old);assert.deepEqual(await module.db.entries.get(expected.old.id),expected.old)}
 const positive=async(label,old,changes={},exact=false)=>{await module.flushWrites();const actual=await module.db.entries.get(old.id);assert.ok(actual);for(const k of ['id','name','html','type'])assert.equal(actual[k],old[k]);for(const [k,v] of Object.entries(changes))assert.equal(actual[k],v);if(exact)assert.deepEqual(actual,{...old,...changes});assert.deepEqual(await module.db.entries.get(unrelated.id),unrelated);console.log('UNCHANGED_METADATA_BASELINE '+JSON.stringify({label,old,actual}));return actual}
 await test('New Folder keeps the dialog and refuses a concurrently created sibling with the same name',async()=>{
  await click('Desktop actions');await menu('New Folder')
  const d=await until(dialog,'New Folder'),input=d.querySelector('input[name=name]')
  setValue(input,'தமிழ் Folder')
  const external=module.fresh('folder','','தமிழ் folder')
  await module.db.entries.add(external)
  const count=await module.db.entries.count()
  try{
   await submit('Create')
   const result=await outcome(d)
   assert.equal(result.status,'refused')
   assert.match(result.error,/already used|changed while saving/)
   assert.equal(input.value,'தமிழ் Folder')
   assert.equal(await module.db.entries.count(),count)
   assert.deepEqual(await module.db.entries.get(external.id),external)
  }finally{await closeDialog(d);await module.db.entries.delete(external.id)}
 })
 const moveRow=await createRow('qa-stale-move')
 const openMove=async row=>{await openMenu(row.id);await selectMenu('Move to…');const d=await until(dialog,'actual Move dialog');const button=await until(()=>[...d.querySelectorAll('button[aria-pressed]')].find(x=>x.textContent.includes(destination.name)),'destination exact row');button.click();await until(()=>button.getAttribute('aria-pressed')==='true','destination chosen');return d}
 await test('Finder Move exact stale refusal followed by legitimate move',async()=>{
  let d=await openMove(moveRow);const expected=await inject(moveRow);await submit('Move');await refuse('Move dialog',moveRow,expected,await outcome(d));await closeDialog(d);await reset(expected)
  d=await openMove(moveRow);await submit('Move');assert.equal((await outcome(d)).status,'completed');await positive('Move dialog',expected.old,{parentId:destination.id,star:expected.old.star})
 })
 const trashRow=await createRow('qa-stale-soft-trash')
 const openTrashConfirm=async row=>{await openMenu(row.id);await selectMenu('Move to Trash');return until(dialog,'actual soft Trash confirmation')}
 await test('Soft Trash exact stale refusal followed by legitimate soft delete',async()=>{
  let d=await openTrashConfirm(trashRow);const expected=await inject(trashRow);await submit('Move to Trash');await refuse('Move to Trash',trashRow,expected,await outcome(d));await closeDialog(d);await reset(expected)
  d=await openTrashConfirm(trashRow);await submit('Move to Trash');assert.equal((await outcome(d)).status,'completed');const actual=await positive('Move to Trash',expected.old,{star:expected.old.star});assert.ok(actual.trash>0);assert.deepEqual(actual,{...expected.old,trash:actual.trash})
 })
 const favoriteRow=await createRow('qa-stale-favorite',{star:false})
 await test('Add favourite exact stale refusal followed by legitimate favourite',async()=>{
  await openMenu(favoriteRow.id);const expected=await inject(favoriteRow),t=readyToast();await selectMenu('Add to favourites');const result=await until(()=>!t.hidden&&t.textContent.trim()?{status:'refused',error:t.textContent}:module.get(favoriteRow.id)?.star===true?{status:'completed'}:null,'favourite commit or visible refusal',15000)
  await refuse('Add to favourites',favoriteRow,expected,result);await reset(expected);await openMenu(favoriteRow.id);await selectMenu('Add to favourites');await until(()=>module.get(favoriteRow.id)?.star===true,'legitimate favourite');await positive('Add to favourites',expected.old,{star:true},true)
 })
 const restoreRow=await createRow('qa-stale-restore',{trash:11})
 await test('Trash Restore exact stale refusal followed by legitimate restore',async()=>{
  await click('Trash',document.querySelector('#dock-shell'));const w=await until(()=>document.querySelector('.window[data-system-window="Trash"]'),'Trash window');try{const expected=await inject(restoreRow);let t=readyToast();await click('Restore '+restoreRow.name,w);await refuse('Restore Trash',restoreRow,expected,await toastOutcome(t,'Restored'));await reset(expected)
   t=readyToast();await click('Restore '+restoreRow.name,w);assert.equal((await toastOutcome(t,'Restored')).status,'completed');await positive('Restore Trash',expected.old,{trash:undefined},true)
  }finally{if(w.isConnected){await click('Close window',w);await until(()=>!w.isConnected,'Trash closed')}}
 })
 const cutRow=await createRow('qa-stale-cut')
 const openCutPaste=async row=>{await openMenu(row.id);await selectMenu('Cut');assert.ok(document.querySelector('#toast').textContent.includes('Cut'));const t=await until(()=>tile(destination.id),'destination folder');t.click();return until(()=>active()?.dataset.entryId===destination.id&&active(),'destination Finder')}
 await test('Cut/Paste exact stale refusal followed by legitimate clipboard move',async()=>{
  let w=await openCutPaste(cutRow);const expected=await inject(cutRow);let t=readyToast();await click('Folder actions',w);await selectMenu('Paste');await refuse('Cut/Paste',cutRow,expected,await toastOutcome(t,'Moved'));await click('Close window',w);await until(()=>!w.isConnected,'Finder closed');await reset(expected)
  w=await openCutPaste(cutRow);try{t=readyToast();await click('Folder actions',w);await selectMenu('Paste');assert.equal((await toastOutcome(t,'Moved')).status,'completed');await positive('Cut/Paste',expected.old,{parentId:destination.id,star:expected.old.star})}finally{if(w.isConnected){await click('Close window',w);await until(()=>!w.isConnected,'Finder closed')}}
 })
 const removeRow=await createRow('qa-stale-remove-favorite',{star:true})
 await test('System Favourites Remove exact stale refusal followed by legitimate unfavourite',async()=>{
  await click('Open System',desktop());const sysDlg=await until(()=>document.querySelector('dialog[open][aria-label="System"]'),'System group');await click('Open Favourites',sysDlg);const w=await until(()=>document.querySelector('.window[data-system-window="Favourites"]'),'Favourites window')
  try{const expected=await inject(removeRow),t=readyToast();await click('Remove from Favourites: '+removeRow.name,w);const result=await until(()=>!t.hidden&&t.textContent.trim()?{status:'refused',error:t.textContent}:module.get(removeRow.id)?.star===false?{status:'completed'}:null,'unfavourite commit or visible refusal',15000);await refuse('Remove from Favourites',removeRow,expected,result);await reset(expected)
   await click('Remove from Favourites: '+removeRow.name,w);await until(()=>module.get(removeRow.id)?.star===false,'legitimate unfavourite');await positive('Remove from Favourites',expected.old,{star:false},true)
  }finally{if(w.isConnected){await click('Close window',w);await until(()=>!w.isConnected,'Favourites closed')}}
 })

 const destinationRow=await createRow('qa-destination-race')
 await test('Actual Move refuses independently moved destination or new durable name collision',async()=>{
  const before=await module.db.entries.get(destinationRow.id),dest=await module.db.entries.get(destination.id)
  let d=await openMove(destinationRow);const movedDest={...dest,trash:Date.now()};await module.db.entries.put(movedDest);await submit('Move');const changed=await outcome(d);assert.match(changed.error??'',/changed while saving/);assert.deepEqual(await module.db.entries.get(destinationRow.id),before);assert.deepEqual(await module.db.entries.get(destination.id),movedDest);await closeDialog(d);await module.db.entries.put(dest)
  d=await openMove(destinationRow);const collision={...module.fresh('note',destination.id,destinationRow.name),id:'qa-durable-collision',html:'<p>independent name collision</p>'};await module.db.entries.put(collision);await submit('Move');const conflict=await outcome(d);assert.match(conflict.error??'',/changed while saving/);assert.deepEqual(await module.db.entries.get(destinationRow.id),before);assert.deepEqual(await module.db.entries.get(collision.id),collision);await closeDialog(d);await module.db.entries.delete(collision.id);console.log('DURABLE_DESTINATION_AND_COLLISION_REFUSED')
 })
 const duplicateRow=await createRow('qa-stale-duplicate')
 await test('Duplicate refuses stale source and normal copy creates fresh exact-content row',async()=>{
  await openMenu(duplicateRow.id);const expected=await inject(duplicateRow),beforeCount=await module.db.entries.count(),t=readyToast();await selectMenu('Duplicate');await refuse('Duplicate',duplicateRow,expected,await toastOutcome(t,'Duplicated'));assert.equal(await module.db.entries.count(),beforeCount);await reset(expected)
  await openMenu(duplicateRow.id);const good=readyToast();await selectMenu('Duplicate');assert.equal((await toastOutcome(good,'Duplicated')).status,'completed');const copy=await module.db.entries.filter(x=>x.name===duplicateRow.name+' copy').first();assert.ok(copy&&copy.id!==duplicateRow.id);assert.equal(copy.html,expected.old.html);assert.equal(copy.parentId,expected.old.parentId);assert.equal(copy.type,expected.old.type);assert.deepEqual(await module.db.entries.get(duplicateRow.id),expected.old);assert.equal(await module.db.entries.count(),beforeCount+1);console.log('DUPLICATE_EXACT_SOURCE_AND_NEW_ID',JSON.stringify({source:expected.old,copy}))
 })
 const folderCopy={...module.fresh('folder','','Copy tree root'),id:'qa-copy-tree-root'},folderChild={...module.fresh('notes',folderCopy.id,'Known child'),id:'qa-copy-tree-child'};await module.put(folderCopy,folderChild)
 await test('Actual folder Duplicate refuses new durable child omitted by stale subtree projection',async()=>{
  await openMenu(folderCopy.id);const newChild={...module.fresh('notes',folderCopy.id,'New durable child'),id:'qa-copy-tree-new-child'};await module.db.entries.put(newChild);const count=await module.db.entries.count(),t=readyToast();await selectMenu('Duplicate');const result=await toastOutcome(t,'Duplicated');assert.match(result.error??'',/changed while saving/);assert.equal(await module.db.entries.count(),count);assert.deepEqual(await module.db.entries.get(folderCopy.id),folderCopy);assert.deepEqual(await module.db.entries.get(folderChild.id),folderChild);assert.deepEqual(await module.db.entries.get(newChild.id),newChild);console.log('DUPLICATE_NEW_DURABLE_CHILD_REFUSED')
 })
}catch(e){console.error(e);results.push({name:'Setup',status:'FAIL',error:String(e.stack||e)})}finally{
 module?.db.close();dom.window.close();await rm(bundleDir,{recursive:true,force:true})
 const failed=results.filter(x=>x.status==='FAIL').length;console.log(JSON.stringify({results,passed:results.length-failed,failed},null,2));process.exit(failed?1:0)
}
