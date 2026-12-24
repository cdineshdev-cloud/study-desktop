import {openNewFilesDOM,openDesktopActionsDOM,openSettingsTileDOM} from './desktop-actions-helper.mjs'
/** Actual React UI integration with synthetic JSDOM + fake IndexedDB. */
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {resolve,join,dirname} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {build} from 'esbuild'
import {installWebpFixture,pngFixture} from './webp-ui-fixture.mjs'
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
const locks=new Set()
Object.defineProperty(navigator,'locks',{value:{request:(name,_opts,fn)=>{
 if(locks.has(name))return Promise.resolve(fn(null))
 locks.add(name);return Promise.resolve(fn({name})).finally(()=>locks.delete(name))
}}})
const simulateReload=()=>locks.clear() // Test-only release: browser navigation would release Web Locks.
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
const blobs=new Map(),revoked=[];let downloaded
const createUrl=URL.createObjectURL.bind(URL);URL.createObjectURL=blob=>{const url=createUrl(blob);blobs.set(url,blob);return url}
const revokeUrl=URL.revokeObjectURL.bind(URL);URL.revokeObjectURL=url=>{revoked.push(url);revokeUrl(url)}
dom.window.HTMLAnchorElement.prototype.click=function(){if(this.download)downloaded={blob:blobs.get(this.href),filename:this.download}}
const originalClick=dom.window.HTMLInputElement.prototype.click
dom.window.HTMLInputElement.prototype.click=function(){if(this.type!=='file')originalClick.call(this)}
const bundleDir=await mkdtemp(join(tmpdir(),'study-app-qa-'))
const checkout=resolve(dirname(fileURLToPath(import.meta.url)),'..')
const target=join(bundleDir,'app.mjs')
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
const until=async(fn,label='',ms=60000)=>{const start=Date.now();while(Date.now()-start<ms){const result=fn();if(result)return result;await sleep(25)}throw Error('Timed out waiting for '+label+'; visible: '+document.body.textContent.slice(-650))}
let module
const results=[]
async function test(name,fn){console.log('RUN',name);try{await fn();results.push({name,status:'PASS'});console.log('PASS',name)}catch(e){results.push({name,status:'FAIL',error:e.stack||String(e)});console.log('FAIL',name,e.message)}}
const button=(label,scope=document)=>scope.querySelector('button[aria-label="'+label+'"]')
const active=()=>document.querySelector('.window.active:not([hidden])')
const editor=()=>active()?.querySelector('.editor.tiptap')?.editor
async function click(label,scope=document){if(label==='Desktop actions'){openDesktopActionsDOM();await new Promise(r=>setTimeout(r,50));return}const b=await until(()=>{const x=button(label,scope);return x&&!x.disabled&&x},label);b.click();await sleep(45)}
async function menu(label){label=await openNewFilesDOM(label,until);const item=await until(()=>[...document.querySelectorAll('[role=menuitem]')].find(el=>el.textContent===label),label);item.click();await sleep(45)}
const dialog=()=>document.querySelector('dialog[open]')
function setValue(input,value){const proto=input.tagName==='TEXTAREA'?dom.window.HTMLTextAreaElement.prototype:dom.window.HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(proto,'value').set.call(input,value);input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}))}
async function submit(text){const d=await until(dialog,'dialog');const b=await until(()=>[...d.querySelectorAll('button')].find(x=>x.textContent===text&&!x.disabled),text);b.click();await sleep(60)}
async function create(kind,name,root=false){
 await sleep(250)
 const parent=root?document:await until(active,'active folder')
 await click(root?'Desktop actions':'Create item',parent)
 await menu('New '+kind)
 const input=await until(()=>dialog()?.querySelector('input[name=name]'),'name input')
 setValue(input,name);await submit('Create');await until(()=>!dialog(),'dialog saved')
}
async function selectFile(file){
 const pick=await until(()=>document.querySelector('input[type=file]'),'file picker')
 Object.defineProperty(pick,'files',{value:[file],configurable:true})
 pick.dispatchEvent(new Event('change',{bubbles:true}));await sleep(60)
}
async function closeActive(){const a=await until(active,'active window');await click('Close window',a);await until(()=>!a.isConnected,'window closed')}
async function backupPanel(){await click('Desktop actions');await openSettingsTileDOM('Backup & Restore',until);await until(dialog,'backup panel')}

const svg=(body,root='viewBox="0 0 1 1"')=>'<svg xmlns="http://www.w3.org/2000/svg" '+root+'>'+body+'</svg>'
const good=svg('<rect width="1" height="1" fill="#123456"/>')
const cases=[
 '<svg>bad</svg>',svg('<script>1</script>'),svg('<rect width="1" height="1" onload="alert(1)"/>'),svg('<foreignObject/>'),svg('<image href="https://example.invalid/a.png"/>'),svg('<use href="#x"/>'),svg('<style>rect{fill:red}</style>'),svg('<rect width="1" height="1" style="fill:red"/>'),svg('<rect width="1" height="1" fill="url(https://example.invalid)"/>'),svg('<linearGradient/>'),svg('<filter/>'),svg('<animate/>'),'<!DOCTYPE svg [<!ENTITY foo "x">]>'+good,'<?xml version="1.0"?>'+good,'<!--comment-->'+good,
 svg('<g xmlns="https://example.invalid"><rect width="1" height="1"/></g>'),svg('<rect width="1" height="1"/>','width="99999" height="1"'),svg('<rect width="1" height="1"/>','width="10"'),svg('<rect width="1" height="1"/>','viewBox="0 0 0 1"'),svg('<rect width="1" height="1"/>','width="8000" height="1"'),
 svg('<rect width="1" height="1"/>'.repeat(385)),svg('<g>'.repeat(17)+'<rect width="1" height="1"/>'+'</g>'.repeat(17)),svg('<path d="M 0 0 L"/>'),svg('<path d="L 0 0"/>'),svg('<polyline points="1 2 3"/>'),svg('<rect width="-1" height="1"/>'),svg('<circle r="1e100"/>'),svg('<rect width="1" height="1" fill="notacolor"/>'),svg('<path d="M 0 0 L '+('0 1 '.repeat(5000))+'"/>'),
 svg('<g transform="scale(8)"><g transform="scale(8)"><rect width="1" height="1"/></g></g>'),svg('<rect width="1" height="1" transform="scale(8) scale(8)"/>'),svg('<g transform="translate(8192 0)">'.repeat(5)+'<rect width="1" height="1"/>'+'</g>'.repeat(5)),svg('<rect width="1" height="1" transform="skewX(80) skewX(80) skewX(80) skewX(80) skewX(80) skewX(80) skewX(80)"/>'),svg('<rect width="1" height="1" transform="scale(8) scale(8) scale(.125)"/>'),svg('<rect width="1" height="1" transform="matrix(8 0 0 8 0 0) matrix(8 0 0 8 0 0)"/>')
]
let rasterCalls=0,workerCalls=0;const svgUrls=[]
set('Image',class{naturalWidth=1;naturalHeight=1;set src(url){if(url){assert.equal(blobs.get(url).type,'image/svg+xml');svgUrls.push(url);queueMicrotask(()=>this.onload?.())}}removeAttribute(){}})
dom.window.HTMLCanvasElement.prototype.getContext=function(){return {drawImage(){rasterCalls++}}}
dom.window.HTMLCanvasElement.prototype.toBlob=function(cb,mime){assert.equal(mime,'image/png');cb(new Blob([pngFixture()],{type:'image/png'}))}
try{
 await installWebpFixture(checkout)
 const WorkerImpl=globalThis.Worker;globalThis.Worker=class extends WorkerImpl{postMessage(job){workerCalls++;super.postMessage(job)}}
 await build({stdin:{contents:"import './src/app/main';export * from './src/storage/store';export * from './src/features/media/svg-wallpaper';",resolveDir:checkout,loader:'tsx',sourcefile:'qa-svg-app-entry.tsx'},platform:'node',format:'esm',bundle:true,outfile:target,jsx:'automatic',logLevel:'error'})
 module=await import(pathToFileURL(target).href)
 await test('Static SVG allowlist and bounded cumulative transforms reject 35 malformed or unsafe inputs',async()=>{
  const accepted=module.validateSvgWallpaper(good);assert.deepEqual([accepted.width,accepted.height],[1,1])
  const resized=module.validateSvgWallpaper(svg('<rect width="4000" height="4000"/>','width="4000" height="4000"'));assert.ok(resized.width<=2048&&resized.height<=2048&&resized.width*resized.height<=2000000)
  assert.equal(cases.length,35);for(const [i,c] of cases.entries())assert.throws(()=>module.validateSvgWallpaper(c),/Nothing was saved/,String(i+1))
  assert.equal(svgUrls.length,0);assert.equal(rasterCalls,0)
 })
 const appearance=async()=>{await click('Desktop actions');await openSettingsTileDOM('Wallpapers',until);return until(()=>document.querySelector('dialog[aria-label="Wallpapers"][open]'),'Wallpapers')}
 const paste=async(parent,code)=>{const button=parent.querySelector('button[aria-label="Paste SVG code"]');assert.equal(button?.textContent,'Paste SVG code');await click('Paste SVG code',parent);const d=await until(()=>document.querySelector('dialog[aria-label="Paste SVG wallpaper"][open]'),'SVG dialog');setValue(d.querySelector('textarea[name=svg]'),code);return d}
 const baseline=()=>module.db.preferences.get('prefs')
 let before,parent
 await test('Paste SVG Cancel never rasterizes or writes',async()=>{
  await until(()=>document.querySelector('#desktop .finder-desktop[role="region"]'),'desktop ready');before=await baseline();parent=await appearance();const d=await paste(parent,good);await click('Cancel',d);await until(()=>!d.isConnected,'SVG canceled')
  assert.deepEqual(await baseline(),before);assert.equal(await module.db.assets.count(),0);assert.equal(rasterCalls,0);assert.equal(workerCalls,0)
 })
 await test('External image SVG is rejected without URL, rasterization or persistence',async()=>{
  const d=await paste(parent,svg('<image href="https://example.invalid/never-fetch.png"/>'));await until(()=>[...d.querySelectorAll('button')].find(b=>b.textContent==='Save wallpaper'&&!b.disabled),'Save wallpaper').then(b=>b.click())
  await until(()=>d.querySelector('[role=alert]')?.textContent.includes('Unsupported static SVG element'),'rejected')
  assert.deepEqual(await baseline(),before);assert.equal(await module.db.assets.count(),0);assert.equal(svgUrls.length,0);assert.equal(workerCalls,0);await click('Cancel',d);await until(()=>!d.isConnected,'rejected dialog closed')
 })
 await test('Explicit static SVG Save produces only compressed WebP, sets Custom, and revokes temporary SVG URL',async()=>{
  const d=await paste(parent,good);await until(()=>[...d.querySelectorAll('button')].find(b=>b.textContent==='Save wallpaper'&&!b.disabled),'Save wallpaper').then(b=>b.click())
  await until(()=>!d.isConnected&&!parent.isConnected,'wallpaper saved');await until(()=>document.body.style.backgroundImage.includes('blob:'),'wallpaper applied')
  const saved=await baseline(),assets=await module.db.assets.toArray();assert.equal(saved.wall,'Custom');assert.equal(assets.length,1);assert.equal(saved.custom,assets[0].id);assert.equal(assets[0].name,'svg-wallpaper.png');assert.equal(assets[0].blob.type,'image/webp');assert.ok(assets[0].blob.size<=300000)
  assert.equal(svgUrls.length,1);assert.ok(revoked.includes(svgUrls[0]));assert.equal(rasterCalls,1);assert.equal(workerCalls,1);assert.equal(document.querySelector('[data-attachment-busy]'),null)
 })
}finally{console.log(JSON.stringify(results,null,2));module?.db.close();dom.window.close();await rm(bundleDir,{recursive:true,force:true});process.exit(results.some(x=>x.status==='FAIL')?1:0)}
