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
let phoneMode=false;const media=q=>({matches:phoneMode&&/max-width|pointer:coarse/.test(q||''),addEventListener(){},removeEventListener(){},addListener(){},removeListener(){}})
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
let module
const results=[]
async function test(name,fn){console.log('RUN',name);try{await fn();results.push({name,status:'PASS'});console.log('PASS',name)}catch(e){results.push({name,status:'FAIL',error:e.stack||String(e)});console.log('FAIL',name,e.message)}}
const button=(label,scope=document)=>scope.querySelector('button[aria-label="'+label+'"]')
const active=()=>document.querySelector('.window.active:not([hidden])')
const editor=()=>active()?.querySelector('.editor.tiptap')?.editor
async function click(label,scope=document){const b=await until(()=>{const x=button(label,scope);return x&&!x.disabled&&x},label);b.click();await sleep(45)}
async function menu(label){const item=await until(()=>[...document.querySelectorAll('[role=menuitem]')].find(el=>el.textContent===label),label);item.click();await sleep(45)}
const dialog=()=>document.querySelector('dialog[open]')
function setValue(input,value){const proto=input.tagName==='TEXTAREA'?dom.window.HTMLTextAreaElement.prototype:dom.window.HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(proto,'value').set.call(input,value);input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}))}
async function submit(text){const d=await until(dialog,'dialog');const b=await until(()=>[...d.querySelectorAll('button')].find(x=>x.textContent===text&&!x.disabled),text);b.click();await sleep(60)}
async function create(kind,name,root=false){
 await sleep(250)
 const parent=root?document:await until(active,'active folder')
 await click(root?'Create or manage desktop':'Create item',parent)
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
async function backupPanel(){await click('Create or manage desktop');await menu('Backup & Restore');await until(dialog,'backup panel')}
try{
 console.log('Bundling actual React application and store')
 await build({stdin:{contents:"import './src/main';export * from './src/store';export * from './src/drafts';export * from './src/corner-layout';",resolveDir:checkout,loader:'tsx',sourcefile:'qa-app-entry.tsx'},platform:'node',format:'esm',bundle:true,outfile:target,jsx:'automatic',logLevel:'error'})
 module=await import(pathToFileURL(target).href)

 phoneMode=true;set('innerWidth',390);set('innerHeight',844);window.innerWidth=390;window.innerHeight=844;window.dispatchEvent(new Event('resize'))
 const fan=()=>document.querySelector('#corner-switcher'),arc=()=>fan()?.querySelector('.corner-recent-arc'),utility=()=>fan()?.querySelector('.corner-utility-ring')
 const items=()=>[...arc()?.querySelectorAll('.corner-fan-item')??[]]
 const buttons=()=>[...utility()?.querySelectorAll('.corner-utility-action')??[]]
 const windows=()=>[...document.querySelectorAll('section[data-win]')]
 const openFan=async side=>{await sleep(540);await click('Quick windows ('+side+' corner)');await until(()=>fan()?.classList.contains('corner-'+side),side+' fan')}
 await test('Arc geometry is balanced, quarter-contained and non-overlapping at minimum radial size and full size',async()=>{
  for(const size of [229,236])for(let n=1;n<=4;n++){
   const points=module.recentArc(n);assert.equal(points.length,n)
   const rects=points.map(p=>({x:p.x*size/100,y:p.y*size/100,w:48,h:50}))
   rects.push(...module.CORNER_UTILITIES.map(p=>({x:p.x*size/100,y:p.y*size/100,w:44,h:46})),{x:24,y:24,w:44,h:44})
   for(const r of rects){assert.ok(r.x-r.w/2>=0&&r.y-r.h/2>=0);assert.ok(Math.hypot(r.x+r.w/2,r.y+r.h/2)<=size)}
   for(let i=0;i<rects.length;i++)for(let j=i+1;j<rects.length;j++){const a=rects[i],b=rects[j];assert.ok(Math.abs(a.x-b.x)>=(a.w+b.w)/2||Math.abs(a.y-b.y)>=(a.h+b.h)/2,'overlapping controls '+JSON.stringify({size,n,i,j,a,b}))}
   const radius=points.map(p=>Math.hypot(p.x,p.y));assert.ok(radius.every(r=>Math.abs(r-79)<.02))
  }
  assert.equal(module.recentArc(10).length,4);assert.equal(module.recentArc(0).length,0)
 })
 await test('One actual open window is one recent icon, utility shortcuts separate, count exact',async()=>{
  await until(()=>button('Create or manage desktop'),'desktop ready')
  await module.put(...Array.from({length:5},(_,i)=>({id:'folder-'+i,parentId:'',name:'Radial '+i,type:'folder',order:i,updated:i})))
  await click('Radial 0 — Folder',document.querySelector('#desktop'));await until(()=>windows().length===1,'one actual window')
  await openFan('left');assert.equal(items().length,1);assert.equal(buttons().length,2)
  assert.equal(arc().getAttribute('data-recent-count'),'1');assert.match(arc().getAttribute('aria-label'),/1 of 1 open/)
  assert.equal(items()[0].getAttribute('aria-label'),'Show Radial 0');assert.equal(items()[0].style.getPropertyValue('--fan-x'),items()[0].style.getPropertyValue('--fan-y'))
  assert.equal(button('Show desktop',arc()),null);assert.equal(button('All open windows',arc()),null)
  assert.equal(utility().querySelector('small').textContent,'1')
  await click('Show desktop',utility());await until(()=>!active(),'desktop restored');assert.equal(windows().length,1);assert.equal(fan(),null)
 })
 await test('Five actual windows show four recent icons, total five in inner utility, mirrored positions and accessible full switcher',async()=>{
  for(let i=1;i<5;i++){await click('Radial '+i+' — Folder',document.querySelector('#desktop'));await until(()=>windows().length===i+1,'open fixture '+i);if(i<4){await openFan('left');await click('Show desktop',utility());await until(()=>!active(),'desktop for next')}}
  await openFan('left');assert.equal(items().length,4);assert.equal(buttons().length,2);assert.equal(arc().getAttribute('data-recent-count'),'5');assert.match(arc().getAttribute('aria-label'),/4 of 5 open/);assert.equal(utility().querySelector('small').textContent,'5')
  const before=items().map(x=>({label:x.getAttribute('aria-label'),x:x.style.getPropertyValue('--fan-x'),y:x.style.getPropertyValue('--fan-y')}))
  assert.equal(before[0].label,'Show Radial 4');assert.equal(new Set(before.map(x=>x.label)).size,4)
  await click('Close quick windows',fan());assert.equal(fan(),null)
  await openFan('right');assert.deepEqual(items().map(x=>({label:x.getAttribute('aria-label'),x:x.style.getPropertyValue('--fan-x'),y:x.style.getPropertyValue('--fan-y')})),before)
  await click('Show Radial 1',arc());await until(()=>active()?.dataset.entryId==='folder-1','mirror restores window');assert.equal(windows().length,5);assert.equal(fan(),null)
  await openFan('right');await click('All open windows',utility());assert.equal(fan(),null);assert.equal(document.querySelector('#dock').hidden,false)
  assert.equal(document.querySelectorAll('#dock .dock-items .dock-window').length,5)
 })
 await test('Dismiss with Escape and outside pointer without closing any actual window',async()=>{
  await click('Hide open windows',document.querySelector('#dock'));await openFan('left');window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));await until(()=>!fan(),'escape dismissed');assert.equal(windows().length,5)
  await openFan('right');document.body.dispatchEvent(new Event('pointerdown',{bubbles:true}));await until(()=>!fan(),'outside dismissed');assert.equal(windows().length,5)
 })
}finally{console.log(JSON.stringify({results,passed:results.filter(r=>r.status==='PASS').length,failed:results.filter(r=>r.status==='FAIL').length},null,2));dom.window.close();await rm(bundleDir,{recursive:true,force:true});process.exitCode=results.some(r=>r.status==='FAIL')?1:0}
