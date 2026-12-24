/** Actual React UI integration with synthetic JSDOM + fake IndexedDB. */
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {mkdtemp,rm,writeFile,symlink} from 'node:fs/promises'
import {Worker as NodeWorker} from 'node:worker_threads'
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
for(const k of ['HTMLElement','HTMLInputElement','HTMLSelectElement','Element','Text','Node','DOMParser','XMLSerializer','MutationObserver','CustomEvent','Event','MouseEvent','KeyboardEvent','Range','Selection','FormData','DOMRect','HTMLDialogElement'])set(k,dom.window[k])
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
const bundleDir=await mkdtemp(join(tmpdir(),'study-app-qa-'))
const checkout=resolve(dirname(fileURLToPath(import.meta.url)),'..')
const target=join(bundleDir,'app.mjs')
const workerBundle=join(bundleDir,'flow-worker.mjs'),workerBridge=join(bundleDir,'worker-bridge.mjs')
const workers=new Set()
class TestWorker{
 constructor(){
  this.onmessage=null;this.onerror=null;this.onmessageerror=null
  this.worker=new NodeWorker(workerBridge)
  workers.add(this)
  this.worker.on('message',data=>this.onmessage?.({data}))
  this.worker.on('error',error=>this.onerror?.(error))
  this.worker.on('messageerror',error=>this.onmessageerror?.(error))
 }
 postMessage(data){this.worker.postMessage(data)}
 terminate(){workers.delete(this);void this.worker.terminate()}
}
set('Worker',TestWorker)
dom.window.confirm=()=>true;set('confirm',()=>true)
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
const until=async(fn,label='',ms=60000)=>{const start=Date.now();while(Date.now()-start<ms){const result=fn();if(result)return result;await sleep(25)}throw Error('Timed out waiting for '+label+'; visible: '+document.body.textContent.slice(-650)+'; window state: '+windowState())}
let module
const results=[]
async function test(name,fn){console.log('RUN',name);try{await fn();results.push({name,status:'PASS'});console.log('PASS',name)}catch(e){results.push({name,status:'FAIL',error:e.stack||String(e)});console.log('FAIL',name,e.message)}}
const button=(label,scope=document)=>scope.querySelector('button[aria-label="'+label+'"]')
const active=()=>document.querySelector('#windows>section.window.active:not([hidden])')
const windowState=()=>JSON.stringify([...document.querySelectorAll('#windows>section')].map(w=>({id:w.dataset.entryId,label:w.getAttribute('aria-label'),active:w.classList.contains('active'),hidden:w.hidden})))
const editor=()=>active()?.querySelector('.editor.tiptap')?.editor
async function click(label,scope=document){const b=await until(()=>{const x=button(label,scope);return x&&!x.disabled&&x},label);b.click();await sleep(45)}
function setValue(input,value){const proto=input.tagName==='TEXTAREA'?dom.window.HTMLTextAreaElement.prototype:dom.window.HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(proto,'value').set.call(input,value);input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}))}

try{
 await symlink(join(checkout,'node_modules'),join(bundleDir,'node_modules'),'dir')
 await build({entryPoints:[join(checkout,'src/workers/flow-worker.ts')],platform:'node',format:'esm',bundle:true,external:['mermaid'],outfile:workerBundle,logLevel:'error'})
 await writeFile(workerBridge,"import{parentPort}from'node:worker_threads';globalThis.postMessage=x=>parentPort.postMessage(x);let ready=false;const queued=[];parentPort.on('message',data=>ready?globalThis.onmessage({data}):queued.push(data));await import('./flow-worker.mjs');ready=true;for(const data of queued)globalThis.onmessage({data});")
 const harness=`import React,{useState} from 'react';import{createRoot}from'react-dom/client';import{ConceptsCollection}from'./src/features/concepts/concepts-collection';import{FlowchartsCollection}from'./src/features/flowcharts/flowcharts-collection';import StickyCollection from'./src/features/sticky/sticky-collection';import{canLeaveCollection}from'./src/desktop/collection-routing';import{init,fresh,put}from'./src/storage/store';export * from './src/storage/store';export * from './src/desktop/collection-routing';
 export async function start(){
  await init();const c=fresh('concepts','','QA Concepts'),f=fresh('flowcharts','','QA Flowcharts'),s=fresh('stickies','','QA Sticky');await put(c,f,s)
  function Harness(){const [owner,setOwner]=useState(c.id),[childId,setChild]=useState<string|undefined>()
   const route=(next?:string)=>{void canLeaveCollection(owner).then(ok=>{if(ok)setChild(next)})}
   const switchTo=(next:string)=>{void canLeaveCollection(owner).then(ok=>{if(ok){setChild(undefined);setOwner(next)}})}
   return <><button aria-label="Open concepts" onClick={()=>switchTo(c.id)}>Concepts</button><button aria-label="Open flowcharts" onClick={()=>switchTo(f.id)}>Flowcharts</button><button aria-label="Open stickies" onClick={()=>switchTo(s.id)}>Stickies</button><div id="windows"><section className="window active" data-entry-id={owner} aria-label={owner===c.id?'Concepts':owner===f.id?'Flowcharts':'Stickies'}>{owner===c.id?<ConceptsCollection key={owner} id={owner} childId={childId} onOpenChild={route}/>:owner===f.id?<FlowchartsCollection key={owner} id={owner} childId={childId} onOpenChild={route}/>:<StickyCollection key={owner} id={owner} childId={childId} onOpenChild={route}/>}</section></div></>
  }createRoot(document.getElementById('root')!).render(<Harness/>);return {c,f,s}
 }`
 await build({stdin:{contents:harness,resolveDir:checkout,loader:'tsx',sourcefile:'qa-study-blur.tsx'},platform:'node',format:'esm',bundle:true,outfile:target,jsx:'automatic',logLevel:'error'})
 module=await import(pathToFileURL(target).href)
 const {c,f,s}=await module.start()
 await until(active,'mounted collection root')
 const control=label=>active()?.querySelector('[aria-label='+JSON.stringify(label)+']')
 const field=async(label,value)=>setValue(await until(()=>control(label),label),value)
 const saveButton=()=>active()?.querySelector('button[type=submit]')
 const saveFromIsland=id=>module.saveCollectionDraft(id)
 const focusFinal=(surface,deliver)=>{surface.focus();assert.equal(document.activeElement,surface);let delivered=false;surface.addEventListener('blur',()=>{deliver();delivered=true},{once:true});return ()=>delivered}
 const finalHtml='<p>Final தமிழ் எழுத்து <strong>exact</strong> <em>format</em></p>'
 await test('Concept manual Save flushes a final focused rich transaction without losing Tamil/marks',async()=>{
  await click('Add concept',active());await field('Concept text','Concept final');await field('Concept memory trick','memory')
  const ed=await until(editor,'concept rich editor');ed.commands.setContent('<p>Before blur தமிழ்</p>',{emitUpdate:true})
  const delivered=focusFinal(active().querySelector('.editor.tiptap'),()=>{ed.commands.setContent(finalHtml,{emitUpdate:true});assert.equal(ed.getHTML(),finalHtml)})
  assert.equal(module.kids(c.id).length,0)
  const ok=await saveFromIsland(c.id);await until(()=>module.kids(c.id).length===1,'concept saved')
  const row=module.kids(c.id)[0];console.log('CONCEPT_BLUR_RESULT',JSON.stringify({ok,delivered:delivered(),html:row.html}))
  assert.equal(ok,true);assert.equal(delivered(),true);assert.equal(row.html,finalHtml);assert.equal((await module.db.entries.get(row.id)).html,finalHtml)
 })
 await test('Concept final empty Memory Trick refuses Save; Cancel preserves exact committed HTML/title',async()=>{
  await until(()=>button('Add concept',active()),'concept list');const row=module.kids(c.id)[0]
  await click('Edit '+row.name,active());await until(editor,'edit concept');await field('Concept text','Unsaved title')
  const memory=control('Concept memory trick');const delivered=focusFinal(memory,()=>setValue(memory,''))
  assert.equal(await saveFromIsland(c.id),false);assert.equal(delivered(),true)
  assert.equal(module.get(row.id).name,row.name);assert.equal(module.get(row.id).html,row.html);assert.ok(module.unsaved())
  assert.equal(control('Concept memory trick').value,'');await click('Cancel concept edit',active());await until(()=>button('Add concept',active()),'concept cancel')
  assert.deepEqual(await module.db.entries.get(row.id),row);assert.equal(module.unsaved(),false)
 })
 await click('Open flowcharts');await until(()=>button('Create flowchart',active()),'flowchart list')
 await test('Flowchart final focused source must not Save against old preview; verify new source first',async()=>{
  await click('Create flowchart',active());await field('Flowchart title','Flow final')
  const old='flowchart LR\n A[Before] --> B[Review]',next='flowchart LR\n A[தமிழ் Final] --> B[Review]'
  await field('Flowchart code',old);await until(()=>active().querySelector('.flowchart-diagram')&&!saveButton()?.disabled,'old verified preview')
  const source=control('Flowchart code');const delivered=focusFinal(source,()=>setValue(source,next))
  assert.equal(module.kids(f.id).length,0)
  const first=await saveFromIsland(f.id);await sleep(120)
  console.log('FLOW_BLUR_RESULT',JSON.stringify({first,delivered:delivered(),saved:module.kids(f.id).map(x=>x.answer),draft:control('Flowchart code')?.value}))
  assert.equal(first,false);assert.equal(delivered(),true);assert.equal(module.kids(f.id).length,0);assert.equal(control('Flowchart code').value,next)
  await until(()=>active().querySelector('.flowchart-diagram')&&!saveButton()?.disabled,'new verified preview')
  assert.equal(await saveFromIsland(f.id),true);await until(()=>module.kids(f.id).length===1,'flow saved');assert.equal(module.kids(f.id)[0].answer,next);assert.equal((await module.db.entries.get(module.kids(f.id)[0].id)).answer,next)
 })
 await test('Flowchart final invalid directive refuses Save; Cancel retains exact original verified source',async()=>{
  const row=module.kids(f.id)[0];await until(()=>button('Edit flowchart',active()),'flow detail');await click('Edit flowchart',active());await field('Flowchart title','Unsaved chart')
  await until(()=>!saveButton()?.disabled,'existing verified preview')
  const source=control('Flowchart code'),unsafe='%%{init:{}}%%\nflowchart LR\n A-->B';const delivered=focusFinal(source,()=>setValue(source,unsafe))
  assert.equal(await saveFromIsland(f.id),false);assert.equal(delivered(),true);assert.equal(control('Flowchart code').value,unsafe);assert.ok(module.unsaved())
  await until(()=>active().textContent.includes('disabled'),'unsafe Mermaid policy rejection');assert.equal(saveButton().disabled,true);assert.deepEqual(await module.db.entries.get(row.id),row)
  await click('Cancel flowchart edit',active());await until(()=>button('Edit flowchart',active()),'chart cancel')
  assert.deepEqual(await module.db.entries.get(row.id),row);assert.equal(module.unsaved(),false)
 })
 await click('Open stickies');await until(()=>button('Add sticky',active()),'sticky list')
 await test('Sticky explicit Save flushes final rich transaction, exact formatting and identity',async()=>{
  await click('Add sticky',active());assert.equal(active().querySelector('[aria-label="Sticky title"]'),null)
  const ed=await until(()=>active().querySelector('.sticky-collection-editor')?.editor,'sticky rich editor');ed.commands.setContent('<p>Before blur தமிழ்</p>',{emitUpdate:true})
  const delivered=focusFinal(active().querySelector('.sticky-collection-editor'),()=>{ed.commands.setContent(finalHtml,{emitUpdate:true});assert.equal(ed.getHTML(),finalHtml)})
  assert.equal(module.kids(s.id).length,0);const ok=await saveFromIsland(s.id);await until(()=>module.kids(s.id).length===1,'sticky saved')
  const row=module.kids(s.id)[0];console.log('STICKY_BLUR_RESULT',JSON.stringify({ok,delivered:delivered(),html:row.html}))
  assert.equal(ok,true);assert.equal(delivered(),true);assert.equal(row.html,finalHtml);assert.equal((await module.db.entries.get(row.id)).html,finalHtml)
 })
 await test('Sticky empty final rich transaction refuses Save; Cancel keeps prior exact formatted row',async()=>{
  const row=module.kids(s.id)[0];await until(()=>button('Add sticky',active()),'sticky list');await click('Edit sticky: '+row.name,active());assert.equal(active().querySelector('[aria-label="Sticky title"]'),null)
  const ed=await until(()=>active().querySelector('.sticky-collection-editor')?.editor,'sticky edit');ed.commands.setContent('<p>Unsaved sticky</p>',{emitUpdate:true});await until(()=>module.unsaved(),'body-only draft marked pending');const delivered=focusFinal(active().querySelector('.sticky-collection-editor'),()=>ed.commands.setContent('<p></p>',{emitUpdate:true}))
  assert.equal(await saveFromIsland(s.id),false);assert.equal(delivered(),true);assert.equal(ed.getHTML(),'<p></p>');assert.ok(module.unsaved());assert.deepEqual(await module.db.entries.get(row.id),row)
  await click('Cancel sticky',active());await until(()=>button('Add sticky',active()),'sticky cancel');assert.deepEqual(await module.db.entries.get(row.id),row);assert.equal(module.unsaved(),false)
 })
}finally{
 console.log(JSON.stringify({results,passed:results.filter(x=>x.status==='PASS').length,failed:results.filter(x=>x.status==='FAIL').length},null,2))
 if(module)module.db.close()
 for(const worker of workers)worker.terminate()
 dom.window.close();await rm(bundleDir,{recursive:true,force:true})
 if(results.some(x=>x.status==='FAIL'))process.exitCode=1
}
