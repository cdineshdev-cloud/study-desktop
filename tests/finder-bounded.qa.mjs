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
set('innerWidth',1280);set('innerHeight',800);dom.window.innerWidth=1280;dom.window.innerHeight=800
const media=q=>({matches:innerWidth<=650&&/max-width|pointer:coarse/.test(q||''),addEventListener(){},removeEventListener(){},addListener(){},removeListener(){}})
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
function setValue(input,value){const proto=input.tagName==='TEXTAREA'?dom.window.HTMLTextAreaElement.prototype:input.tagName==='SELECT'?dom.window.HTMLSelectElement.prototype:dom.window.HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(proto,'value').set.call(input,value);input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}))}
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
 await build({stdin:{contents:"import './src/app/main';export * from './src/storage/store';export * from './src/shared/editor/drafts';",resolveDir:checkout,loader:'tsx',sourcefile:'qa-app-entry.tsx'},platform:'node',format:'esm',bundle:true,outfile:target,jsx:'automatic',logLevel:'error'})
 module=await import(pathToFileURL(target).href)

 const root={id:'large-folder',parentId:'',name:'Large folder',type:'folder',updated:1,order:1}
 const list=Array.from({length:330},(_,i)=>({id:'folder-'+String(i).padStart(3,'0'),parentId:root.id,type:'folder',name:'Folder '+String(i).padStart(3,'0'),order:i,updated:i}))
 // Two notes exercise real rich-content search; only synthetic content.
 list[17]={...list[17],type:'note',html:'<p>தமிழ் கெ Caf\u00e9</p>'}
 list[319]={...list[319],type:'note',html:'<p>Other search target</p>'}
 const tile=id=>active()?.querySelector('[data-file-id="'+id+'"] .file-tile')
 const scoped=()=>active()?.querySelector('.finder')
 const searchInput=async()=>{const trigger=button('Search folder',scoped());if(trigger){await click('Search folder',scoped());await until(()=>document.activeElement?.getAttribute('aria-label')==='Search this folder','search auto-focused')}return until(()=>scoped()?.querySelector('input[aria-label="Search this folder"]'),'search input')}

 const count=()=>scoped()?.querySelectorAll('[data-file-id]').length
 const returnToRoot=async()=>{if(scoped()?.getAttribute('aria-label')!=='Large folder'){const back=button('Back',scoped());if(back&&!back.disabled){await click('Back',scoped());await until(()=>scoped()?.getAttribute('aria-label')==='Large folder','large folder restored')}}while(button('Previous page',scoped())&&!button('Previous page',scoped()).disabled){await click('Previous page',scoped());await sleep(30)}}
 const key=(el,key,extra={})=>{el.dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true,...extra}))}
 const ctrlClick=(el,shift=false)=>el.dispatchEvent(new MouseEvent('click',{bubbles:true,ctrlKey:!shift,shiftKey:shift,detail:1}))
 await test('Synthetic folder fixture opens actual Finder, bounded first/second/last page',async()=>{
  await until(()=>document.querySelector('#desktop .finder-desktop[role="region"]'),'desktop ready')
  await module.put(root)
  for(let i=0;i<list.length;i+=50)await module.put(...list.slice(i,i+50))
  await until(()=>button('Large folder — Folder'),'folder on desktop')
  const desktopTile=button('Large folder — Folder');desktopTile.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:20,clientY:100}));await menu('Select');await until(()=>desktopTile.getAttribute('role')==='checkbox','desktop item select mode');assert.equal(desktopTile.getAttribute('aria-checked'),'true');assert.ok(desktopTile.querySelector('.finder-check.checked'));assert.equal(document.querySelector('.window.active'),null,'Select must not open the folder');await click('Clear selection',document.querySelector('#desktop .finder-desktop'));await until(()=>desktopTile.getAttribute('role')===null,'desktop selection exit')
  await click('Large folder — Folder')
  await until(()=>tile('folder-000'),'first tile')
  assert.equal(count(),144)
  await click('Next page',scoped());await until(()=>tile('folder-144'),'second page');assert.equal(count(),144)
  await click('Next page',scoped());await until(()=>tile('folder-288'),'third page');assert.equal(count(),42)
  assert.equal(button('Next page',scoped()).disabled,true)
  await click('Previous page',scoped());await click('Previous page',scoped());await until(()=>tile('folder-000'),'back to first page')
 })
 await test('Item Select enters checkbox mode with exact clicked selection, keyboard and bulk actions',async()=>{
  await returnToRoot();const a=tile('folder-000'),b=tile('folder-001'),before=await module.db.entries.get('folder-000')
  a.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:20,clientY:100}));await menu('Select')
  await until(()=>a.getAttribute('role')==='checkbox'&&document.activeElement===a,'clicked checkbox focus')
  assert.equal(a.getAttribute('aria-checked'),'true');assert.equal(b.getAttribute('aria-checked'),'false')
  assert.equal(scoped().querySelectorAll('.file-tile[role=checkbox]').length,count());assert.equal(scoped().querySelectorAll('.file-tile .finder-check').length,count());assert.equal(scoped().querySelectorAll('.finder-check.checked').length,1)
  b.click();await until(()=>b.getAttribute('aria-checked')==='true','tap second checkbox')
  key(b,'Enter');await until(()=>b.getAttribute('aria-checked')==='false','Enter toggles without opening');assert.equal(scoped().getAttribute('aria-label'),'Large folder')
  key(b,' ');await until(()=>b.getAttribute('aria-checked')==='true','Space toggles')
  await click('Selected item actions',scoped());await until(()=>document.querySelector('[role=menu]'),'bulk menu');const labels=[...document.querySelectorAll('[role=menuitem]')].map(x=>x.textContent);for(const label of ['Copy','Cut','Duplicate','Move to…','Move to Trash'])assert.ok(labels.includes(label));assert.ok(!labels.includes('Rename'))
  key(document.activeElement,'Escape');await click('Clear selection',scoped());await until(()=>a.getAttribute('role')===null&&scoped().querySelectorAll('.finder-check').length===0,'exit selection mode');assert.equal(a.getAttribute('aria-pressed'),'false');assert.deepEqual(await module.db.entries.get('folder-000'),before)
 })
 await test('Folder search starts collapsed; open focuses input, empty Escape closes and restores focus',async()=>{
  assert.equal(scoped().querySelector('input[aria-label="Search this folder"]'),null)
  assert.equal(button('Search folder',scoped()).getAttribute('aria-expanded'),'false')
  const input=await searchInput();assert.equal(document.activeElement,input)
  key(input,'Escape');await until(()=>!scoped().querySelector('input[aria-label="Search this folder"]')&&document.activeElement===button('Search folder',scoped()),'Escape restores search trigger')
  await searchInput();await click('Close search',scoped());await until(()=>!scoped().querySelector('input[aria-label="Search this folder"]'),'explicit empty Close collapses')
 })
 await test('Hidden selection is cleared by search and favourites; Delete and Cut cannot target the hidden entry',async()=>{
  await returnToRoot()
  const victim=tile('folder-000');ctrlClick(victim);await until(()=>victim.getAttribute('aria-pressed')==='true','selected victim')
  const input=await searchInput()
  setValue(input,'Other search target');await until(()=>count()===1&&tile('folder-319'),'filtered result');key(input,'Escape');assert.equal(input.value,'Other search target','Escape with active query does not silently discard it')
  key(scoped(),'Delete');key(scoped(),'x',{ctrlKey:true});await sleep(60)
  assert.equal(dialog(),null);assert.equal(module.get('folder-000').trash,undefined)
  await click('Folder actions',scoped());assert.equal([...document.querySelectorAll('[role=menuitem]')].find(x=>x.textContent==='Paste').disabled,true)
  key(document.querySelector('[role=menuitem]'),'Escape')
  await click('Clear search',scoped());await until(()=>tile('folder-000'),'search cleared');assert.equal(scoped().querySelector('input[aria-label="Search this folder"]'),null);assert.equal(document.activeElement,button('Search folder',scoped()))
  assert.equal(tile('folder-000').getAttribute('aria-pressed'),'false')
  ctrlClick(tile('folder-000'));await until(()=>tile('folder-000').getAttribute('aria-pressed')==='true','selected victim again')
  await click('Folder actions',scoped());await menu('Show favourites');await until(()=>count()===0,'empty favourites')
  key(scoped(),'Delete');key(scoped(),'x',{ctrlKey:true});await sleep(60);assert.equal(dialog(),null);assert.equal(module.get('folder-000').trash,undefined)
  await click('Show all items',scoped());await until(()=>tile('folder-000'),'favourites cleared');assert.equal(tile('folder-000').getAttribute('aria-pressed'),'false')
 })
 await test('Roving tile focus and keyboard selection, focused context action, menu focus return, and focused Enter',async()=>{
  await returnToRoot()
  const a=tile('folder-000'),b=tile('folder-001')
  a.focus();await sleep(30);assert.equal(a.tabIndex,0);assert.equal(b.tabIndex,-1)
  key(a,' ');await until(()=>a.getAttribute('aria-pressed')==='true','Space selected first')
  key(a,'ArrowRight');await until(()=>document.activeElement===b,'second focused');assert.equal(b.tabIndex,0);assert.equal(a.tabIndex,-1)
  key(b,'ContextMenu');await until(()=>document.querySelector('[role=menuitem]'),'keyboard context menu')
  assert.equal(b.getAttribute('aria-pressed'),'true');assert.equal(a.getAttribute('aria-pressed'),'false')
  const menuControls=()=>[...document.querySelectorAll('.finder-menu button:not(:disabled)')]
  assert.ok(menuControls().length>2)
  assert.ok(menuControls().every(button=>button.tabIndex===-1),'composite menu controls must not add individual Tab stops')
  assert.equal(document.activeElement,menuControls()[0])
  key(document.activeElement,'End');assert.equal(document.activeElement,menuControls().at(-1))
  key(document.activeElement,'ArrowDown');assert.equal(document.activeElement,menuControls()[0])
  key(document.activeElement,'Home');assert.equal(document.activeElement,menuControls()[0])
  key(document.activeElement,'Tab');await until(()=>!document.querySelector('.finder-menu')&&document.activeElement===b,'Tab dismisses menu and returns focus')
  const appTab=new KeyboardEvent('keydown',{key:'Tab',bubbles:true,cancelable:true});b.dispatchEvent(appTab);assert.equal(appTab.defaultPrevented,false,'ordinary Tab remains available after menu closes')
  key(b,'ContextMenu');await until(()=>document.querySelector('.finder-menu'),'reopened menu')
  key(document.activeElement,'Tab',{shiftKey:true});await until(()=>!document.querySelector('.finder-menu')&&document.activeElement===b,'Shift+Tab dismisses and restores focus')
  key(b,'ContextMenu');await until(()=>document.querySelector('.finder-menu'),'reopened for Escape')
  key(document.activeElement,'Escape');await until(()=>document.activeElement===b,'menu focus returned')
  key(b,'End');await until(()=>document.activeElement===tile('folder-143'),'End focus')
  key(document.activeElement,'Home');await until(()=>document.activeElement===a,'Home focus')
  // Keep second selected; focused Enter must open the first rather than old selection.
  key(a,'Enter');await until(()=>scoped()?.getAttribute('aria-label')==='Folder 000','focused folder opened')
  await click('Back',scoped());await until(()=>tile('folder-000'),'back to parent')
  const input=await searchInput()
  input.focus();key(input,'n',{ctrlKey:true,shiftKey:true});key(input,'Delete');key(input,'a',{ctrlKey:true});await sleep(50);assert.equal(dialog(),null)
 })
 await test('Keyboard context keys on per-file overflow target that exact file, not old selection',async()=>{
  await returnToRoot();key(scoped(),'Escape');await sleep(45)
  const a=tile('folder-000'),b=tile('folder-001'),more=b.parentElement.querySelector('.file-actions')
  try{
   for(const [contextKey,extra] of [['ContextMenu',{}],['F10',{shiftKey:true}]]){
    a.focus();key(a,' ');await until(()=>a.getAttribute('aria-pressed')==='true','old selection remains selected')
    b.focus();more.focus();await until(()=>document.activeElement===more,'focused per-item overflow')
    key(more,contextKey,extra);await until(()=>document.querySelector('.finder-menu'),'overflow keyboard menu')
    assert.equal(b.getAttribute('aria-pressed'),'true','overflow must select its exact item')
    assert.equal(a.getAttribute('aria-pressed'),'false','overflow cannot select the old item')
    const property=[...document.querySelectorAll('.finder-menu button')].find(n=>n.textContent==='Properties')
    assert.ok(property,'exact file actions');property.click()
    const d=await until(dialog,'exact properties dialog');assert.equal(d.querySelector('input[name=name]').value,'Folder 001','the opened Properties must belong to the overflow file')
    await click('Cancel',d);await until(()=>!dialog(),'dismiss exact properties')
    await until(()=>document.activeElement===more,'dialog returns to per-item overflow')
    key(scoped(),'Escape');await sleep(40)
   }
  }finally{if(dialog()){await click('Cancel',dialog());await until(()=>!dialog(),'close test properties')}if(document.querySelector('.finder-menu')){key(document.activeElement,'Escape');await sleep(45)}key(scoped(),'Escape');await sleep(45)}
 })
 await test('Cross-page selection, clipboard and nested folder navigation remain operational',async()=>{
  ctrlClick(tile('folder-000'));await sleep(80)
  await click('Next page',scoped());await until(()=>tile('folder-144'),'second page')
  ctrlClick(tile('folder-144'));await until(()=>scoped().textContent.includes('2 selected'),'cross-page selection')
  await click('Selected item actions',scoped());await menu('Copy')
  await click('Clear selection',scoped())
  await click('Folder 145 — Folder',scoped());await until(()=>scoped()?.getAttribute('aria-label')==='Folder 145','child navigation')
  await sleep(200);await click('Folder actions',scoped());await menu('Paste')
  await until(()=>count()===2,'two pasted folders')
  assert.equal(module.kids('folder-145').length,2)
  await click('Back',scoped());await until(()=>tile('folder-000'),'return to parent')
 })
 await test('Search is cancellable, canonical Tamil/English rich text, paging reset and list/grid stay bounded',async()=>{
  await returnToRoot();await click('Next page',scoped());await until(()=>tile('folder-144'),'second page')
  const input=await searchInput()
  setValue(input,'Other search target');await sleep(15);setValue(input,'CAFÉ'.normalize('NFD'))
  await until(()=>count()===1&&!!tile('folder-017'),'canonical rich search result')
  assert.equal(!!tile('folder-319'),false)
  setValue(input,'கெ'.normalize('NFD'));await until(()=>count()===1&&!!tile('folder-017')&&scoped().querySelector('[aria-busy]')?.getAttribute('aria-busy')==='false','Tamil search')
  await click('Clear search',scoped());await until(()=>tile('folder-000'),'clear resets page')
  await click('Switch to list view',scoped());await until(()=>scoped()?.querySelector('.finder-list'),'list view');assert.equal(count(),144)
  await click('Next page',scoped());await until(()=>tile('folder-144'),'list page 2');assert.equal(count(),144)
  await click('Switch to grid view',scoped());await until(()=>scoped()?.querySelector('.finder-grid'),'grid view');assert.ok(count()<=144)
 })
 await test('Name sort and explicit page selection retain ordering; mobile Finder remains bounded',async()=>{
  await returnToRoot();await click('Folder actions',scoped());await menu('Sort by');await until(()=>document.querySelector('[role=menu][aria-label="Sort by"]'),'sort submenu')
  const transaction=module.db.transaction.bind(module.db);let release,entered=false
  const gate=new Promise(r=>{release=r})
  module.db.transaction=async(...args)=>{entered=true;await gate;return transaction(...args)}
  try{
   const apply=[...document.querySelectorAll('[role=menu][aria-label="Sort by"] button')].find(x=>x.textContent==='Name')
   apply.click();await until(()=>entered,'sort write queued')
   await sleep(25)
   assert.equal(scoped()?.dataset.sort,'Manual','visible order must stay unchanged until persistence commits')
   assert.notEqual(module.get(root.id).sort,'Name','sort not yet persisted')
  }finally{module.db.transaction=transaction;release()}
  await until(()=>module.get(root.id).sort==='Name'&&!dialog()&&scoped()?.dataset.sort==='Name','sort persisted and submenu closed')
  await until(()=>tile('folder-000'),'name sort first page')
  const before=[...scoped().querySelectorAll('[data-file-id]')].map(x=>x.dataset.fileId)
  assert.equal(before.length,144)
  set('innerWidth',390);set('innerHeight',844);window.innerWidth=390;window.innerHeight=844;window.dispatchEvent(new Event('resize'));await until(()=>document.querySelector('.mobile-dock')&&scoped()?.dataset.sort==='Name','mobile shell and committed sort')
  assert.equal(count(),144);await click('Next page',scoped());await until(()=>tile('folder-144'),'mobile next page');assert.equal(count(),144)
 })
 await test('One selected nested file exposes its own visible actions control, not a folder menu',async()=>{
  await returnToRoot()
  key(scoped(),'Escape');await until(()=>!button('Selected item actions',scoped()),'selection row absent')
  const item=tile('folder-017'),before=structuredClone(module.get('folder-017'))
  key(item,' ');await until(()=>item.getAttribute('aria-pressed')==='true'&&button('Selected item actions',scoped()),'single selected file actions')
  assert.equal(button('Selected item actions',scoped()).textContent,'Actions')
  await click('Selected item actions',scoped())
  const labels=[...document.querySelectorAll('.finder-menu button')].map(x=>x.textContent)
  for(const action of ['Rename','Copy','Cut','Duplicate','Move to…','Move to Trash'])assert.ok(labels.includes(action),action)
  assert.ok(!labels.includes('New Folder'))
  await menu('Move to Trash');await until(dialog,'trash confirmation');await click('Cancel',dialog());await until(()=>!dialog(),'confirmation cancelled')
  assert.deepEqual(module.get('folder-017'),before)
  await click('Clear selection',scoped());await until(()=>!button('Selected item actions',scoped()),'row hidden when selection cleared')
 })
 await test('Explicit list row action targets one file even inside a prior multiselection',async()=>{
  await returnToRoot();await click('Switch to list view',scoped());await until(()=>scoped()?.querySelector('.finder-list'),'list view')
  const a=tile('folder-000'),b=tile('folder-017'),first=structuredClone(module.get('folder-000')),second=structuredClone(module.get('folder-017'))
  ctrlClick(a);await sleep(50);ctrlClick(b);await until(()=>a.getAttribute('aria-pressed')==='true'&&b.getAttribute('aria-pressed')==='true','two selected records')
  const action=b.parentElement.querySelector('.file-actions')
  assert.equal(action.getAttribute('aria-haspopup'),'menu');action.click();await until(()=>document.querySelector('.finder-menu'),'row context menu')
  assert.equal(a.getAttribute('aria-pressed'),'false');assert.equal(b.getAttribute('aria-pressed'),'true')
  for(const label of ['Rename','Copy','Cut','Duplicate','Properties','Move to Trash'])assert.ok([...document.querySelectorAll('[role=menuitem]')].some(el=>el.textContent===label),label)
  await menu('Properties');const d=await until(dialog,'exact properties')
  assert.equal(d.querySelector('input[name=name]').value,'Folder 017')
  await click('Cancel',d);await until(()=>!dialog(),'dismiss properties')
  assert.equal(scoped().getAttribute('aria-label'),'Large folder','explicit action must not open the file')
  assert.deepEqual(module.get('folder-000'),first);assert.deepEqual(module.get('folder-017'),second)
 })
 await test('Filename suffix presentation preserves exact accessible names, case, rename and window routing',async()=>{
  const parent={id:'label-proof',parentId:'',type:'folder',name:'Filename proof',order:101,updated:1}
  const fixtures=[
   {id:'label-terms',type:'deck',name:'தமிழ் revision cards',expected:'தமிழ் revision cards.terms',suffix:'.terms'},
   {id:'label-notes',type:'notes',name:'Notes.notes',expected:'Notes.notes',suffix:'.notes'},
   {id:'label-concepts',type:'concepts',name:'Ideas',expected:'Ideas.concept',suffix:'.concept'},
   {id:'label-flow',type:'flowcharts',name:'Restored very long.FLOWCHART',expected:'Restored very long.FLOWCHART',suffix:'.FLOWCHART'},
   {id:'label-sticky',type:'stickies',name:'Reminder',expected:'Reminder.sticky',suffix:'.sticky'},
   {id:'label-folder',type:'folder',name:'Folder.notes',expected:'Folder.notes',suffix:''},
  ]
  await module.put(parent,...fixtures.map(({expected,suffix,...x},i)=>({...x,parentId:parent.id,order:i,updated:1})))
  await closeActive();await click('Filename proof — Folder');await until(()=>tile('label-terms'),'proof folder')
  for(const fixture of fixtures){
   const item=tile(fixture.id),label=item.querySelector('.file-name'),suffix=label.querySelector('.file-name-suffix')
   assert.equal(label.textContent,fixture.expected);assert.equal(item.title,fixture.expected)
   assert.ok(item.getAttribute('aria-label').startsWith(fixture.expected+' — '));assert.equal(suffix?.textContent??'',fixture.suffix)
   assert.equal(!!label.querySelector('.file-name-stem'),!!fixture.suffix)
  }
  const flow=tile('label-flow');key(flow,'ContextMenu');await menu('Rename')
  const inline=()=>document.querySelector('.finder-inline-rename');const submitInline=async(form)=>{const submit=form.querySelector('button[type=submit]');assert.ok(submit&&!submit.disabled);assert.equal(submit.textContent,'Rename');submit.click();await sleep(60)};let d=await until(inline,'rename');assert.equal(dialog(),null);assert.equal(document.activeElement,d.querySelector('input[name=name]'));assert.equal(d.querySelector('input[name=name]').value,'Restored very long.FLOWCHART');assert.match(d.textContent,/File extension: \.FLOWCHART/)
  await submitInline(d);await until(()=>!inline(),'unchanged rename');assert.equal(module.get('label-flow').name,'Restored very long.FLOWCHART')
  key(tile('label-flow'),'ContextMenu');await menu('Rename');d=await until(inline,'rename again');assert.equal(dialog(),null);setValue(d.querySelector('input[name=name]'),'தமிழ் revised.flowchart')
  await submitInline(d);await until(()=>tile('label-flow')?.title==='தமிழ் revised.flowchart','same ID renamed');assert.equal(module.get('label-flow').name,'தமிழ் revised')
  key(tile('label-flow'),'Enter');await until(()=>active()?.getAttribute('aria-label')==='தமிழ் revised.flowchart','opened exact new filename')
  await closeActive();await until(()=>tile('label-flow'),'proof folder restored');assert.equal(module.get('label-flow').id,'label-flow')
 })
}finally{
 console.log(JSON.stringify({results,passed:results.filter(r=>r.status==='PASS').length,failed:results.filter(r=>r.status==='FAIL').length},null,2))
 dom.window.close();await rm(bundleDir,{recursive:true,force:true});process.exitCode=results.some(r=>r.status==='FAIL')?1:0
}
