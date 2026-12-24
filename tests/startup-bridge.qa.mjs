import {openNewFilesDOM,openDesktopActionsDOM,openDesktopSpotlightDOM,openSettingsTileDOM} from './desktop-actions-helper.mjs'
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
 await build({stdin:{contents:"export * from './src/storage/store';export * from './src/shared/editor/drafts';export const startApp=()=>import('./src/app/main');",resolveDir:checkout,loader:'tsx',sourcefile:'qa-app-entry.tsx'},platform:'node',format:'esm',bundle:true,outfile:target,jsx:'automatic',logLevel:'error'})
 module=await import(pathToFileURL(target).href)

 const root={id:'index-root',parentId:'',name:'Index Root',type:'folder',order:0,updated:0}
 const hidden={id:'trash-root',parentId:'',name:'Hidden Parent',type:'folder',order:1,updated:1,trash:5}
 const rows=Array.from({length:225},(_,i)=>({id:'n-'+String(i).padStart(3,'0'),parentId:root.id,type:'note',name:'Fixture '+i,html:i>100?'<p>Many results</p>':'<p>Ordinary content</p>',order:i,updated:i}))
 rows[211]={...rows[211],html:'<p>தமிழ் கெ Café</p>'}
 const invisible={id:'hidden-note',parentId:hidden.id,type:'note',name:'Hidden search',html:'<p>தமிழ் கெ Café</p>',order:0,updated:0}
 await module.db.open();await module.db.entries.bulkPut([root,hidden,invisible,...rows]);await module.db.preferences.put({...module.prefs});module.db.close()
 // Observe one hidden-in-folder ordinary title during actual init. For this
 // noncollection row, exact and token indexing should share its normalized
 // title; duplicate normalizations are needless work for every hydrated row.
 const originalNormalize=String.prototype.normalize;let titleNormalizations=0
 String.prototype.normalize=function(...args){if(String(this)===rows[211].name)titleNormalizations++;return originalNormalize.apply(this,args)}
 try{await module.startApp();await until(()=>document.querySelector('#desktop .finder-desktop[role="region"]'),'actual cold startup ready')}
 finally{String.prototype.normalize=originalNormalize}
 await test('Actual cold startup preserves all 228 records across 128-row batches',async()=>{
  assert.equal(titleNormalizations,1,'exact and token title indexes normalize the same noncollection title once')
  assert.equal(module.items.size,228);assert.equal(module.kids(root.id).length,225);assert.equal(module.kids(hidden.id).length,0)
  assert.deepEqual(module.get('n-211'),rows[211])
  assert.equal(document.querySelector('.desktop-actions').childElementCount,0)
  assert.equal(document.querySelector('button[aria-label="Spotlight search"]'),null)
  assert.match(document.querySelector('#desktop-creation-help').textContent,/Ctrl or Command\+K/)

 })
 await test('Actual bounded global Spotlight hides descendants of trash and resolves latest Unicode query',async()=>{
  await until(()=>document.querySelector('#desktop .finder-desktop[role="region"]'),'Desktop region');openDesktopSpotlightDOM()
  const input=await until(()=>dialog()?.querySelector('input[aria-label="Search Study Desktop"]'),'Spotlight query')
  const existingDialog=dialog();input.dispatchEvent(new KeyboardEvent('keydown',{key:'k',ctrlKey:true,bubbles:true,cancelable:true}));assert.equal(dialog(),existingDialog);assert.equal(document.querySelectorAll('dialog[open]').length,1)

  setValue(input,'Many results');await sleep(25);setValue(input,'CAFÉ'.normalize('NFD'))
  await until(()=>button('Open Fixture 211',dialog()),'latest query matching full content')
  assert.equal(dialog().querySelectorAll('#results button.match').length,1);assert.equal(button('Open Hidden search',dialog()),null)
  setValue(input,'கெ'.normalize('NFD'));await until(()=>button('Open Fixture 211',dialog())&&dialog().querySelector('#results')?.getAttribute('data-search-complete')==='true','Tamil result')
  await click('Open Fixture 211',dialog());await until(()=>active()?.getAttribute('aria-label')==='Fixture 211','open correct source file')
 })
 await test('Search query budget and continuation, cancel and stale results checked through store API',async()=>{
  let after=null,scanned=0,results=[]
  do{const page=await module.searchCommittedPage('Many results',after,17,23);assert.ok(page.scanned<=23);assert.ok(page.rows.length<=17);assert.ok(page.rows.every(x=>!('html' in x)));scanned+=page.scanned;results.push(...page.rows);after=page.next}while(after)
  assert.equal(results.length,123);assert.equal(new Set(results.map(x=>x.id)).size,123);assert.equal(scanned,228)
  const controller=new AbortController();const job=module.searchCommittedPage('none',null,100,128,controller.signal);controller.abort();await assert.rejects(job,{name:'AbortError'})
  const exact=await module.searchCommittedPage('Café',null,100,256);assert.deepEqual(exact.rows.map(x=>x.id),['n-211'])
  const stale=await module.searchCommittedPage('Many results',null,1,128);assert.ok(stale.next);await module.patch('n-000',{name:'Fixture changed'});await assert.rejects(module.searchCommittedPage('Many results',stale.next),/continuation changed/)
 })
 await test('Exact title preview verifies durable names, Unicode, ancestor Trash, rename and cancellation',async()=>{
  const hit=await module.searchTitlePreview('Fixture 211');assert.deepEqual(hit.map(x=>x.id),['n-211']);assert.ok(hit.every(x=>!('html' in x)))
  assert.deepEqual(await module.searchTitlePreview('Hidden search'),[])
  assert.deepEqual(await module.searchTitlePreview('Fixture 0'),[])
  assert.deepEqual((await module.searchTitlePreview('Fixture changed')).map(x=>x.id),['n-000'])
  const ctrl=new AbortController();ctrl.abort();await assert.rejects(module.searchTitlePreview('Fixture 211',ctrl.signal),{name:'AbortError'})
  await module.patch('n-000',{name:'Café title'});assert.deepEqual(await module.searchTitlePreview('Fixture changed'),[])
  assert.deepEqual((await module.searchTitlePreview('CAFÉ TITLE')).map(x=>x.id),['n-000'])
  const old=await module.db.entries.get('n-000');await module.db.entries.put({...old,name:'direct stale fixture'});assert.deepEqual(await module.searchTitlePreview('CAFÉ TITLE'),[]);await module.db.entries.put(old)
 })
 await test('Spotlight can page beyond first 100 matches without mounting unlimited rows',async()=>{
  const activeInput=await until(()=>active()?.querySelector('input:not([type=hidden])'),'note input');activeInput.focus()
  const key=new KeyboardEvent('keydown',{key:'k',ctrlKey:true,bubbles:true,cancelable:true});activeInput.dispatchEvent(key);assert.equal(key.defaultPrevented,false);assert.equal(dialog(),null)
  await closeActive();openDesktopActionsDOM();await menu('Search all');const input=await until(()=>dialog()?.querySelector('input[aria-label="Search Study Desktop"]'),'Spotlight reopened')
  setValue(input,'Many results');await until(()=>button('More search results',dialog()),'first 100 ready')
  assert.equal(dialog().querySelectorAll('#results button.match').length,100)
  await click('More search results',dialog());await until(()=>button('First search results',dialog()),'second page ready')
  assert.equal(dialog().querySelectorAll('#results button.match').length,23)
  await click('First search results',dialog());await until(()=>button('More search results',dialog()),'first page restored')
  assert.equal(dialog().querySelectorAll('#results button.match').length,100)
 })
 await test('Exact title pinned first, all deep results retained and never repeated across actual UI pages',async()=>{
  await click('Close dialog',dialog());await until(()=>!dialog(),'prior Spotlight dialog closed')
  await module.patch('n-001',{name:'Many results'})
  openDesktopSpotlightDOM();const input=await until(()=>dialog()?.querySelector('input[aria-label="Search Study Desktop"]'),'Spotlight reopened')
  setValue(input,'Many results');await until(()=>button('Open Many results',dialog()),'exact title visible')
  await until(()=>button('More search results',dialog()),'first pinned+deep page ready')
  const first=Array.from(dialog().querySelectorAll('#results button.match'),e=>e.getAttribute('aria-label'))
  assert.equal(first.length,100);assert.equal(first[0],'Open Many results')
  await click('More search results',dialog());await until(()=>button('First search results',dialog()),'second pinned+deep page ready')
  const second=Array.from(dialog().querySelectorAll('#results button.match'),e=>e.getAttribute('aria-label'))
  assert.equal(first.length+second.length,124);assert.equal(new Set([...first,...second]).size,124);assert.ok(!second.includes('Open Many results'))
 })
 await test('Independent bounded title tokens preserve Unicode, duplicate hits, hidden ancestors and rename',async()=>{
  await module.patch('n-002',{name:'Study Café meta தமிழ்-123456'});await module.patch('n-003',{name:'CAFÉ second'})
  assert.deepEqual((await module.searchTitlePreview('CAFÉ')).map(x=>x.id).sort(),['n-000','n-002','n-003'])
  assert.deepEqual((await module.searchTitlePreview('தமிழ்-123456')).map(x=>x.id),['n-002'])
  assert.deepEqual(await module.searchTitlePreview('search'),[])
  await module.patch('n-002',{name:'Changed title'});assert.deepEqual((await module.searchTitlePreview('தமிழ்-123456')),[])
  const current=await module.db.entries.get('n-003');await module.db.entries.put({...current,name:'changed directly'});assert.deepEqual((await module.searchTitlePreview('CAFÉ')).map(x=>x.id).sort(),['n-000']);await module.db.entries.put(current)
 })
 await test('Native getAll batch bounds, oversized singleton, continuation and cursor compatibility',async()=>{
  await module.patch('n-010',{html:'<p>oversized needle '+('x'.repeat(200000))+'</p>'})
  const original=IDBObjectStore.prototype.getAll,keyOriginal=IDBObjectStore.prototype.getAllKeys,counts=[]
  IDBObjectStore.prototype.getAll=function(q,n){if(this.name==='entries')counts.push(n);return original.call(this,q,n)}
  try{let next=null,rows=[],scanned=0
   do{const r=await module.searchCommittedPage('oversized needle',next,1,23);assert.ok(r.scanned<=23);rows.push(...r.rows);scanned+=r.scanned;next=r.next}while(next)
   assert.equal(scanned,228);assert.deepEqual(rows.map(x=>x.id),['n-010']);assert.ok(counts.length>0&&counts.every(n=>n>=1&&n<=32));assert.ok(counts.includes(1))
  }finally{IDBObjectStore.prototype.getAll=original}
  try{IDBObjectStore.prototype.getAllKeys=undefined;const exact=await module.searchCommittedPage('oversized needle',null,1,256);assert.deepEqual(exact.rows.map(x=>x.id),['n-010'])}finally{IDBObjectStore.prototype.getAllKeys=keyOriginal}
 })
}finally{
 console.log(JSON.stringify({results,passed:results.filter(r=>r.status==='PASS').length,failed:results.filter(r=>r.status==='FAIL').length},null,2))
 dom.window.close();await rm(bundleDir,{recursive:true,force:true});process.exitCode=results.some(r=>r.status==='FAIL')?1:0
}
