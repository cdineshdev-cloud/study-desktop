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
set('innerWidth',1280);set('innerHeight',800)
const media=()=>({matches:false,addEventListener(){},removeEventListener(){},addListener(){},removeListener(){}})
set('matchMedia',media);dom.window.matchMedia=media
set('CSS',{escape:s=>String(s).replace(/[^a-zA-Z0-9_-]/g,'\\$&')})
dom.window.HTMLElement.prototype.scrollTo=function(){}

set('BroadcastChannel',dom.window.BroadcastChannel)
// Browser window/global timers share the same realm. Use Node timers on both sides in this fixture.
dom.window.setTimeout=globalThis.setTimeout;dom.window.clearTimeout=globalThis.clearTimeout

const dir=await mkdtemp(join(tmpdir(),'body-lifecycle-')),root=resolve(dirname(fileURLToPath(import.meta.url)),'..'),target=join(dir,'bundle.mjs')
const workerBundle=join(dir,'worker.mjs')
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
const until=async f=>{for(let i=0;i<200;i++){if(f())return;await sleep(25)}throw new Error('Timed out')}
try{
 await build({entryPoints:[resolve(root,'src/storage/body-index-core.mjs')],platform:'node',format:'esm',bundle:true,outfile:workerBundle})
 const {SessionBodyIndex}=await import(pathToFileURL(workerBundle).href)
 let m,builds=0,completedBuilds=0,queries=0,killed=0,releaseQuery,holdQuery=false
 class ControlledWorker{
  constructor(url,opts){assert.match(String(url),/body-index-worker.js$/);assert.equal(opts.type,'module');this.dead=false}
  terminate(){this.dead=true;killed++}
  async postMessage(msg){if(this.dead)return
   try{
    if(msg.kind==='build'){builds++;const candidate=new SessionBodyIndex;const entries=await m.db.entries.orderBy('id').toArray();for(const row of entries)candidate.append(row);const result=candidate.finish();this.index=candidate;if(!this.dead){this.onmessage({data:{id:msg.id,result}});completedBuilds++}}
    else {queries++;const result=this.index.candidates(msg.query,msg.dirty);if(holdQuery)await new Promise(r=>releaseQuery=r);if(!this.dead)this.onmessage({data:{id:msg.id,result}})}
   }catch(e){console.log('ControlledWorker error',String(e));if(!this.dead)this.onmessage({data:{id:msg.id,error:String(e)}})}
  }
 }
 set('Worker',ControlledWorker)
 await build({stdin:{contents:"export * from './src/storage/store';",resolveDir:root,loader:'tsx',sourcefile:'body-audit.ts'},platform:'node',format:'esm',bundle:true,outfile:target,jsx:'automatic',logLevel:'error'})
 m=await import(pathToFileURL(target).href)
 const seed=(id,fields={})=>({id,parentId:'',name:'Fixture '+id,type:'note',order:0,updated:42,...fields})
 const parent=seed('parent',{type:'folder'}),rows=[parent,...Array.from({length:5000},(_,i)=>seed('r'+String(i).padStart(5,'0'),{html:i===100?'rare needle ORIGINAL தமிழ்':i===250?'rare needle SECOND தமிழ்':'ordinary body',parentId:i===250?parent.id:''}))]
 await m.db.open();await m.db.entries.bulkPut(rows);await m.db.preferences.put({...m.prefs});m.db.close();await m.init()
 const all=async(fn,q,after=null,limit=100,budget=96)=>{let a=[],count=0;do{const p=await fn(q,after,limit,budget);a.push(...p.rows.map(x=>x.id));after=p.next;count+=p.scanned}while(after);return {ids:a,scanned:count}}
 // Cold/unknown path must honor the fallback gate; no durable cursor until
 // released. Ready selective worker candidates can bypass exactly that gate.
 let gateCalls=0,finished=false,releaseGate
 const cold=m.searchSelectiveCommittedPage('rare needle',null,100,96,undefined,()=>{gateCalls++;return new Promise(r=>releaseGate=r)}).then(page=>{finished=true;return page})
 await until(()=>gateCalls===1);assert.equal(finished,false);releaseGate();await cold
 // Initial fallback schedules worker; next search should go through actual index.
 let r=await all(m.searchSelectiveCommittedPage,'rare needle');assert.deepEqual(r.ids,['r00100','r00250']);await until(()=>completedBuilds===1)
 await sleep(0)
 let prev=queries;r=await all(m.searchSelectiveCommittedPage,'rare needle');assert.ok(queries>prev);assert.deepEqual(r.ids,['r00100','r00250']);assert.ok(r.scanned<5000)
 console.log('PASS initial fallback and warm index actual IDs',r)
 const bypass=await m.searchSelectiveCommittedPage('rare needle',null,100,96,undefined,async()=>{throw Error('Selective index should not enter fallback gate')});assert.deepEqual(bypass.rows.map(x=>x.id),['r00100','r00250']);assert.equal(bypass.next,null)
 for(const query of ['or','ordinary body']){
  let invoked=false,done=false,release
  const held=m.searchSelectiveCommittedPage(query,null,100,96,undefined,()=>{invoked=true;return new Promise(r=>release=r)}).then(x=>{done=true;return x})
  await until(()=>invoked);assert.equal(done,false);release();const page=await held,expected=await m.searchCommittedPage(query,null,100,96);assert.deepEqual(page,expected)
 }
 const abort=new AbortController;let invoked=false,releaseAbort
 const held=m.searchSelectiveCommittedPage('or',null,100,96,abort.signal,()=>{invoked=true;return new Promise(r=>releaseAbort=r)})
 await until(()=>invoked);abort.abort();releaseAbort();await assert.rejects(held,{name:'AbortError'})
 console.log('PASS exact ready selective bypass; short/broad/cold fallbacks gate; cancelled fallback rejects')

 await m.patch('r00100',{html:'new body unique தமிழில்'})
 await m.put(seed('added',{html:'new body unique தமிழில்'}))
 r=await all(m.searchSelectiveCommittedPage,'new body unique');assert.deepEqual(r.ids,['added','r00100'])
 r=await all(m.searchSelectiveCommittedPage,'rare needle');assert.deepEqual(r.ids,['r00250'])
 await m.patch(parent.id,{trash:Date.now()});r=await all(m.searchSelectiveCommittedPage,'rare needle');assert.deepEqual(r.ids,[])
 await m.restoreTrash(parent.id);r=await all(m.searchSelectiveCommittedPage,'rare needle');assert.deepEqual(r.ids,['r00250'])
 await m.patch('added',{trash:Date.now()});await m.purge('added');r=await all(m.searchSelectiveCommittedPage,'new body unique');assert.deepEqual(r.ids,['r00100'])
 m.markManualDraftPending('r00100');assert.equal(m.unsaved(),true)
 r=await all(m.searchSelectiveCommittedPage,'new body unique');assert.deepEqual(r.ids,['r00100'])
 assert.equal((await all(m.searchSelectiveCommittedPage,'unsaved invisible text')).ids.length,0)
 await assert.rejects(m.freezePortableSnapshot(),/unsaved/i);m.markDraftSaved('r00100');
 console.log('PASS dirty union, pending manual draft does not alter committed results, parent Trash/restore, child purge')

 // A query races the queued mutation: old worker answer must not suppress durable new match.
 holdQuery=true;const racing=m.searchSelectiveCommittedPage('race new content',null,100,96);await until(()=>releaseQuery);const release=releaseQuery;releaseQuery=undefined;await m.patch('r00100',{html:'race new content'});holdQuery=false;release()
 const page=await racing;const rest=page.next?await all(m.searchSelectiveCommittedPage,'race new content',page.next):{ids:[]};assert.deepEqual([...page.rows.map(x=>x.id),...rest.ids],['r00100'])
 // Cancellation should return AbortError, then next query remains correct.
 holdQuery=true;const controller=new AbortController,aborted=m.searchSelectiveCommittedPage('rare needle',null,100,96,controller.signal);await until(()=>releaseQuery);controller.abort();await assert.rejects(aborted,{name:'AbortError'});holdQuery=false;releaseQuery();releaseQuery=undefined;await sleep(5);r=await all(m.searchSelectiveCommittedPage,'rare needle');assert.deepEqual(r.ids,['r00250'])
 console.log('PASS mutation in flight and abort/retry')
 // Selection is changed from another context while worker reply is pending.
 holdQuery=true;const crossTab=m.searchSelectiveCommittedPage('rare needle',null,100,96);await until(()=>releaseQuery)
 const selectionKey='study.desktop.active-library.v1',prior=localStorage.getItem(selectionKey),priorTerminated=killed
 localStorage.setItem(selectionKey,'synthetic-other-selection');window.dispatchEvent(new Event('storage'))
 await assert.rejects(crossTab,{name:'AbortError'});assert.ok(killed>priorTerminated)
 if(prior===null)localStorage.removeItem(selectionKey);else localStorage.setItem(selectionKey,prior)
 holdQuery=false;releaseQuery();releaseQuery=undefined
 // A subsequent valid query uses fallback and rebuilds, without old library index.
 r=await all(m.searchSelectiveCommittedPage,'rare needle');assert.deepEqual(r.ids,['r00250'])
 await until(()=>completedBuilds>=2);await sleep(0);const before=queries;r=await all(m.searchSelectiveCommittedPage,'rare needle');assert.ok(queries>before,'rebuilt worker must be usable');assert.deepEqual(r.ids,['r00250'])
 console.log('PASS scope change invalidates pending worker and stale library selection, no old result')
 const priorKilled=killed;window.dispatchEvent(new Event('pagehide'));assert.ok(killed>priorKilled)
 r=await all(m.searchSelectiveCommittedPage,'rare needle');assert.deepEqual(r.ids,['r00250'])
 window.dispatchEvent(new Event('pagehide'));
 console.log('PASS pagehide disposes worker; durable fallback preserves all results',{builds,queries,killed})
 m.db.close()
}finally{dom.window.close();await rm(dir,{recursive:true,force:true})}
