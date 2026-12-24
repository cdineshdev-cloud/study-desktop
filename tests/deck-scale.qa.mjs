import {collectionSearchDOM} from './collection-search-helper.mjs'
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
 let deck,dw
 const total=5000,makeId=i=>'large-'+String(i).padStart(5,'0')
 const listReady=()=>dw?.querySelector('.term-scroll[aria-busy="false"]')
 const cardNodes=()=>[...dw.querySelectorAll('article[data-card-id]')]
 const cardNode=n=>dw.querySelector('article[data-card-id="'+makeId(n)+'"]')
 const mode=()=>dw.querySelector('[role=switch][aria-label="Flashcard mode"]')
 await test('Load 5,000 synthetic terms and open actual Desktop Terms file; bounded 24 mounted',async()=>{
  await until(()=>document.querySelector('#desktop .finder-desktop[role="region"]'),'desktop ready')
  deck=module.fresh('deck','','Scale Deck');await module.put(deck)
  // Fixture loader bypasses high-overhead per-record creation only. Search,
  // paging, modal Save, flip and progress preservation use actual UI/store.
  const rows=Array.from({length:total},(_,j)=>{const k=j+1;return {...module.fresh('card',deck.id,'Card '+String(k).padStart(5,'0')+' தமிழ்'),id:makeId(k),order:k,updated:1700000000000+k,answer:'Answer '+k,trick:'Memory '+k,html:k===total?'<p><strong>Unique far Tamil தமிழ் final</strong></p>':'<p>Extra '+k+'</p>'}})
  await module.db.entries.bulkPut(rows)
  const set=new Set();for(const row of rows){module.items.set(row.id,row);set.add(row.id)}module.groups.set(deck.id,set);module.changed()
  await module.rate(makeId(5000),'Remembered')
  const tile=await until(()=>button('Scale Deck.terms — Terms File'),'terms tile')
  tile.dispatchEvent(new MouseEvent('dblclick',{bubbles:true,cancelable:true,detail:2}))
  dw=await until(()=>active()?.getAttribute('aria-label')==='Scale Deck.terms'&&active(),'terms owner')
  await until(listReady,'initial page')
  assert.equal(cardNodes().length,24);assert.equal(cardNodes()[0].dataset.cardId,makeId(5000));assert.equal(cardNodes().at(-1).dataset.cardId,makeId(4977))
 })
 await test('Jump last page, bounded Tamil search and formatted Extra; manual edit keeps search',async()=>{
  const input=dw.querySelector('input[aria-label="Go to terms page"]')
  const go=button('Go to page',dw);assert.equal(go.textContent.trim(),'Go')
  assert.ok(go.getAttribute('aria-label').startsWith(go.textContent.trim()),'Voice access must match Terms Go caption')
  setValue(input,'209');await sleep(100);await click('Go to page',dw);await until(()=>cardNodes()[0]?.dataset.cardId===makeId(8),'last page')
  assert.equal(cardNodes().length,8);assert.equal(cardNodes().at(-1).dataset.cardId,makeId(1))
  const search=await collectionSearchDOM(dw,'Search terms',until)
  setValue(search,'Card 0');setValue(search,'Unique far');setValue(search,'Unique far Tamil')
  await until(()=>listReady()&&cardNodes().length===1&&cardNodes()[0].dataset.cardId===makeId(5000),'latest search result')
  await until(()=>cardNode(5000).querySelector('.term-details strong')?.textContent.includes('தமிழ்'),'formatted extra')
  assert.match(cardNode(5000).querySelector('.term-details strong').textContent,/Unique far Tamil தமிழ் final/)
  const windows=document.querySelectorAll('[data-win]').length
  await click('Edit Card 05000 தமிழ்',dw)
  const form=await until(()=>document.querySelector('dialog.term-editor-dialog[open]'),'term editor')
  setValue(form.querySelector('[aria-label="Text"]'),'Edited far தமிழ்')
  assert.equal(module.get(makeId(5000)).name,'Card 05000 தமிழ்')
  await assert.rejects(module.freezePortableSnapshot(),/unsaved/i)
  await submit('Save');await until(()=>!document.querySelector('dialog.term-editor-dialog[open]'),'saved')
  await until(()=>listReady()&&cardNodes()[0]?.querySelector('h3').textContent==='Edited far தமிழ்','search retained and title updated')
  assert.equal(document.querySelectorAll('[data-win]').length,windows)
  assert.equal(dw.querySelector('input[aria-label="Search terms"]').value,'Unique far Tamil')
  const f=await module.freezePortableSnapshot();f.release()
 })
 await test('Per-term independent flip, no body/touch accidental flips, unrelated update and edit retain active back',async()=>{
  const search=await collectionSearchDOM(dw,'Search terms',until);setValue(search,'');await until(()=>listReady()&&cardNodes().length===24,'all result page')
  mode().click()
  const paper=id=>cardNode(id)?.querySelector('.term-paper')
  await until(()=>paper(5000)?.dataset.side==='question'&&paper(4999)?.dataset.side==='question','fronts')
  paper(5000).querySelector('h3').click();assert.equal(paper(5000).dataset.side,'question')
  const flip=button('Tap here to flip Edited far தமிழ்',dw);flip.focus();assert.equal(document.activeElement,flip)
  flip.dispatchEvent(new MouseEvent('click',{bubbles:true,detail:0}))
  await until(()=>paper(5000)?.dataset.side==='answer','back')
  assert.match(paper(5000).textContent,/Memory 5000/);assert.doesNotMatch(paper(5000).textContent,/Answer 5000|Edited far|Unique far/)
  assert.equal(paper(4999).dataset.side,'question')
  const unrelated=module.fresh('note','','Unrelated');await module.put(unrelated);await sleep(100)
  assert.equal(paper(5000).dataset.side,'answer')
  await module.patch(makeId(5000),{trick:'Updated memory தமிழ்',updated:Date.now()})
  await until(()=>listReady()&&paper(5000)?.textContent.includes('Updated memory தமிழ்'),'updated back retained')
  assert.equal(paper(5000).dataset.side,'answer');assert.equal(paper(4999).dataset.side,'question')
  const start=new Event('touchstart',{bubbles:true});Object.defineProperty(start,'touches',{value:[{clientX:220,clientY:100}]});paper(4999).dispatchEvent(start)
  const end=new Event('touchend',{bubbles:true});Object.defineProperty(end,'changedTouches',{value:[{clientX:100,clientY:103}]});paper(4999).dispatchEvent(end)
  assert.equal(paper(4999).dataset.side,'question')
  await click('Tap here to flip Card 04999 தமிழ்',dw);await until(()=>paper(4999)?.dataset.side==='answer','second independent back')
  assert.equal(paper(5000).dataset.side,'answer');assert.match(paper(4999).textContent,/Memory 4999/)
  assert.equal(module.progress.get(makeId(5000))?.level,'Remembered')
 })
 await test('Normal list and storage remain bounded, old progress/history preserved',async()=>{
  mode().click();await until(()=>listReady()&&cardNodes().length===24&&cardNode(5000)?.querySelector('.term-card-head'),'bounded normal list')
  assert.equal(module.kids(deck.id).length,total)
  assert.equal(module.get(makeId(5000)).name,'Edited far தமிழ்')
  assert.equal(module.get(makeId(5000)).trick,'Updated memory தமிழ்')
  assert.equal(module.progress.get(makeId(5000))?.level,'Remembered')
  assert.ok((await module.db.history.toArray()).some(h=>h.card===makeId(5000)&&h.level==='Remembered'))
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
