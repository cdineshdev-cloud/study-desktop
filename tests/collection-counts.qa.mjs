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
for(const k of ['HTMLElement','HTMLInputElement','HTMLTextAreaElement','HTMLSelectElement','Element','Text','Node','DOMParser','MutationObserver','CustomEvent','Event','MouseEvent','KeyboardEvent','Range','Selection','FormData','DOMRect','HTMLDialogElement'])set(k,dom.window[k])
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
const width=Number(process.argv[3]||1280);set('innerWidth',width);set('innerHeight',width<=650?720:800)
const media=q=>({matches:width<=650&&q.includes('max-width:650px'),addEventListener(){},removeEventListener(){},addListener(){},removeListener(){}})
set('matchMedia',media);dom.window.matchMedia=media
set('CSS',{escape:s=>String(s).replace(/[^a-zA-Z0-9_-]/g,'\\$&')})
dom.window.HTMLElement.prototype.scrollTo=function(){}
const bundleDir=await mkdtemp(join(tmpdir(),'study-app-qa-'))
const checkout=resolve(dirname(fileURLToPath(import.meta.url)),'..')
const target=join(bundleDir,'app.mjs')
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
const until=async(fn,label='',ms=10000)=>{const start=Date.now();while(Date.now()-start<ms){const result=fn();if(result)return result;await sleep(25)}throw Error('Timed out waiting for '+label+'; visible: '+document.body.textContent.slice(-650))}
let module
const results=[]
async function test(name,fn){console.log('RUN',name);try{await fn();results.push({name,status:'PASS'});console.log('PASS',name)}catch(e){results.push({name,status:'FAIL',error:e.stack||String(e)});console.log('FAIL',name,e.message)}}
const button=(label,scope=document)=>scope.querySelector('button[aria-label="'+label+'"]')
const active=()=>document.querySelector('.window.active:not([hidden])')
function setValue(input,value){Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype,'value').set.call(input,value);input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}))}
async function closeActive(){const a=await until(active,'active window');const close=[...a.querySelectorAll('button[aria-label="Close window"]')].find(x=>width<=650?x.classList.contains('phone'):!x.classList.contains('phone'));assert.ok(close);close.click();await until(()=>!a.isConnected,'window closed')}
const specifications=[
 {name:'Terms',kind:'deck',item:'card',ext:'.terms',fileLabel:'Terms File',search:'Search terms',cards:'.term-card',count:'.term-status-row > small',expected:['3 terms','2 matches · 3 terms','0 matches · 3 terms','2 terms','1 term','0 terms']},
 {name:'Notes',kind:'notes',item:'note',ext:'.notes',fileLabel:'Notes File',search:'Search notes',cards:'.notes-card',count:'.notes-meta[role=status]',expected:['3 notes','2 notes','0 notes','2 notes','1 note','0 notes']},
 {name:'Concepts',kind:'concepts',item:'concept',ext:'.concept',fileLabel:'Concept File',search:'Search concepts',cards:'.collection-concept-card',count:'.collection-list-header > div:first-child > small',expected:['3 concepts','3 concepts','3 concepts','2 concepts','1 concept','0 concepts']},
 {name:'Flowcharts',kind:'flowcharts',item:'flowchart',ext:'.flowchart',fileLabel:'Flowchart File',search:'Search flowcharts',cards:'.collection-flow-card',count:'.collection-list-header > div:first-child > small',expected:['3 diagrams','3 diagrams','3 diagrams','2 diagrams','1 diagram','0 diagrams']},
 {name:'Sticky',kind:'stickies',item:'note',ext:'.sticky',fileLabel:'Sticky File',search:'Search sticky notes',cards:'.sticky-collection-paper',count:'.sticky-collection-count',expected:['3 sticky notes','2 sticky notes','0 sticky notes','2 sticky notes','1 sticky note','0 sticky notes']}
]
function fields(spec){return spec.kind==='deck'?{answer:'Meaning தமிழ்',trick:'Memory cue',html:'<p>Extra</p>'}:spec.kind==='concepts'?{answer:'Concept meaning',trick:'Concept hook',html:'<p>Concept extra</p>'}:spec.kind==='flowcharts'?{answer:'flowchart TD\n A-->B'}:spec.kind==='stickies'?{label:module.STICKY_LABEL,html:'<p>Sticky body தமிழ்</p>'}:{html:'<p>Note body தமிழ்</p>'}}
const strict=[];let ancillarySingularMatch=false
const norm=s=>s?.replace(/\s+/g,' ').trim()??null
try{
 console.log('BUNDLE',checkout,'at synthetic width',width)
 const entry="import './src/app/main';export * from './src/storage/store';";
 await build({stdin:{contents:entry,resolveDir:checkout,loader:'tsx',sourcefile:'qa-count-entry.tsx'},platform:'node',format:'esm',bundle:true,outfile:target,jsx:'automatic',logLevel:'error'})
 module=await import(pathToFileURL(target).href);await until(()=>document.querySelector('#desktop .finder-desktop[role=region]'),'desktop ready')
 const fixture=module.fresh('folder','','Count prototype folder');await module.put(fixture);await module.put({...module.fresh('note',fixture.id,'Needle outside'),html:'<p>other collection</p>'})
 for(const spec of specifications){
  const owner=module.fresh(spec.kind,'','Count '+spec.name);await module.put(owner);spec.owner=owner;spec.rows=[]
  for(const [i,name] of ['Needle Alpha','Needle Beta','Other Gamma','Needle Trashed'].entries()){
   const row={...module.fresh(spec.item,owner.id,name),...fields(spec),order:i,updated:1700000000000+i};await module.put(row);spec.rows.push(row)
  }
  await module.patch(spec.rows[3].id,{trash:1700000000100})
 }
 const snapshot=async()=>({entries:(await module.db.entries.toArray()).sort((a,b)=>a.id.localeCompare(b.id)),assets:await module.db.assets.toArray(),progress:await module.db.progress.toArray(),history:await module.db.history.toArray()})
 let expectedRecords=await snapshot()
 for(const spec of specifications){
  await test(spec.name+' count lifecycle',async()=>{
   const ownerName=spec.owner.name+spec.ext
   const tile=await until(()=>[...document.querySelectorAll('#desktop button[aria-label]')].find(b=>b.getAttribute('aria-label')===ownerName+' — '+spec.fileLabel),'owner '+ownerName)
   if(width<=650)tile.click();else tile.dispatchEvent(new MouseEvent('dblclick',{bubbles:true,cancelable:true,detail:2}));const scope=await until(()=>active()?.getAttribute('aria-label')===ownerName&&active(),'active '+ownerName)
   const cardNodes=()=>[...scope.querySelectorAll(spec.cards)]
   const countNode=()=>scope.querySelector(spec.count)
   async function observe(phase,visible,expected){
    await until(()=>cardNodes().length===visible,`${spec.name} ${phase} visible ${visible}`);await sleep(90)
    const durableLive=(await module.db.entries.where('parentId').equals(spec.owner.id).toArray()).filter(x=>!x.trash)
    const count=countNode(),text=norm(count?.textContent),labels=cardNodes().map(c=>c.getAttribute('aria-label'))
    assert.ok(!labels.some(l=>l?.includes('Trashed')||l?.includes('outside')),JSON.stringify(labels))
    // Position is actual DOM order, not simulated physical geometry.
    const before=(a,b)=>!!a&&!!b&&!!(a.compareDocumentPosition(b)&Node.DOCUMENT_POSITION_FOLLOWING)
    let placement=false
    if(spec.kind==='deck'){const row=count?.closest('.term-status-row');placement=!!row&&row.firstElementChild===count&&before(count,row.querySelector('.term-switch'))}
    else if(spec.kind==='notes'){placement=before(scope.querySelector('.notes-list-toolbar'),count)&&before(count,scope.querySelector('.notes-topic,.notes-empty'))}
    else if(spec.kind==='stickies'){const scroll=scope.querySelector('.sticky-collection-scroll');placement=count?.getAttribute('role')==='status'&&before(scope.querySelector('.sticky-collection-list-head'),count)&&count.nextElementSibling===scroll&&scope.querySelectorAll(spec.count).length===1}
    else {const header=count?.closest('.collection-list-header');placement=!!header&&header.firstElementChild===count.parentElement&&before(count,header.querySelector('.collection-toolbar-actions'))}
    assert.ok(placement,`${spec.name} count must occupy its approved leading DOM position`)
    assert.deepEqual(await snapshot(),expectedRecords,`${spec.name} ${phase} must not mutate study content/attachments/progress/history`)
    const record={kind:spec.name,phase,visible:cardNodes().length,durableLive:durableLive.length,count:text,expected,selector:count?.className??null,leadingDOM:placement,labels,contentUnchanged:true}
    console.log('COUNT_RAW '+JSON.stringify(record));strict.push({kind:spec.name,phase,pass:text===expected,actual:text,expected});return record
   }
   await observe('initial',3,spec.expected[0]);const queryButton=await until(()=>button('Open '+spec.search.toLowerCase(),scope),'open search');queryButton.click();const input=await until(()=>scope.querySelector('input[aria-label="'+spec.search+'"]'),'visible search input')
   setValue(input,'Needle');await observe('matching-filter',2,spec.expected[1]);
   if(spec.kind==='deck'){setValue(input,'Beta');await until(()=>cardNodes().length===1&&norm(countNode()?.textContent)==='1 match · 3 terms','singular term search match');assert.deepEqual(await snapshot(),expectedRecords);ancillarySingularMatch=true;console.log('PASS ancillary singular search match reads 1 match · 3 terms')}
   setValue(input,'unmatched');await observe('empty-filter',0,spec.expected[2]);setValue(input,'');await observe('cleared-filter',3,spec.expected[0])
   for(const [i,remaining] of [2,1,0].entries()){
    const trash=1700000000200+i;await module.patch(spec.rows[i].id,{trash});expectedRecords={...expectedRecords,entries:expectedRecords.entries.map(x=>x.id===spec.rows[i].id?{...x,trash}:x)};await observe('trash-to-'+remaining,remaining,spec.expected[i+3]);assert.equal((await module.db.entries.where('parentId').equals(spec.owner.id).toArray()).filter(x=>!x.trash).length,remaining)
   }
   assert.equal((await module.db.entries.where('parentId').equals(spec.owner.id).toArray()).length,4,'Trash preserved records')
   await closeActive()
  })
 }
 console.log('STRICT_COUNTS '+JSON.stringify({passed:strict.filter(x=>x.pass).length,failed:strict.filter(x=>!x.pass).length,ancillarySingularMatch,cases:strict}));assert.equal(strict.length,35);assert.equal(ancillarySingularMatch,true)
}finally{console.log('MOUNTED_RESULTS '+JSON.stringify(results));module?.db.close();dom.window.close();await rm(bundleDir,{recursive:true,force:true})}
if(results.some(x=>x.status==='FAIL')||strict.some(x=>!x.pass))process.exitCode=1
