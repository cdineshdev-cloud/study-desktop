import {openNewFilesDOM,openDesktopActionsDOM,openDesktopSpotlightDOM,openSettingsTileDOM} from './desktop-actions-helper.mjs'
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
const results=[],metrics={}
const counters=new Map();globalThis.__renderHit=(name,key='')=>{const label=name+':'+key;counters.set(label,(counters.get(label)||0)+1)}
function snapshot(){return new Map(counters)}
function delta(before){const out={};for(const [key,value] of counters){const n=value-(before.get(key)||0);if(n)out[key]=n}return out}
const tells={ 'main.tsx':[['function App()', 'App',''],['function Results(', 'Spotlight','']], 'manual-document.tsx':[['function LegacyDocument(', 'Document','id']], 'finder.tsx':[['function Finder(', 'Finder','id']], 'editor.tsx':[['function RichEditor(', 'Editor','']], 'study-files.tsx':[['function ConceptDocument(', 'Concept','id'],['function FlowchartDocument(', 'Flowchart','id']], 'deck.tsx':[['function Deck(', 'Deck','id']], 'dock-menu.tsx':[['function DockWindowButton(', 'Dock','label'],['function DockDesktopButton(', 'DockHome','']], 'save-status.tsx':[['function SaveStatus(', 'SaveStatus','id']] }
const profilePlugin={name:'test-only-render-counters',setup(build){build.onLoad({filter:/\.tsx$/},async args=>{
 const filename=args.path.split('/').at(-1),targets=tells[filename];if(!targets||!args.path.startsWith(checkout+'/src/'))return null
 let contents=await readFile(args.path,'utf8')
 for(const [needle,name,key] of targets){const index=contents.indexOf(needle);if(index<0)throw Error('Instrumentation target missing '+needle);const end=contents.indexOf('\n',index);const line=contents.slice(index,end);const brace=line.lastIndexOf('{');if(brace<0)throw Error('Instrumentation body missing '+needle);const spot=index+brace+1;contents=contents.slice(0,spot)+'\n globalThis.__renderHit('+JSON.stringify(name)+','+(key||'""')+')\n'+contents.slice(spot)}
 return {contents,loader:'tsx'}
})}}
async function measured(name,fn){await sleep(100);const before=snapshot();await fn();await sleep(120);metrics[name]=delta(before);console.log('COUNTS',name,JSON.stringify(metrics[name]))}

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
 await build({stdin:{contents:"import './src/app/main';export * from './src/storage/store';export * from './src/shared/editor/drafts';",resolveDir:checkout,loader:'tsx',sourcefile:'qa-app-entry.tsx'},platform:'node',format:'esm',bundle:true,outfile:target,jsx:'automatic',logLevel:'error',plugins:[profilePlugin]})
 module=await import(pathToFileURL(target).href)

 const base={order:1,updated:1}
 const fixtures=[
  {...base,id:'folder-a',parentId:'',name:'Folder A',type:'folder'},
  {...base,id:'folder-b',parentId:'',name:'Folder B',type:'folder'},
  {...base,id:'note-a',parentId:'folder-a',name:'Note A',type:'note',html:'<p>Initial A</p>'},
  {...base,id:'note-b',parentId:'folder-b',name:'Note B',type:'note',html:'<p>Initial B</p>'},
  {...base,id:'concept-a',parentId:'folder-b',name:'Concept A',type:'concept',html:'<p>Concept content</p>'},
  {...base,id:'deck-a',parentId:'',name:'Deck A',type:'deck'},
  {...base,id:'card-a',parentId:'deck-a',name:'Card A',type:'card',answer:'Answer'}
 ]
 const win=id=>document.querySelector('section[data-entry-id="'+id+'"]')
 const inWindow=(id,label)=>button(label,win(id))
 const activeId=()=>active()?.getAttribute('data-entry-id')
 const show=async label=>{await click('Show '+label,document.querySelector('#dock'));await sleep(80)}
 const saved=async id=>{await until(()=>!module.draft.has(id),'draft saved '+id);await sleep(80)}
 await test('Fixture opens two folders, two note editors, concept and deck through actual entry',async()=>{
  await until(()=>document.querySelector('#desktop .finder-desktop[role="region"]'),'desktop ready');await module.put(...fixtures)
  const desktop=document.querySelector('#desktop')
  await click('Folder A — Folder',desktop);await until(()=>activeId()==='folder-a','folder A')
  await click('Note A — Note',win('folder-a'));await until(()=>win('note-a')?.querySelector('.editor.tiptap')?.editor,'note A editor')
  await click('Folder B — Folder',desktop);await until(()=>activeId()==='folder-b','folder B')
  await click('Note B — Note',win('folder-b'));await until(()=>win('note-b')?.querySelector('.editor.tiptap')?.editor,'note B editor')
  await show('Folder B');await click('Concept A — Concept',win('folder-b'));await until(()=>win('concept-a')?.querySelector('.editor.tiptap')?.editor,'concept editor')
  await click('Deck A.terms — Terms File',desktop);await until(()=>win('deck-a'),'deck opened')
  await show('Note A');await until(()=>activeId()==='note-a','active A');await sleep(250)
 })
 await test('Actual editor body manual Save x3 preserves live content and isolates render work',async()=>{
  await legacyReady(win('note-a'));const e=win('note-a')?.querySelector('.editor.tiptap')?.editor;assert.ok(e)
  await measured('body-manual-save-3',async()=>{
   for(let i=0;i<3;i++){e.commands.setContent('<p>தமிழ் body revision '+i+'</p>',{emitUpdate:true});await saveLegacy(win('note-a'))}
  })
  assert.match(module.get('note-a').html,/body revision 2/);assert.equal(win('note-b').querySelector('.editor.tiptap').editor.getText(),'Initial B')
  assert.equal(win('note-a').querySelector('.editor.tiptap').editor,e)
 })
 await test('Progress commits x3 keep active deck data and do not reset open editors',async()=>{
  await measured('progress-3',async()=>{for(const state of ['Learning','Difficult','Remembered']){await module.rate('card-a',state,false);await sleep(80)}})
  assert.equal(module.progress.get('card-a').level,'Remembered');assert.match(win('note-a').querySelector('.editor.tiptap').editor.getText(),/body revision 2/)
 })
 await test('External committed title change updates window, Dock, scoped Finder and source',async()=>{
  await measured('title-rename',async()=>{await module.patch('note-a',{name:'Renamed A',updated:Date.now()});await until(()=>win('note-a')?.getAttribute('aria-label')==='Renamed A'&&button('Show Renamed A'),'shell renamed');await until(()=>inWindow('folder-a','Renamed A — Note'),'Finder renamed')})
  assert.equal(win('note-a').querySelector('input[aria-label="Note title"]').value,'Renamed A')
 })
 await test('Switch active window twice, retain local editors and all other window state',async()=>{
  const a=win('note-a').querySelector('.editor.tiptap').editor,b=win('note-b').querySelector('.editor.tiptap').editor
  await measured('dock-switch-2',async()=>{await show('Note B');assert.equal(activeId(),'note-b');await show('Renamed A');assert.equal(activeId(),'note-a')})
  assert.equal(win('note-a').querySelector('.editor.tiptap').editor,a);assert.equal(win('note-b').querySelector('.editor.tiptap').editor,b)
 })
 await test('Ancestor label, child move and trash close update precisely; global Spotlight remains live',async()=>{
  await module.patch('folder-b',{name:'Folder B renamed',updated:Date.now()});await until(()=>win('folder-b')?.getAttribute('aria-label')==='Folder B renamed','ancestor label')
  await module.transfer(['note-b'],'folder-a');await until(()=>inWindow('folder-a','Note B — Note')&&!inWindow('folder-b','Note B — Note'),'move reflected in both folders')
  openDesktopSpotlightDOM();const input=await until(()=>dialog()?.querySelector('input[aria-label="Search Study Desktop"]'),'Spotlight input')
  setValue(input,'body revision 2');await until(()=>button('Open Renamed A',dialog()),'search found body')
  await measured('spotlight-content-change',async()=>{await module.patch('note-a',{html:'<p>Updated body no original phrase</p>',updated:Date.now()});await until(()=>dialog()?.textContent.includes('No matching items.'),'search refreshed')})
  dialog().close();await sleep(80)
  await module.put({...module.get('folder-a'),trash:Date.now()});await until(()=>!win('folder-a')&&!win('note-a')&&!win('note-b'),'trashed ancestor windows closed')
  assert.ok(win('folder-b'));assert.equal(button('Folder A — Folder',document.querySelector('#desktop')),null)
 })
}finally{
 console.log(JSON.stringify({results,metrics,passed:results.filter(r=>r.status==='PASS').length,failed:results.filter(r=>r.status==='FAIL').length},null,2))
 dom.window.close();await rm(bundleDir,{recursive:true,force:true});process.exitCode=results.some(r=>r.status==='FAIL')?1:0
}
