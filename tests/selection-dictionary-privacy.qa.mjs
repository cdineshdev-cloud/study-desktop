/** Mounted app-selected meaning privacy and cancellation regression. Mocked service and isolated fake IndexedDB only. */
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
for(const k of ['HTMLElement','HTMLInputElement','HTMLTextAreaElement','HTMLSelectElement','Element','Text','Node','DOMParser','MutationObserver','CustomEvent','Event','MouseEvent','KeyboardEvent','Range','Selection','FormData','DOMRect','HTMLDialogElement'])set(k,dom.window[k])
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
 await build({stdin:{contents:"export {default as Context} from './src/desktop/app-context-fallback';export {openSelectionDictionary} from './src/shared/selection-dictionary-dialog';export {createRoot} from 'react-dom/client';export {createElement} from 'react';export * from './src/storage/store';",resolveDir:checkout,loader:'tsx',sourcefile:'qa-entry.tsx'},platform:'node',format:'esm',bundle:true,outfile:target,jsx:'automatic',logLevel:'error'})
 module=await import(pathToFileURL(target).href)
 const {createRoot,createElement:h,Context}=module
 await module.init()
 const stored=async()=>Object.fromEntries(await Promise.all(module.db.tables.map(async table=>[table.name,await table.toArray()])))
 const before=await stored();const localBefore=Object.fromEntries(Object.entries(localStorage));let calls=[],pending
 global.fetch=(url,options)=>{calls.push({url:String(url),options});return new Promise(resolve=>{pending=resolve})}
 root=createRoot(document.getElementById('root'))
 root.render(h('section',{className:'window active'},h('div',{id:'read',tabIndex:0,'data-study-readable':true},'machine learning'),h('div',{id:'private',tabIndex:0,'data-study-readable':true},'public',h('span',{'data-private':true},'secret'),'public'),h('div',{id:'tamil',tabIndex:0,'data-study-readable':true},'தமிழ் மொழி'),h('div',{id:'mixed',tabIndex:0,'data-study-readable':true},'தமிழ் English'),h('div',{id:'long',tabIndex:0,'data-study-readable':true},'one two three four five six'),h(Context)))
 const read=await until(()=>document.getElementById('read'))
 const select=(a,b=a)=>{const r=document.createRange();r.setStart(a,0);r.setEnd(b,b.textContent.length);const sel=window.getSelection();sel.removeAllRanges();sel.addRange(r)}
 const context=el=>{el.dispatchEvent(new KeyboardEvent('keydown',{key:'F10',shiftKey:true,bubbles:true,cancelable:true}))}
 const button=(root,text)=>[...root.querySelectorAll('button')].find(b=>b.textContent.trim()===text||b.getAttribute('aria-label')===text)
 const menu=()=>document.querySelector('.app-context-menu[role=menu]')
 const closeDialog=async()=>{const dlg=document.querySelector('dialog[aria-label="Meaning / Dictionary"]');button(dlg,'Close dialog').click();await until(()=>!document.querySelector('dialog[aria-label="Meaning / Dictionary"]'))}
 await test('Reader selection private middle denied, zero fetch',async()=>{
   const p=document.getElementById('private');p.focus();select(p.firstChild,p.lastChild);context(p);await sleep(80);assert.equal(menu(),null);assert.equal(calls.length,0)
 })
 await test('Exact selected phrase reader menu and dialog disclosure make NO requests; explicit lookup makes one anonymous exact encoded query',async()=>{
   read.focus();select(read.firstChild);assert.equal(window.getSelection().toString(),'machine learning');context(read);console.log('CONTEXT_SELECTION',window.getSelection().toString());const m=await until(menu,2000);assert.ok(button(m,'Copy'));assert.ok(!button(m,'Cut'));assert.ok(!button(m,'Paste'));assert.equal(calls.length,0)
   button(m,'Meaning / Dictionary').click();const dlg=await until(()=>document.querySelector('dialog[aria-label="Meaning / Dictionary"][open]'));assert.equal(calls.length,0);assert.equal(dlg.querySelector('h3').textContent,'machine learning')
   button(dlg,'Look up meaning').click();await until(()=>calls.length===1);const request=calls[0];console.log('MEANING_REQUEST',JSON.stringify({...request,options:{...request.options,signal:'AbortSignal'}}))
   assert.equal(request.url,'https://api.dictionaryapi.dev/api/v2/entries/en/machine%20learning');assert.equal(request.options.credentials,'omit');assert.equal(request.options.referrerPolicy,'no-referrer');assert.equal(request.options.cache,'no-store');assert.equal(request.options.redirect,'error')
   pending(new Response(JSON.stringify([{meanings:[{definitions:[{definition:'Meaning sample <img src=x onerror=alert(1)>'}]}]}]),{headers:{'content-type':'application/json'}}));await until(()=>dlg.querySelector('dd'));assert.equal(dlg.querySelector('dd').textContent,'Meaning sample <img src=x onerror=alert(1)>');assert.equal(dlg.querySelector('img'),null)
   await closeDialog()
 })
 await test('Close lookup abort signal and stale delayed response cannot reopen dialog',async()=>{
  const count=calls.length;module.openSelectionDictionary('alpha');const dlg=await until(()=>document.querySelector('dialog[aria-label="Meaning / Dictionary"][open]'));button(dlg,'Look up meaning').click();await until(()=>calls.length===count+1);const signal=calls[count].options.signal;await closeDialog();assert.equal(signal.aborted,true);pending(new Response(JSON.stringify([{meanings:[{definitions:[{definition:'STALE RESPONSE'}]}]}])));await sleep(80);assert.equal(document.querySelector('dialog[aria-label="Meaning / Dictionary"]'),null);assert.ok(!document.body.textContent.includes('STALE RESPONSE'))
 })
 await test('Unsupported mixed script and >5 words offer Copy but no Meaning and no request',async()=>{
 const count=calls.length
 for(const id of ['mixed','long']){const target=document.getElementById(id);target.focus();select(target.firstChild);context(target);const m=await until(menu);assert.ok(button(m,'Copy'));assert.ok(!button(m,'Meaning / Dictionary'));m.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));await until(()=>!menu())}
 assert.equal(calls.length,count)
 })
 await test('Tamil phrase explicit lookup routes only exact query; cancel aborts and ignores response',async()=>{
 const count=calls.length,target=document.getElementById('tamil');target.focus();select(target.firstChild);context(target);const m=await until(menu);button(m,'Meaning / Dictionary').click();const dlg=await until(()=>document.querySelector('dialog[aria-label="Meaning / Dictionary"][open]'));assert.equal(calls.length,count);button(dlg,'Look up meaning').click();await until(()=>calls.length===count+1);const latest=calls[count];assert.equal(latest.url,'https://en.wiktionary.org/api/rest_v1/page/definition/'+encodeURIComponent('தமிழ் மொழி'));assert.equal(latest.options.credentials,'omit');assert.equal(latest.options.referrerPolicy,'no-referrer');button(dlg,'Cancel lookup').click();assert.ok(latest.options.signal.aborted);pending(new Response(JSON.stringify({ta:[{definitions:[{definition:'SHOULD NOT DISPLAY'}]}]})));await until(()=>!button(dlg,'Cancel lookup'));assert.ok(!dlg.textContent.includes('SHOULD NOT DISPLAY'));await closeDialog()
 })
 await test('All synthetic database tables and localStorage unchanged by Meaning',async()=>{assert.deepEqual(await stored(),before);assert.deepEqual(Object.fromEntries(Object.entries(localStorage)),localBefore);console.log('NO_PERSISTENT_WRITES',Object.keys(before))})
}finally{root?.unmount();module?.db?.close();dom.window.close();await rm(bundleDir,{recursive:true,force:true})}
console.log(JSON.stringify(results,null,2));process.exit(results.every(r=>r.status==='PASS')?0:1)
