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
let visibility='visible';Object.defineProperty(document,'visibilityState',{get:()=>visibility,configurable:true});Object.defineProperty(navigator,'hardwareConcurrency',{value:8,configurable:true});Object.defineProperty(navigator,'deviceMemory',{value:8,configurable:true});
// Browser window/global timers share the same realm. Use Node timers on both sides in this fixture.
dom.window.setTimeout=globalThis.setTimeout;dom.window.clearTimeout=globalThis.clearTimeout

const dir=await mkdtemp(join(tmpdir(),'body-lifecycle-')),root=resolve(dirname(fileURLToPath(import.meta.url)),'..'),target=join(dir,'bundle.mjs')
const workerBundle=join(dir,'worker.mjs')
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
const until=async f=>{for(let i=0;i<200;i++){if(f())return;await sleep(25)}throw new Error('Timed out')}
try{
 await build({entryPoints:[resolve(root,'src/storage/body-index-core.mjs')],platform:'node',format:'esm',bundle:true,outfile:workerBundle})
 const {SessionBodyIndex}=await import(pathToFileURL(workerBundle).href)
 let m,builds=0,completedBuilds=0,queries=0,killed=0,indexBuildMs=0,indexStats=null,legacyReply=false,releaseQuery,holdQuery=false,releaseBuild,holdBuild=false
 class ControlledWorker{
  constructor(url,opts){assert.match(String(url),/body-index-worker.js$/);assert.equal(opts.type,'module');this.dead=false}
  terminate(){this.dead=true;killed++}
  async postMessage(msg){if(this.dead)return
   try{
    if(msg.kind==='build'){builds++;if(holdBuild)await new Promise(r=>releaseBuild=r);if(this.dead)return;const candidate=new SessionBodyIndex;const entries=await m.db.entries.orderBy('id').toArray();const started=performance.now();for(const row of entries)candidate.append(row);const result=candidate.finish();if(!legacyReply){indexBuildMs=performance.now()-started;indexStats=result}this.index=candidate;if(!this.dead){this.onmessage({data:{id:msg.id,result:legacyReply?{docs:result.docs,records:result.records,retainedBytes:result.retainedBytes,uncovered:result.uncovered}:result}});completedBuilds++}}
    else {queries++;const result=this.index.candidates(msg.query,msg.dirty);if(holdQuery)await new Promise(r=>releaseQuery=r);if(!this.dead)this.onmessage({data:{id:msg.id,result}})}
   }catch(e){console.log('ControlledWorker error',String(e));if(!this.dead)this.onmessage({data:{id:msg.id,error:String(e)}})}
  }
 }
 set('Worker',ControlledWorker)
 await build({stdin:{contents:"export * from './src/storage/store';export {bodyIndexCapabilityAllows} from './src/storage/body-index-client';",resolveDir:root,loader:'tsx',sourcefile:'body-audit.ts'},platform:'node',format:'esm',bundle:true,outfile:target,jsx:'automatic',logLevel:'error'})
 m=await import(pathToFileURL(target).href)
 const seed=(id,fields={})=>({id,parentId:'',name:'Fixture '+id,type:'note',order:0,updated:42,...fields})

 const expectedVisible=process.env.STUDY_EXPECT_VISIBLE!=='0'
 const rows=Array.from({length:6000},(_,i)=>seed('r'+String(i).padStart(5,'0'),{html:'<p>Routine body '+i+' தமிழ் learning. <strong>Bold note</strong></p>'}))
 const rich=[
  seed('special-cyber-1',{html:'<p>cyber<strong>security</strong></p>'}),
  seed('special-cyber-2',{html:'<p>cybersecurity</p>'}),
  seed('special-cyber-3',{html:'<p><span style="color: #123456;">cyber</span><em>security</em></p>'}),
  seed('special-hello-1',{html:'<p>hello <em>world</em></p>'}),
  seed('special-hello-2',{html:'<p>hello world</p>'}),
  seed('special-tamil-1',{html:'<p>தமிழ்<strong>மொழி</strong></p>'}),
  seed('special-tamil-2',{html:'<p>தமிழ்மொழி</p>'}),
  seed('special-block-1',{html:'<p>alpha</p><p>beta</p>'}),
  seed('special-block-2',{html:'<p>alpha beta</p>'}),
  seed('special-entity-1',{html:'<p>entity &amp; <strong>marker</strong></p>'}),
  seed('special-entity-2',{html:'<p>entity &amp; marker</p>'}),
  seed('special-quoted',{html:'<p>quo<span data-test="value > hidden">ted</span>phrase</p>'}),
  seed('special-comment',{html:'<p>pre<!-- hidden comment -->sent</p>'}),
  seed('special-malformed',{html:'<p>literal <broken'}),
  seed('special-hidden',{html:'<p>cyber<strong>security</strong></p>',trash:1234}),
  seed('special-raw',{answer:'exact\ranswer\0value',html:'<p>alpha\r\nbridge\nbeta</p>'})
 ]
 rows.push(...rich)
 await m.db.open();await m.db.entries.bulkPut(rows);await m.db.preferences.put({...m.prefs});m.db.close();await m.init()
 const all=async(fn,q,after=null,limit=100,budget=96)=>{let a=[],count=0;const start=performance.now();do{const p=await fn(q,after,limit,budget);a.push(...p.rows.map(x=>x.id));after=p.next;count+=p.scanned}while(after);return {ids:a,scanned:count,elapsedMs:performance.now()-start}}
 const cases=[
  {q:'cybersecurity',before:['special-cyber-2'],after:['special-cyber-1','special-cyber-2','special-cyber-3']},
  {q:'hello world',before:['special-hello-2'],after:['special-hello-1','special-hello-2']},
  {q:'hello   world',before:[],after:['special-hello-1','special-hello-2']},
  {q:'quotedphrase',before:[],after:['special-quoted']},
  {q:'present',before:[],after:['special-comment']},
  {q:'literal',before:['special-malformed'],after:['special-malformed']},
  {q:'தமிழ்மொழி',before:['special-tamil-2'],after:['special-tamil-1','special-tamil-2']},
  {q:'alpha beta',before:['special-block-2'],after:['special-block-1','special-block-2']},
  {q:'entity & marker',before:['special-entity-2'],after:['special-entity-1','special-entity-2']},
  {q:'cyber security',before:['special-cyber-1'],after:['special-cyber-1']}
 ]
 const output=[]
 // Cold durable reads + warm in-memory matcher. No mutations between queries.
 for(const c of cases){const expected=expectedVisible?c.after:c.before,cold=await all(m.searchCommittedPage,c.q),start=performance.now(),memory=m.find(c.q,100).map(x=>x.id);assert.deepEqual(cold.ids,expected,c.q);assert.deepEqual(memory.sort(),expected,c.q+' cache');output.push({q:c.q,cold,memoryMs:performance.now()-start})}
 // Trigger real session-index scheduling, then wait for the disposable worker
 // simulation (actual SessionBodyIndex; same durable matcher and candidate API).
 await m.searchSelectiveCommittedPage('cybersecurity',null,100,96);await until(()=>completedBuilds===1);await sleep(0)
 for(const [i,c] of cases.entries()){const expected=expectedVisible?c.after:c.before,prev=queries,times=[];let result;for(let n=0;n<3;n++){result=await all(m.searchSelectiveCommittedPage,c.q);times.push(result.elapsedMs);assert.deepEqual(result.ids,expected,c.q+' indexed');assert.ok(new Set(result.ids).size===result.ids.length)}assert.ok(queries>prev,c.q+' worker engaged');output[i].indexed={...result,timesMs:times}}
 assert.deepEqual((await all(m.searchCommittedPage,'alpha\r\nbridge')).ids,[],'raw CRLF behavior preserved')
 assert.deepEqual((await all(m.searchCommittedPage,'alpha\nbridge')).ids,['special-raw'],'raw LF behavior preserved')
 assert.deepEqual((await all(m.searchCommittedPage,'answer\0value')).ids,['special-raw'])
 let staleWorkerRejected
 if(expectedVisible){
  const beforeKilled=killed,beforeBuilds=completedBuilds
  window.dispatchEvent(new Event('pagehide'));legacyReply=true
  await m.searchSelectiveCommittedPage('cybersecurity',null,100,96)
  await until(()=>completedBuilds===beforeBuilds+1)
  await until(()=>killed>=beforeKilled+2)
  const prev=queries,result=await all(m.searchSelectiveCommittedPage,'cybersecurity')
  assert.deepEqual(result.ids,cases[0].after);assert.equal(result.scanned,rows.length)
  assert.equal(queries,prev,'Legacy worker candidate query must never be used by new main search')
  staleWorkerRejected=true
 }
 console.log(JSON.stringify({expectedVisible,indexBuildMs,indexStats,staleWorkerRejected,measurements:output},null,2))
}finally{dom.window.dispatchEvent(new Event('pagehide'));dom.window.close();await rm(dir,{recursive:true,force:true})}
process.exit(0)
