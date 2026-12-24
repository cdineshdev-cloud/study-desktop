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
 console.log('Bundling actual React application and store')
 await build({stdin:{contents:"import './src/app/main';export * from './src/storage/store';export * from './src/shared/editor/drafts';export * from './src/backup/parquet';",resolveDir:checkout,loader:'tsx',sourcefile:'qa-app-entry.tsx'},platform:'node',format:'esm',bundle:true,outfile:target,jsx:'automatic',logLevel:'error'})
 module=await import(pathToFileURL(target).href)

 let sid
 await test('Existing legacy desktop sticky explicitly saves bilingual plain text offline to IndexedDB',async()=>{
  await until(()=>document.querySelector('#desktop .finder-desktop[role="region"]'),'desktop ready')
  // Legacy standalone entries predate the new .sticky file creation flow.
  // Seed a synthetic compatible record, then exercise the real desktop board.
  assert.equal(button('New sticky file'),null);assert.equal(button('New sticky note'),null);assert.equal(button('Create or manage desktop'),null)
  const legacy={...module.fresh('note','','Sticky note'),label:module.STICKY_LABEL,html:'<p><br></p>',color:'yellow',symbol:'sticky:0:0',slot:0}
  sid=legacy.id;await module.put(legacy)
  const card=await until(()=>document.querySelector('[data-sticky="'+sid+'"]'),'legacy sticky note')
  const body=await until(()=>{const e=card.querySelector('textarea');return e&&!e.disabled&&e},'recovery ready')
  const value='தமிழ் note & <safe>\nsecond line'
  setValue(body,value)
  const name=card.querySelector('[aria-label="Sticky note title"]')
  setValue(name,'Study prompt')
  await sleep(850);assert.deepEqual(await module.db.entries.get(sid),legacy)
  const confirm=window.confirm;window.confirm=()=>true
  try{await click('Cancel sticky edits',card)}finally{window.confirm=confirm}
  await until(()=>!button('Save sticky edits',card),'Cancel complete');assert.equal(body.value,'')
  setValue(body,value);setValue(name,'Study prompt')
  await click('Save sticky edits',card);await until(()=>module.get(sid)?.name==='Study prompt'&&!module.unsaved(),'manual sticky saved')
  await module.flushAll()
  const entry=await module.db.entries.get(sid)
  assert.equal(entry.name,'Study prompt')
  assert.ok(entry.html.includes('தமிழ் note &amp; &lt;safe&gt;'))
  assert.equal(entry.label,'Study Desktop Sticky Note v1')
  assert.equal(entry.parentId,'')
  assert.ok(module.find('தமிழ் note').some(e=>e.id===sid))
  assert.equal(document.querySelector('#files [data-file-id="'+sid+'"]'),null)
 })
 await test('Change colour and move note using keyboard, then verify persisted metadata',async()=>{
  const card=document.querySelector('[data-sticky="'+sid+'"]')
  const select=card.querySelector('select')
  select.value='mint';select.dispatchEvent(new Event('change',{bubbles:true}))
  await until(()=>card.dataset.colour==='mint','mint colour')
  const grip=button('Move sticky note (arrow keys or drag)',card)
  grip.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true,cancelable:true}))
  await until(()=>module.get(sid)?.symbol.endsWith(':16'),'moved sticky note')
  await module.flushAll()
  assert.equal((await module.db.entries.get(sid)).color,'mint')
  assert.equal((await module.db.entries.get(sid)).symbol,'sticky:0:16')
 })
 await test('Open full sticky note and disable desktop editor until window is closed',async()=>{
  const card=document.querySelector('[data-sticky="'+sid+'"]')
  await click('Open full sticky note',card)
  const win=await until(()=>active(),'full note window')
  await until(()=>!card.querySelector('textarea'),'inline editor locked')
  assert.ok(win.getAttribute('aria-label')==='Study prompt')
  await closeActive()
  await until(()=>card.querySelector('textarea')&&!card.querySelector('textarea').disabled,'inline editor unlocked')
  assert.equal(card.querySelector('textarea').value,'தமிழ் note & <safe>\nsecond line')
 })
 await test('Trash is reversible and note returns in board',async()=>{
  const card=document.querySelector('[data-sticky="'+sid+'"]')
  await click('Move sticky note to Trash',card)
  await until(()=>!document.querySelector('[data-sticky="'+sid+'"]'),'sticky removed from desktop')
  assert.ok((await module.db.entries.get(sid)).trash)
  await click('Trash')
  const trash=await until(()=>document.querySelector('.window[data-system-window="Trash"]'),'Trash window')
  await click('Restore Study prompt',trash)
  await until(()=>document.querySelector('[data-sticky="'+sid+'"]'),'sticky restored')
  assert.equal((await module.db.entries.get(sid)).trash,undefined)
  await click('Close window',trash);await until(()=>!trash.isConnected,'Trash closed')
 })
 await test('JSON and Parquet exact entry metadata round-trip with valid import and restore',async()=>{
  await module.flushAll()
  const data=await module.makeBackup()
  const original=data.entries.find(x=>x.id===sid)
  const json=new File([JSON.stringify(data)],'sticky.json',{type:'application/json'})
  // Exporting to Parquet is entirely local; payload_json retains every optional entry field.
  const parquet=new File([module.encodeParquet(data)],'sticky.parquet',{type:'application/vnd.apache.parquet'})
  const decoded=await module.decodeParquet(parquet)
  assert.deepEqual(decoded.entries.find(x=>x.id===sid),JSON.parse(JSON.stringify(original)))
  const jsonCandidate=await module.readBackup(json)
  const parquetCandidate=await module.readParquet(parquet)
  assert.equal(jsonCandidate.count,1);assert.equal(parquetCandidate.count,1)
  const candidate=process.argv.includes('--json')?jsonCandidate:parquetCandidate
  // Alter synthetic data before restoring to distinguish real restore from parse.
  await module.patch(sid,{name:'temporary edit'})
  await candidate.restore()
  const restored=await module.db.entries.get(sid)
  assert.deepEqual(JSON.parse(JSON.stringify(restored)),JSON.parse(JSON.stringify(original)))
 })
}finally{
 module?.db.close();dom.window.close();await rm(bundleDir,{recursive:true,force:true})
 const failed=results.filter(x=>x.status==='FAIL').length
 console.log(JSON.stringify({environment:'Actual React UI + jsdom/fake-indexeddb; synthetic origin and files only',results,passed:results.length-failed,failed},null,2))
 if(failed)process.exitCode=1
 // Application export uses 30s Blob cleanup; synthetic process can end now.
 process.exit(failed?1:0)
}
