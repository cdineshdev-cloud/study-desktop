/** Actual committed-match predicate + cooperative Finder slice scheduler.
 * Synthetic Node/JSDOM adapter benchmark, NOT browser INP or physical-device QA.
 * No persistent data, network or DB writes. */
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {resolve,join} from 'node:path'
import {build} from 'esbuild'
const root=process.cwd(),req=createRequire(join(root,'qa/package.json')),require=createRequire(join(root,'package.json'))
const {JSDOM}=req('jsdom'),dom=new JSDOM('<body></body>',{url:'https://qa-finder-scan.invalid/'})
for(const [k,value] of Object.entries({window:dom.window,document:dom.window.document,localStorage:dom.window.localStorage,location:dom.window.location,navigator:dom.window.navigator}))Object.defineProperty(globalThis,k,{value,configurable:true})
const bundle=await build({stdin:{contents:"export {scanFinderChunk} from './src/desktop/finder-scan';export {match,norm} from './src/storage/store';export {displayFileName} from './src/desktop/collection-routing'",resolveDir:root,loader:'ts',sourcefile:'finder-scan-test.ts'},bundle:true,platform:'node',format:'cjs',write:false,logLevel:'error'})
const mod={exports:{}};new Function('require','module','exports','__filename','__dirname',bundle.outputFiles[0].text)(require,mod,mod.exports,join(root,'finder-scan-test.cjs'),root)
const {scanFinderChunk,match,norm,displayFileName}=mod.exports
const baseline=(source,offset,matches,accept,clock=()=>performance.now())=>{
 const end=clock()+6,stop=Math.min(offset+128,source.length)
 do{const entry=source[offset++];if(entry&&accept(entry))matches.push(entry)}
 while(offset<stop&&clock()<end)
 return offset
}
const fakeSource=Array.from({length:5000},(_,i)=>i)
const all=[]
assert.equal(scanFinderChunk(fakeSource,0,all,()=>true,()=>0),2048)
assert.equal(all.length,2048)
let fakeClock=0
assert.equal(scanFinderChunk(fakeSource,0,[],()=>{fakeClock+=2;return false},()=>fakeClock),3,'6ms budget remains unchanged')
assert.equal(scanFinderChunk([],0,[],()=>{throw Error('empty scan invoked predicate')}),0)
const q=norm('தமிழ் needle CAFÉ'.normalize('NFD'))
const corpus=n=>Array.from({length:n},(_,i)=>{
 const type=['folder','notes','deck','concepts','flowcharts','stickies','note'][i%7]
 return {id:'synthetic-'+i,parentId:'fixture',name:i%997===0?'தமிழ் needle Café #'+i:'Study material '+i,type,updated:i,order:i,
 html:type==='note'?'<p>Study content: Tamil &amp; English <strong>'+((i%119===0)?'தமிழ் needle Café':'கருத்து Revision '+i)+'</strong>. Revisit examples, definitions and memory cues.</p>':undefined}
})
const accept=e=>match(e,q)||norm(displayFileName(e)).includes(q)
async function run(source,scan){
 const matches=[];let offset=0,callbacks=0,maxSliceMs=0,cpuMs=0
 const start=performance.now()
 while(offset<source.length){
  const t=performance.now();offset=scan(source,offset,matches,accept);const duration=performance.now()-t
  cpuMs+=duration;maxSliceMs=Math.max(maxSliceMs,duration);callbacks++
  if(offset<source.length)await new Promise(resolve=>setTimeout(resolve,0))
 }
 return {matches:matches.map(x=>x.id),callbacks,cpuMs:Math.round(cpuMs),maxSliceMs:+maxSliceMs.toFixed(2),elapsedMs:Math.round(performance.now()-start)}
}
try{
 for(const n of [1000,10000,100000]){
  const source=corpus(n),before=await run(source,baseline),after=await run(source,scanFinderChunk)
  assert.deepEqual(after.matches,before.matches)
  assert.ok(after.matches.length>0)
  assert.ok(before.matches.includes('synthetic-0'))
  const expected=source.filter(x=>x.name.includes('needle')||(x.type==='note'&&x.html.includes('needle'))).map(x=>x.id)
  assert.deepEqual(after.matches,expected,'exact title and rich-body canonical Tamil/English matches')
  console.log('FINDER_SCAN_SYNTHETIC '+JSON.stringify({rows:n,matches:after.matches.length,before:{...before,matches:undefined},after:{...after,matches:undefined}}))
 }
 // An earlier cancellation never executes additional chunks; the adapter
 // mirrors Finder's per-slice cleanup boundary, preserving input arrays.
 const input=corpus(3000),output=[]
 const offset=scanFinderChunk(input,0,output,accept,()=>0)
 assert.equal(offset,2048);assert.equal(input.length,3000)
 const nextQuery=scanFinderChunk(input,0,[],x=>x.id==='synthetic-5',()=>0)
 assert.equal(nextQuery,2048)
 console.log('PASS exact results, unchanged corpus, bounded slices, empty scan and deterministic time budget')
}finally{dom.window.close()}
