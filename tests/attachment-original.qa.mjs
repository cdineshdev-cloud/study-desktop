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
const observers=[]
class MockIntersectionObserver{
 constructor(callback){this.callback=callback;this.targets=new Set();observers.push(this)}
 observe(target){this.targets.add(target)}
 unobserve(target){this.targets.delete(target)}
 disconnect(){this.targets.clear()}
 fire(target,isIntersecting){if(this.targets.has(target))this.callback([{target,isIntersecting}])}
}
set('IntersectionObserver',MockIntersectionObserver);dom.window.IntersectionObserver=MockIntersectionObserver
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

const manualControl=(label,scope=active())=>[...(scope?.querySelectorAll('.legacy-manual-actions button')||[])].find(b=>b.textContent===label)
const manualStatus=(scope=active())=>scope?.querySelector('.legacy-manual-actions [role=status]')?.textContent||''
async function legacyReady(scope){await until(()=>{const f=(scope??active())?.querySelector('.document-title,.study-file-fields input');return f&&!f.disabled},'legacy recovery inspected')}
async function manualClick(label,scope=active()){const b=await until(()=>{const x=manualControl(label,scope);return x&&!x.disabled&&x},'manual '+label);b.click();await sleep(45)}
async function saveLegacy(scope=active()){await manualClick('Save',scope);await until(()=>manualStatus(scope).includes('Saved ·'),'explicit legacy save and recovery cleanup')}
async function click(label,scope=document){if(label==='Desktop actions'){openDesktopActionsDOM();await new Promise(r=>setTimeout(r,50));return}const b=await until(()=>{const x=button(label,scope);return x&&!x.disabled&&x},label);b.click();await sleep(45)}
async function menu(label){label=await openNewFilesDOM(label,until);const item=await until(()=>[...document.querySelectorAll('[role=menuitem]')].find(el=>el.textContent===label),label);item.click();await sleep(45)}
const dialog=()=>document.querySelector('dialog[open]')
function setValue(input,value){const proto=input.tagName==='TEXTAREA'?dom.window.HTMLTextAreaElement.prototype:dom.window.HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(proto,'value').set.call(input,value);input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}))}
async function submit(text){const d=await until(dialog,'dialog');const b=await until(()=>[...d.querySelectorAll('button')].find(x=>x.textContent===text&&!x.disabled),text);b.click();await sleep(60)}
async function create(kind,name,root=false){
 await sleep(250)
 const parent=root?document:await until(active,'active folder')
 await click(root?'Desktop actions':'Create item',parent)
 await menu(kind==='Flashcard File'?'New Terms File (.terms)':'New '+kind)
 const input=await until(()=>dialog()?.querySelector('input[name=name]'),'name input')
 setValue(input,name);await submit('Create');await until(()=>!dialog(),'dialog saved')
}
async function saveImageChoice(){const b=await until(()=>[...document.querySelectorAll('dialog.image-choice-dialog button')].find(b=>b.textContent==='Save'&&!b.disabled),'image choice Save');b.click();await until(()=>!document.querySelector('dialog.image-choice-dialog'),'image choice closed')}
async function selectFile(file){
 const pick=await until(()=>document.querySelector('input[type=file]'),'file picker')
 Object.defineProperty(pick,'files',{value:[file],configurable:true})
 pick.dispatchEvent(new Event('change',{bubbles:true}));await sleep(60)
}
async function closeActive(){const a=await until(active,'active window');await click('Close window',a);await until(()=>!a.isConnected,'window closed')}
async function backupPanel(){await click('Desktop actions');await openSettingsTileDOM('Backup & Restore',until);await until(dialog,'backup panel')}
try{
 console.log('Bundling actual React application and store')
 const exact=await installWebpFixture(checkout)
 await build({stdin:{contents:"import './src/app/main';export * from './src/storage/store';export * from './src/shared/editor/drafts';export {wallpaper,mountMedia} from './src/shared/common';",resolveDir:checkout,loader:'tsx',sourcefile:'qa-app-entry.tsx'},platform:'node',format:'esm',bundle:true,outfile:target,jsx:'automatic',logLevel:'error'})
 module=await import(pathToFileURL(target).href)
 let folder,note,deck,card
 await test('Empty desktop has create action and no dock',async()=>{
  await until(()=>document.querySelector('#desktop .finder-desktop[role="region"]'),'desktop ready')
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
 await test('Open legacy note within folder and explicit Save persists Tamil rich content',async()=>{
  // Legacy standalone note fixture: menu now creates collection files only.
  await module.put(module.fresh('note',folder.id,'QA Note'))
  const noteTile=await until(()=>button('QA Note — Note',active()),'legacy note tile')
  noteTile.dispatchEvent(new MouseEvent('dblclick',{bubbles:true,cancelable:true,detail:2}))
  note=await until(()=>[...module.items.values()].find(x=>x.name==='QA Note'),'note entry')
  assert.equal(note.parentId,folder.id)
  await legacyReady();const ed=await until(editor,'rich editor')
  ed.commands.setContent('<p>தமிழ் QA note</p><p><strong>bold</strong></p>',{emitUpdate:true})
  await sleep(850);assert.equal((await module.db.entries.get(note.id)).html,note.html,'No implicit legacy commit');await saveLegacy();await until(()=>module.get(note.id).html?.includes('தமிழ் QA note'),'manual Save')
  assert.match((await module.db.entries.get(note.id)).html,/<strong>bold<\/strong>/)
  await closeActive()
  assert.equal(active().getAttribute('aria-label'),'QA Folder')
 })
 await test('Single image picker: cancel picker, default local compressed choice, cloud unavailable online/offline and cancel choice do not write',async()=>{
  const tile=await until(()=>button('QA Note — Note',active()),'saved note tile');tile.dispatchEvent(new MouseEvent('dblclick',{bubbles:true,cancelable:true,detail:2}));await legacyReady();await until(editor,'image toolbar editor')
  const win=active(),before=await module.db.assets.count(),html=editor().getHTML()
  assert.ok(button('Insert image',win));assert.equal(button('Insert HD image',win),null)
  await click('Insert image',win);const picker=await until(()=>document.querySelector('input[type=file]'),'normal image file picker');assert.equal(picker.accept,'image/*');picker.dispatchEvent(new Event('cancel'));await until(()=>!picker.isConnected,'cancel picker')
  for(const online of [false,true]){
   Object.defineProperty(navigator,'onLine',{value:online,configurable:true});window.dispatchEvent(new Event(online?'online':'offline'))
   await click('Insert image',win);await selectFile(new File([pngFixture()],'cancelled.png',{type:'image/png'}))
   const choice=await until(()=>document.querySelector('dialog.image-choice-dialog [role=switch]')?.closest('dialog'),'one image choice')
   const hd=choice.querySelector('[role=switch]');assert.ok(hd);assert.equal(hd.checked,false);assert.equal(hd.disabled,false)
   assert.match(choice.textContent,/Compressed WebP · maximum 300 KB\./);assert.doesNotMatch(choice.textContent,/HD images may increase your backup file size\./)
   hd.click();assert.equal(hd.checked,true);assert.match(choice.textContent,/Full-resolution lossless WebP\. HD images may increase your backup file size\./)
   hd.click();assert.equal(hd.checked,false);assert.match(choice.textContent,/Compressed WebP · maximum 300 KB\./);assert.doesNotMatch(choice.textContent,/HD images may increase your backup file size\./)
   assert.equal(choice.querySelector('input[name=image-destination]:checked').parentElement.textContent.startsWith('Save in File'),true)
   assert.equal(choice.querySelector('input[name=image-destination]:disabled').parentElement.textContent.startsWith('Save to Cloud'),true)
   const cancel=[...choice.querySelectorAll('button')].find(b=>b.textContent==='Cancel');cancel.click();await until(()=>!choice.isConnected,'choice canceled')
   assert.equal(await module.db.assets.count(),before);assert.equal(editor().getHTML(),html)
  }
  await closeActive()
 })
 await test('New images store pixel-exact capped WebP; spoof upload rejected; historical opaque files safe',async()=>{
  const tile=await until(()=>button('QA Note — Note',active()),'saved note tile')
  tile.dispatchEvent(new MouseEvent('dblclick',{bubbles:true,cancelable:true,detail:2}))
  await legacyReady();await until(editor,'attachment editor')
  const png=pngFixture()
  const generic=Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"></svg>','utf8')
  // A deliberate text selection is preserved, too; uploading must not delete text.
  const initialEditor=editor();let tamilRange
  initialEditor.state.doc.descendants((n,p)=>{if(n.isText&&n.text.includes('தமிழ் QA note'))tamilRange={from:p,to:p+n.nodeSize}})
  assert.ok(tamilRange);initialEditor.commands.setTextSelection(tamilRange)
  await click('Insert image',active());await selectFile(new File([png],'original.png',{type:'image/png'}));await saveImageChoice()
  await until(()=>active()?.querySelector('img[alt="original.png"]'),'original image preview')
  assert.equal(await module.db.assets.filter(a=>a.name==='original.png').count(),0,'No durable asset before Save');await assert.rejects(module.makeBackup(),/Save or cancel|unsaved/i);await saveLegacy();const first=await module.db.assets.filter(a=>a.name==='original.png').first()
  assert.ok(first);await exact(png,first.blob)
  assert.match(editor().getHTML(),/தமிழ் QA note/,'Uploading over text selection removed original text')
  assert.ok([...active().querySelectorAll('a')].some(a=>a.download==='original.webp'))
  // Exercise two real mountMedia previews backed by the saved asset. The
  // synthetic observer lets us prove the visibility policy without a browser
  // layout engine: offscreen remains lazy; only intersecting image promotes.
  const fa=document.createElement('figure'),fb=document.createElement('figure');document.body.append(fa,fb)
  const disposeA=module.mountMedia(fa,{asset:first.id,media:'image',caption:'Visible original'},()=>{})
  const disposeB=module.mountMedia(fb,{asset:first.id,media:'image',caption:'Offscreen original'},()=>{})
  try{
   const ia=await until(()=>fa.querySelector('img'),'visible fixture preview'),ib=await until(()=>fb.querySelector('img'),'offscreen fixture preview')
   const shared=observers.find(o=>o.targets.has(ia)&&o.targets.has(ib))
   assert.ok(shared,'preview images must share a single intersection observer')
   assert.equal(ia.loading,'lazy');assert.equal(ib.loading,'lazy')
   assert.equal(ia.style.minHeight,'24px');assert.equal(ib.style.minHeight,'24px')
   shared.fire(ia,false);assert.equal(ia.loading,'lazy')
   shared.fire(ia,true);assert.equal(ia.loading,'eager');assert.equal(ib.loading,'lazy')
   assert.equal(shared.targets.has(ia),false)
   ia.dispatchEvent(new Event('load'));assert.equal(ia.style.minHeight,'')
   disposeB();assert.equal(shared.targets.has(ib),false,'unmount must unregister offscreen preview')
  }finally{disposeA();disposeB();fa.remove();fb.remove()}
  // Real browser can retain NodeSelection after a block media insert or Options.
  const edit=editor();let firstPos
  edit.state.doc.descendants((n,p)=>{if(n.type.name==='media'&&n.attrs.asset===first.id)firstPos=p})
  assert.ok(Number.isInteger(firstPos));edit.commands.setNodeSelection(firstPos)
  assert.equal(edit.state.selection.node?.attrs.asset,first.id)
  const beforeReject=await module.db.assets.count(),beforeHtml=edit.getHTML()
  await click('Insert image',active());await selectFile(new File([generic],'spoof.png',{type:'image/png'}));assert.equal(document.querySelector('dialog[aria-label="Insert image"][open]'),null)
  await until(()=>document.getElementById('toast').textContent.includes('supported raster'),'spoof upload rejected')
  assert.equal(await module.db.assets.count(),beforeReject);assert.equal(edit.getHTML(),beforeHtml)
  // Simulate a saved historical opaque attachment: retain old download/backup byte assertions.
  await module.saveAsset({id:'qa-historical-opaque',name:'spoof.png',blob:new Blob([generic],{type:'application/octet-stream'})})
  edit.commands.insertContentAt(edit.state.selection.to,{type:'media',attrs:{asset:'qa-historical-opaque',media:'file',caption:'spoof.png',width:'90',align:'center'}})
  await until(()=>[...active().querySelectorAll('a')].find(a=>a.download==='spoof.png'),'historical opaque attachment download')
  const second=await module.db.assets.filter(a=>a.name==='spoof.png').first()
  assert.ok(second);assert.equal(second.blob.type,'application/octet-stream');assert.deepEqual(Buffer.from(await second.blob.arrayBuffer()),generic)
  assert.equal(active().querySelector('img[alt="spoof.png"]'),null);assert.equal(active().querySelector('svg[onload]'),null);assert.ok(editor().getHTML().includes(first.id),'Selected original attachment was silently replaced by second upload')
  // Model a legacy import: preserve the supplied MIME and exact original bytes,
  // but the real editor must refuse inline rendering for either mismatch.
  for(const legacy of [{id:'qa-legacy-spoof',name:'legacy-spoof.png',blob:new Blob([generic],{type:'image/png'}),expected:generic},{id:'qa-legacy-wrong-raster',name:'legacy-wrong.jpg',blob:new Blob([png],{type:'image/jpeg'}),expected:png}]){
   await module.saveAsset({id:legacy.id,name:legacy.name,blob:legacy.blob})
   editor().commands.insertContentAt(editor().state.selection.to,{type:'media',attrs:{asset:legacy.id,media:'image',caption:legacy.name,width:'90',align:'center'}})
   const link=await until(()=>[...active().querySelectorAll('a')].find(a=>a.download===legacy.name),'safe legacy download '+legacy.name)
   assert.equal(active().querySelector('img[alt='+JSON.stringify(legacy.name)+']'),null)
   assert.equal(active().querySelector('button[aria-label='+JSON.stringify('Preview '+legacy.name)+']'),null)
   assert.equal(blobs.get(link.href).type,'application/octet-stream')
   assert.deepEqual(Buffer.from(await blobs.get(link.href).arrayBuffer()),legacy.expected)
   const stored=await module.db.assets.get(legacy.id);assert.equal(stored.blob.type,legacy.blob.type);assert.deepEqual(Buffer.from(await stored.blob.arrayBuffer()),legacy.expected)
  }
  await saveLegacy();const saved=(await module.db.entries.get(note.id)).html
  assert.match(saved,new RegExp(first.id));assert.match(saved,new RegExp(second.id));assert.match(saved,/தமிழ் QA note/)
  const backup=await module.makeBackup();assert.equal(backup.assets.find(x=>x.id===first.id).data,Buffer.from(await first.blob.arrayBuffer()).toString('base64'));assert.equal(backup.assets.find(x=>x.id===second.id).data,generic.toString('base64'))
  await closeActive()
 })
 await test('Delayed explicit commit keeps newer editor draft; requires second explicit Save',async()=>{
  const tile=await until(()=>button('QA Note — Note',active()),'saved note tile')
  tile.dispatchEvent(new MouseEvent('dblclick',{bubbles:true,cancelable:true,detail:2}))
  await legacyReady();const ed=await until(editor,'reopened editor')
  assert.match(ed.getHTML(),/original.png/);assert.match(ed.getHTML(),/spoof.png/);assert.match(ed.getHTML(),/தமிழ் QA note/)
  let release;const gate=new Promise(r=>release=r),original=module.db.transaction;let delayed=false
  module.db.transaction=function(...args){if(!delayed){delayed=true;return gate.then(()=>original.apply(this,args))}return original.apply(this,args)}
  try{
   ed.commands.setContent('<p>first delayed draft</p>',{emitUpdate:true})
   await manualClick('Save')
   await until(()=>delayed,'blocked first write')
   assert.match(ed.getHTML(),/first delayed draft/);assert.doesNotMatch((await module.db.entries.get(note.id)).html,/first delayed draft/)
   assert.match(manualStatus(),/Saving/)
   ed.commands.setContent('<p>latest தமிழ் draft</p>',{emitUpdate:true})
   release();await until(()=>active().querySelector('.legacy-manual-actions [role=alert]')?.textContent.includes('Newer changes'),'newer draft retained');assert.match((await module.db.entries.get(note.id)).html,/first delayed draft/);assert.match(ed.getHTML(),/latest தமிழ் draft/);await assert.rejects(module.flushAll(),/unsaved/i);await saveLegacy();assert.match((await module.db.entries.get(note.id)).html,/latest தமிழ் draft/);assert.equal(module.unsaved(),false)
  }finally{release();module.db.transaction=original}
  await closeActive()
 })
 await test('Failed editor commit keeps window and draft, then retry persists the newest content',async()=>{
  const tile=await until(()=>button('QA Note — Note',active()),'saved note tile')
  tile.dispatchEvent(new MouseEvent('dblclick',{bubbles:true,cancelable:true,detail:2}))
  await legacyReady();const ed=await until(editor,'reopened editor')
const win=active(),original=module.db.entries.put
  module.db.entries.put=function(){throw new DOMException('Synthetic quota failure','QuotaExceededError')}
  try{
   ed.commands.setContent('<p>failed draft</p>',{emitUpdate:true})
   const previous=(await module.db.entries.get(note.id)).html;await manualClick('Save',win);await until(()=>win.querySelector('.legacy-manual-actions [role=alert]')?.textContent,'failure status');assert.ok(win.isConnected);assert.match(ed.getHTML(),/failed draft/);assert.equal((await module.db.entries.get(note.id)).html,previous);assert.ok(module.unsaved());const confirm=window.confirm;window.confirm=()=>false;try{await click('Close window',win);await sleep(100);assert.ok(win.isConnected)}finally{window.confirm=confirm}
   ed.commands.setContent('<p>latest recovered draft</p>',{emitUpdate:true})
   assert.match(ed.getHTML(),/latest recovered draft/)
  }finally{module.db.entries.put=original}
  await saveLegacy(win)
  assert.match((await module.db.entries.get(note.id)).html,/latest recovered draft/)
  await closeActive()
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
 await test('Flashcard study question untouched by body click, explicit flip reveals answer',async()=>{
  const dw=await until(()=>active()?.getAttribute('aria-label')==='QA Deck.terms'&&active(),'Terms window')
  dw.querySelector('input[aria-label="Flashcard mode"]').click()
  const face=await until(()=>dw.querySelector('.term-paper'),'study face')
  assert.match(face.textContent,/QA Question/);assert.doesNotMatch(face.textContent,/QA Answer|QA Trick/)
  face.querySelector('h3').click();await sleep(30);assert.doesNotMatch(face.textContent,/QA Answer|QA Trick/)
  await click('Tap here to flip QA Question',dw)
  const back=await until(()=>dw.querySelector('.term-paper[data-side=answer]'),'flipped memory trick')
  assert.match(back.textContent,/QA Trick/);assert.doesNotMatch(back.textContent,/QA Answer|Extra தமிழ்/)
  await click('Show all details for QA Question',dw)
  const detail=await until(()=>document.querySelector('.term-info-dialog[open]'),'full details')
  assert.match(detail.textContent,/QA Answer/);assert.match(detail.textContent,/QA Trick/);assert.match(detail.textContent,/Extra தமிழ்/)
  await click('Close dialog',detail)
  await click('Flip to text for QA Question',dw)
  assert.doesNotMatch(dw.querySelector('.term-paper').textContent,/QA Answer|QA Trick/)
  await closeActive();await closeActive()
  assert.equal(document.querySelector('#dock'),null)
 })
 await test('Custom wallpaper asset and preference included in exact JSON backup receipt',async()=>{
  // Seed a local synthetic wallpaper binary to test record/backup transport, not image compression.
  await module.saveAsset({id:'qa-wallpaper',name:'synthetic.webp',blob:new Blob([new Uint8Array([1,2,3,4])],{type:'image/webp'})})
  Object.assign(module.prefs,{wall:'Custom',custom:'qa-wallpaper',theme:'Retro',size:88})
  await module.setPrefs();await module.flushWrites()
  assert.equal(await module.wallpaper(),'','mismatched saved wallpaper must use safe default')
  assert.equal((await module.db.preferences.get('prefs')).custom,'qa-wallpaper')
  assert.deepEqual(Buffer.from(await (await module.db.assets.get('qa-wallpaper')).blob.arrayBuffer()),Buffer.from([1,2,3,4]))
  await module.saveAsset({id:'qa-historical-valid-png',name:'original-historical.png',blob:new Blob([pngFixture()],{type:'image/png'})})
  const valid=await module.db.assets.get('qa-historical-valid-png')
  assert.ok(valid);module.prefs.custom=valid.id;await module.setPrefs()
  const validUrl=await module.wallpaper();assert.ok(validUrl);assert.equal(blobs.get(validUrl).type,'image/png');URL.revokeObjectURL(validUrl)
  module.prefs.custom='qa-wallpaper';await module.setPrefs()
  await backupPanel()
  assert.equal(button('Verify backup and clear local data',dialog()),null)
  await click('Export JSON backup',dialog())
  await until(()=>button('Verify backup and clear local data',dialog()),'backup receipt')
  const payload=JSON.parse(await downloaded.blob.text())
  assert.equal(payload.prefs.custom,'qa-wallpaper');assert.equal(payload.prefs.theme,'Retro');assert.equal(payload.prefs.size,88)
  assert.equal(payload.assets.find(x=>x.id==='qa-wallpaper').data,'AQIDBA==')
  assert.ok(payload.entries.some(x=>x.id===card.id))
 })
 await test('Backup verification blocks wrong file and wrong typed confirmation; approved clear is local only',async()=>{
  const file=new File([downloaded.blob],downloaded.filename,{type:downloaded.blob.type})
  const oldCount=await module.db.entries.count()
  await click('Verify backup and clear local data',dialog())
  await selectFile(new File(['not a matching backup'],'other.json'))
  await until(()=>document.getElementById('toast').textContent.includes('not the exact backup'),'mismatched file toast')
  assert.equal(await module.db.entries.count(),oldCount)
  await click('Verify backup and clear local data',dialog());await selectFile(file)
  await until(()=>dialog()?.getAttribute('aria-label')==='Clear local Study Desktop data?','clear confirm')
  const input=dialog().querySelector('input[name=confirmation]')
  setValue(input,'clear');await submit('Clear local data')
  await until(()=>dialog()?.textContent.includes('Type CLEAR exactly'),'wrong confirmation error')
  assert.equal(await module.db.entries.count(),oldCount)
  setValue(input,'CLEAR');await submit('Clear local data')
  await until(()=>module.items.size===0,'cleared workspace')
  assert.equal(await module.db.entries.count(),0);assert.equal(await module.db.assets.count(),0);assert.equal(await module.db.progress.count(),0);assert.equal(await module.db.history.count(),0);assert.equal(await module.db.positions.count(),0)
  assert.equal((await module.db.preferences.get('prefs')).migrated,true)
  const payload=JSON.parse(await downloaded.blob.text());assert.ok(payload.entries.length>=oldCount)
 })
}finally{
 module?.db.close();dom.window.close();await rm(bundleDir,{recursive:true,force:true})
 const failed=results.filter(x=>x.status==='FAIL').length
 console.log(JSON.stringify({environment:'Actual React UI + jsdom/fake-indexeddb; synthetic origin and files only',results,passed:results.length-failed,failed},null,2))
 if(failed)process.exitCode=1
 // Application export uses 30s Blob cleanup; synthetic process can end now.
 process.exit(failed?1:0)
}
