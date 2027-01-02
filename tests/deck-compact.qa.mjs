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
async function closeActive(){const a=await until(active,'active window');const close=[...a.querySelectorAll('button[aria-label="Close window"]')].find(x=>width<=650?x.classList.contains('phone'):!x.classList.contains('phone'));close.click();await until(()=>!a.isConnected,'window closed')}
async function backupPanel(){await click('Desktop actions');await openSettingsTileDOM('Backup & Restore',until);await until(dialog,'backup panel')}
try{
 console.log('Bundling actual React application and store')
 await build({stdin:{contents:"import './src/app/main';export * from './src/storage/store';export * from './src/shared/editor/drafts';",resolveDir:checkout,loader:'tsx',sourcefile:'qa-app-entry.tsx'},platform:'node',format:'esm',bundle:true,outfile:target,jsx:'automatic',logLevel:'error'})
 module=await import(pathToFileURL(target).href)
 let folder,note,deck,card
 await test('Empty desktop has create action and no dock',async()=>{
  await until(()=>document.querySelector('#desktop .finder-desktop[role="region"]'),'desktop ready')
  assert.equal(document.querySelector('#dock')?.hidden,true)
  assert.equal(module.items.size,0)
 })
 await test('Actual menu, modal, folder creation and desktop double-click open',async()=>{
  await create('Folder','QA Folder',true)
  const tile=await until(()=>button('QA Folder — Folder'),'folder tile')
  folder=[...module.items.values()].find(x=>x.name==='QA Folder')
  assert.equal(folder.parentId,'')
  tile.dispatchEvent(new MouseEvent('dblclick',{bubbles:true,cancelable:true,detail:2}))
  await until(()=>active()?.getAttribute('aria-label')==='QA Folder','folder window')
  assert.ok(document.querySelector('#dock'))
 })
 await test('Create Terms file and manually save text, meaning, required trick and rich Extra without extra window',async()=>{
  await create('Terms File (.terms)','QA Deck')
  deck=await until(()=>[...module.items.values()].find(x=>x.name==='QA Deck'&&x.type==='deck'),'terms entry')
  assert.equal(deck.parentId,folder.id)
  const dw=await until(()=>active()?.getAttribute('aria-label')==='QA Deck.terms'&&active(),'terms owner')
  const before=module.kids(deck.id).length
  await click('Add term',dw)
  const form=await until(()=>document.querySelector('dialog.term-editor-dialog[open]'),'term editor')
  assert.equal(module.kids(deck.id).length,before)
  setValue(form.querySelector('[aria-label="Text"]'),'QA Question')
  setValue(form.querySelector('[aria-label="Meaning"]'),'QA Answer')
  setValue(form.querySelector('[aria-label="Memory Trick"]'),'QA Trick')
  const ed=await until(()=>form.querySelector('.editor.tiptap')?.editor,'rich Extra')
  const chip=name=>[...form.querySelectorAll('.term-extra-chips button')].find(b=>b.textContent===name).click()
  // Actual UI action in an empty rich field, not a mock template helper.
  chip('Meaning');assert.equal(ed.state.doc.childCount,1)
  assert.equal(ed.getText(),'Meaning: ')
  assert.equal(ed.state.selection.head,ed.state.doc.content.size-1)
  ed.commands.insertContent('தமிழ் definition')
  assert.equal(ed.getHTML(),'<p><strong>Meaning:</strong> தமிழ் definition</p>')
  chip('Examples');chip('Synonyms');chip('Antonyms');chip('Examples')
  assert.equal(ed.state.doc.childCount,4,'Repeated chip must focus the existing label without duplicate/blank paragraphs')
  assert.deepEqual([...ed.view.dom.children].map(p=>p.textContent?.trim()),['Meaning: தமிழ் definition','Examples:','Synonyms:','Antonyms:'])
  assert.equal(ed.state.selection.$head.parent.textContent,'Examples: ')
  ed.commands.insertContent('A sample')
  assert.match(ed.getHTML(),/<p><strong>Examples:<\/strong> A sample<\/p>/)
  ed.commands.insertContentAt(ed.state.doc.content.size,[{type:'paragraph',content:[{type:'text',text:'Extra தமிழ்',marks:[{type:'bold'}]}]}])
  assert.equal(module.kids(deck.id).length,before)
  await assert.rejects(module.freezePortableSnapshot(),/unsaved/i)
  const windows=document.querySelectorAll('[data-win]').length
  // Accessible explicit minimize: native modal closes, same unsaved owner and
  // in-memory fields return without creating or saving a separate card window.
  await click('Minimize Terms window',form)
  await until(()=>!document.querySelector('dialog.term-editor-dialog[open]'),'modal hidden')
  assert.equal(document.querySelectorAll('[data-win]').length,windows)
  assert.equal(module.kids(deck.id).length,before)
  await assert.rejects(module.freezePortableSnapshot(),/unsaved/i)
  await click('Show QA Deck.terms',document.querySelector('#dock'))
  const restored=await until(()=>document.querySelector('dialog.term-editor-dialog[open]'),'same editor restored')
  assert.equal(restored.querySelector('[aria-label="Text"]').value,'QA Question')
  assert.equal(restored.querySelector('[aria-label="Memory Trick"]').value,'QA Trick')
  await submit('Save');await until(()=>!document.querySelector('dialog.term-editor-dialog[open]'),'explicit save')
  card=await until(()=>module.kids(deck.id).find(c=>c.name==='QA Question'),'saved term')
  assert.equal(card.answer,'QA Answer');assert.equal(card.trick,'QA Trick');assert.match(card.html,/Extra தமிழ்/);assert.match(card.html,/<strong>Meaning:<\/strong> தமிழ் definition/);assert.match(card.html,/<strong>Examples:<\/strong> A sample/)
  assert.equal((await module.db.entries.get(card.id)).parentId,deck.id)
  assert.equal(document.querySelectorAll('[data-win]').length,windows)
  const f=await module.freezePortableSnapshot();f.release()
  // Legacy review data remains valid even though Revision UI was removed.
  await module.rate(card.id,'Remembered')
 })
 await test('One Terms list, individual dedicated flip and optional full details; old review progress unchanged',async()=>{
  const dw=await until(()=>active()?.getAttribute('aria-label')==='QA Deck.terms'&&active(),'terms owner')
  const spoken=[],localVoice={localService:true,lang:'en-IN'},remoteVoice={localService:false,lang:'en-IN'}
  const speech={getVoices:()=>[remoteVoice,localVoice],cancel(){},speak:u=>{spoken.push(u);u.onstart?.({})}}
  set('speechSynthesis',speech);Object.defineProperty(dom.window,'speechSynthesis',{value:speech,configurable:true});set('SpeechSynthesisUtterance',class{constructor(text){this.text=text}})
  await click('Pronounce QA Question',dw);assert.equal(spoken.length,1);assert.equal(spoken[0].voice,localVoice);assert.equal(spoken[0].text,'QA Question')
  const sw=dw.querySelector('[role=switch][aria-label="Flashcard mode"]');assert.ok(sw);sw.click()
  const face=await until(()=>dw.querySelector('.term-paper[data-side=question]'),'front')
  assert.match(face.textContent,/QA Question/);assert.doesNotMatch(face.textContent,/QA Answer|QA Trick|Extra தமிழ்/)
  face.querySelector('h3').click();await sleep(30);assert.equal(face.dataset.side,'question')
  const flip=button('Tap here to flip QA Question',dw);flip.focus();assert.equal(document.activeElement,flip)
  // JSDOM does not generate native keyboard click defaults; verify focusable
  // button semantics and keyboard-like zero-detail activation; real browser
  // tests cover actual Enter/Space/touch.
  flip.dispatchEvent(new MouseEvent('click',{bubbles:true,detail:0}))
  const back=await until(()=>dw.querySelector('.term-paper[data-side=answer]'),'back')
  assert.match(back.textContent,/QA Trick/);assert.doesNotMatch(back.textContent,/QA Question|QA Answer|Extra தமிழ்/)
  assert.equal(flip.getAttribute('aria-pressed'),'true')
  await click('Show all details for QA Question',dw)
  const info=await until(()=>document.querySelector('dialog.term-info-dialog[open]'),'details popup')
  assert.match(info.textContent,/QA Answer/);assert.match(info.textContent,/QA Trick/);assert.match(info.textContent,/Extra தமிழ்/)
  await click('Close dialog',info)
  await click('Flip to text for QA Question',dw)
  await until(()=>dw.querySelector('.term-paper[data-side=question]'),'front again')
  const t=new Event('touchstart',{bubbles:true});Object.defineProperty(t,'touches',{value:[{clientX:50,clientY:50}]});dw.querySelector('.term-paper').dispatchEvent(t)
  const end=new Event('touchend',{bubbles:true});Object.defineProperty(end,'changedTouches',{value:[{clientX:50,clientY:50}]});dw.querySelector('.term-paper').dispatchEvent(end)
  assert.equal(dw.querySelector('.term-paper').dataset.side,'question')
  // Exercise actual Deck UI's turn state machine with a controllable animation
  // scheduler. Native browser gate separately inspects real transform matrices.
  const turns=[]
  face.animate=(frames,options)=>{
   let complete
   const finished=new Promise(resolve=>{complete=resolve})
   const turn={frames,options,finished,complete,wasCancelled:false,cancel(){this.wasCancelled=true;complete()}}
   turns.push(turn);return turn
  }
  await click('Tap here to flip QA Question',dw);assert.equal(turns.length,1)
  assert.equal(face.dataset.side,'question');assert.match(turns[0].frames[1].transform,/rotateY\(90deg\)/)
  turns[0].complete();await until(()=>face.dataset.side==='answer'&&turns.length===2,'incoming back')
  assert.match(turns[1].frames[0].transform,/rotateY\(-90deg\)/);assert.ok(turns[0].wasCancelled)
  assert.equal(dw.querySelectorAll('.term-paper').length,1)
  await click('Flip to text for QA Question',dw);assert.equal(turns.length,3)
  await click('Flip to text for QA Question',dw);await sleep(30)
  assert.ok(turns[2].wasCancelled);assert.equal(face.dataset.side,'answer')
  const count=turns.length;document.documentElement.classList.add('reduce-motion')
  await click('Flip to text for QA Question',dw);await until(()=>face.dataset.side==='question','instant reduced turn')
  assert.equal(turns.length,count);document.documentElement.classList.remove('reduce-motion')
  delete face.animate
  assert.equal(module.progress.get(card.id)?.level,'Remembered')
  sw.click();await until(()=>dw.querySelector('.term-card-head'),'normal list')
  await click('More actions for QA Question',dw);await click('Duplicate term',dialog());await until(()=>module.kids(deck.id).length===2,'term duplicated')
  assert.equal(module.progress.get(card.id)?.level,'Remembered')
  const cardNode=id=>dw.querySelector('[data-card-id="'+id+'"]'),original=module.get(card.id),copy=module.kids(deck.id).find(x=>x.id!==card.id)
  await until(()=>cardNode(copy.id),'copied card')
  const right=async item=>{const ev=new MouseEvent('contextmenu',{bubbles:true,cancelable:true,button:2,clientX:30,clientY:30});cardNode(item.id).dispatchEvent(ev);assert.equal(ev.defaultPrevented,true);return until(()=>document.querySelector('[role=menu][aria-label="Actions for '+item.name+'"]'),'exact card menu')}
  const action=async(menu,label)=>{[...menu.querySelectorAll('[role=menuitem]')].find(el=>el.textContent===label).click();await sleep(45)}
  let menu=await right(copy);assert.ok([...menu.querySelectorAll('[role=menuitem]')].some(e=>e.textContent==='Save as PDF'));await action(menu,'Open details')
  const details=await until(()=>document.querySelector('dialog.term-info-dialog[open]'),'copied Details');assert.equal(details.getAttribute('aria-label'),copy.name);assert.match(details.textContent,/QA Answer|QA Trick/);await click('Close dialog',details)
  const tile=cardNode(card.id);tile.focus();tile.dispatchEvent(new KeyboardEvent('keydown',{key:'F10',shiftKey:true,bubbles:true,cancelable:true}));menu=await until(()=>document.querySelector('[role=menu][aria-label="Actions for QA Question"]'),'keyboard exact menu')
  await action(menu,'Duplicate term');await until(()=>module.kids(deck.id).length===3,'context duplicate')
  const newCopy=module.kids(deck.id).find(x=>x.id!==copy.id&&x.id!==card.id);await until(()=>cardNode(newCopy.id),'new copied card');assert.equal(newCopy.html,original.html);assert.equal(newCopy.trick,original.trick)
  menu=await right(newCopy);await action(menu,'Move term to Trash');const confirm=await until(()=>document.querySelector('dialog[aria-label="Move term to Trash?"][open]'),'Trash confirmation')
  await click('Cancel',confirm);assert.equal(module.get(newCopy.id).trash,undefined)
  menu=await right(newCopy);await action(menu,'Move term to Trash');await submit('Move to Trash');await until(()=>!!module.get(newCopy.id).trash,'exact copy trashed')
  assert.deepEqual(module.get(card.id),original);assert.equal(module.kids(deck.id).length,2)

  await closeActive();await closeActive();assert.equal(document.querySelector('#dock')?.hidden,true)
 })
}finally{
 module?.db.close();dom.window.close();await rm(bundleDir,{recursive:true,force:true})
 const failed=results.filter(x=>x.status==='FAIL').length
 console.log(JSON.stringify({environment:'Actual React UI + jsdom/fake-indexeddb; synthetic origin and files only',results,passed:results.length-failed,failed},null,2))
 if(failed)process.exitCode=1
 // Application export uses 30s Blob cleanup; synthetic process can end now.
 process.exit(failed?1:0)
}
