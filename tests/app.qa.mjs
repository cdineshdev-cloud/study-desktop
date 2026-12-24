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
const dom=new JSDOM('<!doctype html><html><body><main id="root"></main><div id="warning" hidden></div><div id="toast" hidden></div></body></html>',{url:'https://qa-study-desktop.invalid/',pretendToBeVisual:true,virtualConsole:new VirtualConsole()})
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
async function selectFile(file){
 const pick=await until(()=>document.querySelector('input[type=file]'),'file picker')
 Object.defineProperty(pick,'files',{value:[file],configurable:true})
 pick.dispatchEvent(new Event('change',{bubbles:true}));await sleep(60)
}
async function closeActive(){const a=await until(active,'active window');await click('Close window',a);await until(()=>!a.isConnected,'window closed')}
async function backupPanel(){await click('Desktop actions');await openSettingsTileDOM('Backup & Restore',until);await until(dialog,'backup panel')}
try{
 console.log('Bundling actual React application and store')
 await build({stdin:{contents:"import './src/app/main';export * from './src/storage/store';export * from './src/shared/editor/drafts';",resolveDir:checkout,loader:'tsx',sourcefile:'qa-app-entry.tsx'},platform:'node',format:'esm',bundle:true,outfile:target,jsx:'automatic',logLevel:'error'})
 module=await import(pathToFileURL(target).href)
 let folder,note,deck,card
 await test('Clean desktop with system Trash, grouped context actions, shortcuts and no dock',async()=>{
  await until(()=>document.querySelector('#desktop .finder-desktop[role="region"]'),'desktop ready')
  assert.equal(document.querySelector('#dock'),null)
  assert.equal(module.items.size,0);assert.equal(document.querySelector('main#root h1.sr-only')?.textContent,'Study Desktop')
  assert.equal(button('Create or manage desktop'),null);assert.equal(button('New sticky file'),null)
  const root=document.querySelector('#desktop .finder-desktop[role="region"]');assert.ok(root);assert.equal(root.getAttribute('aria-describedby'),'desktop-creation-help')
  assert.match(document.querySelector('.desktop-creation-hint').textContent,/Right-click.*touch and hold.*Shift\+F10/)
  const creationKinds=['Terms .terms','Notes .notes','Concept .concept','Flowchart .flowchart','Sticky .sticky']
  const assertCreationMenu=async()=>{
   await until(()=>document.querySelector('[role=menu][aria-label="File actions"]'),'desktop context')
   const files=document.querySelector('[role=group][aria-label=Files]'),settings=document.querySelector('[role=group][aria-label=Settings]');assert.ok(files&&settings)
   const rootMenu=document.querySelector('[role=menu][aria-label="File actions"]'),groups=[...rootMenu.querySelectorAll(':scope > [role=group]')];assert.deepEqual(groups.map(x=>x.getAttribute('aria-label')),['Files','Selection','Search','Settings'])
   assert.deepEqual([...groups[1].querySelectorAll('[role=menuitem]')].map(x=>x.textContent),['Select multiple','Favourites']);assert.deepEqual([...groups[2].querySelectorAll('[role=menuitem]')].map(x=>x.textContent),['Search all'])

   const labels=[...files.querySelectorAll('[role=menuitem]')].map(x=>x.textContent)
   assert.equal(labels[0],'New Folder');assert.ok(labels.includes('New File'));assert.ok(creationKinds.every(n=>!labels.includes(n)))
   assert.ok(['Themes','Wallpapers','Display & Offline','Backup & Restore','Shortcuts','Info'].every(name=>![...settings.querySelectorAll('[role=menuitem]')].some(x=>x.textContent===name)));for(const name of ['Settings','Arrange by','Sort by'])assert.ok([...settings.querySelectorAll('[role=menuitem]')].some(x=>x.textContent===name))
   assert.ok(![...document.querySelectorAll('[role=menuitem]')].some(x=>x.textContent==='Trash'))
   const launcher=[...files.querySelectorAll('[role=menuitem]')].find(x=>x.textContent==='New File');assert.equal(launcher.getAttribute('aria-haspopup'),'menu');launcher.focus()
   launcher.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true,cancelable:true}))
   await until(()=>document.querySelector('[role=menu][aria-label="New File"]'),'opened submenu')
   assert.deepEqual([...document.querySelectorAll('[role=menu] [role=menuitem]')].map(x=>x.textContent),['Back',...creationKinds])
   assert.equal(document.activeElement.textContent,creationKinds[0])
   document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}))
   await until(()=>document.querySelector('[role=menu][aria-label="File actions"]'),'returned root menu')
   assert.equal(document.activeElement.textContent,'New File');
   for(const group of ['Sort by','Arrange by']){const row=[...document.querySelectorAll('[role=menuitem]')].find(x=>x.textContent===group);row.click();await until(()=>document.querySelector('[role=menu][aria-label='+JSON.stringify(group)+']'),'opened '+group);assert.deepEqual([...document.querySelectorAll('[role=menuitem]')].map(x=>x.textContent),['Back','Manual','Name','Kind','Date modified']);document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowLeft',bubbles:true,cancelable:true}));await until(()=>document.querySelector('[role=menu][aria-label="File actions"]'),'return '+group);assert.equal(document.activeElement.textContent,group)}
   document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}))
   await until(()=>!document.querySelector('[role=menu]'),'menu dismissed')
  }
  openDesktopActionsDOM();await assertCreationMenu()
  document.querySelector('#files').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:20,clientY:200}));await assertCreationMenu()
  openDesktopActionsDOM();await openSettingsTileDOM('Shortcuts',until);const shortcuts=await until(()=>document.querySelector('.window[data-system-window="Shortcuts"]'),'Shortcuts window');assert.equal(shortcuts.closest('dialog'),null);assert.match(shortcuts.textContent,/Search everywhere.*New folder.*Move selection to Trash.*Touch & pointer.*Switch windows/s);await click('Close window',shortcuts);await until(()=>!shortcuts.isConnected,'Shortcuts closed');await closeSettingsWindowDOM(until)
  const trash=button('Trash',root);assert.ok(trash&&trash.classList.contains('desktop-trash-shortcut'));assert.equal(trash.closest('[data-file-id]'),null);assert.equal(trash.draggable,false);await click('Trash',root);const trashWindow=await until(()=>document.querySelector('.window[data-system-window="Trash"]'),'Trash window');assert.equal(trashWindow.closest('dialog'),null);await click('Close window',trashWindow);await until(()=>!trashWindow.isConnected,'trash closed');assert.equal(module.items.size,0)
  root.focus();root.dispatchEvent(new KeyboardEvent('keydown',{key:'n',ctrlKey:true,shiftKey:true,bubbles:true,cancelable:true}));await until(dialog,'keyboard New Folder');assert.equal(dialog().getAttribute('aria-label'),'New Folder');await click('Close dialog',dialog());await until(()=>!dialog(),'cancelled create')
  assert.equal(module.items.size,0)
 })
 await test('Actual menu, modal, folder creation and desktop double-click open',async()=>{
  await create('Folder','QA Folder',true)
  const tile=await until(()=>button('QA Folder — Folder'),'folder tile')
  folder=[...module.items.values()].find(x=>x.name==='QA Folder');assert.equal(document.querySelector('.desktop-creation-hint'),null);assert.ok(document.querySelector('#desktop-creation-help.sr-only'))
  assert.equal(folder.parentId,'')
  tile.dispatchEvent(new MouseEvent('dblclick',{bubbles:true,cancelable:true,detail:2}))
  await until(()=>active()?.getAttribute('aria-label')==='QA Folder','folder window')
  assert.ok(document.querySelector('#dock'))
  // All folder-background entry points share the same grouping and local actions.
  const groupLabels=()=>[...document.querySelectorAll('[role=menu][aria-label="File actions"] > [role=group]')].map(x=>x.getAttribute('aria-label'))
  const actions=()=>[...document.querySelectorAll('[role=menu][aria-label="File actions"] [role=group]')].map(g=>[...g.querySelectorAll('[role=menuitem]')].map(x=>x.textContent))
  active().querySelector('.finder-grid').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:20,clientY:200}));await until(()=>groupLabels().length===4,'folder context groups')
  assert.deepEqual(groupLabels(),['Files','Selection','Search','Settings']);assert.deepEqual(actions(),[['New Folder','New File','Paste'],['Select multiple','Show favourites'],['Search all'],['Arrange by','Sort by','Settings','Trash','Properties']])
  await menu('Show favourites');await until(()=>active().querySelector('.finder-favourites'),'folder-local favourites filter');await click('Show all items',active());await until(()=>!active().querySelector('.finder-favourites'),'clear folder filter')
  await click('Folder actions',active());await until(()=>groupLabels().length===4,'folder toolbar groups');await menu('Select multiple');await until(()=>active().querySelector('.finder-selection-actions'),'folder-local multi-selection');await click('Clear selection',active())
  await click('Create item',active());await until(()=>groupLabels().length===1,'compact plus menu');assert.deepEqual(actions(),[['New Folder','New File']]);await menu('New File');const sub=await until(()=>document.querySelector('[role=menu][aria-label="New File"]'),'plus file submenu');assert.deepEqual([...sub.querySelectorAll('[role=menuitem]')].map(x=>x.textContent),['Back','Terms .terms','Notes .notes','Concept .concept','Flowchart .flowchart','Sticky .sticky']);await menu('Notes .notes');const newFileDialog=await until(dialog,'plus actual Notes dialog');assert.equal(newFileDialog.getAttribute('aria-label'),'New Notes File');await click('Close dialog',newFileDialog);await until(()=>!dialog(),'plus cancel')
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
