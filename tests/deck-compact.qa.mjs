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
async function closeActive(){const a=await until(active,'active window');const close=[...a.querySelectorAll('button[aria-label="Close window"]')].find(x=>width<=650?x.classList.contains('phone'):!x.classList.contains('phone'));close.click();await until(()=>!a.isConnected,'window closed')}
async function backupPanel(){await click('Create or manage desktop');await menu('Backup & Restore');await until(dialog,'backup panel')}
try{
 console.log('Bundling actual React application and store')
 await build({stdin:{contents:"import './src/main';export * from './src/store';export * from './src/drafts';",resolveDir:checkout,loader:'tsx',sourcefile:'qa-app-entry.tsx'},platform:'node',format:'esm',bundle:true,outfile:target,jsx:'automatic',logLevel:'error'})
 module=await import(pathToFileURL(target).href)
 let folder,note,deck,card
 await test('Empty desktop has create action and no dock',async()=>{
  await until(()=>button('Create or manage desktop'),'desktop ready')
  assert.equal(document.querySelector('#dock'),null)
  assert.equal(module.items.size,0)
 })
 await test('Actual menu, modal, folder creation and desktop double-click open',async()=>{
  await create('Folder','QA Folder',true)
  const tile=await until(()=>button('QA Folder — Folder'),'folder tile')
  folder=[...module.items.values()].find(x=>x.name==='QA Folder')
  assert.equal(folder.parentId,'')
  tile.dispatchEvent(new MouseEvent('dblclick',{bubbles:true,cancelable:true,detail:2}))
  await until(()=>active()?.getAttribute('aria-label')==='QA Folder','folder window')
  assert.ok(document.querySelector('#dock'))
 })
 await test('Create note within folder and actual editor autosaves Tamil rich content',async()=>{
  await create('Note','QA Note')
  note=await until(()=>[...module.items.values()].find(x=>x.name==='QA Note'),'note entry')
  assert.equal(note.parentId,folder.id)
  const ed=await until(editor,'rich editor')
  ed.commands.setContent('<p>தமிழ் QA note</p><p><strong>bold</strong></p>',{emitUpdate:true})
  await until(()=>module.get(note.id).html?.includes('தமிழ் QA note'),'autosave')
  assert.match((await module.db.entries.get(note.id)).html,/<strong>bold<\/strong>/)
  await closeActive()
  assert.equal(active().getAttribute('aria-label'),'QA Folder')
 })
 await test('Create deck/card through UI and persist title, answer and rich Extra',async()=>{
  await create('Flashcard File','QA Deck')
  deck=await until(()=>[...module.items.values()].find(x=>x.name==='QA Deck'),'deck entry')
  assert.equal(deck.parentId,folder.id)
  await click('Add flashcard',await until(active,'deck window'))
  card=await until(()=>[...module.items.values()].find(x=>x.parentId===deck.id&&x.type==='card'),'card draft')
  const title=await until(()=>active()?.querySelector('input[aria-label="Card title"]'),'card title')
  setValue(title,'QA Question')
  const fields=active().querySelectorAll('textarea')
  assert.equal(fields.length,2)
  setValue(fields[0],'QA Answer');setValue(fields[1],'QA Trick')
  const ed=await until(editor,'card rich editor');ed.commands.setContent('<p>Extra தமிழ்</p>',{emitUpdate:true})
  await until(()=>{const c=module.get(card.id);return c.name==='QA Question'&&c.answer==='QA Answer'&&c.trick==='QA Trick'&&c.html?.includes('Extra தமிழ்')},'card autosave')
  await closeActive()
  assert.equal((await module.db.entries.get(card.id)).name,'QA Question')
 })
 await test('Flashcard study question untouched by body click, explicit flip reveals answer',async()=>{
  const dw=await until(()=>active()?.getAttribute('aria-label')==='QA Deck'&&active(),'deck window')
  const tab=await until(()=>[...dw.querySelectorAll('[role=tab]')].find(x=>x.textContent==='Flashcards'),'study tab');tab.click()
  const face=await until(()=>dw.querySelector('.deck-face'),'study face')
  assert.match(face.textContent,/QA Question/);assert.doesNotMatch(face.textContent,/QA Answer/)
  face.querySelector('h2').click();await sleep(30)
  assert.doesNotMatch(face.textContent,/QA Answer/)
  const flip=button('Tap here to flip',dw);flip.focus();await click('Tap here to flip',dw);
  assert.equal(document.activeElement,flip);assert.equal(flip.getAttribute('aria-pressed'),'true');
  assert.equal(face.querySelector('.deck-paper').dataset.side,'answer');assert.ok(face.querySelector('.deck-paper').classList.contains('deck-paper-turn'))
  assert.match(face.textContent,/QA Answer/);assert.match(face.textContent,/QA Trick/);assert.match(face.textContent,/Extra தமிழ்/)
  await click('Flip to question',dw);assert.equal(face.querySelector('.deck-paper').dataset.side,'question');assert.doesNotMatch(face.textContent,/QA Answer/)
  const panel=dw.querySelector('.deck-review');panel.focus();
  panel.dispatchEvent(new KeyboardEvent('keydown',{key:' ',bubbles:true,cancelable:true}));await sleep(60);
  assert.equal(face.querySelector('.deck-paper').dataset.side,'answer');
  panel.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));await sleep(60);
  assert.equal(face.querySelector('.deck-paper').dataset.side,'question');
  const rev=[...dw.querySelectorAll('[role=tab]')].find(x=>x.textContent==='Revision');rev.click();await sleep(70);
  await click('Tap here to flip',dw);await click('Mark Remembered',dw);
  await until(()=>module.progress.get(card.id)?.level==='Remembered','review saved');
  const normal=[...dw.querySelectorAll('[role=tab]')].find(x=>x.textContent==='Cards');normal.click();await sleep(50);
  await click('More actions for QA Question',dw);await click('Duplicate card',dialog());await until(()=>module.kids(deck.id).length===2,'card duplicated');

  await closeActive();await closeActive()
  assert.equal(document.querySelector('#dock'),null)
 })
}finally{
 module?.db.close();dom.window.close();await rm(bundleDir,{recursive:true,force:true})
 const failed=results.filter(x=>x.status==='FAIL').length
 console.log(JSON.stringify({environment:'Actual React UI + jsdom/fake-indexeddb; synthetic origin and files only',results,passed:results.length-failed,failed},null,2))
 if(failed)process.exitCode=1
 // Application export uses 30s Blob cleanup; synthetic process can end now.
 process.exit(failed?1:0)
}
