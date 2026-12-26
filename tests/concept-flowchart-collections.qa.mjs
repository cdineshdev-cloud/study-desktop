import {assertCompactToolbar} from './compact-toolbar-helper.mjs'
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
async function saveImageChoice(){const b=await until(()=>[...document.querySelectorAll('dialog.image-choice-dialog button')].find(b=>b.textContent==='Save'&&!b.disabled),'image choice Save');b.click();await until(()=>!document.querySelector('dialog.image-choice-dialog'),'image choice closed')}
async function selectFile(file){
 const pick=await until(()=>document.querySelector('input[type=file]'),'file picker')
 Object.defineProperty(pick,'files',{value:[file],configurable:true})
 pick.dispatchEvent(new Event('change',{bubbles:true}));await sleep(60)
}
async function closeActive(){const a=await until(active,'active window');await click('Close window',a);await until(()=>!a.isConnected,'window closed')}
async function backupPanel(){await click('Desktop actions');await openSettingsTileDOM('Backup & Restore',until);await until(dialog,'backup panel')}

try{
 await symlink(join(checkout,'node_modules'),join(bundleDir,'node_modules'),'dir')
 await build({entryPoints:[join(checkout,'src/workers/flow-worker.ts')],platform:'node',format:'esm',bundle:true,external:['mermaid'],outfile:workerBundle,logLevel:'error'})
 await writeFile(workerBridge,"import{parentPort}from'node:worker_threads';globalThis.postMessage=x=>parentPort.postMessage(x);let ready=false;const queued=[];parentPort.on('message',data=>ready?globalThis.onmessage({data}):queued.push(data));await import('./flow-worker.mjs');ready=true;for(const data of queued)globalThis.onmessage({data});")
 // Collection-focused harness renders the actual documentation component in a separate window and relays the same events. The production shell is independently exercised by system-app-windows.qa.mjs.
 const harness=`import React,{useState,useEffect} from 'react';import{createRoot}from'react-dom/client';import{ConceptsCollection}from'./src/features/concepts/concepts-collection';import{FlowchartsCollection,FlowchartDocumentation}from'./src/features/flowcharts/flowcharts-collection';import{canLeaveCollection,handleCollectionBack}from'./src/desktop/collection-routing';import{init,fresh,put}from'./src/storage/store';export * from './src/storage/store';export * from './src/desktop/collection-routing';export * from './src/backup/parquet';export * from './src/features/media/image-codecs';export * from './src/features/media/image-adaptive';
 export async function start(){
  await init();const c=fresh('concepts','','QA Concepts'),f=fresh('flowcharts','','QA Flowcharts'),lc={...fresh('concept','','Legacy concept'),label:'legacy topic',html:'<p><strong>Legacy exact</strong></p>',trick:'legacy trick'},lf={...fresh('flowchart','','Legacy flowchart'),answer:'flowchart LR\\n A-->B'};await put(c,f,lc,lf)
  function Harness(){const [owner,setOwner]=useState(c.id),[childId,setChild]=useState<string|undefined>(),[active,setActive]=useState(true),[docs,setDocs]=useState<any>(null),[docsActive,setDocsActive]=useState(false)
   useEffect(()=>{const open=(event:Event)=>{setDocs((event as CustomEvent).detail);setDocsActive(true)};window.addEventListener('study-open-flowchart-documentation',open);return()=>window.removeEventListener('study-open-flowchart-documentation',open)},[])
   const route=(next?:string)=>{void canLeaveCollection(owner).then(ok=>{if(ok)setChild(next)})}
   const switchTo=(next:string)=>{void canLeaveCollection(owner).then(ok=>{if(ok){setChild(undefined);setOwner(next)}})}
   return <><button aria-label="Open concepts" onClick={()=>switchTo(c.id)}>Concepts</button><button aria-label="Open flowcharts" onClick={()=>switchTo(f.id)}>Flowcharts</button><button aria-label="Toggle active" onClick={()=>setActive(v=>!v)}>{active?'Minimize':'Restore'}</button><button aria-label="Shell Back" onClick={()=>void handleCollectionBack(owner).then(handled=>{if(!handled)route(undefined)})}>Back</button><div id="windows"><section className={"window "+(docsActive?"":"active")} data-entry-id={owner} aria-label={owner===c.id?'Concepts':'Flowcharts'}>{owner===c.id?<ConceptsCollection key={owner} id={owner} childId={childId} onOpenChild={route} active={active&&!docsActive}/>:<FlowchartsCollection key={owner} id={owner} childId={childId} onOpenChild={route} active={active&&!docsActive}/>}</section>{docs&&<section className={"window "+(docsActive?"active":"")} data-system-window="Flowchart Documentation" aria-label="Flowchart Documentation"><button aria-label="Close window" onClick={()=>{setDocs(null);setDocsActive(false)}}>Close</button><FlowchartDocumentation active={docsActive} onUseExample={source=>{window.dispatchEvent(new CustomEvent("study-use-flowchart-example",{detail:{...docs,source}}));setDocsActive(false)}}/></section>}</div></>
  }createRoot(document.getElementById('root')!).render(<Harness/>);return {c,f,lc,lf}
 }`
 await build({stdin:{contents:harness,resolveDir:checkout,loader:'tsx',sourcefile:'qa-study-collections.tsx'},platform:'node',format:'esm',bundle:true,outfile:target,jsx:'automatic',logLevel:'error'})
 module=await import(pathToFileURL(target).href);initCodecs()
 const {c,f,lc,lf}=await module.start()
 await until(active,'mounted collection root')
 const control=label=>active()?.querySelector('[aria-label='+JSON.stringify(label)+']')
 const field=async(label,value)=>setValue(await until(()=>control(label),label),value)
 const saveButton=()=>active()?.querySelector('button[type=submit]')
 const save=async()=>{const b=await until(()=>{const x=saveButton();return x&&!x.disabled&&x},'manual Save enabled');b.click()}
 const draftRow=owner=>module.getCollectionDraftActionsSnapshot().find(x=>x.ownerId===owner)
 const saveFromIsland=owner=>module.saveCollectionDraft(owner)
 const savedCounts=()=>({concepts:module.kids(c.id).length,flows:module.kids(f.id).length})
 let concept,flow,asset,html
 await test('Concept Add rejects new image ingestion; only explicit Save commits rich Extra and historical images are retained',async()=>{
  await click('Add concept',active());await until(()=>control('Concept text'),'new concept editor')
  assert.equal(draftRow(c.id),undefined);await field('Concept text','Temporary name');await until(()=>draftRow(c.id)?.childName==='Temporary name','island draft name');await field('Concept text','தமிழ் concept');assert.equal(draftRow(c.id)?.name,'QA Concepts.concept');assert.equal(draftRow(c.id)?.childName,'தமிழ் concept');await field('Concept topic','இணையம்');await field('Concept memory trick','Memory phrase')
  const ed=await until(editor,'rich concept extra');assertCompactToolbar(active(),{images:false,tables:true});ed.commands.setContent('<p><strong>தமிழ்</strong> Extra</p>',{emitUpdate:true})
  assert.equal(control('Meaning'),null);assert.equal(control('Tamil Meaning'),null)
  // DC's latest requirement: Concepts is a manual writing tool; dictionary,
  // prompt and template shortcuts are exclusive to Terms. Typing must remain
  // local, with no request, clipboard mutation or implicit Extra generation.
  const fetchBefore=globalThis.fetch,calls=[],clipboardBefore=clipboard
  globalThis.fetch=async(...args)=>{calls.push(args);throw Error('Concept typing must not contact a dictionary')}
  try{
   const assertManual=()=>{
    for(const name of ['AI Prompt','Look up (online)','Cancel dictionary lookup','Add dictionary details to Extra','Add to Extra (dictionary details)','Insert Definition in Extra','Insert Examples in Extra','Insert Synonyms in Extra','Insert Antonyms in Extra'])assert.equal(button(name,active()),null,name+' must be Terms-only')
    assert.equal(active().querySelector('.term-lookup,.term-lookup-result,.term-extra-chips'),null)
    assert.doesNotMatch(active().textContent,/Look up sends only the Text|No dictionary result/)
   }
   assertManual();await field('Concept text','Different');await field('Concept text','கல்வி');await field('Concept text','தமிழ் concept');assertManual()
   assert.equal(calls.length,0);assert.equal(clipboard,clipboardBefore)
   assert.match(ed.getHTML(),/<strong>தமிழ்<\/strong>/);assert.equal(control('Concept memory trick').value,'Memory phrase');assert.equal(await module.db.assets.count(),0);assert.equal(module.kids(c.id).length,0)
  }finally{globalThis.fetch=fetchBefore}

  const before=editor().getHTML(),surface=active().querySelector('.editor-surface');assert.equal(button('Insert image',active()),null)
  assert.equal(active().querySelector('.collection-extra-title')?.textContent,'Extra details (rich text, links and tables)');assert.doesNotMatch(active().querySelector('.collection-extra-title')?.textContent,/images|attachments/i)
  for(const name of ['choose-study-image','insert-study-file'])surface.dispatchEvent(new CustomEvent(name,{detail:new File([png],'qa-blocked-concept.png',{type:'image/png'})}))
  await sleep(80);assert.equal(document.querySelector('dialog.image-choice-dialog'),null);assert.equal(editor().getHTML(),before);assert.equal(await module.db.assets.count(),0)
  assert.deepEqual(savedCounts(),{concepts:0,flows:0});assert.equal(await module.db.assets.count(),0);await assert.rejects(module.makeBackup(),/Save or cancel|unsaved/i)
  await click('Toggle active');await sleep(100);assert.equal(draftRow(c.id)?.childName,'தமிழ் concept');assert.equal(module.kids(c.id).length,0);const firstSave=saveFromIsland(c.id),secondSave=saveFromIsland(c.id);assert.equal(firstSave,secondSave);assert.equal(await firstSave,true);assert.equal(draftRow(c.id),undefined);await click('Toggle active');await until(()=>module.kids(c.id).length===1,'concept committed');await until(()=>button('Add concept',active()),'concept list')
  concept=module.kids(c.id)[0];assert.equal(concept.name,'தமிழ் concept');assert.equal(concept.label,'இணையம்');assert.equal(concept.trick,'Memory phrase');assert.match(concept.html,/<strong>தமிழ்<\/strong>/)
  assert.equal(await module.db.assets.count(),0)
  // Existing/imported figures remain valid even though new image ingestion is
  // no longer offered in Concept Extra. Seed an historical asset explicitly.
  const encoded=await convert(new Blob([png],{type:'image/png'}),'image/png');assert.equal(encoded.kind,'optimized')
  asset={id:'qa-historical-concept-image',name:'historical.webp',blob:new Blob([encoded.bytes],{type:'image/webp'})}
  await module.saveAsset(asset);await module.patch(concept.id,{html:concept.html+'<figure data-asset="'+asset.id+'" data-media="image" data-caption="Historical concept image"></figure>'})
  concept=module.get(concept.id);await assertWebp(asset.blob);assert.ok(concept.html.includes(asset.id));html=concept.html
 })
 await test('Flashcard front hides answer, back shows Memory Trick only; Info shows Extra; edit retains exact rich HTML',async()=>{
  const spoken=[],localVoice={localService:true,lang:'ta-IN'},cloudVoice={localService:false,lang:'ta-IN'}
  const speech={getVoices:()=>[cloudVoice,localVoice],cancel(){},speak:u=>{spoken.push(u);u.onstart?.({})}}
  set('speechSynthesis',speech);Object.defineProperty(dom.window,'speechSynthesis',{value:speech,configurable:true});set('SpeechSynthesisUtterance',class{constructor(text){this.text=text}})
  await click('Pronounce தமிழ் concept',active());assert.equal(spoken.length,1);assert.equal(spoken[0].voice,localVoice);assert.equal(spoken[0].text,'தமிழ் concept')
  speech.getVoices=()=>[cloudVoice];await click('Pronounce தமிழ் concept',active());assert.equal(spoken.length,1)
  const flashSwitch=active().querySelector('input[role=switch][aria-label="Flashcard mode"]');assert.ok(flashSwitch);flashSwitch.click();assert.equal(flashSwitch.checked,true);await until(()=>!active().textContent.includes('Memory phrase'),'front hides details');assert.equal(button('Concept details: தமிழ் concept',active()),null)
  const frontFlip=button('Tap here to flip — to details: தமிழ் concept',active());assert.equal(frontFlip.querySelector('.flip-label-wide').textContent,'Tap here to flip');assert.equal(frontFlip.querySelector('.flip-label-short').textContent,'Flip')
  assert.ok(frontFlip.getAttribute('aria-label').startsWith(frontFlip.querySelector('.flip-label-wide').textContent)&&frontFlip.getAttribute('aria-label').toLowerCase().includes(frontFlip.querySelector('.flip-label-short').textContent.toLowerCase()),'Voice access must match concept front caption')
  await click('Tap here to flip — to details: தமிழ் concept',active());await until(()=>active().textContent.includes('Memory phrase'),'back memory')
  const backFlip=button('Tap here to flip — to concept: தமிழ் concept',active());assert.equal(backFlip.querySelector('.flip-label-wide').textContent,'Tap here to flip');assert.equal(backFlip.querySelector('.flip-label-short').textContent,'Flip')
  assert.ok(backFlip.getAttribute('aria-label').startsWith(backFlip.querySelector('.flip-label-wide').textContent)&&backFlip.getAttribute('aria-label').toLowerCase().includes(backFlip.querySelector('.flip-label-short').textContent.toLowerCase()),'Voice access must match concept back caption')
  assert.ok(!active().textContent.includes('தமிழ் Extra'))
  const info=button('Concept details: தமிழ் concept',active());assert.ok(info);info.focus();await click('Concept details: தமிழ் concept',active());await until(()=>dialog()?.getAttribute('aria-label')==='Concept details','concept details dialog')
  const region=dialog().querySelector('[aria-label="Extra details"]');assert.match(region.textContent,/தமிழ் Extra/);assert.ok(region.querySelector('strong'));assert.ok(region.querySelector('[data-asset]'));assert.doesNotMatch(region.textContent,/Memory phrase/)
  assert.equal(draftRow(c.id),undefined);assert.equal(module.get(concept.id).html,html);assert.equal(await module.db.assets.count(),1)
  await click('Close dialog',dialog());await until(()=>!dialog(),'details closed');assert.equal(document.activeElement,info);assert.ok(active().textContent.includes('Memory phrase'))
  flashSwitch.click();assert.equal(flashSwitch.checked,false);await until(()=>active().textContent.includes('தமிழ் Extra'),'normal concept restored')
  const original=module.get(concept.id),node=id=>active().querySelector('[data-card-id="'+id+'"]')
  const openMenu=async(row,keyboard=false)=>{const target=node(row.id);assert.ok(target);const e=keyboard?new KeyboardEvent('keydown',{key:'ContextMenu',bubbles:true,cancelable:true}):new MouseEvent('contextmenu',{bubbles:true,cancelable:true,button:2,clientX:40,clientY:40});target.dispatchEvent(e);assert.equal(e.defaultPrevented,true);return until(()=>document.querySelector('[role=menu][aria-label="Actions for '+row.name+'"]'),'exact concept menu')}
  const choose=async(menu,label)=>{[...menu.querySelectorAll('[role=menuitem]')].find(el=>el.textContent===label).click();await sleep(45)}
  let cardMenu=await openMenu(original,true);assert.ok([...cardMenu.querySelectorAll('[role=menuitem]')].some(el=>el.textContent==='Save as PNG'));await choose(cardMenu,'Duplicate concept')
  await until(()=>module.kids(c.id).length===2,'duplicated concept');const copy=module.kids(c.id).find(x=>x.id!==concept.id);await until(()=>node(copy.id),'duplicate card rendered');assert.equal(copy.html,html);assert.equal(await module.db.assets.count(),1)
  cardMenu=await openMenu(copy);await choose(cardMenu,'Open details');const full=await until(()=>document.querySelector('dialog[aria-label="Concept details"][open]'),'saved full details');assert.match(full.textContent,/Memory phrase/);assert.match(full.textContent,/தமிழ் Extra/);await click('Close dialog',full)
  cardMenu=await openMenu(copy);await choose(cardMenu,'Move concept to Trash');const confirm=await until(()=>document.querySelector('dialog[aria-label="Move concept to Trash?"][open]'),'confirmation');await click('Cancel',confirm);assert.equal(module.get(copy.id).trash,undefined)
  cardMenu=await openMenu(copy);await choose(cardMenu,'Move concept to Trash');await submit('Move to Trash');await until(()=>!!module.get(copy.id).trash,'exact duplicate trashed');assert.deepEqual(module.get(concept.id),original);assert.equal(await module.db.assets.count(),1)
  await click('Edit தமிழ் concept',active());await field('Concept topic','')
  await until(editor,'existing rich extra');await save();await until(()=>module.get(concept.id).label==='','optional topic saved')
  assert.equal(module.get(concept.id).html,html);assert.equal(await module.db.assets.count(),1);await until(()=>active().textContent.includes('No topic'),'ungrouped concept')
 })
 await test('Stale concept draft cannot overwrite a newly committed entry',async()=>{
  await click('Edit தமிழ் concept',active());await field('Concept memory trick','Unsaved stale memory')
  await module.patch(concept.id,{name:'Externally committed concept'})
  await sleep(120);assert.equal(await saveFromIsland(c.id),false);assert.ok(draftRow(c.id));await until(()=>active().textContent.includes('This item changed'),'stale guard error')
  assert.equal(module.get(concept.id).name,'Externally committed concept');assert.equal(module.get(concept.id).trick,'Memory phrase')
  assert.equal(control('Concept memory trick').value,'Unsaved stale memory')
  allowDiscard=true;await click('Cancel concept edit',active());await until(()=>button('Add concept',active()),'stale draft discarded')
 })
 await test('New draft cancel and shell Back guard preserve dirty state until explicit discard',async()=>{
  await click('Add concept',active());await field('Concept text','Do not persist')
  allowDiscard=false;await click('Shell Back');await sleep(80);assert.equal(control('Concept text').value,'Do not persist')
  await click('Toggle active');await sleep(70);assert.equal(control('Concept text').value,'Do not persist');await click('Toggle active')
  await click('Open flowcharts');await sleep(80);assert.equal(control('Concept text').value,'Do not persist')
  assert.deepEqual(savedCounts(),{concepts:1,flows:0});assert.equal(await saveFromIsland(c.id),false);await until(()=>active().textContent.includes('Memory Trick is required.'),'required memory validation');assert.equal(module.kids(c.id).length,1);await field('Concept text','');assert.equal(await saveFromIsland(c.id),false);assert.ok(draftRow(c.id));await until(()=>active().textContent.includes('Enter a concept title'),'invalid concept title error');allowDiscard=true;await click('Cancel concept edit',active());await until(()=>button('Add concept',active()),'discard returned list')
  assert.deepEqual(savedCounts(),{concepts:1,flows:0});assert.equal(draftRow(c.id),undefined);assert.equal(await module.db.assets.count(),1)
  await click('Open flowcharts');await until(()=>button('Create flowchart',active()),'flowchart list')
 })
 await test('Flowchart valid local Mermaid preview required, manual Save creates only one diagram and Copy source works',async()=>{
  const openDocs=async()=>{const origin=active();assert.equal(origin.querySelector('.collection-flow-docs'),null,'documentation must not expand inside a learning window');await click('Flowchart Documentation',origin);await until(()=>active()?.dataset.systemWindow==='Flowchart Documentation'&&(control('Search flowchart documentation')||button('Open search flowchart documentation',active())),'separate offline docs window');if(!control('Search flowchart documentation'))await click('Open search flowchart documentation',active());await until(()=>control('Search flowchart documentation'),'expanded documentation search');assert.equal(document.querySelectorAll('[data-system-window="Flowchart Documentation"]').length,1,'docs window must be unique')}
  const closeDocs=async()=>{const win=document.querySelector('[data-system-window="Flowchart Documentation"]');if(win){await click('Close window',win);await until(()=>!win.isConnected,'separate docs closed')}}
  await openDocs();assert.ok(active().textContent.includes('30 diagram types'))
  await field('Search flowchart documentation','sequence diagram');await until(()=>button('Copy example: Sequence diagram',active()),'searched example');assert.equal(button('Copy example: Gantt chart',active()),null)
  await click('Copy example: Sequence diagram',active());assert.match(clipboard,/sequenceDiagram/)
  await click('Preview example: Sequence diagram',active());await until(()=>active().querySelector('.collection-flow-docs .flowchart-diagram'),'local docs example preview')
  const docPreview=active().querySelector('.collection-flow-docs button[aria-expanded="true"]')
  const docLabel={caption:docPreview.textContent.trim(),name:docPreview.getAttribute('aria-label')}
  docPreview.click();await until(()=>!active().querySelector('.collection-flow-docs .flowchart-diagram'),'hide docs example')
  await click('Preview example: Sequence diagram',active());await until(()=>active().querySelector('.collection-flow-docs .flowchart-diagram'),'reopen docs example')
  await click('Use example: Sequence diagram',active());await until(()=>control('Flowchart code'),'new example draft');assert.match(control('Flowchart code').value,/sequenceDiagram/);assert.equal(module.kids(f.id).length,0)
  await click('Cancel flowchart edit',active());await until(()=>button('Create flowchart',active()),'example discarded');assert.equal(module.kids(f.id).length,0)
  await click('Create flowchart',active());await field('Flowchart title','QA chart')
  const initialSource=control('Flowchart code').value
  await openDocs();await field('Search flowchart documentation','pie chart');await until(()=>button('Use example: Pie chart',active()),'searched pie')
  allowDiscard=false;await click('Use example: Pie chart',active());await until(()=>control('Flowchart code'),'returned to unchanged editor');assert.equal(control('Flowchart code').value,initialSource)
  await openDocs();await field('Search flowchart documentation','pie chart');await until(()=>button('Use example: Pie chart',active()),'reopened independent docs')
  allowDiscard=true;await click('Use example: Pie chart',active());await until(()=>control('Flowchart code'),'returned to source window');assert.match(control('Flowchart code').value,/pie title/);assert.equal(module.kids(f.id).length,0)
  await closeDocs()
  await field('Flowchart code','%%{init:{}}%%\nflowchart LR\n A-->B')
  await until(()=>active().textContent.includes('disabled'),'unsafe source rejected');assert.equal(saveButton().disabled,true);assert.equal(module.kids(f.id).length,0);assert.equal(await saveFromIsland(f.id),false);assert.ok(draftRow(f.id));await until(()=>active().textContent.includes('Valid preview required'),'invalid flowchart error')
  const code='flowchart LR\n A[தமிழ் concept] --> B[Review]'
  await field('Flowchart code',code);await until(()=>active().querySelector('.flowchart-diagram')&&!saveButton()?.disabled,'actual Mermaid preview')
  const svg=await blobs.get(active().querySelector('.flowchart-diagram').src).text();const xml=new DOMParser().parseFromString(svg,'image/svg+xml');const labels=[...xml.getElementsByTagNameNS('http://www.w3.org/2000/svg','text')].map(t=>{const spans=[...t.getElementsByTagNameNS('http://www.w3.org/2000/svg','tspan')];return (spans.length?spans.map(x=>x.textContent).join(' '):t.textContent).replace(/\s+/g,' ').trim()});assert.ok(labels.includes('தமிழ் concept'));assert.equal(module.kids(f.id).length,0)
  assert.equal(draftRow(f.id)?.childName,'QA chart');assert.equal(await saveFromIsland(f.id),true);assert.equal(draftRow(f.id),undefined);await until(()=>module.kids(f.id).length===1,'flowchart committed');flow=module.kids(f.id)[0];assert.equal(flow.answer,code)
  await click('Copy Mermaid code',active());assert.equal(clipboard,code);await click('All flowcharts',active());await until(()=>button('Create flowchart',active()),'flowchart list')
  await until(()=>active().querySelector('.flowchart-diagram'),'automatic first list card preview');const listPreview=active().querySelector('.collection-flow-card button[aria-pressed="true"]'),listLabel={caption:listPreview.textContent.trim(),name:listPreview.getAttribute('aria-label')};listPreview.click();await until(()=>!active().querySelector('.flowchart-diagram'),'hide list preview');await click('Preview QA chart',active());await until(()=>active().querySelector('.flowchart-diagram'),'list preview on demand')
  assert.deepEqual({docs:docLabel,list:listLabel},{docs:{caption:'Hide preview',name:'Hide preview example: Sequence diagram'},list:{caption:'Hide preview',name:'Hide preview QA chart'}},'expanded diagram controls must expose the visible Hide preview action')
 })
 await test('Collection children and standalone legacy entries roundtrip exact JSON and Parquet',async()=>{
  const snapshot=await module.makeBackup(),decoded=await module.decodeParquet(new Blob([module.encodeParquet(snapshot)]))
  assert.deepEqual(decoded,JSON.parse(JSON.stringify(snapshot)))
  const read=await module.readBackup(new File([JSON.stringify(snapshot)],'collections.json'));assert.equal(read.count,snapshot.entries.length)
  const child=decoded.entries.find(x=>x.id===concept.id),chart=decoded.entries.find(x=>x.id===flow.id)
  assert.equal(child.parentId,c.id);assert.equal(child.html,html);assert.equal(chart.parentId,f.id);assert.equal(chart.answer,flow.answer)
  assert.equal(decoded.entries.find(x=>x.id===lc.id).html,lc.html);assert.equal(decoded.entries.find(x=>x.id===lf.id).answer,lf.answer)
 })
 await test('Flowchart edit cancel/guard preserves original source and minimizes worker safely',async()=>{
  await click('Open QA chart',active());await click('Edit flowchart',active());await field('Flowchart code','flowchart LR\n A[Discard draft] --> B[Ignore]')
  allowDiscard=false;await click('Shell Back');await sleep(70);assert.match(control('Flowchart code').value,/Discard draft/);assert.equal(module.get(flow.id).answer,flow.answer)
  await click('Toggle active');await sleep(80);assert.match(control('Flowchart code').value,/Discard draft/);await click('Toggle active')
  await until(()=>active().querySelector('.flowchart-diagram'),'preview resumes')
  allowDiscard=true;await click('Cancel flowchart edit',active());await until(()=>button('Edit flowchart',active()),'detail after cancel');assert.equal(module.get(flow.id).answer,flow.answer);assert.equal(draftRow(f.id),undefined)
  assert.deepEqual(module.get(lc.id),lc);assert.deepEqual(module.get(lf.id),lf)
  await click('Delete flowchart',active());await until(()=>module.get(flow.id).trash,'explicit Trash');assert.equal(module.kids(f.id).length,0)
 })
}finally{
 console.log(JSON.stringify({results,passed:results.filter(x=>x.status==='PASS').length,failed:results.filter(x=>x.status==='FAIL').length,workerStarts:started,workerTerminations:terminated},null,2))
 for(const w of workers)w.terminate();dom.window.close();await rm(bundleDir,{recursive:true,force:true});process.exitCode=results.length!==7||results.some(x=>x.status==='FAIL')?1:0;process.exit(process.exitCode)
}
