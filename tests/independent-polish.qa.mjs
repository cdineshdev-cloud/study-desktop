/** Focused QA tests for independent polish: Terms dictionary 404 + cancel, manual Concepts + Ctrl/Cmd+S,
 * Flowchart keyboard zoom/reset + Ctrl/Cmd+S, Sticky autoFocus + Ctrl/Cmd+S,
 * Image Choice metadata + crop Escape, Settings Ctrl/Cmd+, + live range readouts. */
import assert from 'node:assert/strict'
import {deflateSync} from 'node:zlib'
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
globalThis.BroadcastChannel=class{constructor(){}postMessage(){}close(){}addEventListener(){}removeEventListener(){}}
const dom=new JSDOM('<!doctype html><html><body><main id="root"></main><div id="warning" hidden></div><div id="toast" hidden></div></body></html>',{url:'https://qa-study-desktop.invalid/',pretendToBeVisual:true,virtualConsole:new VirtualConsole()})
const set=(k,v)=>Object.defineProperty(globalThis,k,{value:v,writable:true,configurable:true})
set('window',dom.window);set('document',dom.window.document);set('navigator',dom.window.navigator);set('localStorage',dom.window.localStorage);set('location',dom.window.location)
for(const k of ['HTMLElement','HTMLInputElement','HTMLTextAreaElement','HTMLSelectElement','Element','Text','Node','DOMParser','XMLSerializer','MutationObserver','CustomEvent','Event','MouseEvent','KeyboardEvent','Range','Selection','FormData','DOMRect','HTMLDialogElement'])set(k,dom.window[k])
for(const k of ['getSelection','getComputedStyle','requestAnimationFrame','cancelAnimationFrame'])set(k,dom.window[k].bind(dom.window))
for(const k of ['indexedDB','IDBKeyRange','IDBCursor','IDBDatabase','IDBIndex','IDBObjectStore','IDBRequest','IDBTransaction','IDBOpenDBRequest'])set(k,fake[k])
Object.defineProperty(navigator,'locks',{value:{request:(_name,_opts,fn)=>Promise.resolve(fn({name:_name}))}})
dom.window.HTMLElement.prototype.scrollIntoView=function(){}
dom.window.HTMLElement.prototype.scrollTo=function(){}
if(!dom.window.Range.prototype.getClientRects)dom.window.Range.prototype.getClientRects=function(){return []}
if(!dom.window.Range.prototype.getBoundingClientRect)dom.window.Range.prototype.getBoundingClientRect=function(){return new DOMRect()}
if(!dom.window.document.elementFromPoint)dom.window.document.elementFromPoint=()=>document.body
if(!dom.window.HTMLDialogElement.prototype.showModal)dom.window.HTMLDialogElement.prototype.showModal=function(){this.setAttribute('open','')}
if(!dom.window.HTMLDialogElement.prototype.close)dom.window.HTMLDialogElement.prototype.close=function(){this.removeAttribute('open');this.dispatchEvent(new Event('close'))}
set('innerWidth',1280);set('innerHeight',800)
const media=()=>({matches:false,addEventListener(){},removeEventListener(){},addListener(){},removeListener(){}})
set('matchMedia',media);dom.window.matchMedia=media
set('CSS',{escape:s=>String(s).replace(/[^a-zA-Z0-9_-]/g,'\\$&')})

// Minimal fake Mermaid worker for deterministic FlowPreview rendering in JSDOM
class FakeFlowWorker{
 postMessage(req){
  setTimeout(()=>{
   const svg='<svg xmlns="http://www.w3.org/2000/svg" width="400" height="200" viewBox="0 0 400 200"><rect x="10" y="10" width="80" height="40"/></svg>'
   this.onmessage?.({data:{kind:'result',id:req.id,diagram:{svg,width:400,height:200,diagramType:'flowchart',warnings:[]}}})
  },20)
 }
 terminate(){}
}
set('Worker',FakeFlowWorker)

const sleep=ms=>new Promise(r=>setTimeout(r,ms))
const until=async(fn,label='',ms=30000)=>{const start=Date.now();while(Date.now()-start<ms){const r=fn();if(r)return r;await sleep(25)}throw Error('Timed out waiting for '+label+'; visible: '+document.body.textContent.slice(-600))}
function setValue(input,value){
 const proto=input.tagName==='TEXTAREA'?dom.window.HTMLTextAreaElement.prototype:dom.window.HTMLInputElement.prototype
 Object.getOwnPropertyDescriptor(proto,'value').set.call(input,value)
 input.dispatchEvent(new Event('input',{bubbles:true}))
 input.dispatchEvent(new Event('change',{bubbles:true}))
}
function chunk(type,data){const body=Buffer.concat([Buffer.from(type),data]);let crc=0xffffffff;for(const b of body){crc^=b;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0)}const len=Buffer.alloc(4),tail=Buffer.alloc(4);len.writeUInt32BE(data.length);tail.writeUInt32BE((crc^0xffffffff)>>>0);return Buffer.concat([len,body,tail])}
function makePng(w,h,pixels){const hdr=Buffer.alloc(13);hdr.writeUInt32BE(w);hdr.writeUInt32BE(h,4);hdr[8]=8;hdr[9]=6;const raw=Buffer.alloc(h*(w*4+1));for(let y=0;y<h;y++)Buffer.from(pixels.slice(y*w*4,(y+1)*w*4)).copy(raw,y*(w*4+1)+1);return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',hdr),chunk('IDAT',deflateSync(raw)),chunk('IEND',Buffer.alloc(0))])}

const bundleDir=await mkdtemp(join(tmpdir(),'study-independent-polish-'))
const checkout=resolve(dirname(fileURLToPath(import.meta.url)),'..')
const target=join(bundleDir,'harness.mjs')
const results=[]
async function test(name,fn){console.log('RUN',name);try{await fn();results.push({name,status:'PASS'});console.log('PASS',name)}catch(e){results.push({name,status:'FAIL',error:e.stack||String(e)});console.log('FAIL',name,e.message)}}

try{
 const entry=`
  import React,{useState} from 'react'
  import {createRoot} from 'react-dom/client'
  import Deck from './src/features/terms/deck'
  import ConceptsCollection from './src/features/concepts/concepts-collection'
  import FlowchartsCollection from './src/features/flowcharts/flowcharts-collection'
  import StickyCollection from './src/features/sticky/sticky-collection'
  import {chooseImageFile} from './src/features/media/image-choice'
  import * as store from './src/storage/store'
  export {store,chooseImageFile}
  const root=createRoot(document.getElementById('root'))
  export function mountComponent(kind,id){
   function Host(){
    const [child,setChild]=useState()
    if(kind==='deck')return <Deck id={id} childId={child} onOpenChild={setChild}/>
    if(kind==='concepts')return <ConceptsCollection id={id} childId={child} onOpenChild={setChild}/>
    if(kind==='flowcharts')return <FlowchartsCollection id={id} childId={child} onOpenChild={setChild}/>
    return <StickyCollection id={id} childId={child} onOpenChild={setChild}/>
   }
   root.render(<Host key={kind+':'+id}/>)
  }
  export function unmount(){root.render(null)}
 `
 await build({stdin:{contents:entry,resolveDir:checkout,loader:'tsx',sourcefile:'polish-harness.tsx'},platform:'node',format:'esm',bundle:true,outfile:target,jsx:'automatic',logLevel:'error'})
 const mod=await import(pathToFileURL(target).href)
 const s=mod.store
 await s.init()

 await test('Terms: dictionary 404 distinction, Cancel lookup, and Ctrl+S explicit save',async()=>{
  const deck=s.fresh('deck','','Polish Terms')
  await s.put(deck)
  mod.mountComponent('deck',deck.id)
  const addBtn=await until(()=>document.querySelector('button[aria-label="Add term"]:enabled'),'Add term')
  addBtn.click()
  const dlg=await until(()=>document.querySelector('dialog.term-editor-dialog[open]'),'term dialog')
  await until(()=>dlg.querySelector('.editor.tiptap')?.editor,'term editor ready')
  setValue(dlg.querySelector('[aria-label="Text"]'),'nonexistentword')
  setValue(dlg.querySelector('[aria-label="Memory Trick"]'),'Shortcut hook')
  const origFetch=globalThis.fetch
  try{
   // 404 should show specific not-found message
   globalThis.fetch=async()=>({ok:false,status:404})
   ;[...dlg.querySelectorAll('button')].find(b=>b.textContent.includes('Look up (online)')).click()
   await until(()=>dlg.textContent.includes('No dictionary result for this text.'),'404 message')

   // Pending lookup can be cancelled via Cancel lookup button
   globalThis.fetch=async(_url,opts)=>new Promise((_,reject)=>{opts.signal.addEventListener('abort',()=>reject(new DOMException('Aborted','AbortError')))})
   ;[...dlg.querySelectorAll('button')].find(b=>b.textContent.includes('Look up (online)')).click()
   const cancelBtn=await until(()=>dlg.querySelector('button[aria-label="Cancel dictionary lookup"]'),'Cancel lookup button')
   cancelBtn.click()
   await until(()=>dlg.textContent.includes('Dictionary request cancelled or timed out.'),'cancel status')

   // Ctrl+S saves explicitly
   dlg.querySelector('form').dispatchEvent(new KeyboardEvent('keydown',{key:'s',ctrlKey:true,bubbles:true,cancelable:true}))
   await until(()=>!document.querySelector('dialog.term-editor-dialog[open]'),'term dialog closed after Ctrl+S')
   assert.equal(s.kids(deck.id).length,1)
   assert.equal(s.kids(deck.id)[0].name,'nonexistentword')
  }finally{globalThis.fetch=origFetch}
 })

 await test('Concepts: manual-only editor and Cmd+S explicit save',async()=>{
  const col=s.fresh('concepts','','Polish Concepts')
  await s.put(col)
  mod.mountComponent('concepts',col.id)
  const addBtn=await until(()=>document.querySelector('button[aria-label="Add concept"]:enabled'),'Add concept')
  addBtn.click()
  const form=await until(()=>document.querySelector('form.collection-form'),'concept form')
  await until(()=>form.querySelector('.editor.tiptap')?.editor,'concept editor ready')
  setValue(form.querySelector('[aria-label="Concept text"]'),'idempotency')
  setValue(form.querySelector('[aria-label="Concept memory trick"]'),'Same result every retry')
  const origFetch=globalThis.fetch
  try{
   let requests=0
   globalThis.fetch=async()=>{requests++;throw Error('Concept typing must remain offline')}
   assert.equal(form.querySelector('.term-lookup,.term-extra-chips,.term-lookup-result'),null)
   assert.equal(form.querySelector('button[aria-label="Look up (online)"]'),null)
   assert.equal(form.querySelector('button[aria-label="AI Prompt"]'),null)
   const editor=form.querySelector('.editor.tiptap').editor
   editor.commands.setContent('<p><strong>Own explanation தமிழ்</strong></p>',{emitUpdate:true})
   assert.equal(requests,0)
   assert.equal(s.kids(col.id).length,0)

   form.dispatchEvent(new KeyboardEvent('keydown',{key:'s',metaKey:true,bubbles:true,cancelable:true}))
   await until(()=>s.kids(col.id).length===1,'concept saved via Cmd+S')
   assert.equal(s.kids(col.id)[0].name,'idempotency');assert.match(s.kids(col.id)[0].html,/<strong>Own explanation தமிழ்<\/strong>/);assert.equal(requests,0)
  }finally{globalThis.fetch=origFetch}
 })

 await test('Flowchart: keyboard zoom/reset (+, -, 0) and Ctrl+S explicit save',async()=>{
  const col=s.fresh('flowcharts','','Polish Flows')
  await s.put(col)
  mod.mountComponent('flowcharts',col.id)
  const addBtn=await until(()=>document.querySelector('button[aria-label="Create flowchart"]:enabled'),'Create flowchart')
  addBtn.click()
  const form=await until(()=>document.querySelector('form.collection-form'),'flow form')
  setValue(form.querySelector('[aria-label="Flowchart title"]'),'Keyboard Flow')
  await until(()=>form.querySelector('img.flowchart-diagram'),'rendered diagram')
  const canvas=form.querySelector('.flowchart-canvas')
  const zoomBtn=()=>form.querySelector('button[aria-label="Reset diagram zoom to 100%"]')
  assert.equal(zoomBtn().textContent,'100%')
  assert.equal(zoomBtn().disabled,true)
  canvas.dispatchEvent(new KeyboardEvent('keydown',{key:'+',bubbles:true,cancelable:true}))
  await until(()=>zoomBtn().textContent==='115%','zoomed in to 115%')
  assert.equal(zoomBtn().disabled,false)
  canvas.dispatchEvent(new KeyboardEvent('keydown',{key:'-',bubbles:true,cancelable:true}))
  await until(()=>zoomBtn().textContent==='100%','zoomed back to 100%')
  canvas.dispatchEvent(new KeyboardEvent('keydown',{key:'+',bubbles:true,cancelable:true}))
  await until(()=>zoomBtn().textContent==='115%','zoomed to 115% again')
  canvas.dispatchEvent(new KeyboardEvent('keydown',{key:'0',bubbles:true,cancelable:true}))
  await until(()=>zoomBtn().textContent==='100%','reset to 100% via 0 key')

  form.dispatchEvent(new KeyboardEvent('keydown',{key:'s',ctrlKey:true,bubbles:true,cancelable:true}))
  await until(()=>s.kids(col.id).length===1,'flowchart saved via Ctrl+S')
  assert.equal(s.kids(col.id)[0].name,'Keyboard Flow')
 })

 await test('Sticky: Add sticky auto-focuses body and Ctrl+S saves explicitly',async()=>{
  const col=s.fresh('stickies','','Polish Stickies')
  await s.put(col)
  mod.mountComponent('stickies',col.id)
  const addBtn=await until(()=>document.querySelector('button[aria-label="Add sticky"]:enabled'),'Add sticky')
  addBtn.click()
  const ed=await until(()=>document.querySelector('.sticky-collection-editor')?.editor,'sticky editor');assert.equal(document.querySelector('[aria-label="Sticky title"]'),null)
  await until(()=>document.activeElement===ed.view.dom,'Sticky editor body receives focus')
  ed.commands.setContent('<h2>Quick reminder</h2><p>Saved with Ctrl+S</p>',{emitUpdate:true})
  document.querySelector('form.sticky-collection-form').dispatchEvent(new KeyboardEvent('keydown',{key:'s',ctrlKey:true,bubbles:true,cancelable:true}))
  await until(()=>s.kids(col.id).length===1,'sticky saved via Ctrl+S')
  assert.equal(s.kids(col.id)[0].name,'Quick reminder')
 })

 await test('Image Choice: displays file size/dimensions and Escape closes crop panel before whole dialog',async()=>{
  mod.unmount()
  const png=makePng(4,3,new Uint8Array(4*3*4).fill(200))
  const file=new File([png],'sample-diagram.png',{type:'image/png'})
  const ctrl=new AbortController()
  const pending=mod.chooseImageFile(file,ctrl.signal,true)
  const dlg=await until(()=>document.querySelector('dialog.image-choice-dialog[open]'),'image choice dialog')
  await until(()=>dlg.textContent.includes('4 × 3'),'dimensions displayed')
  assert.match(dlg.textContent,/sample-diagram\.png · \d+ B · 4 × 3/)
  const cropBtn=[...dlg.querySelectorAll('button')].find(b=>b.textContent==='Crop image')
  cropBtn.click()
  await until(()=>dlg.textContent.includes('Confirm crop'),'crop subpanel opened')
  // First Escape closes only the crop sub-panel, keeping Image Choice open
  dlg.dispatchEvent(new Event('cancel',{cancelable:true}))
  await until(()=>!dlg.textContent.includes('Confirm crop'),'crop subpanel closed on Escape')
  assert.ok(document.querySelector('dialog.image-choice-dialog[open]'),'Image Choice dialog stays open')
  // Second Escape cancels the dialog cleanly
  dlg.dispatchEvent(new Event('cancel',{cancelable:true}))
  const res=await pending
  assert.equal(res,undefined)
  assert.equal(document.querySelector('dialog.image-choice-dialog[open]'),null)
 })

 await test('Settings: Ctrl+, opens Settings window; Display & Offline panel and range sliders show live readouts',async()=>{
  const appTarget=join(bundleDir,'app.mjs')
  await build({entryPoints:[join(checkout,'src/app/main.tsx')],platform:'node',format:'esm',bundle:true,outfile:appTarget,jsx:'automatic',logLevel:'error'})
  await import(pathToFileURL(appTarget).href)
  await until(()=>document.querySelector('#desktop'),'desktop mounted')
  window.dispatchEvent(new KeyboardEvent('keydown',{key:',',ctrlKey:true,bubbles:true,cancelable:true}))
  const settings=await until(()=>document.querySelector('.window[data-system-window="Settings"]'),'Settings window opened via Ctrl+,')
  ;[...settings.querySelectorAll('button')].find(b=>b.textContent==='Display & Offline').click()
  const dlg=await until(()=>document.querySelector('dialog.wallpaper-dialog[open]'),'Display & Offline dialog')
  const sizeInput=dlg.querySelector('input[name="size"]')
  assert.ok(sizeInput.getAttribute('aria-valuetext')?.endsWith('pixels'))
  setValue(sizeInput,'82')
  await until(()=>dlg.textContent.includes('82 px'),'live Icon size readout updated')
  assert.equal(sizeInput.getAttribute('aria-valuetext'),'82 pixels')
  const opacityInput=dlg.querySelector('input[name="opacity"]')
  setValue(opacityInput,'91')
  await until(()=>dlg.textContent.includes('91%'),'live Window opacity readout updated')
  assert.equal(opacityInput.getAttribute('aria-valuetext'),'91 percent')
 })
}finally{
 console.log(JSON.stringify({results,passed:results.filter(r=>r.status==='PASS').length,failed:results.filter(r=>r.status==='FAIL').length},null,2))
 try{module?.db?.close?.()}catch{}
  dom.window.close()
 await rm(bundleDir,{recursive:true,force:true})
 process.exit(results.some(r=>r.status==='FAIL')?1:0)
}
