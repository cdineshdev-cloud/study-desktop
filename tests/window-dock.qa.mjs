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
async function click(label,scope=document){const b=await until(()=>{const x=button(label,scope);return x&&!x.disabled&&x},label);b.click();await sleep(45)}
async function menu(label){const item=await until(()=>[...document.querySelectorAll('[role=menuitem]')].find(el=>el.textContent===label),label);item.click();await sleep(45)}
const dialog=()=>document.querySelector('dialog[open]')
function setValue(input,value){const proto=input.tagName==='TEXTAREA'?dom.window.HTMLTextAreaElement.prototype:dom.window.HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(proto,'value').set.call(input,value);input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}))}
async function submit(text){const d=await until(dialog,'dialog');const b=await until(()=>[...d.querySelectorAll('button')].find(x=>x.textContent===text&&!x.disabled),text);b.click();await sleep(60)}
async function create(kind,name,root=false){
 await sleep(250)
 const parent=root?document:await until(active,'active folder')
 await click(root?'Create or manage desktop':'Create item',parent)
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
async function backupPanel(){await click('Create or manage desktop');await menu('Backup & Restore');await until(dialog,'backup panel')}
try{
 console.log('Bundling actual React application and store')
 await build({stdin:{contents:"import './src/main';export * from './src/store';export * from './src/drafts';",resolveDir:checkout,loader:'tsx',sourcefile:'qa-app-entry.tsx'},platform:'node',format:'esm',bundle:true,outfile:target,jsx:'automatic',logLevel:'error'})
 module=await import(pathToFileURL(target).href)
 let alpha, beta, folder, child, normal
 await test('Desktop maximize uses full window, toggle Dock does not change inline geometry',async()=>{
  await until(()=>button('Create or manage desktop'),'desktop ready')
  await create('Note','Alpha',true);alpha=await until(()=>[...module.items.values()].find(x=>x.name==='Alpha'),'alpha')
  const e=await until(editor,'alpha editor'); e.commands.setContent('<p>தமிழ் alpha draft</p>',{emitUpdate:true})
  const w=await until(active,'alpha window')
  const saved={width:w.style.width,height:w.style.height,left:w.style.left,top:w.style.top}
  set('innerWidth',700);set('innerHeight',430);dom.window.innerWidth=700;dom.window.innerHeight=430;window.dispatchEvent(new Event('resize'));await sleep(45)
  assert.ok(parseFloat(w.style.left)+parseFloat(w.style.width)<=700);assert.ok(parseFloat(w.style.top)+parseFloat(w.style.height)<=430)
  assert.ok(parseFloat(w.style.width)>0&&parseFloat(w.style.height)>0)
  set('innerWidth',1280);set('innerHeight',800);dom.window.innerWidth=1280;dom.window.innerHeight=800;window.dispatchEvent(new Event('resize'));await sleep(45)
  assert.deepEqual({width:w.style.width,height:w.style.height,left:w.style.left,top:w.style.top},saved)
  await click('Maximize / restore window',w)
  assert.equal(w.style.height,'100%');assert.equal(w.style.width,'100%');assert.equal(w.style.left,'0px')
  assert.equal(document.querySelector('#dock').hidden,true)
  const geometry=w.getAttribute('style');await click('Show open windows',document.querySelector('#dock-shell'))
  assert.equal(document.querySelector('#dock').hidden,false);assert.equal(w.getAttribute('style'),geometry)
  window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));await sleep(40)
  assert.equal(document.querySelector('#dock').hidden,true);assert.equal(w.getAttribute('style'),geometry)
  await click('Show open windows',document.querySelector('#dock-shell'));await click('Show desktop',document.querySelector('#dock'))
  assert.equal(active(),null);assert.equal(document.querySelectorAll('[data-win]').length,1)
 })
 await test('Mobile Back and explicit Minimize reveal desktop while preserving an open draft',async()=>{
  phoneMode=true;set('innerWidth',390);set('innerHeight',844);dom.window.innerWidth=390;dom.window.innerHeight=844;window.dispatchEvent(new Event('resize'));await sleep(40)
  await click('Show Alpha',document.querySelector('#dock'));const a=await until(active,'alpha restored');assert.equal(a.getAttribute('aria-label'),'Alpha')
  assert.equal(document.querySelector('#dock').hidden,true)
  await click('Show open windows',a.querySelector('header'));assert.equal(document.querySelector('#dock').hidden,false)
  await click('Hide open windows',document.querySelector('#dock'));assert.equal(document.querySelector('#dock').hidden,true)
  await click('Back',a.querySelector('header'));assert.equal(active(),null);assert.equal(document.querySelectorAll('[data-win]').length,1)
  await click('Show Alpha',document.querySelector('#dock'));const restored=await until(active,'alpha restored');assert.match((await until(editor,'alpha editor')).getHTML(),/தமிழ் alpha draft/)
  const min=restored.querySelector('.phone-minimize');assert.ok(min);min.click();await sleep(50);assert.equal(active(),null);assert.equal(document.querySelectorAll('[data-win]').length,1)
  await create('Note','Beta',true);beta=await until(()=>[...module.items.values()].find(x=>x.name==='Beta'),'beta')
  const e=await until(editor,'beta editor');e.commands.setContent('<p>Beta content</p>',{emitUpdate:true})
  assert.equal(document.querySelectorAll('[data-win]').length,2)
  await click('Show open windows',active().querySelector('header'));await click('Show Alpha',document.querySelector('#dock'))
  assert.match((await until(editor,'alpha editor re-opened')).getHTML(),/தமிழ் alpha draft/)
  assert.equal(document.querySelectorAll('.window:not([hidden])').length,1);assert.equal(document.querySelectorAll('[data-win]').length,2)
  await click('Show open windows',active().querySelector('header'));await click('Show Beta',document.querySelector('#dock'))
  assert.match((await until(editor,'beta editor re-opened')).getHTML(),/Beta content/)
  await until(()=>module.get(alpha.id).html?.includes('தமிழ் alpha draft'),'alpha autosave');await until(()=>module.get(beta.id).html?.includes('Beta content'),'beta autosave')
  await click('Back',active().querySelector('header'));assert.equal(active(),null)
 })
 await test('Mobile nested folders have independent Open in New Window; normal tap continues same window',async()=>{
  await create('Folder','Parent',true);folder=[...module.items.values()].find(x=>x.name==='Parent')
  await click('Parent — Folder');assert.equal((await until(active,'parent window')).getAttribute('aria-label'),'Parent')
  await create('Folder','Child');child=[...module.items.values()].find(x=>x.name==='Child');assert.equal(child.parentId,folder.id)
  await create('Folder','Normal');normal=[...module.items.values()].find(x=>x.name==='Normal');assert.equal(normal.parentId,folder.id)
  const count=document.querySelectorAll('[data-win]').length
  await click('Normal — Folder',active());assert.equal((await until(active,'normal')).getAttribute('aria-label'),'Normal');assert.equal(document.querySelectorAll('[data-win]').length,count)
  await click('Back',active().querySelector('header'));assert.equal((await until(active,'parent')).getAttribute('aria-label'),'Parent')
  await click('Actions for Child',active());await menu('Open in New Window');assert.equal((await until(active,'child')).getAttribute('aria-label'),'Child');assert.equal(document.querySelectorAll('[data-win]').length,count+1)
  await click('Show open windows',active().querySelector('header'));await click('Show Parent',document.querySelector('#dock'))
  assert.equal((await until(active,'parent')).getAttribute('aria-label'),'Parent');assert.equal(document.querySelectorAll('[data-win]').length,count+1)
  await click('Show open windows',active().querySelector('header'));await click('Show Child',document.querySelector('#dock'))
  const c=await until(active,'child');await click('Close window',c.querySelector('header'));await until(()=>!c.isConnected,'child explicitly closed');assert.equal(document.querySelectorAll('[data-win]').length,count)
 })
 await test('Mobile Back to a separately open history folder raises it without losing either window; normal Back/Forward still works',async()=>{
  const parent=await until(active,'parent active');assert.equal(parent.getAttribute('aria-label'),'Parent')
  await click('Normal — Folder',parent)
  assert.equal((await until(active,'normal active')).getAttribute('aria-label'),'Normal')
  active().querySelector('.phone-minimize').click();await sleep(50)
  assert.equal(active(),null);const count=document.querySelectorAll('[data-win]').length
  await click('Parent — Folder')
  await until(()=>active()?.getAttribute('aria-label')==='Parent','second parent window')
  assert.equal(document.querySelectorAll('[data-win]').length,count+1)
  await click('Show open windows',active().querySelector('header'));await click('Show Normal',document.querySelector('#dock'))
  await until(()=>active()?.getAttribute('aria-label')==='Normal','restore normal window')
  await click('Back',active().querySelector('header'))
  await until(()=>active()?.getAttribute('aria-label')==='Parent','existing parent raised')
  assert.equal(document.querySelectorAll('[data-win]').length,count+1)
  const parentWindow=active();await click('Close window',parentWindow.querySelector('header'));await until(()=>!parentWindow.isConnected,'separate parent closed')
  await click('Show open windows',active().querySelector('header'));await click('Show Normal',document.querySelector('#dock'))
  await click('Back',active().querySelector('header'));await until(()=>active()?.getAttribute('aria-label')==='Parent','regular history back')
  await click('Forward',active().querySelector('.finder-breadcrumb'));await until(()=>active()?.getAttribute('aria-label')==='Normal','regular history forward')
  await click('Back',active().querySelector('header'));await until(()=>active()?.getAttribute('aria-label')==='Parent','return to parent')
  assert.equal(document.querySelectorAll('[data-win]').length,count)
 })
 await test('Mobile corner gesture opens mirrored recent-window fan, switches without closing, and all-windows fallback works',async()=>{
  const synth=(el,type,x,y,id=7)=>{const ev=new MouseEvent(type,{bubbles:true,cancelable:true,clientX:x,clientY:y,button:0});Object.defineProperty(ev,'pointerId',{value:id});Object.defineProperty(ev,'pointerType',{value:'touch'});el.dispatchEvent(ev)}
  assert.ok(active());const initialCount=document.querySelectorAll('[data-win]').length;
  const left=document.getElementById('corner-left'),right=document.getElementById('corner-right');assert.ok(left&&right)
  const area=active().querySelector('.panel');synth(area,'pointerdown',10,800);synth(area,'pointerup',60,740);await sleep(40);assert.equal(document.querySelector('.corner-switcher'),null)
  synth(left,'pointerdown',12,824);synth(left,'pointerup',14,831);await sleep(40);assert.equal(document.querySelector('.corner-switcher'),null)
  synth(left,'pointerdown',12,824);synth(left,'pointerup',70,770);await until(()=>document.querySelector('.corner-switcher.corner-left'),'left fan');
  assert.equal(left.getAttribute('aria-expanded'),'true');assert.ok(button('All open windows',document.querySelector('.corner-switcher')))
  await click('Show Alpha',document.querySelector('.corner-switcher'));assert.equal((await until(active,'alpha restored')).getAttribute('aria-label'),'Alpha');assert.match((await until(editor,'alpha editor')).getHTML(),/தமிழ் alpha draft/);assert.equal(document.querySelectorAll('[data-win]').length,initialCount);assert.equal(document.querySelector('.corner-switcher'),null)
  synth(right,'pointerdown',376,825);synth(right,'pointerup',318,770);await until(()=>document.querySelector('.corner-switcher.corner-right'),'right fan');
  await click('All open windows',document.querySelector('.corner-switcher'));assert.equal(document.querySelector('.corner-switcher'),null);assert.equal(document.querySelector('#dock').hidden,false)
  window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));await sleep(50);assert.equal(document.querySelector('#dock').hidden,true)
  await sleep(530);await click('Quick windows (left corner)');assert.ok(document.querySelector('.corner-switcher.corner-left'));await click('Close quick windows',document.querySelector('.corner-switcher'));assert.equal(document.querySelector('.corner-switcher'),null)
 })
}finally{
 module?.db.close();dom.window.close();await rm(bundleDir,{recursive:true,force:true})
 const failed=results.filter(x=>x.status==='FAIL').length
 console.log(JSON.stringify({environment:'Actual React UI + jsdom/fake-indexeddb; synthetic origin and files only',results,passed:results.length-failed,failed},null,2))
 if(failed)process.exitCode=1
 // Application export uses 30s Blob cleanup; synthetic process can end now.
 process.exit(failed?1:0)
}
