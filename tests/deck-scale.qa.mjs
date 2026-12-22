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
async function closeActive(){const a=await until(active,'active window');const close=[...a.querySelectorAll('button[aria-label="Close window"]')].find(x=>width<=650?x.classList.contains('phone'):!x.classList.contains('phone'));close.click();await until(()=>!a.isConnected,'window closed')}
async function backupPanel(){await click('Create or manage desktop');await menu('Backup & Restore');await until(dialog,'backup panel')}
try{
 console.log('Bundling actual React application and store')
 await build({stdin:{contents:"import './src/main';export * from './src/store';export * from './src/drafts';",resolveDir:checkout,loader:'tsx',sourcefile:'qa-app-entry.tsx'},platform:'node',format:'esm',bundle:true,outfile:target,jsx:'automatic',logLevel:'error'})
 module=await import(pathToFileURL(target).href)
 let deck,dw
 const total=5000,makeId=i=>'large-'+String(i).padStart(5,'0')
 const listReady=()=>dw?.querySelector('.deck-scroll[aria-busy="false"]')
 const studyReady=()=>dw?.querySelector('.deck-review[aria-busy="false"]')
 const cardNodes=()=>[...dw.querySelectorAll('article[data-card-id]')]
 async function mode(name){const t=await until(()=>[...dw.querySelectorAll('[role=tab]')].find(x=>x.textContent===name),'mode '+name);t.click();await until(name==='Cards'?listReady:studyReady,'mode ready')}
 await test('Load 5,000 synthetic fixture cards and open via actual desktop; 40 mounted',async()=>{
  await until(()=>button('Create or manage desktop'),'desktop ready')
  deck=module.fresh('deck','','Scale Deck');await module.put(deck)
  // Fixture loader bypasses the high-overhead per-entry creation path; actual
  // editing, review, paging, search and navigation below use the app's UI/store.
  const rows=Array.from({length:total},(_,j)=>{const k=j+1;return {...module.fresh('card',deck.id,'Card '+String(k).padStart(5,'0')+' தமிழ்'),id:makeId(k),order:k,answer:'Answer '+k,trick:'Memory '+k,html:k===total?'<p><strong>Unique far Tamil தமிழ் final</strong></p>':'<p>Extra '+k+'</p>'}})
  await module.db.entries.bulkPut(rows)
  const set=new Set();for(const row of rows){module.items.set(row.id,row);set.add(row.id)}module.groups.set(deck.id,set);module.changed()
  console.log('Fixture loaded',rows.length,'cards using fake IndexedDB bulk put')
  const tile=await until(()=>button('Scale Deck — Flashcard File'),'deck tile')
  tile.dispatchEvent(new MouseEvent('dblclick',{bubbles:true,cancelable:true,detail:2}))
  dw=await until(()=>active()?.getAttribute('aria-label')==='Scale Deck'&&active(),'deck window')
  await until(listReady,'initial page')
  assert.equal(cardNodes().length,40);assert.equal(cardNodes()[0].dataset.cardId,makeId(1));assert.equal(cardNodes().at(-1).dataset.cardId,makeId(40))
 })
 await test('Direct last page, bounded bulk selection, latest Tamil search and formatted extra',async()=>{
  const input=dw.querySelector('input[aria-label="Go to flashcard page"]')
  setValue(input,'125');await sleep(100);await click('Jump to page',dw);await until(()=>cardNodes()[0]?.dataset.cardId===makeId(4961),'last page')
  assert.equal(cardNodes().length,40);assert.equal(cardNodes().at(-1).dataset.cardId,makeId(5000))
  await click('Select cards',dw);assert.equal(button('Select all matching cards',dw).disabled,true)
  await click('Select all visible cards',dw);assert.equal(dw.querySelectorAll('input[type=checkbox]:checked').length,40)
  await click('Exit selection',dw)
  const search=dw.querySelector('input[aria-label="Search flashcards"]')
  setValue(search,'Card 0');setValue(search,'Unique far');setValue(search,'Unique far Tamil')
  await until(()=>listReady()&&cardNodes().length===1&&cardNodes()[0].dataset.cardId===makeId(5000),'latest search result')
  const more=[...dw.querySelectorAll('button')].find(x=>x.getAttribute('aria-label')?.startsWith('Show extra for Card 05000'))
  more.click();await until(()=>dw.querySelector('.deck-card-body strong')?.textContent.includes('தமிழ்'),'formatted extra')
  assert.match(dw.querySelector('.deck-card-body strong').textContent,/Unique far Tamil தமிழ் final/)
  // Editing a record in a separate actual Document window must not reset the deck's current search.
  await click('Edit Card 05000 தமிழ்',dw)
  const editorTitle=await until(()=>active()?.querySelector('input[aria-label="Card title"]'),'card editor title')
  setValue(editorTitle,'Edited far தமிழ்')
  await until(()=>module.get(makeId(5000)).name==='Edited far தமிழ்','autosaved edit')
  await closeActive()
  await until(()=>listReady()&&cardNodes()[0]?.querySelector('h3').textContent==='Edited far தமிழ்','deck retained search and updated title')
  assert.equal(dw.querySelector('input[aria-label="Search flashcards"]').value,'Unique far Tamil')
 })
 await test('Study via click, keyboard, synthetic touch swipe, shuffle; unrelated changes do not reset active answer',async()=>{
  await mode('Flashcards')
  const face=()=>dw.querySelector('.deck-face'),heading=()=>face()?.querySelector('h2')?.textContent
  await until(()=>heading()?.includes('00001'),'first study card')
  face().querySelector('h2').click();assert.doesNotMatch(face().textContent,/Answer 1/)
  const flip=button('Tap here to flip',dw);flip.focus();await click('Tap here to flip',dw);await until(()=>face().textContent.includes('Answer 1'),'flipped answer');assert.equal(document.activeElement,flip);assert.match(face().textContent,/Answer 1/);assert.equal(face().querySelector('.deck-paper').dataset.side,'answer')
  const unrelated=module.fresh('note','','Unrelated');await module.put(unrelated);await sleep(120)
  assert.ok(studyReady());assert.match(face().textContent,/Answer 1/)
  await module.patch(makeId(1),{name:'Edited first தமிழ்'});await until(()=>studyReady()&&heading()==='Edited first தமிழ்','edited active study card');assert.match(face().textContent,/Answer 1/)
  await click('Flip to question',dw);assert.doesNotMatch(face().textContent,/Answer 1/)
  const panel=dw.querySelector('.deck-review');panel.focus();panel.dispatchEvent(new KeyboardEvent('keydown',{key:' ',bubbles:true,cancelable:true}));await sleep(60);assert.match(face().textContent,/Answer 1/)
  panel.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));await sleep(60);assert.doesNotMatch(face().textContent,/Answer 1/)
  const start=new Event('touchstart',{bubbles:true});Object.defineProperty(start,'touches',{value:[{clientX:220,clientY:100}]});face().querySelector('h2').dispatchEvent(start)
  const end=new Event('touchend',{bubbles:true});Object.defineProperty(end,'changedTouches',{value:[{clientX:100,clientY:103}]});face().querySelector('h2').dispatchEvent(end)
  await until(()=>heading()?.includes('00002'),'touch swipe next')
  const before=heading();await click('Shuffle cards',dw);await until(studyReady,'shuffle completed');assert.equal(heading(),before)
  await click('Tap here to flip',dw);assert.match(face().textContent,/Answer 2/)
  await click('Mark Remembered',dw);await until(()=>module.progress.get(makeId(2))?.level==='Remembered','review rating saved')
 })
 await test('Deck modes preserve data and never mount all cards',async()=>{
  await mode('Cards');const search=dw.querySelector('input[aria-label="Search flashcards"]');setValue(search,'');await until(()=>listReady()&&cardNodes().length===40,'bounded list restored')
  assert.equal(module.kids(deck.id).length,total)
  assert.equal(module.get(makeId(5000)).name,'Edited far தமிழ்')
  assert.equal(module.get(makeId(1)).name,'Edited first தமிழ்')
  await closeActive()
 })
}finally{
 module?.db.close();dom.window.close();await rm(bundleDir,{recursive:true,force:true})
 const failed=results.filter(x=>x.status==='FAIL').length
 console.log(JSON.stringify({environment:'Actual React UI + jsdom/fake-indexeddb; synthetic origin and files only',results,passed:results.length-failed,failed},null,2))
 if(failed)process.exitCode=1
 // Application export uses 30s Blob cleanup; synthetic process can end now.
 process.exit(failed?1:0)
}
