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
 if(kind==='Note'){
  const parentId=root?'':active()?.getAttribute('data-entry-id')||'';
  const row=module.fresh('note',parentId,name);await module.put(row);
  const tile=await until(()=>document.querySelector('[data-file-id="'+row.id+'"] .file-tile'),'legacy note fixture tile');tile.click();
  await until(()=>active()?.getAttribute('data-entry-id')===row.id,'legacy note open');return;
 }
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
 await build({stdin:{contents:"import './src/app/main';export * from './src/storage/store';export * from './src/shared/editor/drafts';",resolveDir:checkout,loader:'tsx',sourcefile:'qa-app-entry.tsx'},platform:'node',format:'esm',bundle:true,outfile:target,jsx:'automatic',logLevel:'error'})
 module=await import(pathToFileURL(target).href)
 
 let terms,notes,concept,chart,sticky;dom.window.confirm=()=>true
 const win=id=>document.querySelector('[data-entry-id="'+id+'"]')
 const openCount=()=>document.querySelectorAll('[data-win]').length
 const owner=async(kind,name,type)=>{
   await create(kind,name,true);const x=await until(()=>[...module.items.values()].find(x=>x.name===name&&x.type===type),'created '+type);
   await until(()=>active()?.dataset.entryId===x.id,'owner active');return x
 }
 const desktop=async()=>{const w=active();if(w){await click('Minimize window',w);await until(()=>!active(),'desktop shown')}}
 const change=async(label,value,scope=document)=>{const input=await until(()=>scope.querySelector('[aria-label="'+label+'"]'),label);setValue(input,value);await sleep(40)}
 const textClick=async(label,scope=document)=>{const b=await until(()=>[...scope.querySelectorAll('button')].find(x=>x.textContent.trim()===label&&!x.disabled),label);b.click();await sleep(60)}
 async function heldUpload(w){
   // The optimizer reuses its Worker, so one mock adapter is installed before
   // all uploads; each request gets a newly held reply.
   if(!globalThis.__heldOptimizer){
     globalThis.__heldOptimizer={finish:null}
     set('Worker',class{postMessage({id,blob,mime}){assert.equal(mime,'image/png');assert.ok(blob.size>0);globalThis.__heldOptimizer.finish=()=>{globalThis.__heldOptimizer.finish=null;this.onmessage?.({data:{id,result:{kind:'keep',reason:'not-smaller'}}})}}terminate(){}})
   }
   await click('Insert image',w)
   const picker=await until(()=>document.querySelector('input[type=file]'),'file input')
   const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6D6YAAAAASUVORK5CYII=','base64')
   Object.defineProperty(picker,'files',{value:[new File([png],'new-image.png',{type:'image/png'})],configurable:true});picker.dispatchEvent(new Event('change',{bubbles:true}))
   await until(()=>globalThis.__heldOptimizer.finish&&w.querySelector('[data-attachment-busy]'),'actual attachment optimizer pending')
   return {png,finish:()=>globalThis.__heldOptimizer.finish()}
 }
 async function failedUpload(w){
   await click('Insert image',w);const picker=await until(()=>document.querySelector('input[type=file]'),'invalid image picker')
   Object.defineProperty(picker,'files',{value:[new File([],'empty.png',{type:'image/png'})],configurable:true});picker.dispatchEvent(new Event('change',{bubbles:true}))
   await until(()=>document.getElementById('toast')?.textContent.includes('file is empty')&&!w.querySelector('[data-attachment-busy]'),'invalid attachment rejected and cleared')
   await module.flushWrites()
   assert.equal(await module.db.assets.count(),0)
 }
 const trashFromDesktop=async(owner)=>{
   const tile=await until(()=>document.querySelector('[data-file-id="'+owner.id+'"] .file-tile'),'owner tile')
   tile.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,button:2}))
   await menu('Move to Trash');await submit('Move to Trash')
 }
 const openOwner=async(owner)=>{
   const tile=await until(()=>document.querySelector('[data-file-id="'+owner.id+'"] .file-tile'),'owner tile');tile.click()
   return await until(()=>active()?.dataset.entryId===owner.id&&active(),'owner active')
 }
 await test('Concept pending image prevents Finder Trash; staged image stays unsaved until Cancel',async()=>{
   await until(()=>button('Create or manage desktop'),'boot')
   const collection=module.fresh('concepts','','QA attachment owner'),child={...module.fresh('concept',collection.id,'Existing concept'),html:'<p>Preserved original</p>'};const other=module.fresh('folder','','Unrelated clean folder');await module.put(collection,child,other)
   const w=await openOwner(collection);await click('Edit Existing concept',w);await until(()=>w.querySelector('.editor.tiptap')?.editor,'rich editor')
   await failedUpload(w);const image=await heldUpload(w)
   assert.equal(await module.db.assets.count(),0);assert.equal(module.get(child.id).html,'<p>Preserved original</p>')
   await assert.rejects(module.flushWrites(),/unsaved/i)
   await click('Minimize window',w);await until(()=>w.hidden,'editor minimized')
   const independent=await openOwner(other);await click('Close window',independent);await until(()=>!independent.isConnected,'unrelated clean navigation unaffected');assert.ok(w.querySelector('[data-attachment-busy]'))
   await trashFromDesktop(collection)
   await until(()=>dialog()?.querySelector('[role=alert]')?.textContent.includes('unsaved'),'Trash rejected')
   assert.equal(!!module.get(collection.id).trash,false);assert.ok(w.isConnected)
   await click('Close dialog',dialog());await until(()=>!dialog(),'refused dialog closed')
   image.finish();await until(()=>!w.querySelector('[data-attachment-busy]')&&w.querySelector('figure[data-asset],figure.embed'),'staged image finishes')
   assert.equal(await module.db.assets.count(),0);assert.equal(module.get(child.id).html,'<p>Preserved original</p>')
   await click('Show QA attachment owner.concept');await until(()=>active()?.dataset.entryId===collection.id,'same owner restored')
   dom.window.confirm=()=>true;await click('Cancel concept edit',w);await until(()=>button('Edit Existing concept',w),'cancel to collection list')
   await module.flushWrites();assert.equal(await module.db.assets.count(),0);assert.equal(module.get(child.id).html,'<p>Preserved original</p>')
   await click('Minimize window',w);await until(()=>w.hidden,'minimized clean collection');await trashFromDesktop(collection)
   await until(()=>module.get(collection.id).trash&&!w.isConnected,'clean owner can now be trashed')
 })
 await test('Legacy clean pending image prevents Finder Trash, explicit Save commits staged original exactly',async()=>{
   const row={...module.fresh('note','','QA legacy attachment'),html:'<p>Preserved legacy original</p>'};await module.put(row)
   const w=await openOwner(row);await until(()=>w.querySelector('.editor.tiptap')?.editor,'legacy rich editor')
   await failedUpload(w);const image=await heldUpload(w);await assert.rejects(module.flushWrites(),/unsaved/i)
   await click('Minimize window',w);await until(()=>w.hidden,'legacy minimized')
   await trashFromDesktop(row);await until(()=>dialog()?.querySelector('[role=alert]')?.textContent.includes('unsaved'),'legacy Trash rejected')
   assert.equal(!!module.get(row.id).trash,false);assert.ok(w.isConnected);await click('Close dialog',dialog());await until(()=>!dialog(),'dialog closed')
   image.finish();await until(()=>!w.querySelector('[data-attachment-busy]')&&w.querySelector('figure[data-asset],figure.embed'),'legacy staged image finished')
   assert.equal(await module.db.assets.count(),0);assert.equal(module.get(row.id).html,'<p>Preserved legacy original</p>')
   await click('Show QA legacy attachment');await until(()=>active()?.dataset.entryId===row.id,'legacy restored')
   const save=await until(()=>[...w.querySelectorAll('.legacy-manual-actions button')].find(b=>b.textContent==='Save'&&!b.disabled),'explicit legacy Save');save.click()
   await until(()=>w.querySelector('.legacy-manual-actions [role=status]')?.textContent.startsWith('Saved'),'legacy committed')
   const asset=(await module.db.assets.toArray())[0];assert.deepEqual(Buffer.from(await asset.blob.arrayBuffer()),image.png)
   assert.match(module.get(row.id).html,/Preserved legacy original/);assert.ok(module.get(row.id).html.includes(asset.id))
   await module.flushWrites();await click('Minimize window',w);await until(()=>w.hidden,'saved legacy minimized');await trashFromDesktop(row)
   await until(()=>module.get(row.id).trash&&!w.isConnected,'saved legacy allowed Trash')
 })
}catch(e){results.push({name:'boot',status:'FAIL',error:e.stack||String(e)})}finally{
 module?.db.close();dom.window.close();await rm(bundleDir,{recursive:true,force:true})
 const failed=results.filter(x=>x.status==='FAIL').length
 console.log(JSON.stringify({environment:'Actual React UI + jsdom/fake-indexeddb; synthetic origin and files only',results,passed:results.length-failed,failed},null,2))
 if(failed)process.exitCode=1
 // Application export uses 30s Blob cleanup; synthetic process can end now.
 process.exit(failed?1:0)
}
