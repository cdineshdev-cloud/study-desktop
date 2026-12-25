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
set('confirm',()=>true);dom.window.confirm=()=>true
const realFetch=globalThis.fetch;globalThis.fetch=()=>{throw Error('Unexpected network request')}
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
async function until(f,label,ms=45000){const end=Date.now()+ms;while(Date.now()<end){const result=f();if(result)return result;await sleep(30)}throw Error('Timed out '+label+'; '+document.body.textContent.slice(-1000))}
const button=(name,root=document)=>root.querySelector('button[aria-label='+JSON.stringify(name)+']')
async function click(name,root=document){const b=await until(()=>{const x=button(name,root);return x&&!x.disabled&&x},name);b.click()}
const dialog=()=>document.querySelector('dialog[open]')
function fill(name,value,root=document){const input=root.querySelector('[aria-label='+JSON.stringify(name)+']');assert.ok(input,name);Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype,'value').set.call(input,value);input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}))}
const editor=()=>document.querySelector('.editor.tiptap')?.editor
const labels=async img=>{const blob=blobs.get(img.src);assert.ok(blob,'local SVG blob');const xml=new DOMParser().parseFromString(await blob.text(),'image/svg+xml');assert.equal(xml.querySelectorAll('parsererror,script,foreignObject').length,0);return xml.documentElement.textContent}
let m,unmount
try{
 await symlink(join(checkout,'node_modules'),join(bundleDir,'node_modules'),'dir')
 await build({entryPoints:[join(checkout,'src/workers/flow-worker.ts')],platform:'node',format:'esm',bundle:true,external:['mermaid'],outfile:workerBundle,logLevel:'error'})
 await writeFile(workerBridge,"import{parentPort}from'node:worker_threads';globalThis.postMessage=x=>parentPort.postMessage(x);let ready=false;const queued=[];parentPort.on('message',data=>ready?globalThis.onmessage({data}):queued.push(data));await import('./flow-worker.mjs');ready=true;for(const data of queued)globalThis.onmessage({data});")
 const harness=`import React,{useState} from 'react';import{createRoot}from'react-dom/client';import Notes from './src/features/notes/notes-collection';export * from './src/storage/store';export * from './src/backup/parquet';export * from './src/backup/sdesk';export {IdbSdeskStage} from './src/backup/idb-stage';export {sourceFromFrozenIdb} from './src/backup/idb-source';export {portableHtmlRefs} from './src/backup/portable-backup';export {prepareNoteExport} from './src/features/notes/note-export';export {prepareCollectionExport,snapshotCollectionExportRows} from './src/shared/collection-export';export {linkedFlowchartIds} from './src/features/flowcharts/linked-flowchart';export function mount(id){const root=createRoot(document.getElementById('root'));function App(){const [child,setChild]=useState();return <Notes id={id} childId={child} onOpenChild={setChild}/>};root.render(<App/>);return ()=>root.unmount()}`
 await build({stdin:{contents:harness,resolveDir:checkout,loader:'tsx'},platform:'node',format:'esm',bundle:true,outfile:target,jsx:'automatic',logLevel:'error'})
 m=await import(pathToFileURL(target).href);await m.init()
 // The portable archive retains DOM-equivalent raw markup. The cheap
 // dependency scanner must recognize exactly what the HTML renderer does,
 // including duplicate mixed-case markers and excluding actual assets.
 assert.deepEqual(m.linkedFlowchartIds('<FIGURE DATA-FLOWCHART="A"></FIGURE><FiGuRe DaTa-FlOwChArT="B"></FiGuRe><FiGuRe DaTa-FlOwChArT="A"></FiGuRe><figure DATA-FLOWCHART="ignored" DATA-ASSET="asset"></figure><p>DATA-FLOWCHART prose</p>'),['A','B'])

 const local=m.fresh('folder','','Local'),remote=m.fresh('folder','','Remote'),notes=m.fresh('notes',local.id,'Networking'),localFile=m.fresh('flowcharts',local.id,'Local diagrams'),remoteFile=m.fresh('flowcharts',remote.id,'Other diagrams'),localDiagram={...m.fresh('flowchart',localFile.id,'Local diagram'),answer:'flowchart LR\n A[Local original] --> B[Review]'},remoteDiagram={...m.fresh('flowchart',remoteFile.id,'Remote diagram'),answer:'flowchart LR\n A[Remote original] --> B[Review]'}
 await m.put(local,remote,notes,localFile,remoteFile,localDiagram,remoteDiagram);unmount=m.mount(notes.id)
 async function link(name){
  const linkControl=await until(()=>button('Link diagram (flowchart)'),'link diagram control')
  assert.equal(linkControl.textContent.trim(),'Link diagram')
  assert.ok(linkControl.getAttribute('aria-label').startsWith(linkControl.textContent.trim()),'Voice access must match Link diagram caption')
  await click('Link diagram (flowchart)');const d=await until(dialog,'picker')
  const localOption=await until(()=>[...d.querySelectorAll('button')].find(b=>b.getAttribute('aria-label')?.startsWith('Link Local diagram')),'local-first option')
  const options=[...d.querySelectorAll('button')].filter(b=>b.getAttribute('aria-label')?.startsWith('Link '));assert.equal(options[0],localOption)
  await click('Open search saved flowcharts',d);await until(()=>d.querySelector('input[aria-label="Search saved flowcharts"]'),'expanded diagram search')
  fill('Search saved flowcharts',name,d)
  const target=await until(()=>[...d.querySelectorAll('button')].find(b=>b.getAttribute('aria-label')?.startsWith('Link '+name+' —')),'exact saved flowchart')
  target.click();await until(()=>!dialog(),'picker closed')
 }
 await click('New note');await until(editor,'note editor');fill('Note title','Cancelled link');await link('Remote diagram')
 await until(()=>editor().getHTML().includes(remoteDiagram.id),'in-memory marker');assert.equal(m.kids(notes.id).length,0);assert.equal(await m.db.assets.count(),0)
 await click('Cancel note editing');await until(()=>button('New note'),'cancelled');assert.equal(m.kids(notes.id).length,0)
 await click('New note');await until(editor,'note editor');fill('Note title','Linked notes');editor().commands.setContent('<p>தமிழ் text</p><pre><code>const authored = 1</code></pre>',{emitUpdate:true});await link('Remote diagram');await link('Local diagram')
 await until(()=>m.linkedFlowchartIds(editor().getHTML()).length===2,'two exact linked markers')
 const draftHtml=editor().getHTML();assert.deepEqual(new Set(m.linkedFlowchartIds(draftHtml)),new Set([localDiagram.id,remoteDiagram.id]));assert.doesNotMatch(draftHtml,/flowchart LR|data-asset/)
 assert.equal(m.kids(notes.id).length,0);assert.equal(await m.db.assets.count(),0);await click('Preview draft')
 const preview=await until(()=>document.querySelector('[aria-label="Note draft preview"]'),'draft preview');await until(()=>preview.querySelectorAll('img').length===2,'two rendered draft previews')
 assert.doesNotMatch(preview.textContent,/flowchart LR/);await click('Save note')
 await until(()=>m.kids(notes.id).length===1&&document.querySelector('.notes-reading'),'explicit saved note')
 const saved=m.kids(notes.id)[0],html=saved.html;assert.equal(html,draftHtml);assert.equal(await m.db.assets.count(),0);assert.deepEqual(m.portableHtmlRefs(html),[])
 const reader=()=>document.querySelector('.notes-reading')
 let image=await until(()=>reader()?.querySelector('img[alt="Remote diagram diagram"]'),'saved remote image')
 assert.match(await labels(image),/Remote original/);assert.doesNotMatch(reader().textContent,/flowchart LR/)
 const previous=image.src,snapshot=m.snapshotCollectionExportRows(notes.id)
 const expected=m.get(remoteDiagram.id);const changed={...expected,name:'Renamed diagram',answer:'flowchart LR\n A[Remote updated] --> B[Review]'}
 // In-memory target draft never changes the committed preview.
 assert.equal(image.src,previous);assert.match(await labels(image),/Remote original/)
 await m.saveCollectionItemManual(changed,[],expected)
 image=await until(()=>reader()?.querySelector('img[alt="Renamed diagram diagram"]'),'committed update preview');assert.notEqual(image.src,previous);assert.match(await labels(image),/Remote updated/);assert.equal(snapshot.stillCurrent(),false)
 await m.transfer([remoteDiagram.id],localFile.id,false);assert.equal(m.get(remoteDiagram.id).parentId,localFile.id);await until(()=>reader()?.querySelector('img[alt="Renamed diagram diagram"]'),'move keeps ID link')
 assert.equal(m.get(saved.id).html,html)
 const single=await m.prepareNoteExport(m.get(saved.id));assert.equal(single.article.querySelectorAll('img').length,2);assert.match(single.article.querySelector('img[alt="Renamed diagram diagram"]').dataset.exportSource,/^data:image\/svg\+xml/);assert.doesNotMatch(single.article.textContent,/flowchart LR/);assert.equal(single.article.querySelectorAll('[data-flowchart]').length,0);assert.equal(single.article.querySelector('pre code').textContent,'const authored = 1')
 const full=await m.prepareCollectionExport(notes.id,{buildRow:async row=>({id:row.id,title:row.name,richHtml:row.html})});assert.equal(full.article.querySelectorAll('img').length,2);assert.doesNotMatch(full.article.textContent,/flowchart LR/);assert.equal(full.article.querySelectorAll('[data-flowchart]').length,0);assert.equal(full.article.querySelector('pre code').textContent,'const authored = 1')
 await m.patch(localFile.id,{trash:Date.now()});await until(()=>reader().querySelectorAll('.linked-flowchart img').length===0&&reader().textContent.includes('Linked flowchart unavailable'),'ancestor trash clears both stale previews')
 const missing=await m.prepareNoteExport(m.get(saved.id));assert.equal(missing.article.querySelectorAll('img').length,0);assert.equal(missing.nonVisual,2);assert.match(missing.article.textContent,/Linked flowchart unavailable/)
 await m.patch(localFile.id,{trash:undefined});await until(()=>reader().querySelectorAll('.linked-flowchart img').length===2,'restored ancestor previews')
 assert.equal(m.get(saved.id).html,html);console.log('PASS actual Notes picker local-first/global search, two links, Cancel/Save, stable rename/move, committed-only update, Trash/restore, preview-only single/full export')
 // Duplicating a complete folder should preserve its internal modern
 // flowchart relationships, just as linked stickies follow copied notes.
 const externalDiagram={...m.fresh('flowchart',remoteFile.id,'External diagram'),answer:'flowchart LR\n A[External source] --> B[Review]'}
 const internalMarker='<figure data-flowchart="'+localDiagram.id+'"></figure>'
 const crossHtml='<p>தமிழ் <strong>formatted</strong> text</p><pre><code>'+localDiagram.id+'</code></pre>'+internalMarker+'<figure data-flowchart="'+externalDiagram.id+'"></figure>'
 const cross={...m.fresh('note',notes.id,'Mixed links'),html:crossHtml}
 await m.put(externalDiagram,cross)
 // Fail after the copied records were written into the transaction: the
 // old records and all original references must still be exactly intact.
 const beforeCopy=await m.db.entries.count(),beforeAssets=await m.db.assets.count()
 const originalBulkPut=m.db.entries.bulkPut.bind(m.db.entries)
 m.db.entries.bulkPut=async rows=>{await originalBulkPut(rows);throw Error('synthetic copy transaction failure')}
 try{await assert.rejects(m.transfer([local.id],'',true),/synthetic copy transaction failure/)}finally{m.db.entries.bulkPut=originalBulkPut}
 assert.equal(await m.db.entries.count(),beforeCopy);assert.equal(await m.db.assets.count(),beforeAssets);assert.equal(m.items.size,beforeCopy)
 assert.equal((await m.db.entries.get(saved.id)).html,html);assert.equal((await m.db.entries.get(cross.id)).html,crossHtml)
 const duplicated=await m.transfer([local.id],'',true),copiedRoot=duplicated.find(x=>!x.parentId&&x.type==='folder'),copiedNotes=duplicated.find(x=>x.parentId===copiedRoot.id&&x.type==='notes'),copiedFile=duplicated.find(x=>x.parentId===copiedRoot.id&&x.type==='flowcharts')
 const copiedLocal=duplicated.find(x=>x.parentId===copiedFile.id&&x.name===localDiagram.name),copiedRemote=duplicated.find(x=>x.parentId===copiedFile.id&&x.name==='Renamed diagram')
 const copiedNote=duplicated.find(x=>x.parentId===copiedNotes.id&&x.name===saved.name),copiedCross=duplicated.find(x=>x.parentId===copiedNotes.id&&x.name===cross.name)
 assert.ok(copiedNote&&copiedCross&&copiedLocal&&copiedRemote)
 const expectedCopy=html.replaceAll(localDiagram.id,copiedLocal.id).replaceAll(remoteDiagram.id,copiedRemote.id),expectedCross=crossHtml.replace(internalMarker,'<figure data-flowchart="'+copiedLocal.id+'"></figure>')
 assert.equal((await m.db.entries.get(copiedNote.id)).html,expectedCopy,'internal diagrams must follow the copied folder')
 assert.equal((await m.db.entries.get(copiedCross.id)).html,expectedCross,'only the copied target moves; original external ID and rich text are preserved')
 assert.equal((await m.db.entries.get(saved.id)).html,html);assert.equal((await m.db.entries.get(cross.id)).html,crossHtml)
 const only=await m.transfer([cross.id],notes.id,true);assert.equal((await m.db.entries.get(only[0].id)).html,crossHtml,'copying only the note retains its original external references')
 await m.patch(localFile.id,{trash:Date.now()})
 const copiedExport=await m.prepareNoteExport(m.get(copiedNote.id));assert.equal(copiedExport.article.querySelectorAll('img').length,2,'copied diagrams still render after original collection is trashed')
 await m.patch(localFile.id,{trash:undefined})
 // The same internal relationship also spans separately selected roots.
 const multi=await m.transfer([notes.id,localFile.id],remote.id,true),multiNotes=multi.find(x=>x.type==='notes'),multiFile=multi.find(x=>x.type==='flowcharts')
 const multiNote=multi.find(x=>x.parentId===multiNotes.id&&x.name===saved.name),multiLocal=multi.find(x=>x.parentId===multiFile.id&&x.name===localDiagram.name),multiRemote=multi.find(x=>x.parentId===multiFile.id&&x.name==='Renamed diagram')
 assert.equal((await m.db.entries.get(multiNote.id)).html,html.replaceAll(localDiagram.id,multiLocal.id).replaceAll(remoteDiagram.id,multiRemote.id))
 console.log('PASS duplicated folder remaps internal linked flowcharts, leaves external and source refs exact, and exports independently of original')
 unmount();unmount=undefined
 const archive=await m.makeBackup(),parquet=await m.decodeParquet(new Blob([m.encodeParquet(archive)]));assert.equal(parquet.entries.find(x=>x.id===saved.id).html,html);assert.equal(parquet.entries.find(x=>x.id===copiedNote.id).html,expectedCopy)
 const frozen=await m.freezePortableSnapshot(),source=await m.sourceFromFrozenIdb(frozen.connection,frozen.check),writer={chunks:[],write(x){this.chunks.push(new Uint8Array(x))},close(){},abort(){this.chunks=[]}}
 try{await m.exportSdesk(source,writer)}finally{frozen.release()}
 const staging=new m.IdbSdeskStage({htmlRefs:m.portableHtmlRefs,enforceQuota:false})
 try{const report=await m.importSdesk(new Blob(writer.chunks),staging);assert.equal(report.verified,true);assert.equal((await staging.get('entries',saved.id)).html,html);assert.equal((await staging.get('entries',copiedNote.id)).html,expectedCopy)}finally{await staging.dispose()}
 const json=await m.readBackup(new File([JSON.stringify(archive)],'linked.json',{type:'application/json'}));await json.restore();assert.equal((await m.db.entries.get(saved.id)).html,html);assert.equal((await m.db.entries.get(copiedCross.id)).html,expectedCross)
 console.log('PASS exact JSON restore / Parquet / SDESK export+verified staged import retain both linked marker IDs; no fake asset data')
}finally{unmount?.();for(const w of workers)w.terminate();m?.db.close();dom.window.close();globalThis.fetch=realFetch;await rm(bundleDir,{recursive:true,force:true});console.log({started,terminated})}
