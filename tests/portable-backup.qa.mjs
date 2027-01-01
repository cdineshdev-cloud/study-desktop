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
const locks=new Set()
Object.defineProperty(navigator,'locks',{value:{request:(name,_opts,fn)=>{
 if(locks.has(name))return Promise.resolve(fn(null))
 locks.add(name);return Promise.resolve(fn({name})).finally(()=>locks.delete(name))
}}})
const simulateReload=()=>locks.clear() // Test-only release: browser navigation would release Web Locks.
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
const SELECTION='study.desktop.active-library.v1'
const imageBytes=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aHmQAAAAASUVORK5CYII=','base64')
let archive,initialNote,oldSecond,previous,restoredName,latest
const allModules=[]
let reloadBundle
async function freshStore(label){
 if(!reloadBundle){reloadBundle=join(bundleDir,'reload.mjs');await build({stdin:{contents:"export * from './src/storage/store';export * from './src/storage/library-pointer';export {preparePortableImport,confirmPortableReplace} from './src/backup/portable-backup';",resolveDir:checkout,loader:'tsx',sourcefile:'qa-portable-reload-entry.tsx'},bundle:true,platform:'node',format:'esm',outfile:reloadBundle,logLevel:'error'})}
 const m=await import(pathToFileURL(reloadBundle).href+'?'+label);allModules.push(m);return m
}
const currentPointer=()=>JSON.parse(localStorage.getItem(SELECTION))
const portableNames=async()=>(await indexedDB.databases()).map(d=>d.name).filter(n=>n.startsWith('study-desktop-library-'))
const panel=()=>dialog()
async function importUI(file){
 await click('Import Study Desktop backup',panel())
 await selectFile(file)
}
async function portableReady(){await until(()=>button('Export Study Desktop backup',panel()),'portable backup panel loaded')}
async function staged(){return until(()=>panel()?.textContent.includes('Backup file verified.')&&panel(),'verified staging',120000)}
async function typeReplace(value){
 const input=await until(()=>panel()?.querySelector('[aria-label="Confirm verified backup replacement"]'),'replace confirmation')
 setValue(input,value);await sleep(50)
}
try{
 await build({stdin:{contents:"import './src/app/main';export * from './src/storage/store';export * from './src/shared/editor/drafts';export * from './src/storage/library-pointer';export * from './src/backup/portable-backup';export * from './src/backup/sdesk';",resolveDir:checkout,loader:'tsx',sourcefile:'qa-portable-app-entry.tsx'},platform:'node',format:'esm',bundle:true,outfile:target,jsx:'automatic',logLevel:'error'})
 module=await import(pathToFileURL(target).href);allModules.push(module)
 await test('Open actual backup panel; binary .sdesk download compatibility with real ZSTD WASM',async()=>{
  await until(()=>document.querySelector('#desktop .finder-desktop[role="region"]'),'desktop ready')
  initialNote=module.fresh('note','','தமிழ் original')
  const folder=module.fresh('folder','','Nested parent')
  const child=module.fresh('note',folder.id,'Nested child')
  const deck=module.fresh('deck',folder.id,'Study cards')
  const card=module.fresh('card',deck.id,'கார்டு')
  await module.saveAsset({id:'asset-a',name:'synthetic.png',blob:new Blob([imageBytes],{type:'image/png'})})
  await module.saveAsset({id:'asset-b',name:'same bytes.png',blob:new Blob([imageBytes],{type:'image/png'})})
  await module.put({...initialNote,html:'<p><strong>தமிழ் English</strong></p><figure data-asset="asset-a"></figure><figure data-asset="asset-b"></figure>'},folder,child,deck,{...card,answer:'தமிழ் answer',trick:'Memory',html:'<pre>one\n  two</pre>'})
  await module.rate(card.id,'Learning')
  await module.setPrefs();await module.flushWrites()
  previous=module.db
  await backupPanel();await portableReady()
  assert.match(panel().textContent,/64 MiB/)
  await click('Export Study Desktop backup',panel())
  await until(()=>downloaded?.filename?.endsWith('.dc'),'portable download',120000)
  archive=downloaded.blob
  assert.match(downloaded.filename,/^StudyDesktop-.*\.dc$/)
  assert.equal(await archive.slice(0,8).text(),'SDESK01\n','Renaming extension must not change v1 magic')
  const receipt=module.readLastPortableBackup();assert.ok(receipt);assert.match(receipt.name,/\.dc$/);assert.equal(receipt.bytes,archive.size);assert.ok(Number.isSafeInteger(receipt.rawBytes)&&receipt.rawBytes>0)
  await until(()=>panel().textContent.includes('Original data size:'),'measured original size visible');assert.match(panel().textContent,/Saved backup file: .* bytes/);assert.match(panel().textContent,/than raw payload|Same size as raw payload/)
  const receiptKey='study.desktop.last-portable-backup.v1'
  const {rawBytes,...oldReceipt}=receipt
  localStorage.setItem(receiptKey,JSON.stringify({...oldReceipt,name:'StudyDesktop-legacy.sdesk'}))
  assert.equal(module.readLastPortableBackup()?.name,'StudyDesktop-legacy.sdesk','Legacy receipt survives extension change');assert.equal(module.readLastPortableBackup()?.rawBytes,undefined)
  localStorage.setItem(receiptKey,JSON.stringify({...receipt,rawBytes:-1}))
  assert.equal(module.readLastPortableBackup()?.rawBytes,undefined,'Invalid optional measurement must not hide valid receipt')
  localStorage.setItem(receiptKey,JSON.stringify(receipt))
  assert.equal((await module.inspectSdesk(archive)).manifest.counts.entries,5)
  assert.equal((await module.inspectSdesk(archive)).manifest.counts.assets,2)
  assert.equal(localStorage.getItem(SELECTION),null)
  await until(()=>!button('Export Study Desktop backup',panel()).disabled,'export done')
 })
 await test('Frozen committed source rejects concurrent writes and detects later dirty draft',async()=>{
  const frozen=await module.freezePortableSnapshot()
  try{assert.throws(()=>module.put(module.fresh('note','','blocked')),/Backup is running/i)
   module.markDraftPending(initialNote.id);assert.throws(()=>frozen.check(),/changed/)
   module.markDraftSaved(initialNote.id);frozen.check()
  }finally{frozen.release()}
  oldSecond=module.fresh('note','','Current-only unswitched note');await module.put(oldSecond)
  assert.equal(await previous.entries.count(),6)
 })
 await test('Direct file writer uses cancellation/abort without closing a partial backup',async()=>{
  let writeStarted=false,released,aborted=false,closed=false
  const gate=new Promise(resolve=>released=resolve)
  let pickerOptions
  Object.defineProperty(window,'showSaveFilePicker',{configurable:true,value:async(options)=>{pickerOptions=options;return {name:'cancelled.dc',createWritable:async()=>({async write(){if(!writeStarted){writeStarted=true;await gate}},async close(){closed=true},async abort(){aborted=true}})}}})
  try{
   await click('Export Study Desktop backup',panel());await until(()=>writeStarted,'first direct write',120000)
   assert.match(pickerOptions.suggestedName,/\.dc$/);assert.deepEqual(pickerOptions.types[0].accept,{'application/octet-stream':['.dc']});assert.equal(pickerOptions.excludeAcceptAllOption,true)
   await click('Cancel backup operation',panel());released()
   await until(()=>aborted,'partial direct writer aborted',120000)
   assert.equal(closed,false);assert.equal(localStorage.getItem(SELECTION),null);assert.equal(await previous.entries.count(),6)
   await until(()=>!button('Export Study Desktop backup',panel()).disabled,'cancel finished')
  }finally{released?.();delete window.showSaveFilePicker}
 })
 await test('Corrupt archive import through UI preserves current data and never activates',async()=>{
  const baseline=await portableNames()
  await importUI(new File([archive.slice(0,-1)],'broken.sdesk'))
  await until(()=>[...panel().querySelectorAll('[role=alert]')].some(x=>/Truncated|integrity/.test(x.textContent)),'corruption error',120000)
  assert.deepEqual(await portableNames(),baseline)
  assert.equal(await previous.entries.count(),6);assert.equal(localStorage.getItem(SELECTION),null)
 })
 await test('Verified import requires typed confirmation; discard removes only staging',async()=>{
  await importUI(new File([archive],'good.dc'));await staged()
  assert.equal((await portableNames()).length,1);assert.equal(localStorage.getItem(SELECTION),null)
  assert.equal(await previous.entries.count(),6)
  assert.ok(button('Replace with verified backup',panel()).disabled)
  await typeReplace('replace');assert.ok(button('Replace with verified backup',panel()).disabled)
  await click('Discard verified backup',panel())
  await until(()=>!panel().textContent.includes('Backup file verified.'),'staging discarded')
  assert.equal((await portableNames()).length,0);assert.equal(await previous.entries.count(),6);assert.equal(localStorage.getItem(SELECTION),null)
 })
 await test('Actual UI pointer commit failure keeps previous database and verified staging; retry commits one pointer without any clear',async()=>{
  await importUI(new File([archive],'good.sdesk'));await staged()
  const [candidate]=await portableNames();assert.ok(candidate)
  await typeReplace('REPLACE')
  const original=dom.window.Storage.prototype.setItem
  dom.window.Storage.prototype.setItem=function(key,value){if(key===SELECTION)throw new DOMException('simulated pointer quota failure','QuotaExceededError');return original.call(this,key,value)}
  try{
   await click('Replace with verified backup',panel())
   await until(()=>[...panel().querySelectorAll('[role=alert]')].some(x=>/pointer quota failure/.test(x.textContent)),'pointer failure')
   assert.equal(localStorage.getItem(SELECTION),null);assert.equal(await previous.entries.count(),6);assert.ok((await portableNames()).includes(candidate))
  }finally{dom.window.Storage.prototype.setItem=original}
  await click('Replace with verified backup',panel())
  const pointer=await until(()=>localStorage.getItem(SELECTION)&&currentPointer(),'committed pointer')
  restoredName=pointer.active.name;assert.equal(restoredName,candidate)
  assert.ok(pointer.retained.some(r=>r.name==='study-desktop'))
  assert.equal(await previous.entries.count(),6)
  assert.throws(()=>module.put(module.fresh('note','','stale write')),/not writable/)
  assert.ok((await portableNames()).includes(restoredName))
 })
 await test('Simulated reload opens correct verified marked database, all exact bytes and relationships; old data still present',async()=>{
  simulateReload();latest=await freshStore('reloaded-1');await latest.init()
  assert.equal(latest.db.name,restoredName);assert.equal(await latest.db.entries.count(),5);assert.equal(latest.get(initialNote.id).name,'தமிழ் original')
  assert.equal(latest.get(oldSecond.id),undefined);assert.equal(await previous.entries.count(),6)
  for(const id of ['asset-a','asset-b']){const a=await latest.db.assets.get(id);assert.equal(a.blob.type,'image/png');assert.deepEqual(Buffer.from(await a.blob.arrayBuffer()),imageBytes)}
  assert.equal(await latest.db.progress.count(),1);assert.equal(await latest.db.history.count(),1)
  const legacy=await latest.makeBackup();assert.equal(legacy.entries.length,5)
  const read=await latest.readBackup(new File([JSON.stringify(legacy)],'legacy.json'));assert.equal(read.count,5)
 })
 await test('Explicit recovery switches back; previous restored library remains retained and data exact',async()=>{
  await latest.openRetainedLibrary('study-desktop')
  assert.equal(currentPointer().active.name,'study-desktop');assert.ok(currentPointer().retained.some(r=>r.name===restoredName))
  assert.equal(await latest.db.entries.count(),5)
  assert.throws(()=>latest.put(latest.fresh('note','','stale write')),/not writable/)
  simulateReload();const back=await freshStore('reloaded-2');await back.init();assert.equal(back.db.name,'study-desktop');assert.ok(back.get(oldSecond.id));assert.equal(await back.db.entries.count(),6);latest=back
 })
 await test('Missing selected library and corrupted pointer refuse empty initialization; explicit startup recovery restores existing library',async()=>{
  const stable=currentPointer()
  const missing='study-desktop-library-'+crypto.randomUUID()
  localStorage.setItem(SELECTION,JSON.stringify({...stable,active:{name:missing,transcript:'a'.repeat(64)},retained:[stable.active,...stable.retained]}))
  simulateReload();const failed=await freshStore('missing');await assert.rejects(()=>failed.init(),/missing|could not open/i)
  assert.ok(!(await indexedDB.databases()).some(d=>d.name===missing))
  assert.equal(await previous.entries.count(),6)
  localStorage.setItem(SELECTION,'{ unreadable pointer')
  simulateReload();const corrupted=await freshStore('corrupted');await assert.rejects(()=>corrupted.init(),/selection is unreadable/)
  assert.throws(()=>corrupted.currentSelection(),/unreadable/)
  simulateReload();const choices=await corrupted.discoverRetainedLibraries();assert.ok(choices.some(r=>r.name===restoredName));assert.ok(choices.some(r=>r.name==='study-desktop'))
  await corrupted.recoverLibraryAtStartup(restoredName);assert.equal(currentPointer().active.name,restoredName)
  assert.ok(currentPointer().retained.some(r=>r.name==='study-desktop'))
  simulateReload();const recovered=await freshStore('recovered');await recovered.init();assert.equal(recovered.db.name,restoredName);assert.equal(await recovered.db.entries.count(),5);latest=recovered
 })
 await test('Missing selection with verified library cannot silently open the empty/default library',async()=>{
  const raw=localStorage.getItem(SELECTION);localStorage.removeItem(SELECTION)
  simulateReload();const missingPointer=await freshStore('missing-pointer');await assert.rejects(()=>missingPointer.init(),/selection is missing/)
  assert.equal(await previous.entries.count(),6)
  localStorage.setItem(SELECTION,raw)
 })
 await test('Actual verified .dc import compacts definitely absent metadata only at normal pointer commit',async()=>{
  const stable=currentPointer(),missing={name:'study-desktop-library-'+crypto.randomUUID(),transcript:'9'.repeat(64)}
  const raw=JSON.stringify({...stable,retained:[...stable.retained,missing]});localStorage.setItem(SELECTION,raw)
  simulateReload();const importer=await freshStore('normal-import-compaction');await importer.init()
  const signal=new AbortController().signal
  const candidate=await importer.preparePortableImport(archive,signal,()=>{})
  assert.equal(candidate.report.verified,true);assert.equal(localStorage.getItem(SELECTION),raw,'Staging must not compact current pointer')
  const allBefore=(await indexedDB.databases()).map(x=>x.name).sort();assert.ok(!allBefore.includes(missing.name))
  await importer.confirmPortableReplace(candidate,signal)
  const next=currentPointer();assert.equal(next.active.name,candidate.stage.name);assert.equal(next.generation,stable.generation+1)
  assert.ok(!next.retained.some(r=>r.name===missing.name),'Verified absent metadata should be omitted only at normal activation')
  assert.ok(next.retained.some(r=>r.name===stable.active.name),'Previous active retained')
  for(const r of stable.retained)assert.ok(next.retained.some(x=>x.name===r.name),'Existing retained library preserved')
  assert.deepEqual((await indexedDB.databases()).map(x=>x.name).sort(),allBefore,'Compaction itself never deletes or creates any DB')
  assert.equal(await importer.db.entries.count(),5);assert.equal(await previous.entries.count(),6)
 })

}finally{
 for(const m of allModules)try{m.db.close()}catch{}
 dom.window.close();await rm(bundleDir,{recursive:true,force:true})
 const failed=results.filter(x=>x.status==='FAIL').length
 console.log(JSON.stringify({environment:'Actual React UI + fake IndexedDB/jsdom + real local ZSTD WASM, synthetic storage only',results,passed:results.length-failed,failed},null,2))
 process.exit(failed?1:0)
}
