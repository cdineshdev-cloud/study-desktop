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
set('innerWidth',1280);set('innerHeight',800)
let phoneMode=false;const media=q=>({matches:phoneMode&&/max-width|pointer:coarse/.test(q||''),addEventListener(){},removeEventListener(){},addListener(){},removeListener(){}})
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
 if(kind==='Note'){
  const parentId=root?'':active()?.getAttribute('data-entry-id')||'';
  const row=module.fresh('note',parentId,name);await module.put(row);
  const tile=await until(()=>document.querySelector('[data-file-id="'+row.id+'"] .file-tile'),'legacy note fixture tile');tile.click();
  await until(()=>active()?.getAttribute('data-entry-id')===row.id,'legacy note open');return;
 }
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
 await build({stdin:{contents:"import './src/app/main';export * from './src/storage/store';export * from './src/shared/editor/drafts';export * from './src/backup/parquet';",resolveDir:checkout,loader:'tsx',sourcefile:'qa-app-entry.tsx'},platform:'node',format:'esm',bundle:true,outfile:target,jsx:'automatic',logLevel:'error'})
 module=await import(pathToFileURL(target).href)
 let alpha, beta, folder, child, normal
 await test('Left/right/top snap previews, commit/cancel, saved floating rectangle and titlebar restore',async()=>{
  await until(()=>document.querySelector('#desktop .finder-desktop[role="region"]'),'desktop ready');await create('Note','Snap QA',true);alpha=await until(()=>[...module.items.values()].find(x=>x.name==='Snap QA'),'alpha');await until(editor,'alpha editor')
  let w=active(),header=()=>w.querySelector('header'),geometry=()=>({x:parseFloat(w.style.left),y:parseFloat(w.style.top),w:parseFloat(w.style.width),h:parseFloat(w.style.height)})
  const original=geometry(),synth=(el,type,x,y,id=7)=>{const ev=new MouseEvent(type,{bubbles:true,cancelable:true,clientX:x,clientY:y,button:0});Object.defineProperties(ev,{pointerId:{value:id},pointerType:{value:'mouse'},isPrimary:{value:true}});el.dispatchEvent(ev)}
  const start=(x,y)=>synth(header(),'pointerdown',x,y),move=(x,y)=>synth(window,'pointermove',x,y),end=(x,y)=>synth(window,'pointerup',x,y),preview=()=>document.querySelector('.window-snap-preview')
  start(original.x+120,original.y+20);move(2,350);assert.equal(preview()?.dataset.snapTarget,'left');assert.equal(preview().style.width,'640px');assert.equal(module.positions.get(alpha.id),undefined);synth(window,'pointercancel',2,350);assert.equal(preview(),null);assert.deepEqual(geometry(),original)
  start(original.x+120,original.y+20);move(2,350);end(2,350);await until(()=>w.classList.contains('snapped-left'),'left snap');assert.deepEqual(geometry(),{x:0,y:0,w:640,h:800});assert.equal(w.querySelectorAll('[data-resize-edge]').length,0);assert.equal(preview(),null)
  await module.flushWrites();let saved=await module.db.positions.get(alpha.id);assert.equal(saved.snap,'left');assert.deepEqual({x:saved.x,y:saved.y,w:saved.w,h:saved.h},original)
  await closeActive();button('Snap QA — Note').dispatchEvent(new MouseEvent('dblclick',{bubbles:true,cancelable:true,detail:2}));w=await until(active,'reopened snapped');assert.ok(w.classList.contains('snapped-left'));assert.deepEqual(geometry(),{x:0,y:0,w:640,h:800})
  start(320,20);move(700,300);assert.equal(preview(),null);assert.equal(geometry().w,original.w);end(700,300);await until(()=>!w.classList.contains('snapped'),'unsnapped');let current=geometry();assert.equal(current.w,original.w);assert.equal(current.h,original.h)
  start(current.x+120,current.y+20);move(1278,350);assert.equal(preview()?.dataset.snapTarget,'right');end(1278,350);await until(()=>w.classList.contains('snapped-right'),'right snap');assert.deepEqual(geometry(),{x:640,y:0,w:640,h:800})
  // Equal virtual dimensions across left/right must overwrite the imperatively painted floating preview.
  start(960,20);move(2,350);end(2,350);await until(()=>w.classList.contains('snapped-left'),'right-to-left snap');assert.deepEqual(geometry(),{x:0,y:0,w:640,h:800})
  start(320,20);move(1278,350);end(1278,350);await until(()=>w.classList.contains('snapped-right'),'left-to-right snap');assert.deepEqual(geometry(),{x:640,y:0,w:640,h:800})
  start(960,20);move(640,2);assert.equal(preview()?.dataset.snapTarget,'max');end(640,2);await until(()=>w.classList.contains('maximized'),'top max');assert.equal(w.style.width,'100%');assert.equal(w.style.height,'100%');await module.flushWrites();saved=await module.db.positions.get(alpha.id);assert.equal(saved.max,true);assert.equal(saved.snap,undefined);assert.equal(saved.w,original.w)
  start(640,20);move(760,350);assert.equal(geometry().w,original.w);end(760,350);await until(()=>!w.classList.contains('maximized'),'drag restores max');assert.equal(geometry().w,original.w)
  current=geometry();header().dispatchEvent(new MouseEvent('dblclick',{bubbles:true,cancelable:true,button:0,detail:2}));await until(()=>w.classList.contains('maximized'),'titlebar double click');header().dispatchEvent(new MouseEvent('dblclick',{bubbles:true,cancelable:true,button:0,detail:2}));await until(()=>!w.classList.contains('maximized'),'titlebar restore');assert.deepEqual(geometry(),current)
  button('Minimize window',w).dispatchEvent(new MouseEvent('dblclick',{bubbles:true,cancelable:true,button:0,detail:2}));await sleep(40);assert.deepEqual(geometry(),current)
  // Save a tiled state so backup checks include optional snap metadata.
  start(current.x+120,current.y+20);move(2,300);end(2,300);await until(()=>w.classList.contains('snapped-left'),'snap for backup');await module.flushWrites()
  // Shift focus from visible foreground editor into the other note: it raises without losing either window.
  await create('Note','Second QA',true);beta=await until(()=>[...module.items.values()].find(x=>x.name==='Second QA'),'beta');await until(()=>active()?.getAttribute('aria-label')==='Second QA','second active');w.querySelector('input[aria-label="Note title"]').focus();await until(()=>active()?.getAttribute('aria-label')==='Snap QA','focus raises background');assert.equal(document.querySelectorAll('[data-win]').length,2)
  // Phone shows no resize handles, regardless of persisted desktop mode.
  phoneMode=true;set('innerWidth',390);set('innerHeight',844);window.dispatchEvent(new Event('resize'));await sleep(45);assert.equal(w.querySelectorAll('[data-resize-edge]').length,0)
 })
 await test('Legacy and snapped Position records round-trip JSON and Parquet, invalid snap is rejected',async()=>{
  const old={id:beta.id,x:30,y:40,w:400,h:300,max:false};module.pos(old);await module.flushWrites();const data=await module.makeBackup(),left=data.positions.find(x=>x.id===alpha.id);assert.equal(left.snap,'left');assert.deepEqual(data.positions.find(x=>x.id===beta.id),old)
  const file=new File([JSON.stringify(data)],'snap.json',{type:'application/json'});const read=await module.readBackup(file);assert.equal(read.count,data.entries.length)
  const binary=module.encodeParquet(data);const round=await module.decodeParquet(new Blob([binary]));assert.deepEqual(round.positions,data.positions);const parquet=await module.readParquet(new File([binary],'snap.parquet'));assert.equal(parquet.count,data.entries.length)
  const invalid=value=>new File([JSON.stringify({...data,positions:[{...left,...value}]})],'bad.json');await assert.rejects(()=>module.readBackup(invalid({snap:'middle'})));await assert.rejects(()=>module.readBackup(invalid({max:true})));assert.throws(()=>module.pos({...left,snap:'middle'}));assert.throws(()=>module.pos({...left,max:true}));await read.restore();assert.deepEqual(await module.db.positions.get(alpha.id),left);assert.deepEqual(await module.db.positions.get(beta.id),old)
 })
}finally{
 module?.db.close();dom.window.close();await rm(bundleDir,{recursive:true,force:true})
 const failed=results.filter(x=>x.status==='FAIL').length
 console.log(JSON.stringify({environment:'Actual React UI + jsdom/fake-indexeddb; synthetic origin and files only',results,passed:results.length-failed,failed},null,2))
 if(failed)process.exitCode=1
 // Application export uses 30s Blob cleanup; synthetic process can end now.
 process.exit(failed?1:0)
}
