/** Mounted regression: delayed clipboard lifecycle + selection ABA guards. Synthetic jsdom and isolated IndexedDB, not native OS clipboard proof. */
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
for(const k of ['HTMLElement','HTMLInputElement','HTMLTextAreaElement','HTMLSelectElement','SVGElement','InputEvent','HTMLButtonElement','Element','Text','Node','DOMParser','MutationObserver','CustomEvent','Event','MouseEvent','KeyboardEvent','Range','Selection','FormData','DOMRect','HTMLDialogElement'])set(k,dom.window[k])
for(const k of ['getSelection','getComputedStyle','requestAnimationFrame','cancelAnimationFrame'])set(k,dom.window[k].bind(dom.window))
for(const k of ['indexedDB','IDBKeyRange','IDBCursor','IDBDatabase','IDBIndex','IDBObjectStore','IDBRequest','IDBTransaction','IDBOpenDBRequest'])set(k,fake[k])
Object.defineProperty(navigator,'locks',{value:{request:(_name,_opts,fn)=>Promise.resolve(fn({name:_name}))}})
dom.window.HTMLElement.prototype.scrollIntoView=function(){}
if(!dom.window.Range.prototype.getClientRects)dom.window.Range.prototype.getClientRects=function(){return []}
if(!dom.window.Range.prototype.getBoundingClientRect)dom.window.Range.prototype.getBoundingClientRect=function(){return new DOMRect()}
if(!dom.window.document.elementFromPoint)dom.window.document.elementFromPoint=()=>document.body
if(!dom.window.HTMLDialogElement.prototype.showModal)dom.window.HTMLDialogElement.prototype.showModal=function(){this.setAttribute('open','')}
if(!dom.window.HTMLDialogElement.prototype.close)dom.window.HTMLDialogElement.prototype.close=function(){this.removeAttribute('open');this.dispatchEvent(new Event('close'))}
set('ClipboardEvent',class extends dom.window.Event{constructor(type,opts){super(type,opts)}})
set('FileReader',class{ async readAsDataURL(blob){try{this.result='data:'+blob.type+';base64,'+Buffer.from(await blob.arrayBuffer()).toString('base64');this.onload?.()}catch(e){this.error=e;this.onerror?.()}}})
const bundleDir=await mkdtemp(join(tmpdir(),'study-editor-qa-'))
const checkout=resolve(dirname(fileURLToPath(import.meta.url)),'..')
const target=join(bundleDir,'app.mjs')
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
const until=async(fn,ms=15000)=>{const start=Date.now();while(Date.now()-start<ms){const result=fn();if(result)return result;await sleep(20)}throw Error('Timed out waiting for condition')}
let module,root
const results=[]
async function test(name,fn){console.log('RUN',name);try{await fn();results.push({name,status:'PASS'})}catch(e){results.push({name,status:'FAIL',error:e.stack||String(e)})}}
try{
 console.log('Bundling shared editor')
 await build({stdin:{contents:"export {default as Context} from './src/desktop/app-context-fallback';export {default as RichEditor} from './src/shared/editor/editor';export {StickyFormat} from './src/features/sticky/sticky-collection';export * from './src/desktop/clipboard';export {Rich} from './src/shared/common';export * from './src/storage/store';export {createRoot} from 'react-dom/client';export {createElement} from 'react';",resolveDir:checkout,loader:'tsx',sourcefile:'qa-entry.tsx'},platform:'node',format:'esm',bundle:true,outfile:target,jsx:'automatic',logLevel:'error'})
 module=await import(pathToFileURL(target).href)
 const {createRoot,createElement,RichEditor,StickyFormat,Rich,put,fresh,db,patch,flushWrites,get,saveAsset,makeBackup}=module
 await module.init()
 const note= fresh('note','','Note QA');const deck=fresh('deck','','Deck QA');const card=fresh('card',deck.id,'Card QA')
 const initial='<p>தமிழ் <strong>bold</strong></p><pre><code class="language-js">let x = &lt;2;\n  next()</code></pre><figure data-src="https://www.youtube.com/watch?v=abcdefghijk" data-media="youtube"></figure>'
 await put({...note,html:initial},deck,card)
 root=createRoot(document.getElementById('root'))
 let latest=''
 const render=(key,html)=>root.render(createElement(RichEditor,{key,initial:html,toolbarMode:key==='card'?'basic':'full',onChange:h=>latest=h}))
 const button=label=>document.querySelector('button[aria-label="'+label+'"]')
 const surface=()=>document.querySelector('.editor.tiptap[contenteditable="true"]')
 const click=async label=>{const b=await until(()=>{const el=button(label);return el&&!el.disabled&&el});b.dispatchEvent(new MouseEvent('mousedown',{bubbles:true,cancelable:true}));b.click();await sleep(40)}
 const selectText=async()=>{const el=surface(),first=el?.querySelector('p');assert.ok(first);const range=document.createRange();range.selectNodeContents(first);const sel=window.getSelection();sel.removeAllRanges();sel.addRange(range);el.focus();document.dispatchEvent(new Event('selectionchange'));await sleep(100)}



 const notes=async(key,html,props={})=>{const previous=surface();root.render(createElement(RichEditor,{key,initial:html,toolbarMode:'notes',onChange:h=>latest=h,...props}));return await until(()=>surface()&&surface()!==previous&&surface().editor&&!surface().editor.isDestroyed&&surface().textContent.includes(html.replace(/<[^>]*>/g,''))&&surface())}
 const marksFor=(ed,token)=>{const rows=[];ed.state.doc.descendants(n=>{if(n.isText&&n.text.includes(token))rows.push(n.marks.map(m=>m.type.name))});assert.equal(rows.length,1,token+' exact unique text run '+JSON.stringify(rows));return rows[0]}
 const position=async(ed,from,to)=>{ed.commands.setTextSelection({from,to});await sleep(50);assert.equal(ed.state.selection.from,from);assert.equal(ed.state.selection.to,to)}
 const pasteEvent=(html,text='',files=[])=>{const ev=new Event('paste',{cancelable:true});Object.defineProperty(ev,'clipboardData',{value:{files,getData:kind=>kind==='text/html'?html:kind==='text/plain'?text:''}});return ev}

 for(const eventName of ['blur','pagehide','visibilitychange','selection-only-ABA','fresh','same-range']){
 await test('mounted toolbar delayed paste '+eventName,async()=>{
  const el=await notes('toolbar-'+eventName,'<p>Alpha Beta Gamma</p>'),ed=el.editor;ed.commands.focus();await sleep(80)
  let release;Object.defineProperty(navigator,'clipboard',{configurable:true,value:{readText:()=>new Promise(r=>release=r)}})
  await position(ed,1,6);await click('Paste text');await until(()=>release)
  if(eventName==='selection-only-ABA'){await position(ed,7,11);await position(ed,1,6)}
  else if(eventName==='visibilitychange'){Object.defineProperty(document,'visibilityState',{configurable:true,value:'hidden'});document.dispatchEvent(new Event(eventName));Object.defineProperty(document,'visibilityState',{configurable:true,value:'visible'});document.dispatchEvent(new Event(eventName))}
  else if(eventName==='same-range'){document.dispatchEvent(new Event('selectionchange'));document.dispatchEvent(new Event('selectionchange'))}
  else if(eventName!=='fresh') window.dispatchEvent(new Event(eventName))
  const before=ed.getHTML();release(['fresh','same-range'].includes(eventName)?'FRESH':'STALE');await sleep(100)
  console.log('TOOLBAR',eventName,JSON.stringify({before,after:ed.getHTML()}))
  assert.equal(ed.getHTML(),['fresh','same-range'].includes(eventName)?'<p>FRESH Beta Gamma</p>':before)
 })
 }
 root.render(createElement('div',null,createElement('input',{type:'text',id:'field',defaultValue:'Alpha Beta Gamma'}),createElement(module.Context)))
 const field=await until(()=>document.getElementById('field'));await sleep(100)
 for(const eventName of ['blur','pagehide','visibilitychange','selection-only-ABA','fresh','same-range']){
 await test('mounted context field delayed paste '+eventName,async()=>{
  field.value='Alpha Beta Gamma';field.focus();field.setSelectionRange(0,5)
  let release;Object.defineProperty(navigator,'clipboard',{configurable:true,value:{readText:()=>new Promise(r=>release=r)}})
  const native=new MouseEvent('contextmenu',{bubbles:true,cancelable:true,button:2,clientX:30,clientY:30});field.dispatchEvent(native);assert.equal(native.defaultPrevented,false);field.dispatchEvent(new KeyboardEvent('keydown',{key:'F10',shiftKey:true,bubbles:true,cancelable:true}))
  const b=await until(()=>[...document.querySelectorAll('[role=menuitem]')].find(x=>x.textContent==='Paste'));b.click();await until(()=>release)
  await sleep(100)
  assert.equal(document.activeElement,field);assert.equal(field.selectionStart,0);assert.equal(field.selectionEnd,5)
  if(eventName==='selection-only-ABA'){field.setSelectionRange(6,10);document.dispatchEvent(new Event('selectionchange'));field.setSelectionRange(0,5);document.dispatchEvent(new Event('selectionchange'))}
  else if(eventName==='visibilitychange'){Object.defineProperty(document,'visibilityState',{configurable:true,value:'hidden'});document.dispatchEvent(new Event(eventName));Object.defineProperty(document,'visibilityState',{configurable:true,value:'visible'});document.dispatchEvent(new Event(eventName))}
  else if(eventName==='same-range'){field.dispatchEvent(new Event('select',{bubbles:true}));document.dispatchEvent(new Event('selectionchange'));field.dispatchEvent(new Event('selectionchange',{bubbles:true}))}
  else if(eventName!=='fresh') window.dispatchEvent(new Event(eventName))
  release(['fresh','same-range'].includes(eventName)?'FRESH':'STALE');await sleep(100);console.log('FIELD',eventName,field.value)
  assert.equal(field.value,['fresh','same-range'].includes(eventName)?'FRESH Beta Gamma':'Alpha Beta Gamma')
 })
 }
}finally{root?.unmount();module?.db?.close();dom.window.close();await rm(bundleDir,{recursive:true,force:true})}
console.log(JSON.stringify(results,null,2));process.exit(results.every(r=>r.status==='PASS')?0:1)
