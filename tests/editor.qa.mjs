/** Focused shared TipTap editor and autosave simulation. See tests/README.md. */
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {resolve,join,dirname} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {build} from 'esbuild'
import {pngFixture} from './webp-ui-fixture.mjs'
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
const bundleDir=await mkdtemp(join(tmpdir(),'study-editor-qa-'))
const checkout=resolve(dirname(fileURLToPath(import.meta.url)),'..')
const target=join(bundleDir,'app.mjs')
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
const until=async(fn,ms=15000)=>{const start=Date.now();while(Date.now()-start<ms){const result=fn();if(result)return result;await sleep(20)}throw Error('Timed out waiting for condition')}
let module,root
const results=[]
async function test(name,fn){console.log('RUN',name);try{await fn();results.push({name,status:'PASS'})}catch(e){results.push({name,status:'FAIL',error:e.stack||String(e)})}}
try{
 console.log('Bundling shared editor')
 await build({stdin:{contents:"export {default as RichEditor} from './src/shared/editor/editor';export {Rich} from './src/shared/common';export * from './src/storage/store';export {createRoot} from 'react-dom/client';export {createElement} from 'react';",resolveDir:checkout,loader:'tsx',sourcefile:'qa-entry.tsx'},platform:'node',format:'esm',bundle:true,outfile:target,jsx:'automatic',logLevel:'error'})
 module=await import(pathToFileURL(target).href)
 const {createRoot,createElement,RichEditor,Rich,put,fresh,db,patch,flushWrites,get,saveAsset,makeBackup}=module
 await module.init()
 const note= fresh('note','','Note QA');const deck=fresh('deck','','Deck QA');const card=fresh('card',deck.id,'Card QA')
 const initial='<p>தமிழ் <strong>bold</strong></p><pre><code class="language-js">let x = &lt;2;\n  next()</code></pre><figure data-src="https://www.youtube.com/watch?v=abcdefghijk" data-media="youtube"></figure>'
 await put({...note,html:initial},deck,card)
 root=createRoot(document.getElementById('root'))
 let latest=''
 const render=(key,html)=>root.render(createElement(RichEditor,{key,initial:html,onChange:h=>latest=h}))
 const button=label=>document.querySelector('button[aria-label="'+label+'"]')
 const surface=()=>document.querySelector('.editor.tiptap[contenteditable="true"]')
 const click=async label=>{const b=await until(()=>{const el=button(label);return el&&!el.disabled&&el});b.dispatchEvent(new MouseEvent('mousedown',{bubbles:true,cancelable:true}));b.click();await sleep(40)}
 const selectText=async()=>{const el=surface(),first=el?.querySelector('p');assert.ok(first);const range=document.createRange();range.selectNodeContents(first);const sel=window.getSelection();sel.removeAllRanges();sel.addRange(range);el.focus();document.dispatchEvent(new Event('selectionchange'));await sleep(100)}
 await test('Shared editor mounts and accepts Tamil, code and safe explicit media preview',async()=>{
  render('note',get(note.id).html)
  await until(surface)
  assert.match(surface().textContent,/தமிழ்/)
  assert.match(surface().querySelector('pre').textContent,/let x = <2;\n  next\(\)/)
  assert.ok(surface().querySelector('figure'))
  assert.equal(surface().querySelector('iframe'),null)
  assert.ok([...surface().querySelectorAll('button')].some(x=>x.textContent.includes('Preview YouTube')))
  assert.ok(button('Bold'));assert.ok(button('Checklist'))
 })
 await test('Actual TipTap transaction, toolbar formatting and DOM editor persistence',async()=>{
  // Tiptap exposes its instance on view DOM for integration tooling; use real transactions
  // rather than manually replacing rendered HTML. No mock editor is substituted.
  const ed=surface().editor
  assert.ok(ed,'TipTap DOM must contain actual Editor instance')
  ed.commands.setContent('<p>தமிழ் QA multiline</p><p>Second line</p>',{emitUpdate:true,parseOptions:{preserveWhitespace:'full'}})
  ed.commands.focus();await sleep(100);ed.commands.setTextSelection({from:1,to:7});await sleep(100)
  assert.equal(ed.state.selection.from,1);assert.equal(ed.state.selection.to,7)
  await click('Bold')
  assert.match(latest,/<strong>தமிழ்/)
  await click('More formatting');assert.ok(button('Table'));assert.equal(button('Attach file'),null);assert.ok(button('Insert image'))
  ed.commands.setTextSelection(ed.state.doc.content.size-1)
  await click('Table')
  assert.match(latest,/<table(?: |>)/)
  await patch(note.id,{html:latest});await flushWrites()
  assert.equal((await db.entries.get(note.id)).html,module.clean(latest))
  render('reopen',get(note.id).html)
  await until(()=>surface()?.querySelector('table'))
  assert.match(surface().textContent,/தமிழ்/)
 })
 await test('Card Extra reuses full editor and explicit attachments are persisted',async()=>{
  await saveAsset({id:'qa-editor-attachment',name:'qa.txt',blob:new Blob(['local-only'],{type:'application/octet-stream'})})
  latest='';render('card','<p>Extra தமிழ்</p><figure data-asset="qa-editor-attachment" data-media="file"></figure>')
  await until(()=>surface()?.textContent.includes('Extra தமிழ்'))
  assert.ok(button('Bold'));assert.ok(button('Checklist'));await click('More formatting');assert.ok(button('Table'));assert.equal(button('Attach file'),null);assert.ok(button('Insert image'))
  const ed=surface().editor;assert.ok(ed)
  ed.commands.insertContent('<p>Extra persisted</p>')
  assert.match(latest,/qa-editor-attachment/)
  await patch(card.id,{html:latest});await flushWrites()
  const persisted=(await db.entries.get(card.id)).html
  assert.match(persisted,/Extra persisted/)
  root.render(createElement(Rich,{html:persisted}))
  await until(()=>document.querySelector('.rich')?.textContent.includes('Extra persisted'))
  assert.ok(await until(()=>[...document.querySelectorAll('.rich a')].find(a=>a.download==='qa.txt')))
 })
 await test('Image-only binary ingress rejects spoof/paste/drop before staging; URL media remains explicit',async()=>{
  const png=pngFixture(),calls=[],initial='<p>Keep தமிழ் text</p>'
  const before=await db.assets.count()
  root.render(createElement(RichEditor,{key:'image-only',initial,onChange:h=>latest=h,storeAttachment:async(file,image,quality)=>{calls.push({file,image,quality});return 'qa-stage-image'},resolveAttachment:async()=>undefined}))
  await until(()=>surface()?.textContent.includes('Keep தமிழ் text'));const ed=surface().editor
  const original=ed.getHTML(),shell=document.querySelector('.editor-surface')
  const reject=async(run)=>{document.getElementById('toast').textContent='';run();await until(()=>document.getElementById('toast').textContent.includes('Nothing was saved.'));await until(()=>!shell.closest('.rich-editor').hasAttribute('data-attachment-busy'));assert.equal(calls.length,0);assert.equal(ed.getHTML(),original);assert.equal(await db.assets.count(),before);assert.equal(document.querySelector('dialog[open]'),null)}
  await reject(()=>shell.dispatchEvent(new CustomEvent('choose-study-image',{detail:new File(['ID3sample'],'spoof.png',{type:'image/png'})})))
  // JSDOM has no native OS hit testing. ProseMirror's real drop handler still
  // runs; supply only the missing geometry result for the isolated fixture.
  ed.view.posAtCoords=()=>({pos:1,inside:-1})
  for(const [event,property,name,mime] of [['paste','clipboardData','sample.mp3','audio/mpeg'],['drop','dataTransfer','sample.mp4','video/mp4']]){
   await reject(()=>{const e=new Event(event,{bubbles:true,cancelable:true});Object.defineProperty(e,property,{value:{files:[new File(['not image'],name,{type:mime})],getData:()=>'',types:['Files']}});surface().dispatchEvent(e)})
  }
  // Actual verified image conversion is independently covered by the
  // attachment-original and notes collection tests using the pinned WASM codec.
  shell.dispatchEvent(new CustomEvent('insert-study-file',{detail:new File([png],'valid-image.png',{type:'image/png'})}))
  await until(()=>calls.length===1&&ed.getHTML().includes('qa-stage-image'));assert.equal(calls[0].image,true);assert.equal(calls[0].quality,'compressed');assert.match(ed.getHTML(),/data-media="image"/);assert.equal(await db.assets.count(),before)
  await click('More formatting');assert.equal(button('Attach file'),null)
  for(const kind of ['audio','video']){
   await click('Insert '+kind+' URL')
   const dialog=await until(()=>document.querySelector('dialog[open]'));assert.match(dialog.getAttribute('aria-label'),/URL/)
   const input=dialog.querySelector('input[type=url]');assert.ok(input);input.value='https://example.invalid/media.'+(kind==='audio'?'mp3':'mp4')
   const submit=[...dialog.querySelectorAll('button')].find(b=>b.textContent==='Insert');submit.click();await until(()=>!dialog.isConnected)
   assert.match(ed.getHTML(),new RegExp('data-media="'+kind+'"'));assert.equal(surface().querySelector('audio[src],video[src],iframe'),null)
  }
 })
 await test('Simulated quota/write exception retains draft for backup and retries safely',async()=>{
  const original=db.entries.put
  db.entries.put=function(){throw new DOMException('Synthetic quota failure','QuotaExceededError')}
  try{await assert.rejects(()=>patch(card.id,{answer:'Recoverable QA answer'}))}
  finally{db.entries.put=original}
  await assert.rejects(()=>flushWrites())
  assert.notEqual(get(card.id).answer,'Recoverable QA answer')
  const backup=await makeBackup()
  assert.equal(backup.entries.find(x=>x.id===card.id).answer,'Recoverable QA answer')
  await patch(card.id,{trick:'Retry preserved'})
  await flushWrites()
  assert.equal((await db.entries.get(card.id)).answer,'Recoverable QA answer')
  assert.equal((await db.entries.get(card.id)).trick,'Retry preserved')
 })
}finally{
 root?.unmount();module?.db.close();dom.window.close();await rm(bundleDir,{recursive:true,force:true})
 const failed=results.filter(x=>x.status==='FAIL').length
 console.log(JSON.stringify({environment:'Node/jsdom/fake IDB; real TipTap module, no real browser or device',results,passed:results.length-failed,failed},null,2))
 if(failed)process.exitCode=1
}
