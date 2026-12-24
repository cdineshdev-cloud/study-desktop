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

let started=0,terminated=0
const workers=new Set()
class TestWorker{
 constructor(_url,options){assert.equal(options?.name,'study-mermaid-export');started++;this.worker=new NodeWorker(workerBridge);workers.add(this)
 this.worker.on('message',data=>this.onmessage?.({data}));this.worker.on('error',e=>this.onerror?.(e));this.worker.on('messageerror',e=>this.onmessageerror?.(e))}
 postMessage(data){this.worker.postMessage(data)}
 terminate(){terminated++;workers.delete(this);void this.worker.terminate()}
}
set('Worker',TestWorker)
const signal=new AbortController().signal
const row=(id,type,name,fields={})=>({id,type,name,parentId:'owner',updated:1,order:1,...fields})
try{
 await symlink(join(checkout,'node_modules'),join(bundleDir,'node_modules'),'dir')
 await build({entryPoints:[join(checkout,'src/workers/flow-worker.ts')],platform:'node',format:'esm',bundle:true,external:['mermaid'],outfile:workerBundle,logLevel:'error'})
 await writeFile(workerBridge,"import{parentPort}from'node:worker_threads';globalThis.postMessage=x=>parentPort.postMessage(x);let ready=false;const queued=[];parentPort.on('message',data=>ready?globalThis.onmessage({data}):queued.push(data));await import('./flow-worker.mjs');ready=true;for(const data of queued)globalThis.onmessage({data});")
 await build({stdin:{contents:"export * from './src/features/concepts/concept-collection-export';export * from './src/features/flowcharts/flowchart-collection-export';",resolveDir:checkout,loader:'ts'},platform:'node',format:'esm',bundle:true,outfile:target,logLevel:'error'})
 const m=await import(pathToFileURL(target).href)
 const original='<p><strong>தமிழ் Extra</strong></p><figure data-asset="historical-png" data-media="image"></figure><figure data-asset="historical-opaque" data-media="file"></figure>'
 const concepts=Array.from({length:51},(_,i)=>row('c'+i,'concept','Concept '+i,{label:i?'Topic':'தமிழ் Topic',trick:'Memory '+i,html:original,...(!i?{answer:'Legacy explanation'}:{})}))
 const built=await Promise.all(concepts.map(x=>m.buildConceptExportRow(x,{signal})))
 assert.equal(built.length,51);assert.equal(built.at(-1).title,'Concept 50');assert.deepEqual(built[0].concept,{topic:'தமிழ் Topic',memory:'Memory 0',explanation:'Legacy explanation'})
 for(let i=0;i<51;i++){assert.equal(built[i].id,concepts[i].id);assert.equal(built[i].richHtml,original)}
 assert.ok(built.every(x=>x.fields===undefined));assert.ok(built.every((x,i)=>x.concept.memory===concepts[i].trick&&x.concept.topic===concepts[i].label))
 const empty=await m.buildConceptExportRow(row('empty','concept','No topic'),{signal});assert.deepEqual(empty.concept,{topic:'',memory:'',explanation:''})
 console.log('PASS concept row builder preserves every provided row including beyond page 48, rich HTML/legacy image references and memory/extra')
 const valid=[row('f1','flowchart','Tamil diagram',{answer:'flowchart LR\n A[தமிழ்] --> B[Review]'}),row('f2','flowchart','Sequence',{answer:'sequenceDiagram\n A->>B: Request\n B-->>A: Response'})]
 for(const item of valid){
  const result=await m.buildFlowExportRow(item,{signal})
  assert.equal(result.diagram.source,item.answer);assert.ok(result.diagram.raw?.svg);assert.equal(result.diagram.warning,undefined)
  const xml=new DOMParser().parseFromString(result.diagram.raw.svg,'image/svg+xml')
  assert.equal(xml.querySelectorAll('parsererror,script,foreignObject,image').length,0)
  assert.ok(xml.documentElement.textContent.includes(item.id==='f1'?'தமிழ்':'Request'))
 }
 const unsafe='flowchart LR\n A-->B\n click A "https://unexpected.invalid"'
 const rejected=await m.buildFlowExportRow(row('f3','flowchart','Imported invalid',{answer:unsafe}),{signal})
 assert.equal(rejected.diagram.source,unsafe);assert.match(rejected.diagram.warning,/Diagram unavailable/);assert.equal(rejected.diagram.raw,undefined);assert.equal(started,2)
 const invalid='not valid Mermaid'
 const broken=await m.buildFlowExportRow(row('f4','flowchart','Imported syntax error',{answer:invalid}),{signal})
 assert.equal(broken.diagram.source,invalid);assert.match(broken.diagram.warning,/Diagram unavailable/);assert.equal(broken.diagram.raw,undefined)
 assert.equal(workers.size,0);assert.equal(started,3);assert.equal(terminated,3)
 const controller=new AbortController(),abort=m.buildFlowExportRow(valid[0],{signal:controller.signal});controller.abort()
 await assert.rejects(abort,e=>e.name==='AbortError')
 assert.equal(workers.size,0);assert.equal(started,4);assert.equal(terminated,4)
 console.log('PASS actual Mermaid worker renders both source types; unsafe/invalid source retained with explicit warning; cancellation terminates worker and rejects export')
}finally{for(const w of workers)w.terminate();dom.window.close();await rm(bundleDir,{recursive:true,force:true});console.log({started,terminated})}
