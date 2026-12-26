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
const width=Number(process.argv[3]||1280);set('innerWidth',width);set('innerHeight',width<=650?720:800)
const media=q=>({matches:width<=650&&q.includes('max-width:650px'),addEventListener(){},removeEventListener(){},addListener(){},removeListener(){}})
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
async function closeActive(){const a=await until(active,'active window');const close=[...a.querySelectorAll('button[aria-label="Close window"]')].find(x=>width<=650?x.classList.contains('phone'):!x.classList.contains('phone'));close.click();await until(()=>!a.isConnected,'window closed')}
async function backupPanel(){await click('Desktop actions');await openSettingsTileDOM('Backup & Restore',until);await until(dialog,'backup panel')}
try{
 const harness="import React,{useState} from 'react';import {createRoot} from 'react-dom/client';import Deck from './src/features/terms/deck';export * from './src/storage/store';export * from './src/features/terms/term-export';export * from './src/shared/collection-export';const root=createRoot(document.getElementById('root'));function Harness({id}){const [child,setChild]=useState();return <Deck id={id} childId={child} onOpenChild={setChild} active/>}export function mount(id){root.render(<Harness id={id}/>) }"
 await build({stdin:{contents:harness,resolveDir:checkout,loader:'tsx',sourcefile:'terms-export-ui-entry.tsx'},platform:'node',format:'esm',bundle:true,outfile:target,jsx:'automatic',logLevel:'error'})
 module=await import(pathToFileURL(target).href);await module.init()
 await test('Actual full Terms snapshot includes all 35 durable rows independent of UI search and flip',async()=>{
  const owner=module.fresh('deck','','Export Terms'),other=module.fresh('deck','','Another file');await module.put(owner,other)
  const rows=Array.from({length:35},(_,i)=>({...module.fresh('card',owner.id,i===0?'Only needle தமிழ்':'Term '+i),updated:1700000000000+i*86400000,answer:'Meaning '+i,trick:'Memory '+i,html:'<p><strong>Definition:</strong> '+i+'</p><p><strong>Synonyms:</strong> '+i+'</p><h3>Antonyms</h3><p>Antonyms, Examples '+i+'</p><p>Free form content '+i+'</p>'}))
  await module.put(...rows,module.fresh('card',other.id,'Other file'),{...module.fresh('card',owner.id,'Trash item'),trash:Date.now()})
  const before=await module.db.entries.toArray()
  module.mount(owner.id);const cards=()=>[...document.querySelectorAll('article[data-card-id]')]
  await until(()=>cards().length===24,'first page 24 items');await until(()=>cards()[0].querySelector('.term-extra-details .rich')?.textContent.includes('Definition:'),'rich detail');assert.equal(cards()[0].querySelectorAll('.term-extra-details .term-study-group').length,3,cards()[0].querySelector('.term-extra-details')?.innerHTML);assert.ok(cards()[0].querySelector('.term-extra-details .term-study-group strong').textContent==='Definition:')
  await click('Next results page');await until(()=>cards().length===11,'second page 11 items')
  const search=await collectionSearchDOM(document,'Search terms',until);setValue(search,'Only needle');await until(()=>cards().length===1&&cards()[0].textContent.includes('Only needle'),'active filter one result')
  const mode=document.querySelector('[role=switch][aria-label="Flashcard mode"]');mode.click();await until(()=>cards()[0]?.classList.contains('term-flash'),'flash mode')
  await click('Tap here to flip Only needle தமிழ்');await until(()=>cards()[0]?.classList.contains('term-flipped'),'answer displayed')
  await click('Export');await until(()=>document.querySelector('dialog[open]')?.textContent.toLowerCase().includes('every saved item'),'full file export action')
  const menu=document.querySelector('dialog[open]');assert.deepEqual([...menu.querySelectorAll('select[aria-label="Export format"] option')].map(x=>x.value),['pdf','png','html']);assert.ok(button('Save export',menu));assert.equal(button('Print',menu),null)
  // Actual shared immutable snapshot API rather than viewport, DOM card IDs,
  // a mocked traversal, or constructing rows from the current search result.
  const snap=await module.snapshotCollectionExportRows(owner.id),saved=Array.isArray(snap)?snap:snap.rows
  assert.equal(saved.length,35);assert.ok(saved.every(r=>r.parentId===owner.id&&!r.trash))
  const output=await Promise.all(saved.map(r=>module.buildTermExportRow(r,{signal:new AbortController().signal})))
  assert.equal(output.length,35);for(const row of output){const original=rows.find(r=>r.id===row.id);assert.ok(original);assert.equal(row.title,original.name);assert.equal(row.group,'Export Terms');assert.equal(row.termCategory,true);assert.equal(row.fields.some(f=>['Text','Date'].includes(f.label)),false);assert.equal(row.fields.find(f=>f.label==='Meaning').value,original.answer);assert.equal(row.fields.find(f=>f.label==='Memory Trick').value,original.trick);assert.equal(row.richHtml,original.html)}
  const prepared=await module.prepareCollectionExport(owner.id,{buildRow:module.buildTermExportRow})
  assert.equal(prepared.rows,35);assert.equal(prepared.article.querySelectorAll('.collection-export-row').length,35)
  assert.equal(prepared.article.querySelectorAll('.collection-export-group,.collection-export-heading,.meta').length,0);assert.equal(prepared.article.querySelectorAll('.term-export-card').length,35);assert.doesNotMatch(prepared.article.textContent,/Date:|Text:|saved entries|Full file/)
  for(const r of rows){const block=[...prepared.article.querySelectorAll('.collection-export-row')].find(el=>el.querySelector('h3')?.textContent===r.name);assert.ok(block);assert.ok(block.textContent.includes(r.answer));assert.ok(block.textContent.includes(r.trick));assert.ok(block.querySelector('strong'));assert.ok(block.textContent.includes('Antonyms, Examples'));assert.equal(block.querySelectorAll('.term-export-extra-block').length,3);assert.ok(block.textContent.includes('Free form content'))}
  assert.deepEqual(await module.db.entries.toArray(),before)
  assert.equal(cards().length,1);assert.ok(cards()[0].classList.contains('term-flipped'))
 })
}finally{
 module?.db.close();dom.window.close();await rm(bundleDir,{recursive:true,force:true})
 const failed=results.filter(x=>x.status==='FAIL').length
 console.log(JSON.stringify({environment:'Actual React UI + jsdom/fake-indexeddb; synthetic origin and files only',results,passed:results.length-failed,failed},null,2))
 if(failed)process.exitCode=1
 // Application export uses 30s Blob cleanup; synthetic process can end now.
 process.exit(failed?1:0)
}
