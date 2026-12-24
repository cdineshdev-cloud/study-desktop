import {openNewFilesDOM,openDesktopActionsDOM,openSettingsTileDOM} from './desktop-actions-helper.mjs'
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
 constructor(){
  this.onmessage=null;this.onerror=null;this.onmessageerror=null
  started++
  this.worker=new NodeWorker(workerBridge)
  workers.add(this)
  this.worker.on('message',data=>{if(this.deferred){this.held=data;return};this.onmessage?.({data})})
  this.worker.on('error',error=>this.onerror?.(error))
  this.worker.on('messageerror',error=>this.onmessageerror?.(error))
 }
 postMessage(data){this.request=data;if(deferNext){deferNext=false;this.deferred=true;lastDeferred=this};this.worker.postMessage(data)}
 terminate(){terminated++;workers.delete(this);void this.worker.terminate()}
}
set('Worker',TestWorker)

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
 await symlink(join(checkout,'node_modules'),join(bundleDir,'node_modules'),'dir')
 await build({entryPoints:[join(checkout,'src/workers/flow-worker.ts')],platform:'node',format:'esm',bundle:true,external:['mermaid'],outfile:workerBundle,logLevel:'error'})
 await writeFile(workerBridge,"import{parentPort}from'node:worker_threads';globalThis.postMessage=x=>parentPort.postMessage(x);let ready=false;const queued=[];parentPort.on('message',data=>ready?globalThis.onmessage({data}):queued.push(data));await import('./flow-worker.mjs');ready=true;for(const data of queued)globalThis.onmessage({data});")
 await build({stdin:{contents:"import './src/app/main';export * from './src/storage/store';export * from './src/shared/editor/drafts';export * from './src/backup/parquet';export * from './src/features/flowcharts/flowchart';export * from './src/features/flowcharts/mermaid-policy';export * from './src/features/flowcharts/mermaid-svg';",resolveDir:checkout,loader:'tsx',sourcefile:'qa-studyfiles-entry.tsx'},platform:'node',format:'esm',bundle:true,outfile:target,jsx:'automatic',logLevel:'error'})
 module=await import(pathToFileURL(target).href)
 let outer,inner,concept,flow,snapshot,parquet
 await test('Nested folder creation and concept UI explicit Save',async()=>{
  await until(()=>document.querySelector('#desktop .finder-desktop[role="region"]'),'desktop ready')
  await create('Folder','QA outer',true)
  outer=await until(()=>[...module.items.values()].find(x=>x.name==='QA outer'))
  ;(await until(()=>button('QA outer — Folder'),'outer tile')).dispatchEvent(new MouseEvent('dblclick',{bubbles:true,cancelable:true,detail:2}))
  await until(()=>active()?.getAttribute('aria-label')==='QA outer','outer open')
  await create('Folder','QA inner')
  inner=await until(()=>[...module.items.values()].find(x=>x.name==='QA inner'))
  assert.equal(inner.parentId,outer.id)
  ;(await until(()=>button('QA inner — Folder',active()),'inner tile')).dispatchEvent(new MouseEvent('dblclick',{bubbles:true,cancelable:true,detail:2}))
  await until(()=>active()?.getAttribute('aria-label')==='QA inner','inner open')
  // Standalone individual records are legacy-compatible, not created by the new file menu.
  concept=module.fresh('concept',inner.id,'QA concept');await module.put(concept)
  ;(await until(()=>button('QA concept — Concept',active()),'legacy concept tile')).dispatchEvent(new MouseEvent('dblclick',{bubbles:true,cancelable:true,detail:2}))
  assert.equal(concept.parentId,inner.id)
  const win=await until(()=>entryWindow(concept.id),'concept window: '+concept.id)
  assert.equal(win.getAttribute('aria-label'),'QA concept');await legacyReady(win)
  setValue(await until(()=>win.querySelector('input[aria-label="Concept topic"]')),'இணையம் Networks')
  setValue(win.querySelector('input[aria-label="Concept title"]'),'தமிழ் concept')
  const ed=await until(editor,'concept editor')
  await module.saveAsset({id:'concept-asset',name:'reference.txt',blob:new Blob(['Tamil study reference'],{type:'text/plain'})})
  ed.commands.setContent('<p><strong>தமிழ்</strong> concept detail</p><figure data-asset="concept-asset" data-media="file"></figure>',{emitUpdate:true})
  assert.equal(module.get(concept.id)?.name,'QA concept');await saveLegacy(win);await until(()=>module.get(concept.id)?.html?.includes('concept detail')&&module.get(concept.id)?.label==='இணையம் Networks'&&module.get(concept.id)?.name==='தமிழ் concept','concept saved')
  assert.equal((await module.db.entries.get(concept.id)).label,'இணையம் Networks')
  assert.equal(module.find('Networks')[0].id,concept.id)
  await closeActive()
 })
 await test('Flowchart UI live preview and source save',async()=>{
  flow=module.fresh('flowchart',inner.id,'QA flowchart');await module.put(flow)
  ;(await until(()=>button('QA flowchart — Flowchart',active()),'legacy flowchart tile')).dispatchEvent(new MouseEvent('dblclick',{bubbles:true,cancelable:true,detail:2}))
  assert.equal(flow.parentId,inner.id)
  const win=await until(()=>entryWindow(flow.id),'flowchart window: '+flow.id)
  assert.equal(win.getAttribute('aria-label'),'QA flowchart');await legacyReady(win)
  const code=await until(()=>win.querySelector('textarea[aria-label="Flowchart code"]'),'flowchart editor')
  assert.match(code.value,/flowchart TD/)
  const image=()=>win.querySelector('img.flowchart-diagram')
  const svg=async()=>{const img=image();return img?blobs.get(img.src)?.text():null}
  await until(image,'actual default Mermaid image')
  assert.match(await svg(),/data-mermaid-version="13\.0\.0"/)
  const src='flowchart LR\n subgraph Learn\n A[தமிழ்] --> B{Check}\n end\n B -->|Yes| C(Finish)\n classDef hi fill:#def,stroke:#456;\n class A hi;'
  setValue(code,src)
  await saveLegacy(win);await until(()=>module.get(flow.id)?.answer===src,'source explicitly saved')
  assert.equal((await module.db.entries.get(flow.id)).answer,src)
  await until(image,'complex full Mermaid image')
  const rendered=await svg()
  for(const phrase of ['தமிழ்','Learn','Yes','Finish'])assert.match(rendered,new RegExp(phrase))
  assert.equal(win.querySelector('.flowchart-canvas svg'),null,'diagram must be inert image, not live SVG DOM')
  await click('Zoom in diagram',win)
  assert.match(win.querySelector('.flowchart-toolbar').textContent,/115%/)
  await click('Export diagram SVG',win)
  assert.match(downloaded.filename,/\.svg$/)
  assert.equal(await downloaded.blob.text(),rendered)
  // Switching a ready chart to the background releases its idle worker but preserves
  // the immutable preview, local source, zoom, scroll coordinates and export.
  const canvas=win.querySelector('.flowchart-canvas'),readyUrl=image().src,readyStarts=started,readyTerms=terminated
  canvas.scrollLeft=37;canvas.scrollTop=21;canvas.dispatchEvent(new Event('scroll'))
  await click('Show QA inner',document.querySelector('#dock'))
  await until(()=>!win.classList.contains('active')&&terminated===readyTerms+1,'background worker released')
  assert.equal(win.hidden,false,'inactive desktop window remains mounted')
  assert.equal(image().src,readyUrl,'completed preview remains retained')
  await click('Show QA flowchart',document.querySelector('#dock'))
  await until(()=>entryWindow(flow.id),'chart reactivated')
  await until(()=>canvas.scrollLeft===37&&canvas.scrollTop===21,'pan restored')
  assert.match(win.querySelector('.flowchart-toolbar').textContent,/115%/)
  assert.equal(started,readyStarts,'ready source should not start replacement worker')
  assert.equal(image().src,readyUrl)
  await click('Export diagram SVG',win)
  assert.equal(await downloaded.blob.text(),rendered,'export remains identical after reactivation')
  // Suspend a real in-flight render, hold its response at the test adapter, then resume.
  const interrupted='flowchart TD\n A[Resume safely] --> B[Latest only]'
  deferNext=true
  setValue(code,interrupted)
  await until(()=>lastDeferred&&lastDeferred.request?.source===interrupted,'actual worker submitted interrupted render')
  const interruptedWorker=lastDeferred,interruptedTerms=terminated
  await click('Minimize window',win)
  await until(()=>win.hidden&&terminated===interruptedTerms+1,'minimized in-flight worker terminated')
  assert.match(win.textContent,/Preview paused while this window is inactive/)
  assert.equal(image(),null,'interrupted source cannot export stale preview')
  assert.equal(button('Export diagram SVG',win),null)
  assert.equal(module.get(flow.id)?.answer,src,'Minimize must not commit manual source');assert.equal(code.value,interrupted)
  await click('Show QA flowchart',document.querySelector('#dock'))
  await until(()=>entryWindow(flow.id),'minimized chart resumed')
  await until(image,'fresh real worker result after resume')
  assert.match(await svg(),/Resume safely/)
  // Model a late posted callback after cancellation; generation and active checks must reject it.
  interruptedWorker.onmessage?.({data:{kind:'error',id:interruptedWorker.request.id,message:'STALE CALLBACK'}})
  await sleep(80)
  assert.equal(win.textContent.includes('STALE CALLBACK'),false)
  assert.match(await svg(),/Latest only/);await saveLegacy(win);assert.equal(module.get(flow.id)?.answer,interrupted)
  assert.match(win.querySelector('.flowchart-toolbar').textContent,/115%/)

  const blocked='flowchart TD\n click A javascript:alert(1)'
  setValue(code,blocked)
  await until(()=>win.querySelector('.flowchart-error')?.textContent.includes('disabled')&&win.querySelector('.flowchart-error'),'unsafe source status')
  assert.match(win.querySelector('.flowchart-error').textContent,/disabled/)
  assert.equal(image(),null)
  await saveLegacy(win);await until(()=>module.get(flow.id)?.answer===blocked,'unsafe source preserved')
  const invalid='flowchart TD\n A -->'
  setValue(code,invalid)
  await until(()=>{const e=win.querySelector('.flowchart-error');return e&&button('Retry diagram preview',win)&&!e.textContent.includes('Rendering')&&e},'engine parser error')
  assert.equal(image(),null)
  await saveLegacy(win);await until(()=>module.get(flow.id)?.answer===invalid,'invalid source preserved')
  setValue(code,src)
  const cancelButton=await until(()=>button('Cancel diagram preview',win),'cancel render')
  cancelButton.click()
  await until(()=>win.textContent.includes('Preview cancelled'),'preview cancelled')
  assert.equal(image(),null)
  await saveLegacy(win);await until(()=>module.get(flow.id)?.answer===src)
  const cancelledStarts=started
  await click('Minimize window',win)
  await until(()=>win.hidden,'cancelled chart minimized')
  await click('Show QA flowchart',document.querySelector('#dock'))
  await until(()=>entryWindow(flow.id),'cancelled chart restored')
  await sleep(450)
  assert.match(win.textContent,/Preview cancelled/,'manual cancel persists across window switch')
  assert.equal(started,cancelledStarts,'cancelled chart does not auto-restart')
  await click('Retry diagram preview',win)
  await until(image,'retry rendered valid source')
  assert.match(await svg(),/தமிழ்/)
  assert.match(module.validateDiagramSource('x'.repeat(32001)),/32,000/)
  assert.match(module.validateDiagramSource('%%{init:{}}%% flowchart TD\n A-->B'),/directives/)
  const unsafe={svg:'<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',width:10,height:10,diagramType:'test',warnings:[]}
  assert.throws(()=>module.sanitizeDiagram(unsafe),/unsupported active/)
  assert.throws(()=>module.sanitizeDiagram({...unsafe,svg:'<svg xmlns="http://www.w3.org/2000/svg"><style>@import "https://example.invalid/";</style></svg>'}),/unsafe or external/)
  const p=module.pngDimensions(30000,20000)
  assert.ok(p.width<=4096&&p.height<=4096&&p.width*p.height<=8000000)
  const beforeClose=terminated
  await closeActive()
  await until(()=>terminated===beforeClose+1,'closed flowchart released worker')
 })
 await test('JSON and Parquet source/topic round-trip and validated restore',async()=>{
  snapshot=await module.makeBackup()
  const jsonFile=new File([JSON.stringify(snapshot)],'study.json')
  assert.equal((await module.readBackup(jsonFile)).count,4)
  parquet=module.encodeParquet(snapshot)
  const decoded=await module.decodeParquet(new Blob([parquet]))
  assert.deepEqual(decoded,JSON.parse(JSON.stringify(snapshot)))
  const restore=await module.readParquet(new File([parquet],'study.parquet'))
  assert.equal(restore.count,4)
  await restore.restore()
  const savedConcept=await module.db.entries.get(concept.id),savedFlow=await module.db.entries.get(flow.id)
  assert.equal(savedConcept.type,'concept')
  assert.equal(savedConcept.label,'இணையம் Networks')
  assert.match(savedConcept.html,/<strong>தமிழ்<\/strong>/)
  assert.match(savedConcept.html,/data-asset="concept-asset"/)
  assert.equal(await (await module.db.assets.get('concept-asset')).blob.text(),'Tamil study reference')
  assert.equal(savedFlow.type,'flowchart')
  assert.match(savedFlow.answer,/A\[தமிழ்\]/)
 })
}finally{
 for(const w of [...workers])w.terminate();module?.db.close();dom.window.close();await rm(bundleDir,{recursive:true,force:true})
 const failed=results.filter(x=>x.status==='FAIL').length
 console.log(JSON.stringify({environment:'Actual React UI + jsdom/fake-indexeddb + worker_threads adapter running real Mermaid 13 renderer; synthetic only',workerStarts:started,workerTerminations:terminated,results,passed:results.length-failed,failed},null,2))
 if(failed)process.exitCode=1
 // Application export uses 30s Blob cleanup; synthetic process can end now.
 process.exit(failed?1:0)
}
