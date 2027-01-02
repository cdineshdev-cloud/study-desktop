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
 await build({stdin:{contents:"import './src/app/main';export * from './src/storage/store';export * from './src/shared/editor/drafts';",resolveDir:checkout,loader:'tsx',sourcefile:'qa-app-entry.tsx'},platform:'node',format:'esm',bundle:true,outfile:target,jsx:'automatic',logLevel:'error'})
 module=await import(pathToFileURL(target).href)
 let alpha, beta, folder, child, normal
 await test('Dock context menu acts on exact window, keyboard escapes and show desktop preserves all',async()=>{
  await until(()=>document.querySelector('#desktop .finder-desktop[role="region"]'),'desktop ready')
  await create('Note','Alpha',true);alpha=await until(()=>[...module.items.values()].find(x=>x.name==='Alpha'),'alpha');await until(editor,'alpha editor');await click('Minimize window',active())
  await create('Note','Beta',true);beta=await until(()=>[...module.items.values()].find(x=>x.name==='Beta'),'beta');await legacyReady();const ed=await until(editor,'beta editor');ed.commands.setContent('<p>தமிழ் draft</p>',{emitUpdate:true})
  const dock=()=>document.querySelector('#dock'),icon=label=>button('Show '+label,dock()),context=()=>document.querySelector('.dock-context-menu'),ctxItem=label=>[...context()?.querySelectorAll('[role=menuitem]')??[]].find(x=>x.textContent===label)
  const rightclick=target=>target.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,button:2,clientX:1278,clientY:798}))
  rightclick(icon('Alpha'));await until(context,'Alpha Dock menu');assert.equal(active().getAttribute('aria-label'),'Beta');assert.equal(context().getAttribute('aria-label'),'Window actions for Alpha');assert.ok(ctxItem('Restore window'));assert.ok(ctxItem('Maximize window'));assert.ok(ctxItem('Open containing folder'));assert.ok(ctxItem('Show Desktop / Beta'));assert.ok(ctxItem('Close window'))
  assert.equal(icon('Alpha').getAttribute('aria-expanded'),'true');assert.equal(document.activeElement,ctxItem('Restore window'));assert.equal(context().dataset.overlayPositioned,'true');assert.match(context().style.transform,/clamp/);assert.ok(Number.isFinite(parseFloat(context().style.getPropertyValue('--overlay-request-x')))&&Number.isFinite(parseFloat(context().style.getPropertyValue('--overlay-request-y'))))
  document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true,cancelable:true}));assert.equal(document.activeElement,ctxItem('Maximize window'))
  document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));await until(()=>!context(),'menu dismissed');assert.equal(document.activeElement,icon('Alpha'));assert.equal(document.querySelector('.dock-tooltip')?.textContent,'Alpha')
  // Keyboard focus remains on Alpha while the mouse enters Beta. Native
  // regression previously rendered both portalled tooltips simultaneously.
  const mouse=(el,type,relatedTarget)=>{const ev=new MouseEvent(type,{bubbles:true,cancelable:true,relatedTarget});Object.defineProperty(ev,'pointerType',{value:'mouse'});el.dispatchEvent(ev)}
  const tooltipText=()=>[...document.querySelectorAll('.dock-tooltip')].map(x=>x.textContent)
  await until(()=>tooltipText().length===1&&tooltipText()[0]==='Alpha','focused Tooltip Alpha')
  mouse(icon('Beta'),'pointerover',document.body);await until(()=>tooltipText().length===1&&tooltipText()[0]==='Beta','hover wins over focus');assert.equal(document.activeElement,icon('Alpha'))
  mouse(icon('Beta'),'pointerout',document.body);await until(()=>tooltipText().length===1&&tooltipText()[0]==='Alpha','focus tooltip returns after hover')
  mouse(icon('Beta'),'pointerover',document.body);await until(()=>tooltipText()[0]==='Beta','hover again')
  icon('Beta').focus();icon('Alpha').focus();await until(()=>tooltipText().length===1&&tooltipText()[0]==='Alpha','keyboard focus wins after hover')
  const move=new MouseEvent('pointermove',{bubbles:true,cancelable:true});Object.defineProperties(move,{pointerType:{value:'mouse'},movementX:{value:2}});icon('Beta').dispatchEvent(move);await until(()=>tooltipText().length===1&&tooltipText()[0]==='Beta','actual mouse movement retakes tooltip')
  mouse(icon('Beta'),'pointerout',document.body);await until(()=>tooltipText().length===1&&tooltipText()[0]==='Alpha','focused tooltip retained after pointer leaves');assert.equal(document.activeElement,icon('Alpha'))

  icon('Alpha').dispatchEvent(new KeyboardEvent('keydown',{key:'F10',shiftKey:true,bubbles:true,cancelable:true}));await until(context,'keyboard menu');ctxItem('Restore window').click();await until(()=>active()?.getAttribute('aria-label')==='Alpha','restore selected window');assert.equal(document.querySelectorAll('[data-win]').length,2)
  rightclick(icon('Alpha'));await until(context,'menu');ctxItem('Maximize window').click();await until(()=>active()?.classList.contains('maximized'),'maximized Alpha');assert.equal(active().style.width,'100%')
  if(document.querySelector('#dock[hidden]'))await click('Show open windows',document.querySelector('#dock-shell'));rightclick(icon('Alpha'));await until(context,'maximized menu');ctxItem('Restore window size').click();await until(()=>!active()?.classList.contains('maximized'),'restored size')
  const betaWin=()=>document.querySelector('[data-entry-id="'+beta.id+'"]'),previous=(await module.db.entries.get(beta.id)).html
  const confirm=window.confirm;let asked=0;window.confirm=()=>{asked++;return false}
  try{rightclick(icon('Beta'));await until(context,'dirty Beta menu');ctxItem('Close window').click();await until(()=>asked===1&&!context(),'refused dirty close');assert.equal((await module.db.entries.get(beta.id)).html,previous);assert.match(betaWin().querySelector('.editor.tiptap').editor.getHTML(),/தமிழ் draft/);assert.equal(document.querySelectorAll('[data-win]').length,2)}finally{window.confirm=confirm}
  await click('Show Beta',dock());await saveLegacy(active());assert.match((await module.db.entries.get(beta.id)).html,/தமிழ் draft/);await click('Show Alpha',dock())
  rightclick(icon('Beta'));await until(context,'Beta menu');ctxItem('Close window').click();await until(()=>document.querySelectorAll('[data-win]').length===1,'only Beta closed');assert.equal(active().getAttribute('aria-label'),'Alpha')
  // Reopen Beta and preserve both logical windows on Desktop action.
  button('Beta — Note').dispatchEvent(new MouseEvent('dblclick',{bubbles:true,cancelable:true,detail:2}));await until(()=>active()?.getAttribute('aria-label')==='Beta','beta reopened');assert.match((await until(editor,'beta editor')).getHTML(),/தமிழ் draft/)
  await click('Show desktop',document.querySelector('#dock-shell'));assert.equal(active(),null);assert.equal(document.querySelectorAll('[data-win]').length,2);assert.equal(dock().hidden,false)
  await click('Show Beta',dock());assert.equal(active().getAttribute('aria-label'),'Beta');assert.equal(document.querySelectorAll('[data-win]').length,2)
  phoneMode=true;set('innerWidth',390);set('innerHeight',844);window.dispatchEvent(new Event('resize'));await sleep(50);await click('Show open windows',document.querySelector('#dock-shell'))
  const synth=(el,type,x,y)=>{const ev=new MouseEvent(type,{bubbles:true,cancelable:true,clientX:x,clientY:y,button:0});Object.defineProperties(ev,{pointerId:{value:7},pointerType:{value:'touch'},isPrimary:{value:true}});el.dispatchEvent(ev)}
  let a=icon('Alpha');synth(a,'pointerdown',30,800);synth(a,'pointermove',65,800);await sleep(600);assert.equal(context(),null);synth(a,'pointercancel',65,800)
  synth(a,'pointerdown',30,800);await until(context,'long press menu');assert.equal(context().getAttribute('aria-label'),'Window actions for Alpha');assert.equal(ctxItem('Maximize window'),undefined);synth(a,'pointerup',30,800);a.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true,detail:1}));await sleep(45);assert.equal(active().getAttribute('aria-label'),'Beta')
  document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));await until(()=>!context(),'mobile menu dismissed');assert.equal(document.activeElement,a);assert.equal(document.querySelector('.dock-tooltip'),null)
  await click('Show desktop',document.querySelector('#dock-shell'));assert.equal(active(),null);assert.equal(document.querySelectorAll('[data-win]').length,2);assert.equal(dock().hidden,false);await click('Show Alpha',dock());assert.equal(active().getAttribute('aria-label'),'Alpha')
 })
 await test('Touch outside Dock context dismisses menu without closing underlying active window',async()=>{
  assert.equal(active()?.getAttribute('aria-label'),'Alpha')
  await click('Show open windows',document.querySelector('#dock-shell'))
  const context=()=>document.querySelector('.dock-context-menu')
  const b=button('Show Beta',document.querySelector('#dock'))
  const dispatch=(el,type,id,x,y)=>{const ev=new MouseEvent(type,{bubbles:true,cancelable:true,clientX:x,clientY:y,button:0,detail:type==='click'?1:0});Object.defineProperties(ev,{pointerId:{value:id},pointerType:{value:'touch'},isPrimary:{value:true}});el.dispatchEvent(ev)}
  dispatch(b,'pointerdown',21,30,800);await until(context,'Beta Dock touch context menu')
  dispatch(b,'pointerup',21,30,800);dispatch(b,'click',21,30,800);assert.equal(active()?.getAttribute('aria-label'),'Alpha')
  const close=active().querySelector('button.phone[aria-label="Close window"]')
  // jsdom has no layout hit-testing. Route the tap to the real dismissal
  // surface if present; otherwise the underlying mobile Close button.
  const dismiss=document.querySelector('.dock-menu-dismiss-shield')||close
  dispatch(dismiss,'pointerdown',22,375,25);await sleep(30)
  dispatch(dismiss,'pointerup',22,375,25);dispatch(dismiss,'click',22,375,25)
  await until(()=>!context(),'outside touch dismissed')
  await sleep(80)
  assert.equal(document.querySelectorAll('[data-win]').length,2,'dismissal must not close or otherwise activate the underlying window')
  assert.equal(active()?.getAttribute('aria-label'),'Alpha')
  assert.equal(document.querySelector('#dock').hidden,true,'outside tap hides the mobile Dock')
  dispatch(close,'pointerdown',23,375,25);dispatch(close,'pointerup',23,375,25);dispatch(close,'click',23,375,25)
  await until(()=>document.querySelectorAll('[data-win]').length===1,'fresh deliberate Close still works')
  assert.equal(document.querySelector('[data-win]').getAttribute('aria-label'),'Beta','other logical window retained')
  if(document.querySelector('#dock[hidden]'))await click('Show open windows',document.querySelector('#dock-shell'));await click('Show Beta',document.querySelector('#dock'));assert.equal(active()?.getAttribute('aria-label'),'Beta')
 })

}finally{
 module?.db.close();dom.window.close();await rm(bundleDir,{recursive:true,force:true})
 const failed=results.filter(x=>x.status==='FAIL').length
 console.log(JSON.stringify({environment:'Actual React UI + jsdom/fake-indexeddb; synthetic origin and files only',results,passed:results.length-failed,failed},null,2))
 if(failed)process.exitCode=1
 // Application export uses 30s Blob cleanup; synthetic process can end now.
 process.exit(failed?1:0)
}
