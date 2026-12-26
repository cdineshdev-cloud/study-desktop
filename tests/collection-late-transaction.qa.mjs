import {legacyImageRecovery} from './legacy-rich-image-fixture.mjs'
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
 constructor(_url,options){
  if(options?.name==='study-image-optimizer'){this.imageOnly=true;return}
  this.onmessage=null;this.onerror=null;this.onmessageerror=null
  this.worker=new NodeWorker(workerBridge)
  workers.add(this)
  this.worker.on('message',data=>this.onmessage?.({data}))
  this.worker.on('error',error=>this.onerror?.(error))
  this.worker.on('messageerror',error=>this.onmessageerror?.(error))
 }
 postMessage(data){if(this.imageOnly){void convert(data.blob,data.mime).then(result=>this.onmessage?.({data:{id:data.id,result}}),e=>this.onerror?.(e));return}this.worker.postMessage(data)}
 terminate(){if(this.imageOnly)return;workers.delete(this);void this.worker.terminate()}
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

dom.window.confirm=()=>true;set('confirm',()=>true)
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
const until=async(fn,label='',ms=60000)=>{const start=Date.now();while(Date.now()-start<ms){const result=fn();if(result)return result;await sleep(25)}throw Error('Timed out waiting for '+label+'; visible: '+document.body.textContent.slice(-650)+'; window state: '+windowState())}
let module
const results=[]
async function test(name,fn){console.log('RUN',name);try{await fn();results.push({name,status:'PASS'});console.log('PASS',name)}catch(e){results.push({name,status:'FAIL',error:e.stack||String(e)});console.log('FAIL',name,e.message)}}
const button=(label,scope=document)=>scope?.querySelector('button[aria-label="'+label+'"]')
const active=()=>document.querySelector('#windows>section.window.active:not([hidden])')
const windowState=()=>JSON.stringify([...document.querySelectorAll('#windows>section')].map(w=>({id:w.dataset.entryId,label:w.getAttribute('aria-label'),active:w.classList.contains('active'),hidden:w.hidden})))
const editor=()=>active()?.querySelector('.editor.tiptap')?.editor
async function click(label,scope=document){const b=await until(()=>{const x=button(label,scope);return x&&!x.disabled&&x},label);b.click();await sleep(45)}
function setValue(input,value){const proto=input.tagName==='TEXTAREA'?dom.window.HTMLTextAreaElement.prototype:dom.window.HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(proto,'value').set.call(input,value);input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}))}

async function saveImageChoice(){const b=await until(()=>[...document.querySelectorAll('dialog.image-choice-dialog button')].find(b=>b.textContent==='Save'&&!b.disabled),'image choice Save');b.click();await until(()=>!document.querySelector('dialog.image-choice-dialog'),'image choice closed')}
async function selectFile(file){
 const pick=await until(()=>document.querySelector('input[type=file]'),'file picker')
 Object.defineProperty(pick,'files',{value:[file],configurable:true})
 pick.dispatchEvent(new Event('change',{bubbles:true}));await sleep(60)
}

try{
 await symlink(join(checkout,'node_modules'),join(bundleDir,'node_modules'),'dir')
 await build({entryPoints:[join(checkout,'src/workers/flow-worker.ts')],platform:'node',format:'esm',bundle:true,external:['mermaid'],outfile:workerBundle,logLevel:'error'})
 await writeFile(workerBridge,"import{parentPort}from'node:worker_threads';globalThis.postMessage=x=>parentPort.postMessage(x);let ready=false;const queued=[];parentPort.on('message',data=>ready?globalThis.onmessage({data}):queued.push(data));await import('./flow-worker.mjs');ready=true;for(const data of queued)globalThis.onmessage({data});")
 const harness=`import Dexie from 'dexie';export const holdTransaction=promise=>Dexie.waitFor(promise);import React,{useState} from 'react';import{createRoot}from'react-dom/client';import{ConceptsCollection}from'./src/features/concepts/concepts-collection';import{FlowchartsCollection}from'./src/features/flowcharts/flowcharts-collection';import StickyCollection from'./src/features/sticky/sticky-collection';import{canLeaveCollection}from'./src/desktop/collection-routing';import{init,fresh,put}from'./src/storage/store';export * from './src/storage/store';export * from './src/desktop/collection-routing';export * from './src/recovery/notes-recovery';export {prepareStagedAttachment} from './src/shared/common';export * from './src/features/media/image-codecs';export * from './src/features/media/image-adaptive';
 export async function start(){
  await init();const c=fresh('concepts','','QA Concepts'),f=fresh('flowcharts','','QA Flowcharts'),s=fresh('stickies','','QA Sticky');await put(c,f,s)
  function Harness({startOwner}:{startOwner:string}){const [owner,setOwner]=useState(startOwner),[childId,setChild]=useState<string|undefined>()
   const route=(next?:string)=>{void canLeaveCollection(owner).then(ok=>{if(ok)setChild(next)})}
   const switchTo=(next:string)=>{void canLeaveCollection(owner).then(ok=>{if(ok){setChild(undefined);setOwner(next)}})}
   return <><button aria-label="Open concepts" onClick={()=>switchTo(c.id)}>Concepts</button><button aria-label="Open flowcharts" onClick={()=>switchTo(f.id)}>Flowcharts</button><button aria-label="Open stickies" onClick={()=>switchTo(s.id)}>Stickies</button><div id="windows"><section className="window active" data-entry-id={owner} aria-label={owner===c.id?'Concepts':owner===f.id?'Flowcharts':'Stickies'}>{owner===c.id?<ConceptsCollection key={owner} id={owner} childId={childId} onOpenChild={route}/>:owner===f.id?<FlowchartsCollection key={owner} id={owner} childId={childId} onOpenChild={route}/>:<StickyCollection key={owner} id={owner} childId={childId} onOpenChild={route}/>}</section></div></>
  }let ui=createRoot(document.getElementById('root')!);ui.render(<Harness startOwner={c.id}/>);const remount=(owner:string)=>{ui.unmount();ui=createRoot(document.getElementById('root')!);ui.render(<Harness startOwner={owner}/>)};return {c,f,s,remount,unmount:()=>ui.unmount()}
 }`
 await build({stdin:{contents:harness,resolveDir:checkout,loader:'tsx',sourcefile:'qa-study-blur.tsx'},platform:'node',format:'esm',bundle:true,outfile:target,jsx:'automatic',logLevel:'error'})
 module=await import(pathToFileURL(target).href)
 initCodecs();const {c,f,s,remount,unmount}=await module.start()
 await until(active,'mounted collection root')
 const control=label=>active()?.querySelector('[aria-label='+JSON.stringify(label)+']')
 const field=async(label,value)=>setValue(await until(()=>control(label),label),value)
 const saveButton=()=>active()?.querySelector('button[type=submit]')
 const saveFromIsland=id=>module.saveCollectionDraft(id)

 const holdSave=async(id,fail=false)=>{
  let release,entered=false;const gate=new Promise(resolve=>release=resolve),add=module.db.entries.add
  module.db.entries.add=function(...args){entered=true;return module.holdTransaction(gate).then(()=>{if(fail)throw Error('Synthetic held Save failure');return add.apply(this,args)})}
  const save=saveFromIsland(id)
  try{await until(()=>entered,'actual held IndexedDB add');return{save,finish:async()=>{module.db.entries.add=add;release();return save}}}
  catch(e){module.db.entries.add=add;release();await save;throw e}
 }
 const firstHtml='<p>Earlier தமிழ் <strong>snapshot</strong></p>',lateHtml='<p>Later தமிழ் எழுத்து <em>transaction</em></p>'
 await test('Concept asynchronous rich transaction while actual DB commit is held',async()=>{
  await click('Add concept',active());await field('Concept text','Concept late');await field('Concept memory trick','memory')
  const ed=await until(editor,'concept rich');ed.commands.setContent(firstHtml,{emitUpdate:true})
  const held=await holdSave(c.id);let result,changed=false
  try{await until(()=>active().querySelector('.collection-rich-editor')?.hasAttribute('inert'),'Concept inert during save')
   assert.equal(module.kids(c.id).length,0)
   const state={editable:ed.isEditable,inert:active().querySelector('.collection-rich-editor').hasAttribute('inert')}
   changed=ed.commands.setContent(lateHtml,{emitUpdate:true});assert.equal(ed.getHTML(),lateHtml);console.log('CONCEPT_LATE_EDITOR_STATE',JSON.stringify({...state,transactionDelivered:changed}))
  }finally{result=await held.finish()}
  await until(()=>module.kids(c.id).length===1,'Concept earlier durable')
  const row=module.kids(c.id)[0],draft=module.getCollectionDraftActionsSnapshot().find(r=>r.ownerId===c.id)
  console.log('CONCEPT_LATE_RESULT',JSON.stringify({result,html:row.html,draftStillOpen:!!draft,editor:editor()?.getHTML()}))
  assert.equal(row.html,firstHtml);assert.equal(result,false,'Newer transaction must not be reported as fully saved');assert.ok(draft);assert.equal(editor().getHTML(),lateHtml)
  assert.equal(draft.childId,'@new','Partial Save keeps existing controlled new-item route')
  await until(()=>active().textContent.includes('Recovery checkpoint kept locally'),'rebased late recovery checkpoint')
  const offer=await module.studyRecoveryOffer(c.id);assert.equal(offer?.summary.childId,row.id);assert.equal(offer?.restorable,true,offer?.reason)
  await until(()=>!saveButton()?.disabled,'Concept retry enabled');assert.equal(await saveFromIsland(c.id),true);assert.equal(module.kids(c.id)[0].html,lateHtml);assert.equal(module.kids(c.id).length,1);assert.equal(await module.studyRecoveryOffer(c.id),undefined)
 })
 await test('Failed held Concept write retains later draft; explicit retry writes only latest',async()=>{
  await until(()=>button('Add concept',active()),'concept list');await click('Add concept',active());await field('Concept text','Failed then retry');await field('Concept memory trick','memory')
  const ed=await until(editor,'concept rich');ed.commands.setContent(firstHtml,{emitUpdate:true})
  const held=await holdSave(c.id,true);let result
  try{await until(()=>active().querySelector('.collection-rich-editor')?.hasAttribute('inert'),'held failure inert');ed.commands.setContent(lateHtml,{emitUpdate:true});assert.equal(ed.getHTML(),lateHtml)}finally{result=await held.finish()}
  assert.equal(result,false);assert.equal(module.kids(c.id).length,1);assert.ok(module.unsaved());assert.equal(editor().getHTML(),lateHtml)
  await until(()=>!saveButton()?.disabled,'failed transaction retry ready');assert.equal(await saveFromIsland(c.id),true);assert.equal(module.kids(c.id).find(x=>x.name==='Failed then retry').html,lateHtml);assert.equal(module.kids(c.id).length,2)
 })
 await test('Cancel after earlier Concept version commits retains only that durable version',async()=>{
  await until(()=>button('Add concept',active()),'concept list');await click('Add concept',active());await field('Concept text','Partial then Cancel');await field('Concept memory trick','memory')
  const ed=await until(editor,'concept rich');ed.commands.setContent(firstHtml,{emitUpdate:true})
  const held=await holdSave(c.id);let result
  try{await until(()=>active().querySelector('.collection-rich-editor')?.hasAttribute('inert'),'partial canceled inert');ed.commands.setContent(lateHtml,{emitUpdate:true})}finally{result=await held.finish()}
  assert.equal(result,false);const row=module.kids(c.id).find(x=>x.name==='Partial then Cancel');assert.equal(row.html,firstHtml);assert.ok(module.unsaved())
  await click('Cancel concept edit',active());await until(()=>button('Add concept',active()),'partial Cancel list');assert.deepEqual(await module.db.entries.get(row.id),row);assert.equal(module.unsaved(),false)
 })
 await test('Newer external committed identity after partial Save is never overwritten by retained draft',async()=>{
  await until(()=>button('Add concept',active()),'concept list');await click('Add concept',active());await field('Concept text','Stale partial');await field('Concept memory trick','memory')
  const ed=await until(editor,'concept rich');ed.commands.setContent(firstHtml,{emitUpdate:true})
  const held=await holdSave(c.id);let result
  try{await until(()=>active().querySelector('.collection-rich-editor')?.hasAttribute('inert'),'stale partial inert');ed.commands.setContent(lateHtml,{emitUpdate:true})}finally{result=await held.finish()}
  assert.equal(result,false);const row=module.kids(c.id).find(x=>x.name==='Stale partial');assert.equal(row.html,firstHtml)
  await until(()=>active().textContent.includes('Recovery checkpoint kept locally'),'partial checkpoint')
  await module.patch(row.id,{name:'External exact',html:'<p>External committed</p>'});const externally=module.get(row.id);assert.notEqual(externally,row)
  const stale=await module.studyRecoveryOffer(c.id);assert.equal(stale?.restorable,false)
  await until(()=>!saveButton()?.disabled,'stale retry enabled');assert.equal(await saveFromIsland(c.id),false);assert.ok(module.unsaved());assert.equal(editor().getHTML(),lateHtml);assert.deepEqual(await module.db.entries.get(row.id),externally)
  await click('Cancel concept edit',active());await until(()=>button('Add concept',active()),'stale partial canceled');assert.deepEqual(await module.db.entries.get(row.id),externally);assert.equal(module.unsaved(),false)
 })
 await test('Staged WebP asset survives held partial commit, rebased crash checkpoint, Restore and exact same-ID retry',async()=>{
  await until(()=>button('Add concept',active()),'concept list');const legacy={...module.fresh('concept',c.id,'Media late recovery'),trick:'memory',html:'<p>Earlier Tamil media</p>'};await legacyImageRecovery(module,c,{row:legacy},new File([png],'qa-late.png',{type:'image/png'}));remount(c.id);await until(()=>button('Restore recovery draft',active()),'historic media recovery offer');await click('Restore recovery draft',active());const ed=await until(editor,'historical rich editor');assert.equal(button('Insert image',active()),null)
  await until(()=>ed.getHTML().includes('figure data-asset'),'restored actual staged WebP');const first=ed.getHTML();const ref=new DOMParser().parseFromString(first,'text/html').querySelector('figure[data-asset]').getAttribute('data-asset')
  assert.equal(await module.db.assets.count(),0);const held=await holdSave(c.id);let result,later
  try{await until(()=>active().querySelector('.collection-rich-editor')?.hasAttribute('inert'),'held media Save');ed.commands.insertContentAt(ed.state.doc.content.size,{type:'paragraph',content:[{type:'text',text:'Later தமிழ் recovery'}]});later=ed.getHTML();assert.ok(later.includes(ref)&&later.includes('Later தமிழ் recovery'))}finally{result=await held.finish()}
  assert.equal(result,false);const row=module.kids(c.id).find(x=>x.name==='Media late recovery');assert.equal(row.html,first);assert.equal(await module.db.assets.count(),1)
  const asset=await module.db.assets.get(ref);assert.ok(asset);await assertWebp(asset.blob);const bytes=new Uint8Array(await asset.blob.arrayBuffer())
  await until(()=>active().textContent.includes('Recovery checkpoint kept locally'),'late media checkpoint');const offer=await module.studyRecoveryOffer(c.id);assert.equal(offer?.restorable,true,offer?.reason);assert.equal(offer?.summary.childId,row.id)
  remount(c.id);await until(()=>button('Restore recovery draft',active()),'actual local reopen offers late draft');assert.equal(module.get(row.id).html,first)
  await click('Restore recovery draft',active());await until(editor,'restored rich editor');assert.equal(editor().getHTML(),later);assert.equal(await module.db.assets.count(),1);assert.ok(module.unsaved())
  await until(()=>!saveButton()?.disabled,'restored explicit Save');assert.equal(await saveFromIsland(c.id),true);assert.equal((await module.db.entries.get(row.id)).html,later);assert.equal(module.kids(c.id).filter(x=>x.name==='Media late recovery').length,1)
  assert.equal(await module.db.assets.count(),1);assert.deepEqual(new Uint8Array(await (await module.db.assets.get(ref)).blob.arrayBuffer()),bytes);assert.equal(await module.studyRecoveryOffer(c.id),undefined)
 })
 await click('Open flowcharts');await until(()=>button('Create flowchart',active()),'flowchart list')
 await test('Flowchart textarea remains disabled; if a queued input is delivered during DB write, retain draft and revalidate',async()=>{
  await click('Create flowchart',active());await field('Flowchart title','Flow late')
  const old='flowchart LR\n A[Earlier]-->B[Review]',next='flowchart LR\n A[தமிழ் Later]-->B[Review]'
  await field('Flowchart code',old);await until(()=>active().querySelector('.flowchart-diagram')&&!saveButton()?.disabled,'verified old preview')
  const source=control('Flowchart code'),held=await holdSave(f.id);let result
  try{await until(()=>source.disabled,'Source disabled during Save');assert.equal(module.kids(f.id).length,0)
   setValue(source,next);console.log('FLOW_LATE_EDITOR_STATE',JSON.stringify({disabled:source.disabled,domValue:source.value}));assert.equal(source.value,next,'Synthetic queued event delivered despite disabled UI')
  }finally{result=await held.finish()}
  await until(()=>module.kids(f.id).length===1,'Flow earlier durable')
  const row=module.kids(f.id)[0],draft=module.getCollectionDraftActionsSnapshot().find(r=>r.ownerId===f.id)
  console.log('FLOW_LATE_RESULT',JSON.stringify({result,answer:row.answer,draftStillOpen:!!draft,textarea:control('Flowchart code')?.value}))
  assert.equal(row.answer,old);assert.equal(result,false);assert.ok(draft);assert.equal(control('Flowchart code').value,next);await until(()=>!saveButton()?.disabled,'new verified preview');assert.equal(await saveFromIsland(f.id),true);assert.equal(module.kids(f.id).length,1);assert.equal((await module.db.entries.get(row.id)).answer,next)
 })
 await click('Open stickies');await until(()=>button('Add sticky',active()),'sticky list')
 await test('Sticky actual newer transaction while DB held stays unsaved and retry saves exact',async()=>{
  await click('Add sticky',active());assert.equal(active().querySelector('[aria-label="Sticky title"]'),null)
  const ed=await until(()=>active().querySelector('.sticky-collection-editor')?.editor,'Sticky rich');ed.commands.setContent(firstHtml,{emitUpdate:true})
  const held=await holdSave(s.id);let result
  try{await until(()=>!ed.isEditable,'Sticky disabled during Save');assert.equal(module.kids(s.id).length,0)
   const changed=ed.commands.setContent(lateHtml,{emitUpdate:true});assert.equal(ed.getHTML(),lateHtml);console.log('STICKY_LATE_EDITOR_STATE',JSON.stringify({editable:ed.isEditable,transactionDelivered:changed}))
  }finally{result=await held.finish()}
  await until(()=>module.kids(s.id).length===1,'Sticky earlier durable')
  const row=module.kids(s.id)[0],draft=module.getCollectionDraftActionsSnapshot().find(r=>r.ownerId===s.id)
  console.log('STICKY_LATE_RESULT',JSON.stringify({result,html:row.html,draftStillOpen:!!draft,editor:ed.getHTML()}))
  assert.equal(row.html,firstHtml);assert.equal(row.name,'Earlier தமிழ் snapshot');assert.equal(result,false);assert.ok(draft);assert.equal(ed.getHTML(),lateHtml)
  await until(()=>!saveButton()?.disabled,'Sticky retry ready');assert.equal(await saveFromIsland(s.id),true);assert.equal(module.kids(s.id)[0].html,lateHtml);assert.equal(module.kids(s.id)[0].name,'Earlier தமிழ் snapshot');assert.equal(module.kids(s.id).length,1)
 })
 unmount()
}finally{
 console.log(JSON.stringify({results,passed:results.filter(x=>x.status==='PASS').length,failed:results.filter(x=>x.status==='FAIL').length},null,2))
 if(module)module.db.close();for(const worker of workers)worker.terminate();dom.window.close();await rm(bundleDir,{recursive:true,force:true})
 if(results.some(x=>x.status==='FAIL'))process.exitCode=1
}
