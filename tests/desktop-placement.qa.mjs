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
 const first={...module.fresh('folder','','Hi A'),slot:0,order:11},second={...module.fresh('folder','','Hi B'),slot:3,order:22};await module.put(first,second)
 const tile=()=>document.querySelector('[data-file-id="'+first.id+'"] .file-tile'),grid=()=>document.querySelector('#files')
 await until(tile,'desktop tile')
 let valid=true,hit=grid()
 const originalStyle=getComputedStyle;set('getComputedStyle',el=>el===grid()?{gridTemplateColumns:valid?'80px 80px 80px':'none',gridTemplateRows:valid?'100px 100px':'none',gridAutoRows:valid?'100px':'auto',columnGap:'8px',rowGap:'6px',paddingRight:'0',paddingTop:'0'}:originalStyle(el))
 grid().getBoundingClientRect=()=>new DOMRect(0,0,256,700)
 document.elementFromPoint=()=>hit
 const dt=()=>{const data=new Map();return {types:[],setData(k,v){data.set(k,v);this.types=[...data.keys()]},getData:k=>data.get(k)||'',effectAllowed:'',dropEffect:''}}
 const drag=(type,target,d,x=40,y=360)=>{const e=new MouseEvent(type,{bubbles:true,cancelable:true,clientX:x,clientY:y,button:0});Object.defineProperty(e,'dataTransfer',{value:d});target.dispatchEvent(e)}
 const snapshot=async()=>[await module.db.entries.get(first.id),await module.db.entries.get(second.id)]
 const sort=async value=>{module.prefs.sort=value;await module.setPrefs();module.changed();await until(()=>document.querySelector('.finder-desktop').dataset.sort===(['Manual','Name','Kind','Date modified'].includes(value)?value:'Manual'),'sort visible')}
 await test('Manual blank desktop move writes only moved slot; no Arranged or full-screen cue',async()=>{
  const d=dt();drag('dragstart',tile(),d);drag('pointercancel',tile(),d);drag('dragover',grid(),d);await sleep(30);assert.equal(grid().classList.contains('finder-drop-target'),false)
  drag('drop',grid(),d);await until(()=>module.get(first.id).slot===9,'exact blank slot');assert.equal(module.get(first.id).order,11);assert.deepEqual((await snapshot())[1],second);assert.match(document.querySelector('#toast').textContent,/Icon moved/)
 })
 await test('Invalid geometry and explicit Name sort reject instead of rewriting all entries',async()=>{
  const before=await snapshot();valid=false;let d=dt();drag('dragstart',tile(),d);drag('drop',grid(),d);await until(()=>document.querySelector('#toast').textContent.includes('No available desktop cell'),'geometry refusal');assert.deepEqual(await snapshot(),before)
  valid=true;await sort('Name');d=dt();drag('dragstart',tile(),d);drag('dragover',grid(),d);drag('drop',grid(),d);await until(()=>document.querySelector('#toast').textContent.includes('Sort by → Manual'),'sort refusal');assert.deepEqual(await snapshot(),before);assert.equal(module.prefs.sort,'Name')
 })
 await test('Legacy unknown sort resolves Manual; no reordering on valid move, occupied slot swaps only',async()=>{
  await sort('legacy-invalid');assert.ok(grid().classList.contains('desktop-slot-grid'));const d=dt();drag('dragstart',tile(),d);drag('drop',grid(),d,40,150);await until(()=>module.get(first.id).slot===3,'occupied swap');assert.equal(module.get(second.id).slot,9);assert.equal(module.get(first.id).order,11);assert.equal(module.get(second.id).order,22);assert.equal(module.prefs.sort,'legacy-invalid')
 })
 await test('Drag end, blur and pointer cancel clear cue/ghost; cancelled drop cannot mutate',async()=>{
  const before=await snapshot(),target=document.querySelector('[data-file-id="'+second.id+'"]')
  for(const type of ['dragend','blur','escape']){
   const d=dt();drag('dragstart',tile(),d);drag('dragover',target,d);await until(()=>target.classList.contains('finder-drop-target'),'tile cue')
   if(type==='blur')window.dispatchEvent(new Event('blur'));else if(type==='escape')document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));else drag(type,tile(),d)
   await until(()=>!document.querySelector('.finder-drop-target,.finder-drop-background'),'cleared '+type)
   drag('drop',grid(),d,40,250);await sleep(75);assert.deepEqual(await snapshot(),before)
  }
  const ptr=(type,x,y)=>{const e=new MouseEvent(type,{bubbles:true,cancelable:true,clientX:x,clientY:y,button:0});Object.defineProperties(e,{pointerType:{value:'touch'},pointerId:{value:88},isPrimary:{value:true}});tile().dispatchEvent(e)}
  hit=tile();ptr('pointerdown',40,150);await sleep(380);hit=grid();ptr('pointermove',40,250);await until(()=>document.querySelector('.desktop-icon-drag-ghost'),'touch ghost');ptr('pointercancel',40,250);await until(()=>!document.querySelector('.desktop-icon-drag-ghost'),'cancel ghost cleared');assert.deepEqual(await snapshot(),before)
 })

 await test('Manual desktop drag refuses a newer durable moved row without erasing name, star or slots',async()=>{
  await sort('Manual');const stale=module.get(first.id),external={...stale,name:'External durable name',star:true};await module.db.entries.put(external)
  assert.equal(module.get(first.id).name,stale.name);const otherBefore=await module.db.entries.get(second.id)
  hit=grid();const d=dt();drag('dragstart',tile(),d);drag('drop',grid(),d,40,250);await until(()=>document.querySelector('#toast').textContent.includes('Nothing was moved'),'drag CAS refusal')
  await module.flushWrites();const actual=await module.db.entries.get(first.id);assert.deepEqual(await module.db.entries.get(second.id),otherBefore);console.log('DESKTOP_SLOT_STALE_DURABLE',JSON.stringify({stale,external,actual,otherUnchanged:true}));assert.deepEqual(actual,external)
  await module.db.entries.put(stale)
 })
 await test('Occupied positional swap refuses newer peer; new, moved, trashed siblings and stale sort cause atomic refusal',async()=>{
  // Reset only synthetic fixture slots to make the occupied-target scenario
  // independent of the previous positive drag and stale-moved-row case.
  await module.put({...module.get(first.id),slot:0},{...module.get(second.id),slot:3});await module.flushWrites();hit=grid()
  const before=await snapshot(),peer={...before[1],star:true},pref=await module.db.preferences.get('prefs');assert.deepEqual(before.map(x=>x.slot),[0,3])
  const refusal=async(y)=>{const toast=document.querySelector('#toast');toast.textContent='';toast.hidden=true;const d=dt();drag('dragstart',tile(),d);assert.ok(d.types.length,'actual drag payload exists');drag('drop',grid(),d,40,y);await until(()=>!toast.hidden&&toast.textContent.includes('Nothing was moved'),'new visible stale placement refusal',10000);await module.flushWrites()}
  await module.db.entries.put(peer);await refusal(150);assert.deepEqual(await module.db.entries.get(first.id),before[0]);assert.deepEqual(await module.db.entries.get(second.id),peer);console.log('DESKTOP_SLOT_REFUSED_PEER',JSON.stringify({peer,actual:await module.db.entries.get(second.id)}));await module.db.entries.put(before[1])
  const extra={...module.fresh('folder','','Extra durable'),id:'extra-durable-slot',slot:10};await module.db.entries.put(extra);await refusal(250);assert.deepEqual(await snapshot(),before);assert.deepEqual(await module.db.entries.get(extra.id),extra);console.log('DESKTOP_SLOT_REFUSED_NEW',JSON.stringify(extra));await module.db.entries.delete(extra.id)
  const moved={...before[1],parentId:first.id};await module.db.entries.put(moved);await refusal(250);assert.deepEqual(await module.db.entries.get(first.id),before[0]);assert.deepEqual(await module.db.entries.get(second.id),moved);console.log('DESKTOP_SLOT_REFUSED_MOVED',JSON.stringify(moved));await module.db.entries.put(before[1])
  const trashed={...before[1],trash:Date.now()};await module.db.entries.put(trashed);await refusal(250);assert.deepEqual(await module.db.entries.get(first.id),before[0]);assert.deepEqual(await module.db.entries.get(second.id),trashed);console.log('DESKTOP_SLOT_REFUSED_TRASHED',JSON.stringify(trashed));await module.db.entries.put(before[1])
  await module.db.preferences.put({...pref,sort:'Name'});await refusal(250);assert.deepEqual(await snapshot(),before);assert.deepEqual(await module.db.preferences.get('prefs'),{...pref,sort:'Name'});await module.db.preferences.put(pref);console.log('SLOT_PEER_NEW_MOVED_TRASHED_SORT_REFUSED')
 })
}catch(e){console.error(e);results.push({name:'Setup',status:'FAIL',error:String(e.stack||e)})}finally{
 module?.db.close();dom.window.close();await rm(bundleDir,{recursive:true,force:true})
 const failed=results.filter(x=>x.status==='FAIL').length;console.log(JSON.stringify({results,passed:results.length-failed,failed},null,2));process.exit(failed?1:0)
}
