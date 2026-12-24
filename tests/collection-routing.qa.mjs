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
 await test('All five collection types appear through actual Finder create with same-base extensions',async()=>{
   await until(()=>document.querySelector('#desktop .finder-desktop[role="region"]'),'boot');terms=await owner('Terms File (.terms)','English','deck');await desktop();
   notes=await owner('Notes File (.notes)','English','notes');assert.equal(active().getAttribute('aria-label'),'English.notes');await desktop()
   concept=await owner('Concept File (.concept)','Ideas','concepts');await desktop()
   chart=await owner('Flowchart File (.flowchart)','Diagrams','flowcharts');await desktop()
   sticky=await owner('Sticky File (.sticky)','Reminders','stickies');await desktop()
   assert.equal(openCount(),5);assert.equal(win(terms.id).getAttribute('aria-label'),'English.terms')
   for(const x of [terms,notes,concept,chart,sticky])assert.equal(module.kids(x.id).length,0)
 })
 await test('Manual Terms edit minimized restores draft and Save does not create a Recents child',async()=>{
   phoneMode=true;set('innerWidth',390);set('innerHeight',844);dom.window.innerWidth=390;dom.window.innerHeight=844;window.dispatchEvent(new Event('resize'));await sleep(50)
   await click('Show English.terms');await click('Add term',active());const d=await until(dialog,'term modal')
   await change('Text','Tamil term Alpha',d);await change('Memory Trick','தமிழ் memory Alpha',d);
   assert.equal(module.kids(terms.id).length,0)
   await click('Minimize Terms window',d);await until(()=>!dialog(),'modal hidden');assert.equal(module.kids(terms.id).length,0);assert.equal(openCount(),5)
   await click('Show English.terms');const restored=await until(dialog,'restored term dialog');assert.equal(restored.querySelector('[aria-label="Text"]').value,'Tamil term Alpha')
   await textClick('Save',restored);await until(()=>module.kids(terms.id).length===1&&!dialog(),'term saved');assert.equal(openCount(),5);assert.equal(module.kids(terms.id)[0].name,'Tamil term Alpha')
   await desktop()
 })
 await test('Notes draft close rejection preserves in-memory form; explicit Save writes exactly one child',async()=>{
   await click('Show English.notes');const w=await until(active,'notes active');await click('New note',w);await change('Note title','Tamil Note Alpha',w);assert.equal(module.kids(notes.id).length,0)
   dom.window.confirm=()=>false;await click('Close window',w);assert.ok(win(notes.id));assert.equal(w.querySelector('[aria-label="Note title"]').value,'Tamil Note Alpha')
   dom.window.confirm=()=>true;await click('Save note',w);await until(()=>module.kids(notes.id).length===1,'manual note saved');assert.equal(openCount(),5);await desktop()
 })
 await test('Concept and sticky manual Save keep children out of window list',async()=>{
   await click('Show Ideas.concept');let w=await until(active,'concept');await click('Add concept',w);await change('Concept text','Tamil concept',w);await change('Concept memory trick','Tamil concept recall',w);assert.equal(module.kids(concept.id).length,0);await textClick('Save',w);await until(()=>module.kids(concept.id).length===1,'concept saved');await desktop()
   await click('Show Reminders.sticky');w=await until(active,'sticky');await click('Add sticky',w);assert.equal(w.querySelector('[aria-label="Sticky title"]'),null);const stickyEditor=await until(()=>w.querySelector('.sticky-collection-editor')?.editor,'sticky text editor');stickyEditor.commands.setContent('<h2>Tamil sticky</h2><p>தமிழ் sticky body</p>');await sleep(40);assert.equal(module.kids(sticky.id).length,0);await textClick('Save sticky',w);await until(()=>module.kids(sticky.id).length===1,'sticky saved');assert.equal(openCount(),5);await desktop()
 })
 await test('Flowchart unsaved form Cancel leaves no child; legacy note opens unchanged',async()=>{
   await click('Show Diagrams.flowchart');const w=await until(active,'flowchart');await click('Create flowchart',w);await change('Flowchart title','Unsaved diagram',w);assert.equal(module.kids(chart.id).length,0);await click('Cancel flowchart edit',w);assert.equal(module.kids(chart.id).length,0);await desktop()
   const old=module.fresh('note','','Legacy note QA');await module.put({...old,html:'<p>தமிழ் legacy</p>'});const tile=await until(()=>document.querySelector('[data-file-id="'+old.id+'"] .file-tile'),'legacy tile');tile.click();await until(()=>active()?.dataset.entryId===old.id,'legacy window');assert.equal(module.get(old.id).html,'<p>தமிழ் legacy</p>');assert.equal(openCount(),6)
 })
}catch(e){results.push({name:'boot',status:'FAIL',error:e.stack||String(e)})}finally{
 module?.db.close();dom.window.close();await rm(bundleDir,{recursive:true,force:true})
 const failed=results.filter(x=>x.status==='FAIL').length
 console.log(JSON.stringify({environment:'Actual React UI + jsdom/fake-indexeddb; synthetic origin and files only',results,passed:results.length-failed,failed},null,2))
 if(failed)process.exitCode=1
 // Application export uses 30s Blob cleanup; synthetic process can end now.
 process.exit(failed?1:0)
}
