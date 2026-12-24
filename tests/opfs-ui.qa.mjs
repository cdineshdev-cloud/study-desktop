import {openNewFilesDOM,openDesktopActionsDOM,openSettingsTileDOM} from './desktop-actions-helper.mjs'
/** Actual React UI integration with synthetic JSDOM + fake IndexedDB. */
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {resolve,join,dirname} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {build} from 'esbuild'
import {mockStorage} from './opfs-mock.mjs'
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
const opfs=mockStorage({quota:512*1024**2});Object.defineProperty(navigator,'storage',{value:opfs.manager,configurable:true})
const blobs=new Map();let downloaded,downloadCount=0
const createUrl=URL.createObjectURL.bind(URL);URL.createObjectURL=blob=>{const url=createUrl(blob);blobs.set(url,blob);return url}
dom.window.HTMLAnchorElement.prototype.click=function(){if(this.download){downloaded={blob:blobs.get(this.href),filename:this.download};downloadCount++}}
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
let archive,temporaryId
const imageBytes=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aHmQAAAAASUVORK5CYII=','base64')
try{
 await build({stdin:{contents:"import './src/app/main';export * from './src/storage/store';export * from './src/shared/editor/drafts';export * from './src/backup/portable-backup';export * from './src/backup/sdesk';export * from './src/backup/opfs-download';",resolveDir:checkout,loader:'tsx',sourcefile:'qa-opfs-ui-entry.tsx'},platform:'node',format:'esm',bundle:true,outfile:target,jsx:'automatic',logLevel:'error'})
 module=await import(pathToFileURL(target).href)
 await test('Actual Backup dialog selects OPFS when save picker absent; exact archive and ready marker retained',async()=>{
  await until(()=>document.querySelector('#desktop .finder-desktop[role="region"]'),'desktop ready')
  const note=module.fresh('note','','தமிழ் OPFS')
  await module.saveAsset({id:'image1',name:'synthetic.png',blob:new Blob([imageBytes],{type:'image/png'})})
  await module.put({...note,html:'<p>English and தமிழ்</p><figure data-asset="image1"></figure>'})
  await backupPanel();await until(()=>button('Export Study Desktop backup',dialog()),'portable controls')
  assert.match(dialog().textContent,/temporary device storage/)
  await click('Export Study Desktop backup',dialog())
  await until(()=>dialog()?.textContent.includes('Temporary backup prepared.')&&downloaded?.filename?.endsWith('.dc'),'OPFS export completion',120000)
  archive=downloaded.blob
  const manifest=(await module.inspectSdesk(archive)).manifest;assert.equal(manifest.counts.entries,1);assert.equal(manifest.counts.assets,1)
  const files=await module.listTemporaryBackups();assert.equal(files.length,1);assert.equal(files[0].ready,true);assert.equal(files[0].bytes,archive.size)
  temporaryId=files[0].id
  const dir=await opfs.directory();assert.ok(dir.children.has(temporaryId+'.sdesk'));assert.ok(dir.children.has(temporaryId+'.ready.json'))
  assert.equal(module.readLastPortableBackup().mode,'opfs')
  assert.equal(localStorage.getItem(SELECTION),null);assert.equal(await module.db.entries.count(),1)
  assert.match(dialog().textContent,/Estimated site storage|storage estimate/)
 })
 await test('Close and reopen backup UI; same completed temporary file can be downloaded again',async()=>{
  await click('Close dialog',dialog());await until(()=>!dialog(),'closed')
  await backupPanel();await until(()=>button('Download temporary backup again',dialog()),'retained file reloaded')
  const earlier=downloadCount;await click('Download temporary backup again',dialog());await until(()=>downloadCount>earlier,'download repeated')
  assert.deepEqual(Buffer.from(await downloaded.blob.arrayBuffer()),Buffer.from(await archive.arrayBuffer()))
  assert.equal((await module.listTemporaryBackups()).length,1)
 })
 await test('Explicit confirmed removal deletes only temporary archive/marker, original data intact',async()=>{
  await click('Remove temporary backup',dialog())
  const d=await until(()=>[...document.querySelectorAll('dialog[open]')].find(x=>x.getAttribute('aria-label')==='Remove temporary backup copy?'),'removal confirm')
  assert.match(d.textContent,/Make sure your saved backup is confirmed/)
  const confirm=[...d.querySelectorAll('button')].find(x=>x.textContent==='Remove temporary copy')
  assert.ok(confirm);confirm.click()
  await until(async()=>true,'confirm click')
  await until(()=>![...document.querySelectorAll('dialog[open]')].some(x=>x.getAttribute('aria-label')==='Remove temporary backup copy?'),'removal done')
  assert.deepEqual(await module.listTemporaryBackups(),[]);assert.equal(await module.db.entries.count(),1);assert.equal(await module.db.assets.count(),1)
 })
 await test('Temporary quota failure preserves original library, no false completed download',async()=>{
  opfs.settings.quota=0
  const before=downloadCount
  await click('Export Study Desktop backup',dialog())
  await until(()=>[...dialog().querySelectorAll('[role=alert]')].some(x=>/Not enough estimated/.test(x.textContent)),'quota error',120000)
  assert.equal(downloadCount,before);assert.deepEqual(await module.listTemporaryBackups(),[]);assert.equal(await module.db.entries.count(),1);assert.equal(localStorage.getItem(SELECTION),null)
  opfs.settings.quota=512*1024**2
 })
 await test('Unsupported OPFS writable handle uses explicit bounded memory fallback, no orphan temp',async()=>{
  opfs.settings.noWriter=true
  const before=downloadCount
  await click('Export Study Desktop backup',dialog())
  await until(()=>downloadCount>before,'memory fallback download',120000)
  await until(()=>module.readLastPortableBackup()?.mode==='memory','memory fallback receipt')
  assert.deepEqual(await module.listTemporaryBackups(),[])
  assert.equal((await module.inspectSdesk(downloaded.blob)).manifest.counts.assets,1)
  assert.equal(await module.db.entries.count(),1);assert.equal(localStorage.getItem(SELECTION),null)
  opfs.settings.noWriter=false
 })
 await test('Storage persistence request is explicit user action and truthful status',async()=>{
  const b=await until(()=>button('Request persistent storage',dialog()),'persistent storage button')
  b.click();await until(()=>dialog().textContent.includes('Browser reports persistent storage is granted'),'persist granted')
  assert.equal(await navigator.storage.persisted(),true)
 })
}finally{
 module?.db.close();dom.window.close();await rm(bundleDir,{recursive:true,force:true})
 const failed=results.filter(x=>x.status==='FAIL').length
 console.log(JSON.stringify({environment:'Actual React UI, mock OPFS, fake IndexedDB/jsdom, real local ZSTD WASM; synthetic only',results,passed:results.length-failed,failed},null,2))
 process.exit(failed?1:0)
}
