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
const until=async(fn,label='',ms=10000)=>{const start=Date.now();while(Date.now()-start<ms){const result=fn();if(result)return result;await sleep(25)}throw Error('Timed out waiting for '+label+'; visible: '+document.body.textContent.slice(-650))}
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
 await build({stdin:{contents:"export * from './src/storage/store';export * from './src/shared/editor/drafts';export * from './src/desktop/collection-routing';export const startApp=()=>import('./src/app/main');",resolveDir:checkout,loader:'tsx',sourcefile:'qa-app-entry.tsx'},platform:'node',format:'esm',bundle:true,outfile:target,jsx:'automatic',logLevel:'error'})
 module=await import(pathToFileURL(target).href)



 const base={order:1,updated:1700000000000,parentId:''},rows=[{...base,id:'target',type:'notes',name:'Original'},{...base,id:'other',type:'notes',name:'Existing'},{...base,id:'folder',type:'folder',name:'Folder'},{...base,id:'nested',parentId:'target',type:'note',name:'Untouched child',html:'<p>Original body</p>'}];await module.db.open();await module.db.entries.bulkPut(rows);await module.db.preferences.put({...module.prefs});module.db.close();await module.startApp();await until(()=>document.querySelector('#desktop .finder-desktop[role="region"]'),'cold startup')
 const tile=id=>document.querySelector('[data-file-id="'+id+'"] .file-tile'),all=async()=>Object.fromEntries((await module.db.entries.toArray()).map(x=>[x.id,x])),form=()=>document.querySelector('form.finder-inline-rename'),plain=(x,t)=>[...x.querySelectorAll('button')].find(b=>b.textContent.trim()===t),before=await all(),input=()=>form()?.querySelector('input[name=name]');async function rename(id){const e=await until(()=>tile(id),'tile '+id);e.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,button:2,clientX:100,clientY:100}));await until(()=>document.querySelector('[role=menu]'),'context menu');await menu('Rename');const f=await until(form,'inline rename');assert.equal(f.dataset.renameId,id);assert.equal(dialog(),null);await until(()=>document.activeElement===input(),'selected input focus');return f}
 async function save(){plain(form(),'Rename').click();await sleep(80)}async function awaitCancel(id){await until(()=>!form(),'form closed');await until(()=>document.activeElement===tile(id),'original tile focus restored');assert.equal(dialog(),null)}
 await test('true top Finder inline rename, full input selection, Escape and explicit Cancel restore exact tile focus with no writes',async()=>{let f=await rename('target');assert.equal(f.getAttribute('aria-label'),'Rename Notes File');assert.equal(input().value,'Original');assert.equal(input().selectionStart,0);assert.equal(input().selectionEnd,input().value.length);assert.match(f.textContent,/File extension: \.notes/);assert.ok(f.closest('.finder-desktop'));setValue(input(),'Unsaved rename');input().dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));await awaitCancel('target');assert.deepEqual(await all(),before);f=await rename('target');setValue(input(),'Other cancel');plain(f,'Cancel').click();await awaitCancel('target');assert.deepEqual(await all(),before);tile('target').focus();tile('target').dispatchEvent(new KeyboardEvent('keydown',{key:'F2',bubbles:true,cancelable:true}));await until(form,'F2 starts inline rename');assert.equal(form().dataset.renameId,'target');plain(form(),'Cancel').click();await awaitCancel('target');console.log('INLINE_RENAME_ACTUAL_FOCUS_CANCEL_ESCAPE_F2')})
 await test('blank and duplicate rejected, exact Unicode/emoji/special/long name keeps stable ID and unchanged unrelated rows',async()=>{await rename('target');setValue(input(),'  ');await save();await until(()=>form()?.querySelector('[role=alert]')?.textContent.includes('Enter a name'),'blank error');assert.deepEqual(await all(),before);setValue(input(),'eXiStInG.notes');await save();await until(()=>form()?.querySelector('[role=alert]')?.textContent.includes('already used'),'duplicate error');assert.deepEqual(await all(),before);const name='தமிழ் English 🧠 [A+B] & 123! café — '+('Long '.repeat(18)).trim();assert.ok(name.length<160);setValue(input(),name+'.notes');await save();await awaitCancel('target');await until(()=>module.get('target')?.name===name,'exact name');const after=await all();assert.deepEqual({...after.target,name:before.target.name,updated:before.target.updated},before.target);for(const k of ['other','folder','nested'])assert.deepEqual(after[k],before[k]);assert.equal(tile('target').title,name+'.notes');console.log('INLINE_RENAME_NAME_EXACT',JSON.stringify({name,stableId:after.target.id,othersUntouched:true}))})
 await test('stale inline rename refuses external committed name change and keeps editable input for cancel',async()=>{await rename('target');setValue(input(),'Stale attempted rename');await module.patch('target',{name:'Externally changed name',updated:1700000000020});const changed=await all();await save();await until(()=>form()?.querySelector('[role=alert]')?.textContent.includes('This item changed'),'stale guard');assert.equal(input().value,'Stale attempted rename');assert.deepEqual(await all(),changed);plain(form(),'Cancel').click();await awaitCancel('target');assert.equal(tile('target').title,'Externally changed name.notes');console.log('INLINE_RENAME_STALE_REJECTED')})
 await test('dirty owner rename refused and child draft remains unchanged, no automatic write',async()=>{tile('target').dispatchEvent(new MouseEvent('dblclick',{bubbles:true}));const w=await until(()=>active()?.dataset.entryId==='target'&&active());await click('Open note Untouched child',w);await click('Edit note',w);const ed=await until(()=>w.querySelector('.editor.tiptap')?.editor,'editor');ed.commands.setContent('<p>Keep draft தமிழ்</p>');await until(()=>module.getCollectionDraftActionsSnapshot().some(x=>x.ownerId==='target'),'dirty registered');const prior=await all();await click('Minimize window',w);await until(()=>w.hidden,'minimized');await rename('target');setValue(input(),'Renamed dirty owner');await save();await until(()=>form()?.querySelector('[role=alert]')?.textContent.includes('A local edit is unsaved'),'dirty write guard');assert.equal(input().value,'Renamed dirty owner');assert.deepEqual(await all(),prior);assert.match(ed.getHTML(),/Keep draft தமிழ்/);assert.equal(w.dataset.childId,'nested');assert.ok(module.getCollectionDraftActionsSnapshot().some(x=>x.ownerId==='target'));plain(form(),'Cancel').click();await awaitCancel('target');const after=await all();assert.deepEqual(after,prior);console.log('INLINE_RENAME_DIRTY_CHILD_RETAINED',JSON.stringify({owner:after.target.name,child:after.nested.html,draft:ed.getHTML()}))})
 }finally{console.log(JSON.stringify({results,passed:results.filter(x=>x.status==='PASS').length,failed:results.filter(x=>x.status==='FAIL').length}));dom.window.close();await rm(bundleDir,{recursive:true,force:true});process.exitCode=results.some(x=>x.status==='FAIL')?1:0}
