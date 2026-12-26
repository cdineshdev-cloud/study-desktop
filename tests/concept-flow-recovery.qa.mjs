import {legacyImageRecovery} from './legacy-rich-image-fixture.mjs'
import {openNewFilesDOM,openDesktopActionsDOM,openSettingsTileDOM} from './desktop-actions-helper.mjs'
/** Actual React UI integration with synthetic JSDOM + fake IndexedDB. */
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {mkdtemp,rm,writeFile,symlink,readFile} from 'node:fs/promises'
import {Worker as NodeWorker} from 'node:worker_threads'
import {tmpdir} from 'node:os'
import {resolve,join,dirname} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {build} from 'esbuild'
const qaDeps=process.argv[2];if(!qaDeps)throw Error('Pass absolute test-only node_modules')
const req=createRequire(join(resolve(qaDeps),'..','package.json'))
const {JSDOM,VirtualConsole}=req('jsdom')
const fake=req('fake-indexeddb')
const dom=new JSDOM('<!doctype html><html><body><main id="root"></main><div id="warning" hidden></div><div id="toast" hidden></div></body></html>',{url:'https://qa-study-desktop.invalid/',pretendToBeVisual:true,virtualConsole:new VirtualConsole()})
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
const blobs=new Map();let downloaded
const createUrl=URL.createObjectURL.bind(URL);URL.createObjectURL=blob=>{const url=createUrl(blob);blobs.set(url,blob);return url}
dom.window.HTMLAnchorElement.prototype.click=function(){if(this.download)downloaded={blob:blobs.get(this.href),filename:this.download}}
const originalClick=dom.window.HTMLInputElement.prototype.click
dom.window.HTMLInputElement.prototype.click=function(){if(this.type!=='file')originalClick.call(this)}
const bundleDir=await mkdtemp(join(tmpdir(),'study-app-qa-'))
const checkout=resolve(dirname(fileURLToPath(import.meta.url)),'..')
const target=join(bundleDir,'app.mjs')
const workerBundle=join(bundleDir,'flow-worker.mjs'),workerBridge=join(bundleDir,'worker-bridge.mjs')
let started=0,terminated=0,deferNext=false,lastDeferred=null
const workers=new Set()
class TestWorker{
 constructor(_url,options){
  if(options?.name==='study-image-optimizer'){this.imageOnly=true;return}
  this.onmessage=null;this.onerror=null;this.onmessageerror=null
  started++
  this.worker=new NodeWorker(workerBridge)
  workers.add(this)
  this.worker.on('message',data=>{if(this.deferred){this.held=data;return};this.onmessage?.({data})})
  this.worker.on('error',error=>this.onerror?.(error))
  this.worker.on('messageerror',error=>this.onmessageerror?.(error))
 }
 postMessage(data){if(this.imageOnly){void convert(data.blob,data.mime).then(result=>this.onmessage?.({data:{id:data.id,result}}),e=>this.onerror?.(e));return}this.request=data;if(deferNext){deferNext=false;this.deferred=true;lastDeferred=this};this.worker.postMessage(data)}
 terminate(){if(this.imageOnly)return;terminated++;workers.delete(this);void this.worker.terminate()}
}
set('Worker',TestWorker)
// Synthetic worker transport, actual production lossless WebP policy and WASM
// codecs. This proves decoded pixel identity and staged Save, not native rendering.
globalThis.ImageData??=class{constructor(data,width,height){Object.assign(this,{data,width,height})}}
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGPgUbL4DwACCgFmeGgpMwAAAABJRU5ErkJggg==','base64')
const paths={'image-webp_enc.wasm':'@jsquash/webp/codec/enc/webp_enc.wasm','image-webp_enc_simd.wasm':'@jsquash/webp/codec/enc/webp_enc_simd.wasm','image-webp_dec.wasm':'@jsquash/webp/codec/dec/webp_dec.wasm','image-squoosh_png_bg.wasm':'@jsquash/png/codec/pkg/squoosh_png_bg.wasm'}
let codecs
function initCodecs(){
 codecs=module.createImageCodecs(async key=>WebAssembly.compile(await readFile(join(checkout,'node_modules',paths[key]))))
 globalThis.createImageBitmap=async blob=>{const decoded=await codecs.webp(await blob.arrayBuffer());return {width:decoded.width,height:decoded.height,close(){}}}
}
async function convert(blob,mime){
 const result=await module.optimizeAdaptiveRaster(blob,mime,codecs,undefined,undefined,true)
 assert.equal(result.kind,'optimized',JSON.stringify(result))
 return result
}
async function assertWebp(blob){
 assert.equal(blob.type,'image/webp');assert.ok(blob.size>0&&blob.size<=300000)
 const p=await codecs.webp(await blob.arrayBuffer())
 assert.equal(p.width,1);assert.equal(p.height,1);assert.deepEqual([...p.data],[12,34,56,255])
}

let allowDiscard=true,clipboard='';dom.window.confirm=()=>allowDiscard;set('confirm',()=>allowDiscard);Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{clipboard=text}}})

const sleep=ms=>new Promise(r=>setTimeout(r,ms))
const until=async(fn,label='',ms=60000)=>{const start=Date.now();while(Date.now()-start<ms){const result=fn();if(result)return result;await sleep(25)}throw Error('Timed out waiting for '+label+'; visible: '+document.body.textContent.slice(-650)+'; window state: '+windowState())}
let module
const results=[]
async function test(name,fn){console.log('RUN',name);try{await fn();results.push({name,status:'PASS'});console.log('PASS',name)}catch(e){results.push({name,status:'FAIL',error:e.stack||String(e)});console.log('FAIL',name,e.message)}}
const button=(label,scope=document)=>scope.querySelector('button[aria-label="'+label+'"]')
const active=()=>document.querySelector('#windows>section.window.active:not([hidden])')
const entryWindow=id=>[...document.querySelectorAll('#windows>section[data-entry-id]')].find(w=>w.dataset.entryId===id&&w.classList.contains('active')&&!w.hidden)
const windowState=()=>JSON.stringify([...document.querySelectorAll('#windows>section')].map(w=>({id:w.dataset.entryId,label:w.getAttribute('aria-label'),active:w.classList.contains('active'),hidden:w.hidden})))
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

let unmount
const control=label=>active()?.querySelector('[aria-label='+JSON.stringify(label)+']')
const field=async(label,value)=>setValue(await until(()=>control(label),label),value)
const saveButton=()=>active()?.querySelector('button[type=submit]')
async function save(){const b=await until(()=>{const x=saveButton();return x&&!x.disabled&&x},'manual Save enabled');b.click()}
async function mount(owner){unmount=module.mount(owner.id,owner.type);await until(active,'collection mounted')}
async function lostApp(){unmount?.();unmount=undefined;await until(()=>!active(),'collection unmounted')}
async function checkpoint(owner,title){let item;const end=Date.now()+20000;while(Date.now()<end){item=await module.studyRecoveryOffer(owner.id);if(item?.summary.title===title&&document.body.textContent.includes('Recovery checkpoint kept locally'))return item;await sleep(50)}throw Error('Recovery checkpoint unavailable '+title+' '+document.body.textContent.slice(-400))}
try{
 await symlink(join(checkout,'node_modules'),join(bundleDir,'node_modules'),'dir')
 await build({entryPoints:[join(checkout,'src/workers/flow-worker.ts')],platform:'node',format:'esm',bundle:true,external:['mermaid'],outfile:workerBundle,logLevel:'error'})
 await writeFile(workerBridge,"import{parentPort}from'node:worker_threads';globalThis.postMessage=x=>parentPort.postMessage(x);let ready=false;const queued=[];parentPort.on('message',data=>ready?globalThis.onmessage({data}):queued.push(data));await import('./flow-worker.mjs');ready=true;for(const data of queued)globalThis.onmessage({data});")
 const harness=`import React,{useState} from 'react';import{createRoot}from'react-dom/client';import{ConceptsCollection}from'./src/features/concepts/concepts-collection';import{FlowchartsCollection}from'./src/features/flowcharts/flowcharts-collection';export * from './src/storage/store';export * from './src/recovery/notes-recovery';export {prepareStagedAttachment} from './src/shared/common';export * from './src/desktop/collection-routing';export * from './src/features/media/image-codecs';export * from './src/features/media/image-adaptive';export function mount(id,kind){const root=createRoot(document.querySelector('#root'));function App(){const [child,setChild]=useState();return <div id="windows"><section className="window active" data-entry-id={id}>{kind==='concepts'?<ConceptsCollection id={id} childId={child} onOpenChild={setChild}/>:<FlowchartsCollection id={id} childId={child} onOpenChild={setChild} active/>}</section></div>};root.render(<App/>);return ()=>root.unmount()}`
 await build({stdin:{contents:harness,resolveDir:checkout,loader:'tsx'},platform:'node',format:'esm',bundle:true,outfile:target,jsx:'automatic',logLevel:'error'})
 module=await import(pathToFileURL(target).href);initCodecs();await module.init()
 const c=module.fresh('concepts','','Recovery concepts'),f=module.fresh('flowcharts','','Recovery flowcharts')
 const existing={...module.fresh('flowchart',f.id,'Existing diagram'),answer:'flowchart LR\n A-->B'}
 await module.put(c,f,existing)
 let conceptRecovery,flowRecovery
 await test('Concept new topic/text/memory/rich staged asset checkpoint, archive excludes; explicit reopen Restore / Save exact bytes',async()=>{
  await mount(c);await click('Add concept',active());await field('Concept text','தமிழ் recovered concept');await field('Concept topic','Networking');await field('Concept memory trick','தமிழ் trick')
  const ed=await until(editor,'Concept Extra editor');ed.commands.setContent('<p>தமிழ் <strong>bold</strong></p>',{emitUpdate:true})
  assert.equal(button('Insert image',active()),null);const textOnly=ed.getHTML();active().querySelector('.editor-surface').dispatchEvent(new CustomEvent('insert-study-file',{detail:new File([png],'concept-recovery.png',{type:'image/png'})}));await sleep(150);assert.equal(ed.getHTML(),textOnly);conceptRecovery=await checkpoint(c,'தமிழ் recovered concept')
  assert.equal(module.kids(c.id).length,0);assert.equal(await module.db.assets.count(),0);await lostApp();conceptRecovery=await legacyImageRecovery(module,c,{offer:conceptRecovery},new File([png],'concept-recovery.png',{type:'image/png'}))
  const backup=await module.makeBackup();assert.doesNotMatch(JSON.stringify(backup),/recovered concept|concept-recovery.png/);assert.equal(backup.assets.length,0)
  await mount(c);await until(()=>button('Restore recovery draft',active()),'concept offer');assert.equal(button('Add concept',active()).disabled,true);await click('Restore recovery draft',active());await until(editor,'restored Extra')
  assert.equal(control('Concept text').value,'தமிழ் recovered concept');assert.equal(control('Concept topic').value,'Networking');assert.equal(control('Concept memory trick').value,'தமிழ் trick');assert.match(editor().getHTML(),/concept-recovery.png/);assert.equal(await module.db.assets.count(),0)
  await save();await until(()=>module.get(conceptRecovery.summary.childId),'concept explicit Save');const saved=module.get(conceptRecovery.summary.childId);assert.equal(saved.name,'தமிழ் recovered concept');assert.equal(saved.label,'Networking');assert.equal(saved.trick,'தமிழ் trick');assert.match(saved.html,/<strong>bold<\/strong>/);await assertWebp((await module.db.assets.toArray())[0].blob);assert.equal(await module.studyRecoveryOffer(c.id),undefined);await lostApp()
 })
 await test('Invalid exact Mermaid draft recovers without commit or valid preview; corrected valid source requires explicit Save',async()=>{
  await mount(f);await click('Create flowchart',active());await field('Flowchart title','Recovered diagram');const invalid='not a valid Mermaid diagram தமிழ்';await field('Flowchart code',invalid)
  flowRecovery=await checkpoint(f,'Recovered diagram');assert.equal(module.kids(f.id).length,1);await lostApp();await mount(f);await click('Restore recovery draft',active());await until(()=>control('Flowchart code'),'restored source')
  assert.equal(control('Flowchart code').value,invalid);assert.equal(module.get(flowRecovery.summary.childId),undefined);assert.equal(saveButton().disabled,true)
  const valid='flowchart LR\n A[தமிழ் recovery] --> B[Review]';await field('Flowchart code',valid);await until(()=>active()?.querySelector('.flowchart-diagram'),'real local Mermaid preview');await save()
  await until(()=>module.get(flowRecovery.summary.childId),'flow explicit save');assert.equal(module.get(flowRecovery.summary.childId).answer,valid);assert.equal(await module.studyRecoveryOffer(f.id),undefined);await lostApp()
 })
 await test('Existing Flowchart recovery restores edit route (not obsolete preview/detail) then explicit Cancel preserves old source',async()=>{
  await mount(f);await click('Open Existing diagram',active());await click('Edit flowchart',active());const changed='flowchart TD\n X[Recovered]-->Y[Uncommitted]';await field('Flowchart code',changed);await checkpoint(f,'Existing diagram');assert.equal(module.get(existing.id).answer,existing.answer);await lostApp()
  await mount(f);await click('Restore recovery draft',active());await until(()=>control('Flowchart code'),'existing recovered edit route');assert.equal(control('Flowchart code').value,changed);assert.equal(module.get(existing.id).answer,existing.answer);await click('Cancel flowchart edit',active());await until(()=>button('Edit flowchart',active()),'back to committed preview');assert.equal(module.get(existing.id).answer,existing.answer);assert.equal(await module.studyRecoveryOffer(f.id),undefined);await lostApp()
 })
}finally{unmount?.();for(const w of [...workers])w.terminate();module?.db.close();dom.window.close();console.log(JSON.stringify({results,passed:results.filter(x=>x.status==='PASS').length,failed:results.filter(x=>x.status==='FAIL').length,workerStarts:started,workerTerminations:terminated},null,2));await rm(bundleDir,{recursive:true,force:true});process.exit(results.some(r=>r.status==='FAIL')?1:0)}
