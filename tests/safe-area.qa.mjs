import {openNewFilesDOM,openDesktopActionsDOM,openSettingsTileDOM} from './desktop-actions-helper.mjs'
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
const checkout=process.env.STUDY_TEST_CHECKOUT?resolve(process.env.STUDY_TEST_CHECKOUT):resolve(dirname(fileURLToPath(import.meta.url)),'..')
const target=join(bundleDir,'app.mjs')
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
const until=async(fn,label='',ms=60000)=>{const start=Date.now();while(Date.now()-start<ms){const result=fn();if(result)return result;await sleep(25)}throw Error('Timed out waiting for '+label+'; visible: '+document.body.textContent.slice(-650))}
let module
const results=[]
async function test(name,fn){console.log('RUN',name);try{await fn();results.push({name,status:'PASS'});console.log('PASS',name)}catch(e){results.push({name,status:'FAIL',error:e.stack||String(e)});console.log('FAIL',name,e.message)}}
const button=(label,scope=document)=>scope.querySelector('button[aria-label="'+label+'"]')
const active=()=>document.querySelector('.window.active:not([hidden])')
const editor=()=>active()?.querySelector('.editor.tiptap')?.editor

const manualControl=(label,scope=active())=>[...(scope?.querySelectorAll('.legacy-manual-actions button')||[])].find(b=>b.textContent===label)
const manualStatus=(scope=active())=>scope?.querySelector('.legacy-manual-actions [role=status]')?.textContent||''
async function legacyReady(scope){await until(()=>{const f=(scope??active())?.querySelector('.document-title,.study-file-fields input');return f&&!f.disabled},'legacy recovery inspected')}
async function manualClick(label,scope=active()){const b=await until(()=>{const x=manualControl(label,scope);return x&&!x.disabled&&x},'manual '+label);b.click();await sleep(45)}
async function saveLegacy(scope=active()){await manualClick('Save',scope);await until(()=>manualStatus(scope).includes('Saved ·'),'explicit legacy save and recovery cleanup')}
async function click(label,scope=document){if(label==='Desktop actions'){openDesktopActionsDOM();await new Promise(r=>setTimeout(r,50));return}const b=await until(()=>{const x=button(label,scope);return x&&!x.disabled&&x},label);b.click();await sleep(45)}
async function menu(label){label=await openNewFilesDOM(label,until);const item=await until(()=>[...document.querySelectorAll('[role=menuitem]')].find(el=>el.textContent===label),label);item.click();await sleep(45)}
const dialog=()=>document.querySelector('dialog[open]')
function setValue(input,value){const proto=input.tagName==='TEXTAREA'?dom.window.HTMLTextAreaElement.prototype:dom.window.HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(proto,'value').set.call(input,value);input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}))}
async function submit(text){const d=await until(dialog,'dialog');const b=await until(()=>[...d.querySelectorAll('button')].find(x=>x.textContent===text&&!x.disabled),text);b.click();await sleep(60)}
async function create(kind,name,root=false){
 await sleep(250)
 if(kind==='Note'){
  const parentId=root?'':active()?.getAttribute('data-entry-id')||'';
  const row=module.fresh('note',parentId,name);await module.put(row);
  const tile=await until(()=>document.querySelector('[data-file-id="'+row.id+'"] .file-tile'),'legacy note fixture tile');tile.click();
  await until(()=>active()?.getAttribute('data-entry-id')===row.id,'legacy note open');return;
 }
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
try{
 console.log('Bundling actual React application and store')
 await build({stdin:{contents:"import './src/app/main';export * from './src/storage/store';export * from './src/shared/editor/drafts';export * from './src/desktop/safe-area';",resolveDir:checkout,loader:'tsx',sourcefile:'qa-app-entry.tsx'},platform:'node',format:'esm',bundle:true,outfile:target,jsx:'automatic',logLevel:'error'})
 module=await import(pathToFileURL(target).href)
 let alpha, beta, folder, child, normal
 await test('Asymmetric landscape placement clamps Finder and Dock menus to physical safe rectangle',async()=>{
  const size=(w,h,insets)=>{set('innerWidth',w);set('innerHeight',h);window.innerWidth=w;window.innerHeight=h;for(const [side,n] of Object.entries(insets))document.documentElement.style.setProperty('--safe-'+side,n+'px');window.dispatchEvent(new Event('resize'))}
  const measurements=[];const measure=el=>{measurements.push({type:el.matches('.dock-context-menu')?'dock':'finder',visibility:el.style.visibility,positioned:el.dataset.overlayPositioned??null,left:el.style.left,top:el.style.top})};const oldW=Object.getOwnPropertyDescriptor(HTMLElement.prototype,'offsetWidth'),oldH=Object.getOwnPropertyDescriptor(HTMLElement.prototype,'offsetHeight'),oldRect=HTMLElement.prototype.getBoundingClientRect
  Object.defineProperty(HTMLElement.prototype,'offsetWidth',{configurable:true,get(){if(this.matches('.finder-menu')){measure(this);return 270}return oldW.get.call(this)}})
  Object.defineProperty(HTMLElement.prototype,'offsetHeight',{configurable:true,get(){return this.matches('.finder-menu')?260:oldH.get.call(this)}})
  HTMLElement.prototype.getBoundingClientRect=function(){if(this.matches('.dock-context-menu')){measure(this);return new DOMRect(0,0,240,250)}return oldRect.call(this)}
  try{
   phoneMode=true;let insets={left:110,right:8,top:12,bottom:22};size(568,320,insets);await until(()=>document.querySelector('#desktop .finder-desktop[role="region"]'),'desktop ready')
   assert.deepEqual(module.currentSafeInsets(),insets);assert.deepEqual(module.overlayBounds(),{left:118,right:552,top:20,bottom:290})
   // Baseline fixed center x=284 gives x=74 for 420px Dock, clipping the safe-left 110px. Correct center is 335.
   assert.ok((568-420)/2<insets.left);assert.equal((568+insets.left-insets.right)/2,335)
   const rightclick=(target,x,y)=>target.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,button:2,clientX:x,clientY:y}))
   const requested=el=>({x:parseFloat(el.style.getPropertyValue('--overlay-request-x')),y:parseFloat(el.style.getPropertyValue('--overlay-request-y'))})
   const expected=(el,w,h)=>{const p=requested(el);assert.ok(Number.isFinite(p.x)&&Number.isFinite(p.y));return module.clampOverlay(p.x,p.y,w,h,module.overlayBounds())}
   const live=el=>{assert.match(el.style.transform,/--safe-left/);assert.match(el.style.transform,/--safe-bottom/);assert.match(el.style.transform,/100%/);assert.match(el.style.transform,/clamp/);assert.equal(el.style.transition,'none');assert.equal(el.style.animation,'none');assert.ok(!/^\d+px$/.test(el.style.left),'fixed numeric left would lag safe inset changes');assert.ok(!/^\d+px$/.test(el.style.top),'fixed numeric top would lag safe inset changes')}
   rightclick(document.querySelector('#files'),2,318);const finder=await until(()=>document.querySelector('.finder-menu:not(.dock-context-menu)'),'Finder menu');live(finder);assert.deepEqual(expected(finder,270,260),{x:118,y:30});assert.deepEqual(requested(finder),{x:2,y:318});assert.equal(measurements.find(m=>m.type==='finder')?.visibility,'hidden','Finder first measurement occurred visibly at '+JSON.stringify(measurements[0]));assert.equal(measurements.find(m=>m.type==='finder')?.positioned,null);assert.equal(finder.style.visibility,'visible');assert.equal(finder.dataset.overlayPositioned,'true')
   insets={left:8,right:110,top:16,bottom:18};const oldRequest=requested(finder),oldTransform=finder.style.transform;for(const [side,n] of Object.entries(insets))document.documentElement.style.setProperty('--safe-'+side,n+'px');assert.deepEqual(requested(finder),oldRequest);assert.equal(finder.style.transform,oldTransform);assert.deepEqual(expected(finder,270,260),{x:16,y:34});assert.equal(finder.dataset.overlayPositioned,'true');size(570,320,insets);await sleep(40);assert.deepEqual(expected(finder,270,260),{x:16,y:34});live(finder);
   // Reproduce the actual CI ordering: insets switch before the browser resize event.
   const priorRect=expected(finder,270,260),committedRequest=requested(finder),committedTransform=finder.style.transform
   for(const [side,n] of Object.entries({left:110,right:8,top:12,bottom:22}))document.documentElement.style.setProperty('--safe-'+side,n+'px')
   assert.ok(priorRect.y+260>module.overlayBounds().bottom,'old pixel geometry would clip after inset change');assert.deepEqual(requested(finder),committedRequest);assert.equal(finder.style.transform,committedTransform);assert.deepEqual(expected(finder,270,260),{x:118,y:30});assert.equal(finder.dataset.overlayPositioned,'true')
   for(const [side,n] of Object.entries(insets))document.documentElement.style.setProperty('--safe-'+side,n+'px')
   window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));await until(()=>!document.querySelector('.finder-menu'),'dismissed')
   await create('Note','Landscape QA',true);alpha=await until(()=>[...module.items.values()].find(x=>x.name==='Landscape QA'),'note');await legacyReady();const ed=await until(editor,'editor');ed.commands.setContent('<p>தமிழ் landscape draft</p>',{emitUpdate:true});ed.commands.blur();assert.doesNotMatch(module.get(alpha.id).html||'',/தமிழ் landscape draft/);await saveLegacy()
   await click('Show open windows',document.querySelector('#dock-shell'));const dock=document.querySelector('#dock'),before=document.querySelectorAll('[data-win]').length;rightclick(button('Show Landscape QA',dock),568,318)
   const context=await until(()=>document.querySelector('.dock-context-menu'),'Dock menu');live(context);assert.deepEqual(expected(context,240,250),{x:212,y:24});assert.equal(context.getAttribute('aria-label'),'Window actions for Landscape QA');assert.equal(context.style.visibility,'visible');assert.equal(context.dataset.overlayPositioned,'true');assert.equal(measurements.find(m=>m.type==='dock')?.visibility,'hidden','Dock menu must not be visible when first measured');assert.ok(measurements.every(m=>m.visibility==='hidden'&&m.positioned===null),'An overlay was measured while still visually exposed: '+JSON.stringify(measurements))
   document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));await until(()=>!document.querySelector('.dock-context-menu'),'dismissed');assert.ok(document.activeElement===button('Show Landscape QA',dock));await click('Hide open windows',document.querySelector('#dock-shell'))
   if(document.querySelector('#dock').hidden)await click('Show open windows');await click('Show Landscape QA',document.querySelector('#dock'));assert.equal(document.querySelectorAll('[data-win]').length,before);assert.match((await until(editor,'restored editor')).getHTML(),/தமிழ் landscape draft/)
  }finally{Object.defineProperty(HTMLElement.prototype,'offsetWidth',oldW);Object.defineProperty(HTMLElement.prototype,'offsetHeight',oldH);HTMLElement.prototype.getBoundingClientRect=oldRect}
 })
}finally{
 module?.db.close();dom.window.close();await rm(bundleDir,{recursive:true,force:true})
 const failed=results.filter(x=>x.status==='FAIL').length
 console.log(JSON.stringify({environment:'Actual React UI + jsdom/fake-indexeddb; synthetic origin and files only',results,passed:results.length-failed,failed},null,2))
 if(failed)process.exitCode=1
 // Application export uses 30s Blob cleanup; synthetic process can end now.
 process.exit(failed?1:0)
}
