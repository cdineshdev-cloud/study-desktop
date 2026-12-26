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
// Synthetic PointerEvents cannot establish native pointer capture in JSDOM.
dom.window.HTMLElement.prototype.setPointerCapture=function(){}
if(!dom.window.Range.prototype.getClientRects)dom.window.Range.prototype.getClientRects=function(){return []}
if(!dom.window.Range.prototype.getBoundingClientRect)dom.window.Range.prototype.getBoundingClientRect=function(){return new DOMRect()}
if(!dom.window.document.elementFromPoint)dom.window.document.elementFromPoint=()=>document.body
if(!dom.window.HTMLDialogElement.prototype.showModal)dom.window.HTMLDialogElement.prototype.showModal=function(){this.setAttribute('open','')}
if(!dom.window.HTMLDialogElement.prototype.close)dom.window.HTMLDialogElement.prototype.close=function(){this.removeAttribute('open');this.dispatchEvent(new Event('close'))}
set('FileReader',class{ async readAsDataURL(blob){try{this.result='data:'+blob.type+';base64,'+Buffer.from(await blob.arrayBuffer()).toString('base64');this.onload?.()}catch(e){this.error=e;this.onerror?.()}}})
set('innerWidth',390);set('innerHeight',844);dom.window.innerWidth=390;dom.window.innerHeight=844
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
 await build({stdin:{contents:"import './src/app/main';export * from './src/storage/store';",resolveDir:checkout,loader:'tsx',sourcefile:'qa-app-entry.tsx'},platform:'node',format:'esm',bundle:true,outfile:target,jsx:'automatic',logLevel:'error'})
 module=await import(pathToFileURL(target).href)
 await until(()=>document.querySelector('#desktop .finder-desktop[role="region"]'),'desktop ready')


 const initialPrefs={...module.prefs}
 const a={...module.fresh('folder','','Zebra'),id:'arrange-a',slot:8,order:8},b={...module.fresh('folder','','Alpha'),id:'arrange-b',slot:2,order:2};
 await module.put(a,b);await until(()=>document.querySelector('[data-file-id="arrange-a"] .file-tile'),'fixtures');
 const menuChoice=async(label,child)=>{await click('Desktop actions');await menu(label);await until(()=>document.querySelector('[role=menu][aria-label="'+label+'"]'),'submenu');await menu(child)}
 const snapshot=async()=>[await module.db.entries.get(a.id),await module.db.entries.get(b.id)];
 await test('Sort Name remains view-only; Arrange Name persists exact slots; theme UI preserves placement and Manual order',async()=>{
   const before=await snapshot();await menuChoice('Sort by','Name');await until(()=>document.querySelector('.finder-desktop').dataset.sort==='Name','sorted');assert.deepEqual(await snapshot(),before);
   await menuChoice('Arrange by','Name');await until(()=>document.querySelector('.finder-desktop').dataset.sort==='Manual','arranged');
   const after=await snapshot();assert.equal(after[0].slot,1);assert.equal(after[1].slot,0);assert.equal(after[0].order,1);assert.equal(after[1].order,0);
   for(const theme of ['Dark','Bubble Glass','Notebook','Light']){await click('Desktop actions');const settings=await openSettingsTileDOM('Themes',until);const d=await until(dialog,'Themes dialog');const radio=await until(()=>d.querySelector('input[aria-label="'+theme+' theme"]'),'theme radio');radio.click();await submit('Apply');await until(()=>!dialog(),'theme applied');await click('Close window',settings);await until(()=>!settings.isConnected,'settings closed');assert.equal(document.documentElement.dataset.theme,theme);assert.deepEqual(await snapshot(),after);assert.equal(document.querySelector('.finder-desktop').dataset.sort,'Manual')}
   const durablePrefs=await module.db.preferences.get('prefs');assert.equal(durablePrefs.sort,'Manual');assert.equal(durablePrefs.theme,'Light');console.log('ARRANGEMENT_PERSISTENCE',JSON.stringify({before,after,durablePrefs:{sort:durablePrefs.sort,theme:durablePrefs.theme},themes:4}));
 })
 await test('Arrange by Name must not overwrite a newer durable unrelated field',async()=>{
   const stale=module.get(a.id);const external={...stale,star:true,name:'Durable renamed Zebra'};await module.db.entries.put(external);
   assert.equal(module.get(a.id).name,'Zebra');assert.equal((await module.db.entries.get(a.id)).name,'Durable renamed Zebra');
   const durableB=await module.db.entries.get(b.id),beforePrefs=await module.db.preferences.get('prefs');await menuChoice('Arrange by','Name');await until(()=>document.querySelector('#toast').textContent.includes('Nothing was arranged'),'visible conflict refusal');await module.flushWrites();assert.deepEqual(await module.db.entries.get(b.id),durableB);assert.deepEqual(await module.db.preferences.get('prefs'),beforePrefs);const actual=await module.db.entries.get(a.id);console.log('ARRANGE_DURABLE_CONFLICT',JSON.stringify({stale,external,actual}));assert.equal(actual.name,external.name);assert.equal(actual.star,true);
 })

 await test('New durable sibling invalidates entire arrangement without partially changing old rows or sort',async()=>{
   // Reset only the isolated synthetic stale fixture for this independent case.
   await module.db.entries.put(module.get(a.id));
   const before=await snapshot(),p=await module.db.preferences.get('prefs');
   const newSibling={...module.fresh('folder','','External sibling'),id:'arrange-external-new',slot:9,order:9};
   await module.db.entries.put(newSibling);assert.equal(module.get(newSibling.id),undefined);
   await menuChoice('Arrange by','Name');await until(()=>document.querySelector('#toast').textContent.includes('Nothing was arranged'),'new-sibling refusal');await module.flushWrites();
   assert.deepEqual(await snapshot(),before);assert.deepEqual(await module.db.entries.get(newSibling.id),newSibling);assert.deepEqual(await module.db.preferences.get('prefs'),p);console.log('ARRANGE_NEW_SIBLING_REFUSED',newSibling.id)
 })
 await test('Nested folder Sort and Arrange persist intended fields only; stale folder metadata remains exact',async()=>{
   const owner={...module.fresh('folder','','Nested Owner'),id:'nested-owner',star:true};const z={...module.fresh('folder',owner.id,'Zulu'),id:'nested-z',order:30},aa={...module.fresh('folder',owner.id,'Apple'),id:'nested-a',order:31};
   await module.put(owner,z,aa);const t=await until(()=>document.querySelector('[data-file-id="nested-owner"] .file-tile'),'nested owner');t.click();await until(()=>active()?.querySelector('.finder')?.getAttribute('aria-label')==='Nested Owner','opened nested owner');
   const choose=async(label,child)=>{await click('Folder actions',active().querySelector('.finder'));await menu(label);await until(()=>document.querySelector('[role=menu][aria-label="'+label+'"]'),'nested submenu');await menu(child)}
   await choose('Sort by','Name');await until(()=>active()?.querySelector('.finder')?.dataset.sort==='Name','nested sorted');assert.equal((await module.db.entries.get(owner.id)).sort,'Name');assert.equal((await module.db.entries.get(owner.id)).star,true);assert.equal((await module.db.entries.get(z.id)).order,30);
   await choose('Arrange by','Name');await until(()=>active()?.querySelector('.finder')?.dataset.sort==='Manual','nested arranged');assert.equal((await module.db.entries.get(owner.id)).sort,'Manual');assert.equal((await module.db.entries.get(z.id)).order,1);assert.equal((await module.db.entries.get(aa.id)).order,0);assert.equal((await module.db.entries.get(owner.id)).star,true);
   const stale=module.get(owner.id),external={...stale,star:false,name:'External durable owner'};
   await module.db.entries.put(external);await choose('Sort by','Kind');await until(()=>document.querySelector('#toast').textContent.includes('changed while saving'),'nested sort CAS refusal');await module.flushWrites();
   assert.deepEqual(await module.db.entries.get(owner.id),external);assert.equal(active().querySelector('.finder').dataset.sort,'Manual');console.log('NESTED_SORT_DURABLE_CONFLICT_REFUSED',JSON.stringify({stale,external,actual:await module.db.entries.get(owner.id)}))
 })

 await test('Root Desktop opened as a Finder window retains order-only arrangement semantics',async()=>{
   // Clear the prior isolated conflict injections, preserving all real UI commits.
   await module.db.entries.delete('arrange-external-new');await module.db.entries.put(module.get('nested-owner'));
   await closeActive();await module.put({...module.get(b.id),star:true});await click('Desktop actions');await menu('Favourites');
   const fav=await until(()=>document.querySelector('.window[data-system-window="Favourites"]'),'Favourites window');
   await click('Open File Location: Alpha',fav);
   const win=await until(()=>{const w=active();return w?.querySelector('.finder-window[data-finder-id=""]')&&w},'root Finder window');
   const rootRows=module.kids('').filter(x=>x.type!=='card');const slots=Object.fromEntries(rootRows.map(x=>[x.id,x.slot]));
   const choose=async(label,child)=>{await click('Folder actions',win.querySelector('.finder'));await menu(label);await until(()=>document.querySelector('[role=menu][aria-label="'+label+'"]'),'root Finder submenu');await menu(child)};
   await choose('Sort by','Name');await until(()=>win.querySelector('.finder').dataset.sort==='Name','root sorted');
   await choose('Arrange by','Name');await until(()=>win.querySelector('.finder').dataset.sort==='Manual','root Finder arranged');await module.flushWrites();
   const actual=(await module.db.entries.toArray()).filter(x=>x.parentId==='');const ordered=actual.slice().sort((a,b)=>a.order-b.order);
   assert.deepEqual(ordered.map(x=>x.name),['Alpha','Nested Owner','Zebra']);assert.deepEqual(Object.fromEntries(actual.map(x=>[x.id,x.slot])),slots);
   console.log('ROOT_FINDER_ORDER_ONLY',JSON.stringify({names:ordered.map(x=>x.name),slots}))
 })

 await test('Root Sort rejects stale durable preferences without reverting a newer theme',async()=>{
   await closeActive();
   const expected=await module.db.preferences.get('prefs'),external={...expected,theme:'Bubble Glass'};
   assert.notEqual(module.prefs.theme,'Bubble Glass');await module.db.preferences.put(external);
   await menuChoice('Sort by','Kind');await until(()=>document.querySelector('#toast').textContent.includes('Finder preferences changed'),'root preference CAS refusal');await module.flushWrites();
   const actual=await module.db.preferences.get('prefs');assert.deepEqual(actual,external);assert.equal(document.querySelector('.finder-desktop').dataset.sort,expected.sort);console.log('ROOT_SORT_DURABLE_PREFS_REFUSED',JSON.stringify({external,actual}))
 })

 await test('A queued real Theme Apply cannot restore the older sort after Arrange or Sort commits',async()=>{
   await module.db.preferences.put({...module.prefs});
   const run=async(action,desiredTheme,expectedSort)=>{
    const original=module.db.transaction.bind(module.db);let held=false,release;
    module.db.transaction=(...args)=>{
     if(!held&&args[0]==='rw'&&(args[1]===module.db.preferences||Array.isArray(args[1])&&args[1].includes(module.db.preferences))){
      held=true;return new Promise((ok,bad)=>{release=()=>{if(release.done)return;release.done=true;return Promise.resolve(original(...args)).then(ok,bad)}})
     }
     return original(...args)
    }
    try{
     await menuChoice(action,'Name');await until(()=>held,'held Finder transaction');
     await click('Desktop actions');const settings=await openSettingsTileDOM('Themes',until);const d=await until(dialog,'Theme dialog');
     d.querySelector('input[aria-label="'+desiredTheme+' theme"]').click();const apply=[...d.querySelectorAll('button')].find(x=>x.textContent==='Apply');apply.click();
     await until(()=>module.prefs.theme===desiredTheme,'theme intent queued while Finder transaction held');
     release();await until(()=>!dialog(),'theme completed');await click('Close window',settings);await until(()=>!settings.isConnected,'settings closed');await module.flushWrites();
     const durable=await module.db.preferences.get('prefs');assert.equal(durable.theme,desiredTheme);assert.equal(durable.sort,expectedSort);assert.equal(module.prefs.sort,expectedSort);assert.equal(document.querySelector('.finder-desktop').dataset.sort,expectedSort);
     console.log('QUEUED_THEME_SORT_PRESERVED',JSON.stringify({action,theme:durable.theme,sort:durable.sort}));
    }finally{if(release)release();module.db.transaction=original}
   }
   await menuChoice('Sort by','Kind');await until(()=>document.querySelector('.finder-desktop').dataset.sort==='Kind','Kind before Arrange');
   await run('Arrange by','Dark','Manual');await run('Sort by','Notebook','Name')
 })
 await test('Legacy default library with missing preferences row can Sort and Arrange transactionally',async()=>{
   await module.db.preferences.delete('prefs');Object.assign(module.prefs,initialPrefs);module.changed();
   await menuChoice('Sort by','Name');await until(()=>document.querySelector('.finder-desktop').dataset.sort==='Name','legacy root sorted');
   let durable=await module.db.preferences.get('prefs');assert.deepEqual(durable,{...initialPrefs,sort:'Name'});
   await module.db.preferences.delete('prefs');Object.assign(module.prefs,initialPrefs);module.changed();
   const rows=await snapshot();await menuChoice('Arrange by','Name');await until(()=>document.querySelector('#toast').textContent.includes('Arranged'),'legacy root arranged');await module.flushWrites();
   durable=await module.db.preferences.get('prefs');assert.deepEqual(durable,initialPrefs);assert.equal(document.querySelector('.finder-desktop').dataset.sort,'Manual');console.log('LEGACY_MISSING_PREFS_RECREATED',JSON.stringify({prefs:durable,rowsBefore:rows,rowsAfter:await snapshot()}))
 })
 await test('Moved or trashed durable sibling invalidates entire root arrangement',async()=>{
   const owner=module.get('nested-owner'),beforeA=module.get(a.id),beforeB=module.get(b.id),moved={...beforeA,parentId:owner.id},trashed={...beforeB,trash:Date.now()};
   await module.db.entries.bulkPut([moved,trashed]);const beforePrefs=await module.db.preferences.get('prefs');
   await menuChoice('Arrange by','Name');await until(()=>document.querySelector('#toast').textContent.includes('Nothing was arranged'),'moved/trashed sibling refusal');await module.flushWrites();
   assert.deepEqual(await module.db.entries.get(a.id),moved);assert.deepEqual(await module.db.entries.get(b.id),trashed);assert.deepEqual(await module.db.preferences.get('prefs'),beforePrefs);console.log('DURABLE_MOVE_TRASH_REFUSED',JSON.stringify({moved,trashed}))
   await module.db.entries.bulkPut([beforeA,beforeB])
 })
 await test('Moved durable folder prevents child arrangement; unrelated dirty draft blocks without clearing draft',async()=>{
   const owner=module.get('nested-owner'),z=module.get('nested-z'),aa=module.get('nested-a');
   const t=await until(()=>document.querySelector('[data-file-id="nested-owner"] .file-tile'),'nested owner');t.click();await until(()=>active()?.querySelector('.finder')?.getAttribute('aria-label')==='Nested Owner','opened nested owner');
   const external={...owner,parentId:a.id};await module.db.entries.put(external);
   await click('Folder actions',active().querySelector('.finder'));await menu('Arrange by');await until(()=>document.querySelector('[role=menu][aria-label="Arrange by"]'),'nested arrange submenu');await menu('Name');
   await until(()=>document.querySelector('#toast').textContent.includes('Nothing was arranged'),'moved parent refusal');assert.deepEqual(await module.db.entries.get(owner.id),external);assert.deepEqual(await module.db.entries.get(z.id),z);assert.deepEqual(await module.db.entries.get(aa.id),aa);
   await module.db.entries.put(owner);await closeActive();module.markDraftPending('fixture-unrelated-draft');const before=await snapshot();
   await menuChoice('Arrange by','Name');await until(()=>document.querySelector('#toast').textContent.includes('unsaved'),'dirty draft refusal');assert.equal(module.unsaved(),true);assert.deepEqual(await snapshot(),before);module.markDraftSaved('fixture-unrelated-draft');console.log('MOVED_PARENT_AND_DIRTY_DRAFT_REFUSED')
 })
}catch(e){console.error(e);results.push({name:'Setup',status:'FAIL',error:String(e.stack||e)})}finally{
 module?.db.close();dom.window.close();await rm(bundleDir,{recursive:true,force:true})
 const failed=results.filter(x=>x.status==='FAIL').length;console.log(JSON.stringify({results,passed:results.length-failed,failed},null,2));process.exit(failed?1:0)
}
