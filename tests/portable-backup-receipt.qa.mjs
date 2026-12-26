import {openNewFilesDOM,openDesktopActionsDOM,openSettingsTileDOM,closeSettingsWindowDOM} from './desktop-actions-helper.mjs'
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
async function staged(){return until(()=>panel()?.textContent.includes('Backup verified.')&&panel(),'verified staging',120000)}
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
  await until(()=>panel().textContent.includes('Original data payload:'),'measured original size visible');assert.match(panel().textContent,/Prepared archive: .* bytes/);assert.match(panel().textContent,/than raw payload|Same size as raw payload/)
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

 await test('Actual measured archive receipt equals independent verified import report and signed UI branches',async()=>{
  const receiptKey='study.desktop.last-portable-backup.v1',receipt=module.readLastPortableBackup()
  const prepared=await module.preparePortableImport(archive,new AbortController().signal,()=>{})
  const {rawBytes,archiveBytes,transcript}=prepared.report
  try{assert.equal(prepared.report.verified,true);assert.equal(rawBytes,receipt.rawBytes);assert.equal(archiveBytes,receipt.bytes);assert.equal(archiveBytes,archive.size)}finally{await prepared.stage.dispose()}
  const realDelta=100*(rawBytes-archiveBytes)/rawBytes
  const realDirection=realDelta===0?'Same size as raw payload':(Math.abs(realDelta)<.1?'<0.1':Math.abs(realDelta).toFixed(1))+'% '+(realDelta>0?'smaller':'larger')+' than raw payload'
  assert.ok(panel().textContent.includes('Original data payload: '+rawBytes.toLocaleString()+' bytes'))
  assert.ok(panel().textContent.includes('Prepared archive: '+archiveBytes.toLocaleString()+' bytes · '+realDirection))
  const {rawBytes:removed,...base}=receipt
  const cases=[
   {name:'smaller',value:{...base,rawBytes:2000,bytes:1000},expected:'50.0% smaller than raw payload',measurement:true},
   {name:'larger',value:{...base,rawBytes:1000,bytes:1200},expected:'20.0% larger than raw payload',measurement:true},
   {name:'same',value:{...base,rawBytes:1000,bytes:1000},expected:'Same size as raw payload',measurement:true},
   {name:'small nonzero',value:{...base,rawBytes:10000,bytes:10005},expected:'<0.1% larger than raw payload',measurement:true},
   {name:'old .sdesk',value:{...base,name:'StudyDesktop-legacy.sdesk'},expected:'Original payload size not recorded for this older backup.',measurement:false},
   ...[-1,0,null,'100',1.25,9007199254740992].map(raw=>({name:'invalid '+String(raw),value:{...base,rawBytes:raw},expected:'Original payload size not recorded for this older backup.',measurement:false}))
  ]
  const rendered=[]
  for(const c of cases){
   await click('Close dialog',panel());await until(()=>!dialog(),'receipt close');await closeSettingsWindowDOM(until)
   localStorage.setItem(receiptKey,JSON.stringify(c.value));const parsed=module.readLastPortableBackup();assert.ok(parsed,'base receipt preserved')
   assert.equal(parsed.name,c.value.name);assert.equal(parsed.bytes,c.value.bytes)
   if(!c.measurement)assert.equal(parsed.rawBytes,undefined)
   await backupPanel();await portableReady();await until(()=>panel().textContent.includes(c.expected),'receipt '+c.name)
   assert.equal(panel().textContent.includes('Original data payload:'),c.measurement)
   assert.equal(panel().textContent.includes('Prepared archive:'),c.measurement)
   assert.ok(panel().textContent.includes(c.value.name));rendered.push({case:c.name,expected:c.expected,visible:true})
  }
  localStorage.setItem(receiptKey,JSON.stringify(receipt))
  assert.equal(await previous.entries.count(),5);assert.equal(await previous.assets.count(),2);assert.equal(localStorage.getItem(SELECTION),null)
  console.log('RECEIPT_EXACT_PROOF '+JSON.stringify({actualRawBytes:rawBytes,actualArchiveBytes:archiveBytes,ratio:realDelta,transcript,rendered,originalUnchanged:true}))
 })

}finally{
 for(const m of allModules)try{m.db.close()}catch{}
 dom.window.close();await rm(bundleDir,{recursive:true,force:true})
 const failed=results.filter(x=>x.status==='FAIL').length
 console.log(JSON.stringify({environment:'Actual React UI + fake IndexedDB/jsdom + real local ZSTD WASM, synthetic storage only',results,passed:results.length-failed,failed},null,2))
 process.exit(failed?1:0)
}
