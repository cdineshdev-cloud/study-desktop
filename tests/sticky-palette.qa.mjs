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
const blobs=new Map();let downloaded
const createUrl=URL.createObjectURL.bind(URL);URL.createObjectURL=blob=>{const url=createUrl(blob);blobs.set(url,blob);return url}
dom.window.HTMLAnchorElement.prototype.click=function(){if(this.download)downloaded={blob:blobs.get(this.href),filename:this.download}}
const originalClick=dom.window.HTMLInputElement.prototype.click
dom.window.HTMLInputElement.prototype.click=function(){if(this.type!=='file')originalClick.call(this)}
const bundleDir=await mkdtemp(join(tmpdir(),'study-sticky-collection-')),checkout=resolve(dirname(fileURLToPath(import.meta.url)),'..'),target=join(bundleDir,'app.mjs')
const pause=ms=>new Promise(r=>setTimeout(r,ms))
const until=async(fn,label)=>{let start=Date.now();while(Date.now()-start<30000){const value=fn();if(value)return value;await pause(25)}throw Error('Timeout '+label+' '+document.body.textContent.slice(-600))}
const click=async(scope,label)=>{const b=await until(()=>scope.querySelector('button[aria-label="'+label+'"]:enabled'),label+' enabled');b.click();await pause(60)}
// TipTap's editor reference appears during its mount effect; the enclosing
// React Save control is enabled by the subsequent editorReady commit. A
// native click on an actually disabled button is a no-op, not a save request.
const clickSave=async(scope)=>{
 const button=await until(()=>scope.querySelector('form button[type=submit]:enabled'),'Save sticky enabled')
 assert.equal(button.textContent,'Save sticky')
 button.click()
}
const setInput=async(input,value)=>{Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype,'value').set.call(input,value);input.dispatchEvent(new Event('input',{bubbles:true}));await pause(40)}
dom.window.confirm=()=>true
let app
try{
 await build({stdin:{contents:`import React,{useState} from 'react';import {createRoot} from 'react-dom/client';import {flushSync} from 'react-dom';import StickyCollection from './src/features/sticky/sticky-collection';import * as store from './src/storage/store';export {store};export * from './src/features/sticky/sticky-palette';export * from './src/backup/sdesk';export {sourceFromFrozenIdb} from './src/backup/idb-source';export {preparePortableImport,confirmPortableReplace} from './src/backup/portable-backup';export function mount(id){function File(){const [child,setChild]=useState();return React.createElement(StickyCollection,{id,childId:child,onOpenChild:setChild})}const root=createRoot(document.querySelector('#root'));flushSync(()=>root.render(React.createElement(File)));return ()=>root.unmount()}`,resolveDir:checkout,loader:'tsx'},bundle:true,platform:'node',format:'esm',outfile:target,logLevel:'error'})
 app=await import(pathToFileURL(target).href);const s=app.store
 await s.init();const owner=s.fresh('stickies','','Palette test');await s.put(owner)
 const unmount=app.mount(owner.id),root=document.querySelector('#root')
 const expected=['yellow','pink','mint','blue','lavender','peach','coral','rose','lilac','periwinkle','sky','aqua','sage','lime','cream']
 assert.deepEqual(app.stickyColours,expected)
 assert.equal(app.stickyColour('legacy-unrecognized'),'yellow')
 const css=await (await import('node:fs/promises')).readFile(resolve(checkout,'src/styles/style.css'),'utf8')
 const shades=[...css.matchAll(/\[data-colour=([a-z]+)\]\{--sticky-paper:(#[0-9a-f]{6})\}/g)].map(m=>[m[1],m[2]])
 assert.deepEqual(shades.map(x=>x[0]),expected);assert.equal(new Set(shades.map(x=>x[1])).size,15)
 assert.deepEqual(shades.slice(0,5).map(x=>x[1]),['#fff3aa','#ffd6e5','#d0f0d5','#d5e9ff','#eadcff'])
 const L=hex=>{const rgb=hex.slice(1).match(/../g).map(v=>parseInt(v,16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);return rgb[0]*.2126+rgb[1]*.7152+rgb[2]*.0722}
 const contrast=Math.min(...shades.map(([,hex])=>(L(hex)+.05)/(L('#302e20')+.05)))
 assert.ok(contrast>=4.5);console.log('PASS all 15 distinct palette colors, old exact shades preserved; minimum paper text contrast '+contrast.toFixed(2)+':1')
 for(const [i,colour] of expected.entries()){
  await click(root,'Add sticky')
  const e=await until(()=>root.querySelector('.sticky-collection-editor')?.editor,'editor')
  const swatches=[...root.querySelectorAll('.sticky-collection-colours button')]
  assert.deepEqual(swatches.map(b=>b.dataset.colour),expected);assert.equal(swatches.filter(b=>b.getAttribute('aria-pressed')==='true').length,1)
  assert.ok(swatches.every(b=>b.title&&b.getAttribute('aria-label')))
  assert.equal(root.querySelector('[aria-label="Sticky title"]'),null)
  e.commands.setContent('<h2>Colour '+colour+'</h2><p>தமிழ் <strong>'+colour+'</strong></p>')
  await click(root,colour+' sticky colour')
  assert.equal(root.querySelector('[data-colour='+colour+']').getAttribute('aria-pressed'),'true')
  assert.equal(root.querySelector('[data-colour='+colour+']').textContent,'✓')
  assert.equal(await s.db.entries.count(),i+1)
  await clickSave(root);await until(()=>s.kids(owner.id).length===i+1,'explicit saved')
  const entry=s.kids(owner.id).find(x=>x.name==='Colour '+colour)
  assert.equal(entry.color,colour);assert.equal((await s.db.entries.get(entry.id)).color,colour)
  const rendered=await until(()=>root.querySelector('[data-sticky-id="'+entry.id+'"]'),'saved color preview');assert.equal(rendered.dataset.colour,colour)
 }
 console.log('PASS actual Add/Save and persisted card rendering for all 15 colors; zero implicit writes before Save')
 const edited=s.kids(owner.id).find(x=>x.color==='cream')
 await click(root,'Edit sticky: '+edited.name);assert.equal(root.querySelector('button[data-colour=cream]').getAttribute('aria-pressed'),'true')
 await click(root,'peach sticky colour');await click(root,'Cancel sticky');await until(()=>root.querySelector('[aria-label="Add sticky"]'),'cancel')
 assert.equal((await s.db.entries.get(edited.id)).color,'cream')
 const before=await s.db.entries.toArray()
 const frozen=await s.freezePortableSnapshot(),source=await app.sourceFromFrozenIdb(frozen.connection,frozen.check),writer={chunks:[],write(x){this.chunks.push(new Uint8Array(x))},close(){},abort(){this.chunks=[]}}
 try{await app.exportSdesk(source,writer)}finally{frozen.release()}
 const archive=new File(writer.chunks,'colors.dc')
 const prepared=await app.preparePortableImport(archive,new AbortController().signal,()=>{})
 try{
  assert.equal(prepared.report.verified,true);assert.equal(prepared.report.counts.entries,16)
  for(const x of before){const restored=await prepared.stage.get('entries',x.id);assert.equal(restored.color,x.color);assert.equal(restored.html,x.html)}
 }catch(e){await prepared.stage.dispose();throw e}
 assert.deepEqual(await s.db.entries.toArray(),before)
 await app.confirmPortableReplace(prepared,new AbortController().signal)
 const reload=join(bundleDir,'reopened.mjs')
 await build({stdin:{contents:"export * from './src/storage/store'",resolveDir:checkout,loader:'tsx'},bundle:true,platform:'node',format:'esm',outfile:reload,logLevel:'error'})
 const reopened=await import(pathToFileURL(reload).href);await reopened.init()
 assert.deepEqual(await reopened.db.entries.toArray(),before)
 assert.deepEqual(await s.db.entries.toArray(),before)
 reopened.db.close()
 console.log('PASS Cancel preserves new color; actual .dc export/verified activation and reopened library preserve every old/new color and bilingual formatted text, prior library unchanged')
 unmount();s.db.close()
}finally{await rm(bundleDir,{recursive:true,force:true});dom.window.close()}
