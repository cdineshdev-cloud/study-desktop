/** Actual React UI integration with synthetic JSDOM + fake IndexedDB. */
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {mkdtemp,rm,readFile} from 'node:fs/promises'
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
const width=Number(process.argv[3]||1280);set('innerWidth',width);set('innerHeight',width<=650?720:800)
const media=q=>({matches:width<=650&&q.includes('max-width:650px'),addEventListener(){},removeEventListener(){},addListener(){},removeListener(){}})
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
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
const until=async(fn,label='',ms=60000)=>{const start=Date.now();while(Date.now()-start<ms){const result=fn();if(result)return result;await sleep(25)}throw Error('Timed out waiting for '+label+'; visible: '+document.body.textContent.slice(-650))}


const calls=[]
globalThis.__qaExportTransport=async(owner,format,{buildRow,signal})=>{
 calls.push({owner,format,builder:await buildRow({id:'stub-child'},{signal}),signal})
 if(format==='png')await new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}))
}
try{
 const plugin={name:'synthetic-export-transport',setup(b){b.onResolve({filter:/^\.\/collection-export$/},()=>({path:'export-transport',namespace:'qa'}));b.onLoad({filter:/.*/,namespace:'qa'},()=>({contents:'export const exportCollectionVisual=(...args)=>globalThis.__qaExportTransport(...args); const unexpected=()=>{throw Error("Unexpected whole-workspace or Notes ZIP transport in collection button test")}; export const exportSelectablePreparedArticle=unexpected,exportReadingPages=unexpected,readingCollectionPages=unexpected,stickyVisualPages=unexpected,exportNotesPngZip=unexpected,exportNotesPdfZip=unexpected',loader:'js'}))}}
 const source="import React from 'react';import {createRoot} from 'react-dom/client';import {CollectionExportButton} from './src/shared/collection-export-button';const root=createRoot(document.getElementById('root'));export function mount(ownerId,compact=false){root.render(<CollectionExportButton ownerId={ownerId} compact={compact} buildRow={async row=>({id:row.id,title:'Test'})}/>)}"
 await build({stdin:{contents:source,resolveDir:checkout,loader:'tsx'},platform:'node',format:'esm',bundle:true,outfile:target,jsx:'automatic',plugins:[plugin],logLevel:'error'})
 const m=await import(pathToFileURL(target).href);m.mount('full-file-id')
 const button=label=>document.querySelector('button[aria-label="'+label+'"]')
 const click=async label=>{const b=await until(()=>{const el=button(label);return el&&!el.disabled&&el},label);b.click()}
 await click('Export collection');await until(()=>document.querySelector('dialog[open][aria-label="Export collection"]'),'format dialog')
 await click('Close dialog');await until(()=>!document.querySelector('dialog[open]'),'dialog closed');assert.equal(calls.length,0)
 await click('Export collection');await click('Save export');await until(()=>calls.length===1,'PDF transport');await until(()=>document.body.textContent.includes('PDF download prepared.'),'direct PDF completion');assert.ok(!document.body.textContent.includes('Print dialog opened.'),'Direct PDF is not Print')
 assert.equal(calls[0].owner,'full-file-id');assert.equal(calls[0].format,'pdf');assert.deepEqual(calls[0].builder,{id:'stub-child',title:'Test'})
 await click('Export collection');await until(()=>document.querySelector('select[aria-label="Export format"]'),'format select').then(el=>{el.value='png';el.dispatchEvent(new dom.window.Event('change',{bubbles:true}))});await click('Save export');await until(()=>calls.length===2,'PNG transport');assert.equal(button('Export collection').disabled,true);await click('Cancel export');await until(()=>document.body.textContent.includes('Export cancelled.'),'abort status');assert.equal(calls[1].signal.aborted,true);assert.equal(button('Export collection').disabled,false)
 m.mount('full-file-id',true);const compact=await until(()=>button('Export'),'compact icon');assert.equal(compact.textContent.trim(),'');assert.equal(compact.title,'Export');assert.ok(compact.querySelector('svg[aria-hidden="true"]'));assert.equal(button('Export collection'),null)
 await click('Export');await click('Save export');await until(()=>calls.length===3,'icon-only PDF transport');assert.equal(calls[2].owner,'full-file-id');assert.equal(calls[2].format,'pdf')
 await until(()=>!button('Export').disabled,'previous completed');await click('Export');await until(()=>document.querySelector('dialog[open]'),'old route dialog');m.mount('other-file-id',true);await sleep(100);await click('Save export');await sleep(100);assert.equal(calls.length,3,'old route must not dispatch');await click('Export');await click('Save export');await until(()=>calls.length===4,'new route dispatch');assert.equal(calls[3].owner,'other-file-id')
 console.log('PASS actual shared React export button: one trigger, PDF/PNG choice, close no dispatch, owner and builder forwarded, in-flight disabled and abort; mocked transport only')
}catch(error){console.error(error);process.exitCode=1}finally{dom.window.close();await rm(bundleDir,{recursive:true,force:true});delete globalThis.__qaExportTransport;process.exit(process.exitCode??0)}
