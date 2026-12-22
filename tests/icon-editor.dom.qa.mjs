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
const viewport=Number(process.env.QA_WIDTH||1280);set('innerWidth',viewport);set('innerHeight',800);Object.defineProperty(dom.window,'innerWidth',{value:viewport})
const media=query=>({matches:viewport<650&&(/max-width:650px/.test(query)||/pointer:coarse/.test(query)),addEventListener(){},removeEventListener(){},addListener(){},removeListener(){}})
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
const target=process.env.QA_BUNDLE||join(bundleDir,'app.mjs')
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
 await menu(kind==='Flashcard File'?'New Terms File (.terms)':'New '+kind)
 const input=await until(()=>dialog()?.querySelector('input[name=name]'),'name input')
 setValue(input,name);await submit('Create');await until(()=>!dialog(),'dialog saved')
}
async function selectFile(file){
 const pick=await until(()=>document.querySelector('input[type=file]'),'file picker')
 Object.defineProperty(pick,'files',{value:[file],configurable:true})
 pick.dispatchEvent(new Event('change',{bubbles:true}));await sleep(60)
}
async function manual(win,name){const button=await until(()=>[...win.querySelectorAll('.legacy-manual-actions button')].find(x=>x.textContent===name&&!x.disabled),'manual '+name);button.click();await sleep(45)}
async function closeActive(){const a=await until(active,'active window');await click('Close window',a);await until(()=>!a.isConnected,'window closed')}
async function backupPanel(){await click('Create or manage desktop');await menu('Backup & Restore');await until(dialog,'backup panel')}
try{
 console.log('Bundling actual React application and store')
 if(!process.env.QA_BUNDLE)await build({stdin:{contents:"import './src/app/main';export * from './src/storage/store';export * from './src/shared/editor/drafts';export * from './src/desktop/collection-routing';",resolveDir:checkout,loader:'tsx',sourcefile:'qa-app-entry.tsx'},platform:'node',format:'esm',bundle:true,outfile:target,jsx:'automatic',logLevel:'error'})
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
  assert.equal(tile.querySelector('.fileicon').getAttribute('aria-hidden'),'true')
  assert.equal(tile.querySelector('.fileicon-art').getAttribute('viewBox'),'0 0 96 82')
  assert.ok(tile.querySelectorAll('.fileicon-art path').length>=3)
  if(viewport<650)tile.click();else tile.dispatchEvent(new MouseEvent('dblclick',{bubbles:true,cancelable:true,detail:2}))
  await until(()=>active()?.getAttribute('aria-label')==='QA Folder','folder window')
  assert.ok(document.querySelector('#dock'))
 })
 await test('Open legacy note, explicitly Save Tamil rich text and title, Cancel preserves exact committed content',async()=>{
  // Legacy standalone note fixture: menu now creates collection files only.
  await module.put(module.fresh('note',folder.id,'QA Note'))
  const noteTile=await until(()=>button('QA Note — Note',active()),'legacy note tile')
  if(viewport<650)noteTile.click();else noteTile.dispatchEvent(new MouseEvent('dblclick',{bubbles:true,cancelable:true,detail:2}))
  note=await until(()=>[...module.items.values()].find(x=>x.name==='QA Note'),'note entry')
  assert.equal(note.parentId,folder.id)
  const ed=await until(editor,'rich editor')
  const noteTitle=active().querySelector('input[aria-label=\"Note title\"]');assert.ok(noteTitle)
  setValue(noteTitle,'QA தமிழ் title')
  ed.commands.setContent('<p>தமிழ் QA note</p><p><strong>bold</strong></p>',{emitUpdate:true})
  const win=active();await until(()=>win.querySelector('.legacy-manual-actions [role=status]')?.textContent.includes('Unsaved changes'),'pending manual draft')
  await sleep(550);assert.equal(module.get(note.id).name,'QA Note');assert.equal((await module.db.entries.get(note.id)).html,note.html);assert.equal(module.draft.has(note.id),false)
  await manual(win,'Save')
  await until(()=>win.querySelector('.legacy-manual-actions [role=status]')?.textContent.includes('Saved · This browser only'),'explicit note commit')
  const committed=await module.db.entries.get(note.id);assert.match(committed.html,/<strong>bold<\/strong>/);assert.match(committed.html,/தமிழ் QA note/);assert.equal(committed.name,'QA தமிழ் title')
  await until(()=>document.querySelector('#dock button[aria-label=\"Show QA தமிழ் title\"] .fileicon-art'),'renamed Dock icon')
  setValue(noteTitle,'Cancel-only title');ed.commands.setContent('<p>Cancel-only HTML</p>',{emitUpdate:true})
  dom.window.confirm=()=>false;await manual(win,'Cancel');assert.equal(noteTitle.value,'Cancel-only title');assert.match(ed.getHTML(),/Cancel-only HTML/)
  dom.window.confirm=()=>true;await manual(win,'Cancel');await until(()=>win.querySelector('input[aria-label="Note title"]')?.value===committed.name&&win.querySelector('.editor.tiptap')?.editor?.getHTML().includes('தமிழ் QA note'),'cancel restores committed editor')
  assert.deepEqual(await module.db.entries.get(note.id),committed)
  assert.ok(document.querySelector('#dock button[aria-label=\"Show QA தமிழ் title\"] .fileicon-art'))
  await closeActive()
  assert.equal(active().getAttribute('aria-label'),'QA Folder')
 })
 await test('Create Terms file and manually save Text, Meaning, Memory Trick and rich Extra',async()=>{
  await create('Flashcard File','QA Deck')
  deck=await until(()=>[...module.items.values()].find(x=>x.name==='QA Deck'),'deck entry')
  assert.equal(deck.parentId,folder.id)
  await click('Add term',await until(()=>active()?.getAttribute('aria-label')==='QA Deck.terms'&&active(),'Terms window'))
  const form=await until(()=>document.querySelector('.term-editor-dialog[open]'),'term editor')
  const termTitle=await until(()=>form.querySelector('input[aria-label="Text"]'),'term text')
  setValue(termTitle,'QA Question')
  setValue(form.querySelector('textarea[aria-label="Meaning"]'),'QA Answer');setValue(form.querySelector('textarea[aria-label="Memory Trick"]'),'QA Trick')
  const ed=await until(()=>form.querySelector('.editor.tiptap')?.editor,'term rich editor');ed.commands.setContent('<p>Extra தமிழ்</p>',{emitUpdate:true})
  assert.equal(module.kids(deck.id).length,0,'unsaved term must not be persisted')
  const save=await until(()=>{const b=form.querySelector('button[type=submit]');return b&&!b.disabled&&b},'manual save');save.click()
  card=await until(()=>module.kids(deck.id).find(c=>c.name==='QA Question'&&c.answer==='QA Answer'&&c.trick==='QA Trick'&&c.html?.includes('Extra தமிழ்')),'explicit term save')
  await until(()=>!document.querySelector('.term-editor-dialog[open]'),'saved editor closed')
  assert.equal((await module.db.entries.get(card.id)).name,'QA Question')
 })
}finally{
 module?.db.close();dom.window.close();await rm(bundleDir,{recursive:true,force:true})
 const failed=results.filter(x=>x.status==='FAIL').length
 console.log(JSON.stringify({environment:'Actual React UI + jsdom/fake-indexeddb; synthetic origin and files only',results,passed:results.length-failed,failed},null,2))
 if(failed)process.exitCode=1
 // Application export uses 30s Blob cleanup; synthetic process can end now.
 process.exit(failed?1:0)
}
