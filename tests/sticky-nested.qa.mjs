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
async function click(label,scope=document){const b=await until(()=>{const x=button(label,scope);return x&&!x.disabled&&x},label);b.click();await sleep(45)}
async function menu(label){const item=await until(()=>[...document.querySelectorAll('[role=menuitem]')].find(el=>el.textContent===label),label);item.click();await sleep(45)}
const dialog=()=>document.querySelector('dialog[open]')
function setValue(input,value){const proto=input.tagName==='TEXTAREA'?dom.window.HTMLTextAreaElement.prototype:dom.window.HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(proto,'value').set.call(input,value);input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}))}
async function submit(text){const d=await until(dialog,'dialog');const b=await until(()=>[...d.querySelectorAll('button')].find(x=>x.textContent===text&&!x.disabled),text);b.click();await sleep(60)}
async function create(kind,name,root=false){
 await sleep(250)
 const parent=root?document:await until(active,'active folder')
 await click(root?'Create or manage desktop':'Create item',parent)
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
async function backupPanel(){await click('Create or manage desktop');await menu('Backup & Restore');await until(dialog,'backup panel')}
try{
 console.log('Bundling actual React application and store')
 await build({stdin:{contents:"import './src/app/main';export * from './src/storage/store';export * from './src/shared/editor/drafts';export * from './src/backup/parquet';",resolveDir:checkout,loader:'tsx',sourcefile:'qa-app-entry.tsx'},platform:'node',format:'esm',bundle:true,outfile:target,jsx:'automatic',logLevel:'error'})
 module=await import(pathToFileURL(target).href)


 let fid,sid
 const stickyBody='<p>தமிழ் நினைவுக் குறிப்பு &amp; &lt;safe&gt;</p><p>இரண்டாவது வரி</p>'
 const stickyText='தமிழ் நினைவுக் குறிப்பு & <safe>\nஇரண்டாவது வரி'
 const expectedName='Nested Tamil sticky'
 await test('Existing nested legacy sticky opens in actual note editor with explicit Save/Cancel and multiline Tamil',async()=>{
  await until(()=>button('Create or manage desktop'),'desktop ready')
  await create('Folder','Synthetic notes',true)
  const folderTile=await until(()=>button('Synthetic notes — Folder'),'synthetic folder')
  fid=[...module.items.values()].find(x=>x.name==='Synthetic notes').id
  folderTile.dispatchEvent(new MouseEvent('dblclick',{bubbles:true,cancelable:true,detail:2}))
  await until(()=>active()?.getAttribute('aria-label')==='Synthetic notes','folder window')
  const finder=active()
  // Legacy standalone sticky is a retained note, not a new .sticky collection.
  const legacy={...module.fresh('note',fid,'Sticky note'),label:module.STICKY_LABEL,html:'<p><br></p>',color:'yellow',symbol:'sticky:0:0'}
  sid=legacy.id;await module.put(legacy)
  const legacyTile=await until(()=>button('Sticky note — Sticky Note',finder),'legacy nested sticky tile')
  legacyTile.dispatchEvent(new MouseEvent('dblclick',{bubbles:true,cancelable:true,detail:2}))
  const win=await until(()=>{const w=active();return w?.getAttribute('data-entry-id')===sid&&w},'nested legacy sticky editor')
  assert.ok(sid);assert.equal(module.get(sid).parentId,fid)
  const newTitle=await until(()=>win.querySelector('[aria-label="Note title"]'),'note title')
  setValue(newTitle,expectedName)
  const ed=await until(editor,'nested sticky rich editor')
  ed.commands.setContent(stickyBody,{emitUpdate:true})
  newTitle.blur();await sleep(550)
  assert.deepEqual(await module.db.entries.get(sid),legacy)
  const manualButton=(text)=>[...win.querySelectorAll('.legacy-manual-actions button')].find(b=>b.textContent===text&&!b.disabled)
  const savedConfirm=window.confirm;window.confirm=()=>true
  try{(await until(()=>manualButton('Cancel'),'manual Cancel')).click()}finally{window.confirm=savedConfirm}
  await until(()=>win.querySelector('[aria-label="Note title"]')?.value===legacy.name&&!manualButton('Save'),'cancel clears nested draft')
  assert.deepEqual(await module.db.entries.get(sid),legacy)
  const restarted=await until(()=>{const next=editor();return next&&next!==ed&&next},'remounted rich editor after Cancel')
  setValue(win.querySelector('[aria-label="Note title"]'),expectedName)
  restarted.commands.setContent(stickyBody,{emitUpdate:true})
  ;(await until(()=>manualButton('Save'),'manual Save')).click()
  await until(()=>module.get(sid)?.html===stickyBody&&!module.unsaved(),'manual nested sticky committed')
  await module.flushAll()
  const saved=await module.db.entries.get(sid)
  assert.equal(saved.id,sid)
  assert.equal(saved.type,'note');assert.equal(saved.name,expectedName);assert.equal(saved.parentId,fid)
  assert.equal(saved.label,'Study Desktop Sticky Note v1')
  assert.equal(saved.html,stickyBody)
  assert.ok(!document.querySelector('[data-sticky="'+sid+'"]'),'Nested note must not appear pinned on root')
  assert.ok(module.find('தமிழ் நினைவுக் குறிப்பு').some(x=>x.id===sid))
  await closeActive();await until(()=>active()?.getAttribute('aria-label')==='Synthetic notes','return to folder')
 })
 await test('Nested file grid, list and Properties display Sticky Note not implementation label',async()=>{
  const folder=active()
  const tile=await until(()=>button(expectedName+' — Sticky Note',folder),'proper nested tile accessible label')
  assert.ok(!tile.getAttribute('aria-label').includes('Study Desktop Sticky Note v1'))
  await click('Switch to list view',folder)
  const row=await until(()=>button(expectedName+' — Sticky Note',folder)?.querySelector('small'),'list row kind')
  assert.equal(row.textContent,'Sticky Note')
  assert.ok(!folder.textContent.includes('Study Desktop Sticky Note v1'))
  await click('Actions for '+expectedName,folder)
  await menu('Properties')
  const prop=await until(dialog,'properties dialog')
  const typeTerm=[...prop.querySelectorAll('dt')].find(x=>x.textContent==='Type')
  assert.equal(typeTerm.nextElementSibling.textContent,'Sticky Note')
  assert.ok(!prop.textContent.includes('Study Desktop Sticky Note v1'))
  prop.close()
 })
 await test('Nested sticky preserves hierarchy and rich text in JSON and Parquet backup payloads',async()=>{
  await module.flushAll()
  const data=await module.makeBackup()
  const record=data.entries.find(x=>x.id===sid)
  assert.equal(record.parentId,fid);assert.equal(record.html,stickyBody)
  const json=new File([JSON.stringify(data)],'synthetic-nested.json',{type:'application/json'})
  const pq=new File([module.encodeParquet(data)],'synthetic-nested.parquet',{type:'application/vnd.apache.parquet'})
  const restored=await module.decodeParquet(pq)
  assert.deepEqual(restored.entries.find(x=>x.id===sid),JSON.parse(JSON.stringify(record)))
  assert.deepEqual(restored.entries.find(x=>x.id===fid),JSON.parse(JSON.stringify(data.entries.find(x=>x.id===fid))))
  assert.equal((await module.readBackup(json)).count,2)
  assert.equal((await module.readParquet(pq)).count,2)
 })

 if(process.argv.includes('--nested-restore')){
  await test('Actually restore nested sticky and folder structure from backup',async()=>{
   await module.flushAll()
   const data=await module.makeBackup()
   const original=JSON.parse(JSON.stringify(data.entries.find(x=>x.id===sid)))
   assert.equal(original.parentId,fid)
   const json=new File([JSON.stringify(data)],'synthetic-nested.json',{type:'application/json'})
   const pq=new File([module.encodeParquet(data)],'synthetic-nested.parquet',{type:'application/vnd.apache.parquet'})
   const candidate=process.argv.includes('--json')?await module.readBackup(json):await module.readParquet(pq)
   await module.patch(sid,{name:'temporary synthetic edit'})
   await candidate.restore()
   assert.deepEqual(JSON.parse(JSON.stringify(await module.db.entries.get(sid))),original)
   assert.equal((await module.db.entries.get(fid)).name,'Synthetic notes')
  })
 }else{
 await test('Move nested sticky to Desktop via Finder destination picker; root pinned board opens exact plain text',async()=>{
  const folder=active()
  await click('Actions for '+expectedName,folder);await menu('Move to…')
  const d=await until(dialog,'move destination')
  const root=[...d.querySelectorAll('button')].find(x=>x.textContent.startsWith('Desktop'))
  assert.ok(root,'Desktop destination exists')
  root.click()
  await submit('Move')
  await until(()=>!dialog(),'move finished')
  const card=await until(()=>document.querySelector('[data-sticky="'+sid+'"]'),'root sticky board')
  assert.equal(module.get(sid).parentId,'');assert.ok(!button(expectedName+' — Sticky Note',folder))
  const area=await until(()=>card.querySelector('textarea'),'root inline editor')
  assert.equal(area.value,stickyText)
  assert.equal(card.querySelector('[aria-label="Sticky note title"]').value,expectedName)
  assert.equal((await module.db.entries.get(sid)).parentId,'')
  assert.equal(document.querySelector('#files [data-file-id="'+sid+'"]'),null)
 })
 await test('After move, both backup readers preserve root sticky; chosen format actually restores over synthetic edit',async()=>{
  await module.flushAll()
  const data=await module.makeBackup()
  const original=JSON.parse(JSON.stringify(data.entries.find(x=>x.id===sid)))
  assert.equal(original.parentId,'')
  const json=new File([JSON.stringify(data)],'synthetic-root.json',{type:'application/json'})
  const pq=new File([module.encodeParquet(data)],'synthetic-root.parquet',{type:'application/vnd.apache.parquet'})
  assert.deepEqual((await module.decodeParquet(pq)).entries.find(x=>x.id===sid),original)
  const jsonCandidate=await module.readBackup(json),pqCandidate=await module.readParquet(pq)
  assert.equal(jsonCandidate.count,2);assert.equal(pqCandidate.count,2)
  const candidate=process.argv.includes('--json')?jsonCandidate:pqCandidate
  await module.patch(sid,{name:'temporary synthetic edit'})
  await candidate.restore()
  assert.deepEqual(JSON.parse(JSON.stringify(await module.db.entries.get(sid))),original)
  assert.equal((await module.db.entries.get(fid)).name,'Synthetic notes')
 })
 }
}finally{
 module?.db.close();dom.window.close();await rm(bundleDir,{recursive:true,force:true})
 const failed=results.filter(x=>x.status==='FAIL').length
 console.log(JSON.stringify({environment:'Actual React UI + jsdom/fake-indexeddb; synthetic origin and files only',results,passed:results.length-failed,failed},null,2))
 if(failed)process.exitCode=1
 // Application export uses 30s Blob cleanup; synthetic process can end now.
 process.exit(failed?1:0)
}
