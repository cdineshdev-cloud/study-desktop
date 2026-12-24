/** Cold committed search: actual Store/Spotlight, disposable JSDOM + fake IDB.
 * No elapsed-time SLA. Instrument native IDB requests, and observe the actual
 * timer branch under a controlled clock sample without changing the predicate. */
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {readFile} from 'node:fs/promises'
import {resolve,dirname,join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {build} from 'esbuild'
const qa=process.argv[2];if(!qa)throw Error('Pass absolute test-only node_modules')
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..'),req=createRequire(join(resolve(qa),'..','package.json')),require=createRequire(join(root,'package.json'))
const {JSDOM,VirtualConsole}=req('jsdom'),fake=req('fake-indexeddb')
const dom=new JSDOM('<!doctype html><html><body><div id="root"></div><div id="warning" hidden></div><div id="toast" hidden></div></body></html>',{url:'https://qa-study-desktop.invalid/',pretendToBeVisual:true,virtualConsole:new VirtualConsole()})
const set=(k,v)=>Object.defineProperty(globalThis,k,{value:v,writable:true,configurable:true})
for(const k of ['window','document','navigator','localStorage','location'])set(k,k==='window'?dom.window:dom.window[k])
for(const k of ['HTMLElement','HTMLInputElement','HTMLSelectElement','Element','Text','Node','DOMParser','XMLSerializer','MutationObserver','CustomEvent','Event','MouseEvent','KeyboardEvent','Range','Selection','FormData','DOMRect','HTMLDialogElement'])set(k,dom.window[k])
for(const k of ['getSelection','getComputedStyle','requestAnimationFrame','cancelAnimationFrame'])set(k,dom.window[k].bind(dom.window))
for(const k of ['indexedDB','IDBKeyRange','IDBCursor','IDBDatabase','IDBIndex','IDBObjectStore','IDBRequest','IDBTransaction','IDBOpenDBRequest'])set(k,fake[k])
Object.defineProperty(navigator,'locks',{value:{request:(_name,_opts,fn)=>Promise.resolve(fn({name:_name}))}})
const media=()=>({matches:false,addEventListener(){},removeEventListener(){},addListener(){},removeListener(){}})
set('matchMedia',media);dom.window.matchMedia=media;set('innerWidth',1280);set('innerHeight',800);set('CSS',{escape:s=>s})
dom.window.HTMLElement.prototype.scrollIntoView=function(){};dom.window.HTMLElement.prototype.scrollTo=function(){}
if(!dom.window.HTMLDialogElement.prototype.showModal)dom.window.HTMLDialogElement.prototype.showModal=function(){this.setAttribute('open','')}
if(!dom.window.HTMLDialogElement.prototype.close)dom.window.HTMLDialogElement.prototype.close=function(){this.removeAttribute('open');this.dispatchEvent(new Event('close'))}
if(!document.elementFromPoint)document.elementFromPoint=()=>document.body
let clockSamples=null,decisions=[]
set('__qaColdElapsed',actual=>{const elapsed=clockSamples?.length?clockSamples.shift():actual;decisions.push({elapsed,actual});return elapsed})
set('__qaColdYield',()=>decisions.push('yield'))
const bundle=await build({stdin:{contents:"export * from './src/storage/store';export const startApp=()=>import('./src/app/main');",resolveDir:root,loader:'tsx',sourcefile:'qa-cold-search.tsx'},platform:'node',format:'cjs',bundle:true,write:false,jsx:'automatic',logLevel:'error',define:{'process.env.NODE_ENV':'"production"'},plugins:[{name:'observe-cold-scheduler',setup(b){b.onLoad({filter:/[\\/]src[\\/]app[\\/]main\.tsx$/},async args=>{const original=await readFile(args.path,'utf8'),elapsed='performance.now()-lastYieldAt>=8',yieldText='{await new Promise(r=>setTimeout(r,0));lastYieldAt=performance.now()}';assert.ok(original.includes(elapsed)&&original.includes(yieldText),'cold scheduler instrumentation no longer matches');return{contents:original.replace(elapsed,'(globalThis as any).__qaColdElapsed(performance.now()-lastYieldAt)>=8').replace(yieldText,'{(globalThis as any).__qaColdYield();await new Promise(r=>setTimeout(r,0));lastYieldAt=performance.now()}'),loader:'tsx',resolveDir:dirname(args.path)}})}}]})
const module={exports:{}}
new Function('require','module','exports','__filename','__dirname',bundle.outputFiles[0].text)(require,module,module.exports,join(root,'qa-cold-search.cjs'),root)
const m=module.exports
const base={id:'root-main',parentId:'',type:'folder',name:'Search fixture',updated:0,order:0}
const hidden={...base,id:'root-hidden',name:'Hidden',trash:1}
const matches=[0,255,256,511,512,517,1021],expected=matches.filter(i=>i!==517).map(i=>'n-'+String(i).padStart(4,'0'))
const entry=i=>({id:'n-'+String(i).padStart(4,'0'),parentId:i===517?hidden.id:base.id,type:'note',name:'Fixture '+i,updated:i,order:i,html:matches.includes(i)?'<p>boundary needle தமிழ் Café</p>':'<p>ordinary committed text networking தமிழ் குறிப்பு</p>'})
const fixture=[base,hidden,...Array.from({length:1022},(_,i)=>entry(i))]
await m.db.open();await m.db.entries.bulkPut(fixture);await m.db.preferences.put({...m.prefs});m.db.close();await m.init()
const proto=IDBObjectStore.prototype,originalKeys=proto.getAllKeys,originalData=proto.getAll
let tracking=false,transactions=[],byTx=new Map(),onRead
const units=x=>Object.values(x).reduce((sum,v)=>typeof v==='string'?sum+v.length:v!==null&&typeof v==='object'?Infinity:sum,128)
proto.getAllKeys=function(range,count){const req=originalKeys.call(this,range,count);if(tracking&&this.name==='entries'){
 const tx=this.transaction;assert.equal(tx.mode,'readonly');const row={tx,keys:count,data:0,complete:false,aborted:false,values:[]}
 assert.ok(!byTx.has(tx),'one key request per batch');byTx.set(tx,row);transactions.push(row);tx.addEventListener('complete',()=>row.complete=true);tx.addEventListener('abort',()=>row.aborted=true)
 }return req}
proto.getAll=function(range,count){const req=originalData.call(this,range,count);if(tracking&&this.name==='entries'){
 const row=byTx.get(this.transaction);assert.ok(row,'value read must share the key transaction');assert.equal(row.data,0);row.data=count
 req.addEventListener('success',()=>{row.values=req.result;onRead?.(row,transactions.length)})
 }return req}
function startTrack(){transactions=[];byTx=new Map();tracking=true}
function stopTrack(){tracking=false;onRead=undefined;return transactions}
function checkBatches(rows){for(const row of rows){assert.ok(row.complete&&!row.aborted,'resolve only after transaction complete');assert.ok(row.keys>=2&&row.keys<=257);assert.ok(row.data>=1&&row.data<=256);assert.equal(row.values.length,row.data);assert.ok(row.values.length===1||row.values.reduce((n,x)=>n+units(x),0)<=128*1024,'preserve 128Ki-unit bounded read or oversized singleton')}}
async function all(query,search=(q,after)=>m.searchCommittedPage(q,after,100,256)){
 let after=null,scanned=0,rows=[],pages=0
 do{const page=await search(query,after);assert.ok(page.scanned<=256&&page.rows.length<=100);rows.push(...page.rows);scanned+=page.scanned;pages++;after=page.next;if(pages>2048)throw Error('continuation loop')}while(after)
 assert.equal(new Set(rows.map(x=>x.id)).size,rows.length);assert.ok(rows.every(x=>!('html' in x)&&!('answer' in x)&&!('trick' in x)));return{ids:rows.map(x=>x.id),scanned,pages}
}
const until=async(fn,label)=>{const end=performance.now()+12000;while(performance.now()<end){const v=fn();if(v)return v;await new Promise(r=>setTimeout(r,10))}throw Error('Timed out: '+label)}
try{
 // Count actual durable scope reads through native-like Storage API. All async
 // transaction and continuation fences remain; no redundant scope read per row.
 const storageProto=dom.window.Storage.prototype,originalGetItem=storageProto.getItem
 let scopeReads=0
 storageProto.getItem=function(key){if(key==='study.desktop.active-library.v1')scopeReads++;return originalGetItem.call(this,key)}
 let exact,reads
 try{startTrack();exact=await all('boundary needle');reads=stopTrack()}finally{storageProto.getItem=originalGetItem}
 assert.ok(scopeReads<=80,'scope checks scale with async boundaries, not row count: '+scopeReads)
 console.log('PASS cold durable scope checks '+scopeReads+' for 1024 rows and four pages')
 assert.deepEqual(exact,{ids:expected,scanned:1024,pages:4});checkBatches(reads);assert.equal(reads.length,4);assert.ok(reads.every(r=>r.keys===257&&r.data===256))
 console.log('PASS 1024 rows, 4 same-transaction key+value batches, exact boundary ids and no duplicate or hidden result')
 // Direct Search API default/explicit budgets continue to be strict; only
 // Spotlight supplies the separate larger fallback budget.
 const gate=async()=>{};let old=await m.searchSelectiveCommittedPage('not found',null,100,96,undefined,gate);assert.equal(old.scanned,96);assert.ok(old.next)
 let cold=await m.searchSelectiveCommittedPage('not found',null,100,96,undefined,gate,256);assert.equal(cold.scanned,256);assert.ok(cold.next)
 await assert.rejects(m.searchCommittedPage('not found',null,100,257),/Invalid search page/)
 await assert.rejects(m.searchSelectiveCommittedPage('not found',null,100,257,undefined,gate,256),/Invalid search page/)
 // Begin with a match limited to one row, then resume inside a fetched batch.
 const first=await m.searchCommittedPage('boundary needle',null,1,256);assert.deepEqual(first.rows.map(x=>x.id),[expected[0]]);assert.ok(first.next)
 const resumed=await all('boundary needle',async(q,after)=>m.searchCommittedPage(q,after??first.next,100,256))
 assert.deepEqual(resumed.ids,expected.slice(1))
 console.log('PASS original budgets and exact partial-batch continuation')
 // Same metadata but changed durable body: cold search reads actual durable
 // bytes, not the already hydrated metadata/body object.
 const original=await m.db.entries.get('n-0150');await m.db.entries.put({...original,html:'<p>durable-only unique body</p>'})
 assert.deepEqual((await all('durable-only unique body')).ids,['n-0150']);await m.db.entries.put(original)
 await m.patch('n-0000',{html:'<p>oversized needle '+('x'.repeat(200000))+'</p>'})
 await m.patch('n-0001',{html:'<p>'+('m'.repeat(40000))+'</p>'})
 startTrack();const oversized=await all('oversized needle');const large=stopTrack();checkBatches(large)
 assert.deepEqual(oversized.ids,['n-0000']);assert.equal(oversized.scanned,1024)
 assert.ok(large.some(r=>r.values.length===1&&r.values[0].id==='n-0000'));assert.ok(large.length>4)
 console.log('PASS actual durable-only update and bounded oversized singleton')
 // Cancel as the second same-transaction data request succeeds, BEFORE its
 // transaction completes. No additional batch/continuation may escape.
 startTrack();const abort=new AbortController();onRead=(_row,n)=>{if(n===2)abort.abort()}
 await assert.rejects(m.searchCommittedPage('absent',null,100,256,abort.signal),{name:'AbortError'});const aborted=stopTrack();assert.equal(aborted.length,2);assert.ok(aborted[0].complete)
 startTrack();onRead=(_row,n)=>{if(n===2)m.changed()};await assert.rejects(m.searchCommittedPage('absent',null,100,256),{name:'AbortError'});const revised=stopTrack();assert.equal(revised.length,2)
 // A selected-library switch between request success and completion still aborts.
 const pointerKey='study.desktop.active-library.v1',rawPointer=localStorage.getItem(pointerKey)
 startTrack();onRead=(_row,n)=>{if(n===2)localStorage.setItem(pointerKey,'different-generation')}
 try{await assert.rejects(m.searchCommittedPage('oversized needle',null,100,256),{name:'AbortError'});const switched=stopTrack();assert.equal(switched.length,2)}finally{rawPointer===null?localStorage.removeItem(pointerKey):localStorage.setItem(pointerKey,rawPointer)}
 const stale=await m.searchCommittedPage('absent',null,100,256);assert.ok(stale.next);await m.patch('n-0100',{name:'Renamed committed'});await assert.rejects(m.searchCommittedPage('absent',stale.next,100,256),/continuation changed/)
 proto.getAllKeys=undefined;try{assert.deepEqual((await all('oversized needle')).ids,['n-0000'])}finally{proto.getAllKeys=originalKeys===undefined?undefined:function(range,count){const req=originalKeys.call(this,range,count);if(tracking&&this.name==='entries')throw Error('Unexpected tracked read after cursor check');return req}}
 console.log('PASS Abort, revision and stale continuation fences; cursor compatibility')
 // Restore short body; actual UI no-result full scan has four pages. Fake
 // clock samples 0,8,7 verify the exact boundary and no unconditional yield.
 await m.patch('n-0000',{html:entry(0).html});await m.patch('n-0001',{html:entry(1).html})
 await m.startApp();const desktop=await until(()=>document.querySelector('#desktop .finder-desktop[role="region"]'),'desktop')
 desktop.focus();desktop.dispatchEvent(new KeyboardEvent('keydown',{key:'k',ctrlKey:true,bubbles:true,cancelable:true}))
 const input=await until(()=>document.querySelector('input[aria-label="Search Study Desktop"]'),'Spotlight')
 clockSamples=[0,8,7];decisions=[];Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype,'value').set.call(input,'no such result');input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}))
 await until(()=>document.querySelector('#results')?.dataset.searchComplete==='true'&&document.querySelector('#results').textContent.includes('No matching items'),'complete cold scan')
 assert.deepEqual(decisions.map(d=>d==='yield'?d:d.elapsed),[0,8,'yield',7]);assert.deepEqual(clockSamples,[])
 clockSamples=null;decisions=[];Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype,'value').set.call(input,'boundary needle');input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}))
 await until(()=>document.querySelector('#results')?.dataset.searchComplete==='true'&&document.querySelectorAll('#results button.match').length===expected.length,'complete exact cold UI results')
 const labels=[...document.querySelectorAll('#results button.match')].map(x=>x.getAttribute('aria-label'));assert.equal(new Set(labels).size,expected.length);assert.ok(!labels.includes('Open Fixture 517'))
 console.log('PASS actual Spotlight cold scheduler (0/8/7ms → one yield), progressive exact UI results')
 // A native dialog close leaves a closed predecessor until close event removal.
 const staleDialog=document.createElement('dialog');staleDialog.setAttribute('aria-label','Spotlight');staleDialog.innerHTML='<div id="results" data-search-complete="true" data-search-query="obsolete"><button class="match" aria-label="Wrong stale result"></button></div>';document.body.insertBefore(staleDialog,document.body.firstChild)
 assert.equal(document.querySelector('#results').dataset.searchQuery,'obsolete')
 for(const query of ['networking','க']){
  Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype,'value').set.call(input,query);input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}))
  const snapshot=await until(()=>{const r=document.querySelector('dialog[open][aria-label="Spotlight"] #results');return r?.dataset.searchComplete==='true'&&r.dataset.searchQuery===query?{labels:[...r.querySelectorAll('button.match')].map(e=>e.getAttribute('aria-label')),alerts:[...r.querySelectorAll('[role=alert]')].map(e=>e.textContent)}:false},query)
  assert.deepEqual(snapshot.alerts,[]);assert.equal(snapshot.labels.length,100);assert.equal(new Set(snapshot.labels).size,100);assert.ok(!snapshot.labels.includes('Wrong stale result'))
 }
 staleDialog.remove();console.log('PASS stale closed dialog excluded and broad networking + short Tamil exact 100 each')

}finally{
 proto.getAllKeys=originalKeys;proto.getAll=originalData;m.db.close();dom.window.close()
}
