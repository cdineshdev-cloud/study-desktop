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
const dom=new JSDOM('<!doctype html><html><body><main id="root"></main><div id="warning" hidden></div><div id="toast" hidden></div></body></html>',{url:'https://qa-study-desktop.invalid/',pretendToBeVisual:true,virtualConsole:new VirtualConsole()})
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
const observers=[]
class MockIntersectionObserver{
 constructor(callback){this.callback=callback;this.targets=new Set();observers.push(this)}
 observe(target){this.targets.add(target)}
 unobserve(target){this.targets.delete(target)}
 disconnect(){this.targets.clear()}
 fire(target,isIntersecting){if(this.targets.has(target))this.callback([{target,isIntersecting}])}
}
// No native IntersectionObserver in synthetic DOM; Rich fallback loads directly.
dom.window.HTMLElement.prototype.getClientRects=function(){return this.closest('[hidden],[inert]')?[]:[new DOMRect(0,0,100,40)]}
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
 const parent=root?document:await until(active,'active folder')
 await click(root?'Desktop actions':'Create item',parent)
 await menu(kind==='Flashcard File'?'New Terms File (.terms)':'New '+kind)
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

const panel=()=>document.querySelector('.clipboard-tray')
const toggle=()=>button('Study Clipboard')
async function openTray(){await until(toggle,'edge clipboard icon');if(toggle().getAttribute('aria-expanded')==='false')await click('Study Clipboard');return until(panel,'clipboard tray')}
async function pasteButton(text){const b=await until(()=>[...panel()?.querySelectorAll('.clipboard-paste')??[]].find(x=>x.textContent.includes(text)&&!x.disabled),text);b.click();await sleep(50)}
async function openEntry(entry){const tile=await until(()=>document.querySelector('[data-file-id="'+entry.id+'"] .file-tile'),'entry '+entry.name);tile.dispatchEvent(new MouseEvent('dblclick',{bubbles:true,cancelable:true,detail:2}));return until(()=>active()?.dataset.entryId===entry.id&&active(),'window '+entry.name)}
async function context(entry,action){const tile=await until(()=>active()?.querySelector('[data-file-id="'+entry.id+'"] .file-tile')??document.querySelector('[data-file-id="'+entry.id+'"] .file-tile'),'source tile');tile.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:100,clientY:100}));await menu(action)}
function setTitle(win,title){setValue(win.querySelector('[aria-label="Note title"]'),title)}
try{
 await build({stdin:{contents:"import './src/app/main';import Dexie from 'dexie';export const holdTransaction=promise=>Dexie.waitFor(promise);export * from './src/storage/store';export * from './src/desktop/clipboard';export * from './src/desktop/clipboard-session';export * from './src/shared/editor/drafts';",resolveDir:checkout,loader:'tsx',sourcefile:'clipboard-qa-entry.tsx'},platform:'node',format:'esm',bundle:true,outfile:target,jsx:'automatic',logLevel:'error'})
 module=await import(pathToFileURL(target).href)
 await until(()=>document.querySelector('#desktop .finder-desktop[role="region"]'),'boot');dom.window.confirm=()=>true
 const source=module.fresh('folder','','Clipboard source'),dest=module.fresh('folder','','Clipboard destination'),notes=module.fresh('notes','','Clipboard notes'),f=module.fresh('notes',source.id,'Copied file'),cut=module.fresh('notes',source.id,'Cut file'),legacy=module.fresh('note','','Legacy note')
 await module.put(source,dest,notes,f,cut,legacy)
 await test('Bounded immutable session, no binary, cut one shot, library and pagehide clear',async()=>{
  let key='one';const c=module.createClipboardSession(()=>key),ids=['a','b'];assert.ok(c.copyFiles(ids,true));ids.push('c');let clip=c.snapshot()[0];assert.deepEqual(clip.ids,['a','b'])
  assert.equal(c.begin(clip.id),clip);assert.throws(()=>c.begin(clip.id));c.finish(clip,false);assert.equal(c.begin(clip.id),clip);c.finish(clip,true);assert.equal(c.snapshot().length,0)
  assert.ok(!c.copyText('தமிழ்'.repeat(5000)));for(let i=0;i<25;i++)assert.ok(c.copyText(String(i)));assert.equal(c.snapshot().length,20)
  for(let i=0;i<20;i++)c.copyText('x'.repeat(8192));assert.equal(c.snapshot().filter(x=>x.kind==='text').reduce((n,x)=>n+x.text.length*2,0)<=65536,true)
  assert.ok(c.copyFiles(Array.from({length:128},(_,i)=>String(i))));assert.ok(c.copyFiles(['another']));assert.ok(c.snapshot().filter(x=>x.kind==='files').reduce((n,x)=>n+x.ids.length,0)<=128)
  assert.ok(c.copyImage('asset','name'));assert.deepEqual(Object.keys(c.snapshot()[0]).sort(),['assetId','id','key','kind','name']);key='two';c.resetIfLibraryChanged();assert.equal(c.snapshot().length,0)
  module.copyText('CLIPBOARD_ONLY_NOT_IN_BACKUP_தமிழ்');await until(toggle,'icon shown');assert.equal(toggle().getAttribute('aria-expanded'),'false');const archive=await module.makeBackup();assert.ok(!JSON.stringify(archive).includes('CLIPBOARD_ONLY_NOT_IN_BACKUP_தமிழ்'),'temporary clipboard text must not be exported');window.dispatchEvent(new Event('pagehide'));await until(()=>!toggle(),'pagehide cleared');assert.equal(module.clipboard.snapshot().length,0)
 })
 await test('Actual Finder copy history and tray paste; native context Cut is one-shot; dirty flush refuses without autosave',async()=>{
  const initial=await module.db.entries.count(),stored=localStorage.length
  await openEntry(source);await context(f,'Copy');await until(toggle,'copy icon');assert.equal(toggle().getAttribute('aria-expanded'),'false');assert.equal(await module.db.entries.count(),initial);assert.equal(localStorage.length,stored)
  await closeActive();await openEntry(dest);await openTray();await pasteButton('Clipboard destination');await until(()=>module.kids(dest.id).some(x=>x.name==='Copied file'),'copied to folder')
  assert.notEqual(module.kids(dest.id).find(x=>x.name==='Copied file').id,f.id);assert.equal(module.get(f.id).parentId,source.id);assert.equal(module.clipboard.snapshot().length,1)
  await closeActive();await openEntry(source);await context(cut,'Cut');assert.ok(module.clipboard.currentFile().cut);const clip=module.clipboard.currentFile();await closeActive()
  await openEntry(notes);await click('New note',active());await until(editor,'manual note');setTitle(active(),'Dirty local draft');await until(()=>module.unsaved(),'dirty')
  await click('Minimize window',active());await until(()=>!active(),'minimized manual draft');await openEntry(dest)
  await assert.rejects(()=>module.pasteFiles(clip.id,dest.id),/unsaved|attachments/i);assert.equal(module.get(cut.id).parentId,source.id);assert.equal(module.kids(notes.id).length,0);assert.ok(module.clipboard.snapshot().includes(clip))
  await closeActive();await click('Show Clipboard notes.notes');await until(editor,'dirty editor restored');assert.equal(active().querySelector('[aria-label="Note title"]').value,'Dirty local draft');await click('Cancel note editing',active());await until(()=>button('New note',active())&&!module.unsaved(),'explicit Cancel and recovery discard completed');await closeActive()
  await openEntry(dest);await openTray();await pasteButton('Clipboard destination');await until(()=>module.get(cut.id).parentId===dest.id,'cut committed');assert.ok(!module.clipboard.snapshot().includes(clip));await assert.rejects(()=>module.pasteFiles(clip.id,dest.id),/unavailable/);await closeActive()
 })
 await test('Legacy and modern manual editors accept plain clipboard text; durable only on explicit Save',async()=>{
  module.clearClipboard();module.copyText('தமிழ் clipboard\n<script>literal</script>');const original=await module.db.entries.get(legacy.id)
  await openEntry(legacy);await until(editor,'legacy');await until(()=>module.currentPasteTarget(),'legacy manual target');await openTray();await pasteButton('Legacy note')
  await until(()=>editor()?.getText().includes('தமிழ் clipboard'),'legacy draft paste');assert.match(editor().getText(),/<script>literal<\/script>/);assert.equal(active().querySelector('script'),null)
  await until(()=>module.unsaved(),'legacy unsaved');await sleep(650);assert.deepEqual(await module.db.entries.get(legacy.id),original)
  const cancel=await until(()=>[...active().querySelectorAll('.legacy-manual-actions button')].find(b=>b.textContent==='Cancel'&&!b.disabled),'legacy explicit Cancel');cancel.click()
  await until(()=>!module.unsaved()&&editor()&&!editor().getText().includes('தமிழ் clipboard'),'legacy Cancel and recovery cleanup');assert.deepEqual(await module.db.entries.get(legacy.id),original)
  await until(()=>module.currentPasteTarget(),'legacy target restored');await openTray();await pasteButton('Legacy note')
  await until(()=>editor()?.getText().includes('தமிழ் clipboard'),'legacy draft paste again');assert.deepEqual(await module.db.entries.get(legacy.id),original)
  const save=await until(()=>[...active().querySelectorAll('.legacy-manual-actions button')].find(b=>b.textContent==='Save'&&!b.disabled),'legacy explicit Save');save.click()
  await until(()=>module.get(legacy.id)?.html?.includes('தமிழ் clipboard')&&!module.unsaved(),'legacy durable Save and recovery cleanup');assert.match(module.get(legacy.id).html,/&lt;script&gt;literal/);await closeActive()
  await openEntry(notes);await click('New note',active());await until(editor,'manual editor');setTitle(active(),'Plain clipboard note')
  await openTray();await pasteButton('Clipboard notes.notes');await until(()=>editor()?.getText().includes('தமிழ் clipboard'),'plain text inserted');assert.match(editor().getText(),/<script>literal<\/script>/);assert.equal(active().querySelector('script'),null);assert.equal(module.kids(notes.id).length,0)
  const count=module.clipboard.snapshot().length;editor().commands.selectAll();editor().view.dom.dispatchEvent(new Event('copy',{bubbles:true,cancelable:true}));assert.equal(module.clipboard.snapshot().length,count,'untrusted synthetic copy must not capture text')
  await click('Save note',active());await until(()=>module.kids(notes.id).length===1,'explicit note save');assert.match(module.kids(notes.id)[0].html,/தமிழ் clipboard/);assert.match(module.kids(notes.id)[0].html,/&lt;script&gt;literal/);await until(()=>button('Edit note',active())&&!module.unsaved(),'explicit Save and recovery cleanup completed');await closeActive()
 })
 await test('Explicit Copy image uses committed asset ID only; draft reuse and async target change guard',async()=>{
  module.clearClipboard();const png=pngFixture(),asset={id:module.uid(),name:'saved.png',blob:new Blob([png],{type:'image/png'})};await module.saveAsset(asset)
  const saved={...module.fresh('note',notes.id,'Image source'),html:'<p>Saved image</p><figure data-asset="'+asset.id+'" data-media="image" data-caption="Saved image"></figure>'};await module.put(saved)
  await openEntry(notes);await click('Open note Image source',active());await until(()=>active()?.querySelector('img[alt="Saved image"]'),'committed inline image')
  const copy=await until(()=>[...active().querySelectorAll('button')].find(b=>b.textContent==='Copy image'),'explicit copy image');copy.click();const clip=await until(()=>module.clipboard.snapshot().find(x=>x.kind==='image'),'asset id clipboard');assert.equal(clip.assetId,asset.id);assert.equal('blob' in clip,false);assert.equal(await module.db.assets.count(),1)
  await click('All notes',active());await click('New note',active());await until(editor,'new target note');setTitle(active(),'Image paste')
  const target=await until(()=>module.currentPasteTarget(),'target');const get=module.db.assets.get.bind(module.db.assets);let release;module.db.assets.get=async id=>{if(id===asset.id)await new Promise(r=>release=r);return get(id)}
  const pending=module.pasteIntoEditor(clip.id,target);await until(()=>release,'read in flight');await click('Minimize window',active());await until(()=>!active(),'target minimized');release();await assert.rejects(pending,/target changed/);module.db.assets.get=get
  await click('Show Clipboard notes.notes');await until(editor,'manual target reopened');assert.doesNotMatch(editor().getHTML(),/data-asset/);await openTray();await pasteButton('Clipboard notes.notes');await until(()=>editor()?.getHTML().includes(asset.id),'same asset inserted');assert.equal(await module.db.assets.count(),1);assert.equal(module.kids(notes.id).length,2)
  await click('Save note',active());await until(()=>module.kids(notes.id).length===3,'saved image note');assert.match(module.kids(notes.id).find(x=>x.name==='Image paste').html,new RegExp(asset.id));assert.equal(await module.db.assets.count(),1)
  await until(()=>button('Edit note',active())&&!module.unsaved(),'image Save and recovery cleanup completed');window.dispatchEvent(new Event('study-library-replaced'));await until(()=>!toggle(),'verified replace clears session');await closeActive()
 })

 await test('Clipboard and destination are revalidated at actual atomic asset-reference write boundary',async()=>{
  module.clearClipboard();assert.ok(module.copyFiles([notes.id]));const clip=module.clipboard.currentFile(),before=await module.db.entries.count()
  let release,entered=false;const gate=new Promise(r=>release=r),bulk=module.db.assets.bulkGet
  module.db.assets.bulkGet=function(...args){entered=true;return module.holdTransaction(gate).then(()=>bulk.apply(this,args))}
  const pending=module.pasteFiles(clip.id,dest.id,()=>true),rejected=assert.rejects(pending,/Clipboard changed/)
  try{
   await until(()=>entered,'asset validation transaction held')
   module.clearClipboard();release();await rejected
   assert.equal(await module.db.entries.count(),before);assert.equal(module.get(notes.id).parentId,'');assert.equal(module.kids(dest.id).filter(x=>x.name==='Clipboard notes').length,0)
  }finally{release();module.db.assets.bulkGet=bulk}
 })
 await test('Sticky accepts text and a committed image reference; Flowchart remains text-only and Cancel preserves committed data',async()=>{
  module.clearClipboard()
  const sticky=module.fresh('stickies','','Clipboard sticky'),flow=module.fresh('flowcharts','','Clipboard flow')
  const original={...module.fresh('flowchart',flow.id,'Existing diagram'),answer:'flowchart TD\n A-->B'}
  await module.put(sticky,flow,original)
  module.copyText('தமிழ் sticky');await openEntry(sticky);await click('Add sticky',active())
  const editor=await until(()=>active()?.querySelector('.sticky-collection-editor')?.editor,'sticky manual editor')
  const target=await until(()=>module.currentPasteTarget(),'sticky target');assert.deepEqual(target.accepts,['text','image'])
  await openTray();await pasteButton('Clipboard sticky.sticky');await until(()=>editor.getText().includes('தமிழ் sticky'),'sticky text inserted');assert.equal(module.kids(sticky.id).length,0)
  const image={id:module.uid(),name:'clipboard-sticky-pixel.png',blob:new Blob([pngFixture()],{type:'image/png'})};await module.saveAsset(image);const assetsBefore=await module.db.assets.count();module.clipboard.copyImage(image.id,image.name);await openTray();await pasteButton('Clipboard sticky.sticky');await until(()=>editor.getHTML().includes(image.id),'committed image reference inserted');assert.equal(await module.db.assets.count(),assetsBefore);assert.equal(module.kids(sticky.id).length,0)
  const save=[...active().querySelectorAll('button')].find(b=>b.textContent.trim()==='Save sticky'&&!b.disabled);assert.ok(save);save.click();await until(()=>module.kids(sticky.id).length===1,'sticky explicit save');assert.match(module.kids(sticky.id)[0].html,/தமிழ் sticky/);assert.ok(module.kids(sticky.id)[0].html.includes(image.id));assert.equal(await module.db.assets.count(),assetsBefore);await until(()=>button('Add sticky',active())&&!module.unsaved(),'sticky Save and recovery cleanup completed');await closeActive()
  module.clearClipboard();module.copyText('\n %% clipboard code note');await openEntry(flow);await click('Open Existing diagram',active());await click('Edit flowchart',active())
  const input=await until(()=>active()?.querySelector('.flowchart-source'),'flowchart source');input.setSelectionRange(input.value.length,input.value.length)
  const flowTarget=await until(()=>module.currentPasteTarget(),'flowchart target');assert.deepEqual(flowTarget.accepts,['text'])
  await openTray();await pasteButton('Clipboard flow.flowchart');await until(()=>input.value.includes('%% clipboard code note'),'flowchart source inserted')
  assert.equal(module.get(original.id).answer,original.answer);assert.equal(module.kids(flow.id).length,1)
  // Native Paste semantics in the actual Flowchart textarea: replace the
  // selected range, retain untouched source, never commit until Save.
  const replacement='flowchart LR\n A[தமிழ்] --> B[Review]'
  module.clearClipboard();module.copyText(replacement);input.setSelectionRange(0,input.value.length)
  await openTray();await pasteButton('Clipboard flow.flowchart');await until(()=>input.value===replacement,'selected Mermaid source replaced',2500);assert.equal(input.selectionStart,replacement.length);assert.equal(input.selectionEnd,replacement.length)
  assert.equal(module.get(original.id).answer,original.answer)
  const start=input.value.indexOf('Review');input.setSelectionRange(start,start+'Review'.length)
  module.clearClipboard();module.copyText('Recall')
  await openTray();await pasteButton('Clipboard flow.flowchart');await until(()=>input.value===replacement.replace('Review','Recall'),'partial selected Mermaid source replaced',2500);assert.equal(input.selectionStart,start+'Recall'.length);assert.equal(input.selectionEnd,start+'Recall'.length)
  assert.equal(module.get(original.id).answer,original.answer)
  await click('Cancel flowchart edit',active());await until(()=>button('Edit flowchart',active()),'flowchart canceled');assert.equal(module.get(original.id).answer,original.answer);await closeActive()
 })
}finally{console.log(JSON.stringify({results,passed:results.filter(x=>x.status==='PASS').length,failed:results.filter(x=>x.status==='FAIL').length},null,2));dom.window.close();await rm(bundleDir,{recursive:true,force:true});process.exit(results.some(r=>r.status==='FAIL')?1:0)}
