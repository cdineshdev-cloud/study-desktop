import {collectionSearchDOM} from './collection-search-helper.mjs'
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
 const exact=await installWebpFixture(checkout),png=pngFixture()
 await build({stdin:{contents:"import React,{useState} from 'react';import {createRoot} from 'react-dom/client';import Notes from './src/features/notes/notes-collection';import {init,fresh,put} from './src/storage/store';export * from './src/storage/store';await init();export const owner=fresh('notes','','QA Notes');await put(owner);function App(){const [childId,setChildId]=useState<string>();return <Notes id={owner.id} childId={childId} onOpenChild={setChildId}/>};createRoot(document.getElementById('root')!).render(<App/>);",resolveDir:checkout,loader:'tsx',sourcefile:'qa-notes-entry.tsx'},platform:'node',format:'esm',bundle:true,outfile:target,jsx:'automatic',logLevel:'error'})
 module=await import(pathToFileURL(target).href)
 const ed=()=>document.querySelector('.editor.tiptap')?.editor
 let note
 await test('New note and attachment stay out of database until explicit Save; Cancel discards draft',async()=>{
  await click('New note');await until(ed,'Editor')
  setValue(document.querySelector('[aria-label="Note title"]'),'Cancel me')
  ed().commands.setContent('<p>தமிழ் draft</p>',{emitUpdate:true})
  await until(()=>module.unsaved(),'dirty status')
  assert.equal(module.kids(module.owner.id).length,0)
  assert.equal(await module.db.assets.count(),0)
  document.querySelector('.editor-surface').dispatchEvent(new CustomEvent('insert-study-file',{detail:new File([new Uint8Array([1,2,3])],'rejected.bin',{type:'application/octet-stream'})}))
  await until(()=>document.getElementById('toast').textContent.includes('supported raster'),'nonimage rejected')
  assert.doesNotMatch(ed().getHTML(),/rejected.bin/);assert.equal(await module.db.assets.count(),0)
  document.querySelector('.editor-surface').dispatchEvent(new CustomEvent('insert-study-file',{detail:new File([png],'draft.png',{type:'image/png'})}))
  await until(()=>ed()?.getHTML().includes('draft.png'),'staged WebP image insertion')
  assert.equal(await module.db.assets.count(),0)
  dom.window.confirm=()=>false;await click('Cancel note editing');assert.ok(ed())
  dom.window.confirm=()=>true;await click('Cancel note editing')
  await until(()=>button('New note'),'list')
  assert.equal(module.kids(module.owner.id).length,0);assert.equal(await module.db.assets.count(),0);assert.equal(module.unsaved(),false)
 })
 await test('Explicit Save atomically commits rich note + binary, detail, reopen/search and edit',async()=>{
  await click('New note');await until(ed,'Editor')
  setValue(document.querySelector('[aria-label="Note title"]'),'Tamil article')
  setValue(document.querySelector('[aria-label="Topic / tags"]'),'Networking, TCP')
  ed().commands.setContent('<p>தமிழ் content <strong>TCP</strong></p>',{emitUpdate:true})
  document.querySelector('.editor-surface').dispatchEvent(new CustomEvent('insert-study-file',{detail:new File([png],'saved.png',{type:'image/png'})}))
  await until(()=>ed()?.getHTML().includes('saved.png'),'insert file')
  await click('Save note')
  await until(()=>button('Edit note'),'detail')
  note=module.kids(module.owner.id)[0];assert.equal(note.name,'Tamil article');assert.match(note.html,/தமிழ் content/);assert.ok(note.html.includes('<strong>TCP</strong>'))
  const saved=await module.db.assets.toArray();assert.equal(saved.length,1);await exact(png,saved[0].blob)
  await click('All notes');setValue(await collectionSearchDOM(document,'Search notes',until),'தமிழ்')
  await click('Open note Tamil article');await click('Edit note');await until(ed,'editor reopened')
  ed().commands.setContent('<p>unsaved change</p>',{emitUpdate:true})
  assert.match((await module.db.entries.get(note.id)).html,/தமிழ் content/)
  dom.window.confirm=()=>true;await click('Cancel note editing');await until(()=>button('Edit note'),'detail again')
  await until(()=>document.querySelector('.notes-reading')?.textContent.includes('தமிழ் content'),'restored saved note body');assert.match(document.querySelector('.notes-reading').textContent,/தமிழ் content/)
  await click('Edit note');await until(ed,'editor again')
  ed().commands.setContent('<p>committed edit</p>',{emitUpdate:true});await click('Save note')
  await until(()=>document.querySelector('.notes-reading')?.textContent.includes('committed edit'),'new detail')
  assert.match((await module.db.entries.get(note.id)).html,/committed edit/);assert.equal(module.unsaved(),false)
 })
 await test('Deletion is confirmed and restorable Trash metadata remains',async()=>{
  dom.window.confirm=()=>false;await click('Move note to Trash');assert.equal(module.get(note.id).trash,undefined)
  dom.window.confirm=()=>true;await click('Move note to Trash')
  await until(()=>button('New note'),'list');assert.ok(module.get(note.id).trash);assert.ok((await module.db.entries.get(note.id)).trash)
 })
 await test('Finite legacy timestamps outside Date range render safely without changing data',async()=>{
  const unusual={...module.fresh('note',module.owner.id,'Historic timestamp'),updated:1e100,html:'<p>Legacy note retained</p>'}
  await module.put(unusual)
  const open=await until(()=>button('Open note Historic timestamp'),'legacy note tile'),tile=open.closest('.notes-card')
  assert.ok(tile&&open.tagName==='BUTTON');assert.match(tile.textContent,/Unknown date/);assert.equal(tile.querySelector('time'),null)
  await click('Open note Historic timestamp')
  const article=await until(()=>document.querySelector('.notes-reading'),'legacy note detail')
  assert.match(article.textContent,/Unknown date/);assert.equal(article.querySelector('time'),null)
  await until(()=>article.textContent.includes('Legacy note retained'),'preserved note content')
  assert.equal((await module.db.entries.get(unusual.id)).updated,1e100)
  assert.equal(module.get(unusual.id).updated,1e100)
  await click('All notes')
 })
}finally{console.log(JSON.stringify(results,null,2));dom.window.close();await rm(bundleDir,{recursive:true,force:true});process.exit(results.some(r=>r.status==='FAIL')?1:0)}
