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
const width=Number(process.argv[3]||1280);set('innerWidth',width);set('innerHeight',width<=650?720:800)
const media=q=>({matches:width<=650&&q.includes('max-width:650px'),addEventListener(){},removeEventListener(){},addListener(){},removeListener(){}})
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
const dialog=()=>document.querySelector('dialog.term-editor-dialog[open]')
async function click(label,scope=document){const b=await until(()=>{const e=button(label,scope);return e&&!e.disabled&&e},label);b.click();await sleep(45)}
function setValue(input,value){const proto=input.tagName==='TEXTAREA'?dom.window.HTMLTextAreaElement.prototype:dom.window.HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(proto,'value').set.call(input,value);input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}))}
const fill=(label,value)=>setValue(dialog().querySelector('[aria-label="'+label+'"]'),value)
async function formAction(text){const d=await until(dialog,'term modal');const b=await until(()=>[...d.querySelectorAll('button')].find(x=>x.textContent.trim()===text&&!x.disabled),text);b.click();await sleep(60)}
async function showAdd(){await click('Add term');await until(dialog,'Add term');await until(()=>dialog()?.querySelector('.editor.tiptap')?.editor,'editor ready')}
async function attach(){await click('Insert image',dialog());const pick=await until(()=>document.querySelector('input[type=file]'),'file picker');const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6D6YAAAAASUVORK5CYII=','base64');Object.defineProperty(pick,'files',{value:[new File([png],'qa-original.png',{type:'image/png'})],configurable:true});pick.dispatchEvent(new Event('change',{bubbles:true}));await until(()=>dialog()?.querySelector('.editor.tiptap figure[data-asset],.editor.tiptap figure.embed'),'staged figure');await until(()=>![...dialog().querySelectorAll('button')].some(b=>b.textContent.includes('Preparing attachment')),'attachment idle');return png}
try{
 const source="import React,{useState} from 'react';import {createRoot} from 'react-dom/client';import Deck from './src/features/terms/deck';export * from './src/storage/store';export * from './src/desktop/collection-routing';const root=createRoot(document.getElementById('root'));let activeSetter;export function setActive(value){activeSetter(value)}function Harness({id,initial}){const [child,setChild]=useState(initial),[active,setActive]=useState(true);activeSetter=setActive;return <Deck id={id} childId={child} onOpenChild={setChild} active={active}/>;}export function mount(id,initial){root.render(<Harness key={id+':'+(initial||'')} id={id} initial={initial}/>)}"
 await build({stdin:{contents:source,resolveDir:checkout,loader:'tsx',sourcefile:'terms-qa-entry.tsx'},platform:'node',format:'esm',bundle:true,outfile:target,jsx:'automatic',logLevel:'error'})
 module=await import(pathToFileURL(target).href);await module.init()
 const a=module.fresh('deck','','A terms'),b=module.fresh('deck','','B terms')
 const old1=module.fresh('card',a.id,''),old2=module.fresh('card',a.id,'')
 await module.put(a,b,old1,old2);module.mount(a.id)
 await test('Changed Text invalidates an old dictionary response; offline keeps manual edit usable',async()=>{
  await showAdd();fill('Text','first term');fill('Meaning','Original meaning');fill('Memory Trick','Hook')
  const original=globalThis.fetch,calls=[],response=definition=>({ok:true,json:async()=>[{meanings:[{definitions:[{definition}]}]}]})
  let finish
  globalThis.fetch=(url,opts)=>{calls.push({url:String(url),opts});return new Promise(r=>{finish=()=>r(response('Stale first definition'))})}
  try{
   await formAction('Look up (online)');await until(()=>finish,'first request')
   fill('Text','second term');await sleep(60)
   const aborted=calls[0].opts.signal.aborted
   finish();await sleep(100)
   assert.ok(!dialog().querySelector('.term-lookup-result'),'a response for first term must not appear against second term')
   assert.equal(aborted,true,'stale request must be aborted')
   assert.equal(dialog().querySelector('[aria-label=Meaning]').value,'Original meaning')
   globalThis.fetch=async()=>response('Current second definition')
   await formAction('Look up (online)');await until(()=>dialog()?.textContent.includes('Current second definition'),'second dictionary result')
   fill('Text','third term');await until(()=>!dialog().querySelector('.term-lookup-result'),'visible stale result removed')
   globalThis.fetch=async()=>{throw Error('offline')}
   await formAction('Look up (online)');await until(()=>dialog()?.textContent.includes('Dictionary unavailable offline'),'offline message')
   assert.equal(dialog().querySelector('[aria-label=Meaning]').value,'Original meaning');assert.equal(await module.db.entries.count(),4)
   await formAction('Save');await until(()=>!dialog(),'manual save after offline lookup')
   const saved=module.kids(a.id).find(x=>x.name==='third term');assert.equal(saved?.answer,'Original meaning')
  }finally{globalThis.fetch=original}
 })
 console.log(JSON.stringify({results,passed:results.filter(r=>r.status==='PASS').length},null,2))
 if(results.some(r=>r.status==='FAIL'))process.exitCode=1
}finally{
 module?.db.close();dom.window.close();await rm(bundleDir,{recursive:true,force:true})
 const failed=results.filter(x=>x.status==='FAIL').length;console.log(JSON.stringify({environment:'Actual React controlled Deck + JSDOM/fake IndexedDB; no real browser geometry',results,passed:results.length-failed,failed},null,2));process.exit(failed?1:0)
}
