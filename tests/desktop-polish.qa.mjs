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
 const input=await until(()=>dialog()?.querySelector('input[name=name]'),'name input');if(kind==='Folder')assert.equal(dialog().querySelector('[name=label]'),null)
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
 if(!process.env.QA_BUNDLE)await build({stdin:{contents:"import './src/app/main';export * from './src/storage/store';export * from './src/shared/editor/drafts';export {Icon} from './src/shared/common';export {createRoot} from 'react-dom/client';export {createElement} from 'react';",resolveDir:checkout,loader:'tsx',sourcefile:'qa-app-entry.tsx'},platform:'node',format:'esm',bundle:true,outfile:target,jsx:'automatic',logLevel:'error'})
 module=await import(pathToFileURL(target).href)
 let folder,note,deck,card
 await test('Desktop Settings and Trash shortcuts open real system actions without creating fake files',async()=>{
  const desktop=await until(()=>document.querySelector('#desktop .finder-desktop[role="region"]'),'desktop ready'),before=await module.db.entries.count()
  const setting=button('Settings',desktop),trash=button('Trash',desktop)
  assert.ok(setting&&trash,'missing desktop system shortcut')
  for(const b of [setting,trash])assert.equal(b.closest('[data-file-id]'),null)
  assert.equal(setting.textContent.trim(),'Settings')
  setting.focus();setting.click()
  const settings=await until(()=>document.querySelector('.window[data-system-window="Settings"]'),'Settings window')
  assert.equal(settings.closest('dialog'),null);assert.ok(settings.classList.contains('active'));assert.ok(settings.querySelector('header .lights'))
  assert.deepEqual([...settings.querySelectorAll('.system-settings-tile')].map(b=>b.textContent.trim()),['Themes','Wallpapers','Backup & Restore','Info','Shortcuts','Display & Offline','Export study content'])
  const openTile=label=>{const tile=[...settings.querySelectorAll('.system-settings-tile')].find(b=>b.textContent===label);assert.ok(tile);tile.click()}
  openTile('Shortcuts');const shortcuts=await until(()=>document.querySelector('.window[data-system-window="Shortcuts"]'),'real Shortcuts window')
  assert.ok(shortcuts.textContent.includes('Shift')&&shortcuts.textContent.includes('Switch windows'))
  await click('Close window',shortcuts);await until(()=>!shortcuts.isConnected,'closed Shortcuts window')
  for(const [label,field] of [['Themes','theme'],['Wallpapers','wall'],['Display & Offline','size']]){
   openTile(label);const panel=await until(()=>document.querySelector('dialog[open].wallpaper-dialog'),'real '+label)
   assert.equal(panel.getAttribute('aria-label'),label);assert.ok(panel.querySelector('input[name='+field+']'))
   for(const other of ['theme','wall','size'].filter(k=>k!==field))assert.equal(panel.querySelector('input[name='+other+']'),null)
   await click('Close dialog',panel);await until(()=>!dialog(),'closed '+label)
  }
  await click('Minimize window',settings);await until(()=>settings.hidden,'minimized Settings')
  await click('Open System',desktop);const sysDlg1=await until(()=>document.querySelector('dialog[open][aria-label="System"]'),'System group');await click('Open Settings',sysDlg1);await until(()=>!settings.hidden&&settings.classList.contains('active'),'reopened Settings')
  assert.equal(document.querySelectorAll('.window[data-system-window="Settings"]').length,1)
  await click('Trash',document.querySelector('#dock-shell'));const trashWindow=await until(()=>document.querySelector('.window[data-system-window="Trash"]'),'Trash window')
  assert.equal(trashWindow.closest('dialog'),null);assert.ok(trashWindow.textContent.includes('No items in Trash.'))
  assert.equal(document.querySelectorAll('.dock-window').length,2)
  await click('Close window',trashWindow);await until(()=>!trashWindow.isConnected,'Trash closed')
  await click('Close window',settings);await until(()=>!settings.isConnected,'Settings closed')
  // focus returns cleanly after closing system window
  assert.equal(await module.db.entries.count(),before,'system actions must not create persistent files')
 })
 await test('All original file artworks are recognizable vector types with accessible Finder and Dock names',async()=>{
  await until(()=>document.querySelector('#desktop .finder-desktop[role="region"]'),'desktop ready');await create('Folder','Study workspace',true);const root=await until(()=>[...module.items.values()].find(x=>x.name==='Study workspace'),'folder');const tile=await until(()=>button('Study workspace — Folder'),'created workspace tile');tile.dispatchEvent(new MouseEvent('dblclick',{bubbles:true,cancelable:true,detail:2}));await until(()=>active()?.getAttribute('aria-label')==='Study workspace','Finder opened')
  const chapter={...module.fresh('folder',root.id,'Chapter 1'),label:'Legacy folder metadata hidden QA',symbol:'1',color:'10'},note=module.fresh('note',root.id,'Notes'),deck=module.fresh('deck',root.id,'Revision cards'),concept=module.fresh('concept',root.id,'Concept'),flow=module.fresh('flowchart',root.id,'Flowchart'),sticky={...module.fresh('note',root.id,'Reminder'),label:'Study Desktop Sticky Note v1'},card=module.fresh('card',deck.id,'Single card');const collections=[module.fresh('notes',root.id,'Notes collection'),module.fresh('concepts',root.id,'Concept collection'),module.fresh('flowcharts',root.id,'Flow collection'),module.fresh('stickies',root.id,'Sticky collection')];await module.put(chapter,note,deck,concept,flow,sticky,card,...collections)
  const items=[['Chapter 1 — Folder','folder'],['Notes — Note','note'],['Revision cards.terms — Terms File','deck'],['Concept — Concept','concept'],['Flowchart — Flowchart','flowchart'],['Reminder — Sticky Note','sticky'],['Notes collection.notes — Notes File','note'],['Concept collection.concept — Concept File','concept'],['Flow collection.flowchart — Flowchart File','flowchart'],['Sticky collection.sticky — Sticky File','sticky']]
  for(const [label,kind] of items){const b=await until(()=>button(label,active()),label),art=b.querySelector('.fileicon');assert.equal(art.getAttribute('aria-hidden'),'true');assert.equal(art.dataset.iconKind,kind);assert.equal(art.querySelector('svg').getAttribute('viewBox'),'0 0 96 82');assert.equal(art.querySelector('svg').getAttribute('focusable'),'false');assert.equal(b.getAttribute('aria-label'),label);assert.equal(art.querySelectorAll('image,use').length,0)}
  assert.equal(button('Revision cards.terms — Terms File',active()).querySelectorAll('.fileicon-art rect').length,3,'physical stacked index cards');assert.ok(button('Chapter 1 — Folder',active()).querySelector('.fileicon-art').style.filter.includes('hue-rotate(10deg)'))
  // Card/file icon render only; do not change or enter Flashcard study layout.
  const host=document.createElement('div');document.body.append(host);const rootView=module.createRoot(host);rootView.render(module.createElement(module.Icon,{x:card}));await until(()=>host.querySelector('[data-icon-kind=card]'),'single index card');assert.equal(host.querySelectorAll('.fileicon-art rect').length,1);rootView.unmount();host.remove()
  const gradients=[...document.querySelectorAll('.fileicon-art linearGradient[id]')].map(g=>g.id);assert.equal(new Set(gradients).size,gradients.length,'no duplicate SVG gradient identifiers')
  assert.equal(module.match(chapter,'Legacy folder metadata hidden QA'),false,'legacy folder label is not a search field')
  const conceptWithTopic={...concept,label:'Topic retained QA'};await module.put(conceptWithTopic);assert.equal(module.match(conceptWithTopic,'Topic retained QA'),true,'concept topics remain searchable')
  await click('Switch to list view',active());await until(()=>active()?.querySelector('.finder-list'),'list view')
  assert.equal(button('Chapter 1 — Folder',active()).querySelector('small').textContent,'Folder')
  const oldFolder=button('Chapter 1 — Folder',active());oldFolder.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:20,clientY:100}));await menu('Properties');const properties=await until(dialog,'folder properties')
  assert.equal(properties.querySelector('[name=label]'),null);assert.ok(properties.querySelector('[name=name]').compareDocumentPosition(properties.querySelector('.finder-properties'))&Node.DOCUMENT_POSITION_FOLLOWING,'Name sits above metadata')
  setValue(properties.querySelector('[name=name]'),'Chapter 1 renamed');const favorite=properties.querySelector('[name=favorite]');favorite.click();await submit('Apply');await until(()=>!dialog(),'folder properties saved')
  const persisted=await module.db.entries.get(chapter.id);assert.equal(persisted.label,chapter.label);assert.equal(persisted.name,'Chapter 1 renamed');assert.equal(persisted.star,true)
  const edited=await until(()=>button('Chapter 1 renamed — Folder',active()),'renamed tile rendered');edited.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:20,clientY:100}));await menu('Properties');const restore=await until(dialog,'rename back properties');setValue(restore.querySelector('[name=name]'),'Chapter 1');await submit('Apply');await until(()=>!dialog(),'folder restored name')
  await click('Switch to grid view',active());await until(()=>active()?.querySelector('.finder-grid'),'grid restored')
  const parent=active();const restoredTile=await until(()=>button('Chapter 1 — Folder',parent),'restored tile rendered');restoredTile.dispatchEvent(new MouseEvent('dblclick',{bubbles:true,cancelable:true,detail:2}));await until(()=>active()?.getAttribute('aria-label')==='Chapter 1','nested Finder');const dock=document.querySelector('#dock'),icon=await until(()=>button('Show Chapter 1',dock),'nested Finder Dock icon');assert.ok(icon?.querySelector('[data-icon-kind=folder]'));assert.equal(icon.getAttribute('aria-haspopup'),'menu');assert.ok(await module.db.entries.get(deck.id));assert.equal((await module.db.entries.get(chapter.id)).type,'folder')
 })

}finally{
 module?.db.close();dom.window.close();await rm(bundleDir,{recursive:true,force:true})
 const failed=results.filter(x=>x.status==='FAIL').length
 console.log(JSON.stringify({environment:'Actual React UI + jsdom/fake-indexeddb; synthetic origin and files only',results,passed:results.length-failed,failed},null,2))
 if(failed)process.exitCode=1
 // Application export uses 30s Blob cleanup; synthetic process can end now.
 process.exit(failed?1:0)
}
