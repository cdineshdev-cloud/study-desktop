import {assertCompactToolbar} from './compact-toolbar-helper.mjs'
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
 const render=(key,html)=>root.render(createElement(RichEditor,{key,initial:html,toolbarMode:key==='card'?'basic':'full',onChange:h=>latest=h}))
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
 await test('Card Extra compact controls preserve full editor schema and explicit attachments',async()=>{
  await saveAsset({id:'qa-editor-attachment',name:'qa.txt',blob:new Blob(['local-only'],{type:'application/octet-stream'})})
  latest='';render('card','<p>Extra தமிழ்</p><table><tbody><tr><th><p>Legacy table cell</p></th></tr><tr><td><p>தமிழ் table</p></td></tr></tbody></table><pre><code class="language-js">legacyCode(42)</code></pre><figure data-asset="qa-editor-attachment" data-media="file"></figure>')
  await until(()=>surface()?.textContent.includes('Extra தமிழ்'))
  const toolbar=assertCompactToolbar(document.querySelector('.rich-editor'))
  assert.equal(button('More formatting'),null);assert.equal(button('Table'),null);assert.equal(button('Attach file'),null)
  const ed=surface().editor;assert.ok(ed)
  // Real mounted compact controls, not merely icon presence. The wider
  // schema must preserve imported tables/code and attachments while editing.
  ed.commands.focus();ed.commands.setTextSelection({from:1,to:6})
  for(const label of ['Bold','Italic','Underline','Strikethrough'])await click(label)
  const setControl=async(label,value)=>{
   const el=toolbar.querySelector('[aria-label="'+label+'"]'),proto=el.tagName==='SELECT'?dom.window.HTMLSelectElement.prototype:dom.window.HTMLInputElement.prototype
   Object.getOwnPropertyDescriptor(proto,'value').set.call(el,value);el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));await sleep(60)
  }
  await setControl('Text color','#123456');await setControl('Highlight color','#abcdef')
  assert.match(ed.getHTML(),/<strong>/);assert.match(ed.getHTML(),/<em>/);assert.match(ed.getHTML(),/<u>/);assert.match(ed.getHTML(),/<s>/)
  assert.match(ed.getHTML(),/color: rgb\(18, 52, 86\)|color: #123456/i);assert.match(ed.getHTML(),/data-color="#abcdef"|background-color: rgb\(171, 205, 239\)|background-color: #abcdef/i)
  await setControl('Heading','2');assert.match(ed.getHTML(),/<h2[ >]/)
  await setControl('Heading','p');await click('Quote');assert.match(ed.getHTML(),/<blockquote>/);await click('Quote')
  await click('Checklist');assert.match(ed.getHTML(),/data-type="taskList"/);await click('Checklist')
  await click('Bullets');assert.match(ed.getHTML(),/<ul[ >]/);await click('Bullets')
  await click('Numbered list');assert.match(ed.getHTML(),/<ol[ >]/);await click('Numbered list')
  assert.match(ed.getHTML(),/Legacy table cell/);assert.match(ed.getHTML(),/legacyCode\(42\)/);assert.match(ed.getHTML(),/qa-editor-attachment/)
  ed.commands.setTextSelection(ed.state.doc.content.size-1)
  ed.commands.insertContent('<p>Extra persisted</p>')
  assert.match(latest,/qa-editor-attachment/)
  await patch(card.id,{html:latest});await flushWrites()
  const persisted=(await db.entries.get(card.id)).html
  assert.match(persisted,/Extra persisted/);assert.match(persisted,/Legacy table cell/);assert.match(persisted,/தமிழ் table/);assert.match(persisted,/legacyCode\(42\)/);assert.match(persisted,/qa-editor-attachment/)
  root.render(createElement(Rich,{html:persisted}))
  await until(()=>document.querySelector('.rich')?.textContent.includes('Extra persisted'))
  assert.ok(await until(()=>[...document.querySelectorAll('.rich a')].find(a=>a.download==='qa.txt')))
 })
 await test('Image-only binary ingress rejects spoof/paste/drop; no new URL media controls; historic media still parses',async()=>{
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
  // New audio/video/YouTube insertion is intentionally absent. Existing
  // documents still parse and preserve their historic references exactly;
  // do not click previews or contact external services.
  for(const kind of ['audio','video','youtube'])assert.equal(button('Insert '+kind+' URL'),null)
  const historical=ed.getHTML()+'<figure data-src="https://example.invalid/media.mp3" data-media="audio"></figure><figure data-src="https://example.invalid/media.mp4" data-media="video"></figure>'
  ed.commands.setContent(historical,{emitUpdate:true});await sleep(40)
  for(const kind of ['audio','video'])assert.match(ed.getHTML(),new RegExp('data-media="'+kind+'"'))
  assert.equal(surface().querySelector('audio[src],video[src],iframe'),null)
 })
 await test('Keyboard shrink in a long focused editor reveals obscured caret, not the oversized whole editor',async()=>{
  // JSDOM supplies actual mounted RichEditor, focus, selection, resize event
  // and scrollTop; only missing visual-viewport/geometry is synthetic.
  const vv=new dom.window.EventTarget();vv.height=720;vv.offsetTop=0
  const width=Object.getOwnPropertyDescriptor(window,'innerWidth'),visual=Object.getOwnPropertyDescriptor(window,'visualViewport')
  Object.defineProperty(window,'innerWidth',{configurable:true,value:390})
  Object.defineProperty(window,'visualViewport',{configurable:true,value:vv})
  const html='<p>'+('தமிழ் line '.repeat(150))+'</p>'
  try{
   render('keyboard-caret',html)
   await until(()=>surface()?.textContent.includes('தமிழ் line'))
   const el=surface(),ed=el.editor,scroller=el.parentElement
   assert.ok(scroller.classList.contains('editor-surface'))
   // A tall ProseMirror box spans the scrollport. Native nearest alignment
   // does not scroll it when both edges are outside the viewport.
   Object.defineProperty(scroller,'offsetParent',{value:document.body})
   Object.defineProperty(scroller,'clientHeight',{value:620})
   Object.defineProperty(scroller,'scrollHeight',{value:1800})
   scroller.style.overflowY='auto';scroller.scrollTop=100
   scroller.getBoundingClientRect=()=>new DOMRect(0,80,390,620)
   el.getBoundingClientRect=()=>new DOMRect(0,80-scroller.scrollTop,390,1800)
   let caretBase=690,lookups=0,wholeEditorCalls=0
   ed.view.coordsAtPos=(position)=>{lookups++;assert.equal(position,ed.state.selection.head);return {left:20,right:20,top:caretBase-scroller.scrollTop,bottom:caretBase-scroller.scrollTop+20}}
   // Focus real TipTap without altering selection; then install no-op nearest
   // model for a box already spanning its scrolling viewport.
   el.focus();await sleep(40);assert.equal(document.activeElement,el)
   const selection=ed.state.selection.toJSON(),original=ed.getHTML()
   el.scrollIntoView=()=>{wholeEditorCalls++}
   const resize=async(height)=>{vv.height=height;vv.dispatchEvent(new Event('resize'));await sleep(80)}
   vv.offsetTop=35;await resize(380)
   assert.ok(lookups>0,'focused caret checked on shrink')
   assert.ok(caretBase-scroller.scrollTop+20<=415,'hidden caret must be revealed inside offset visual viewport')
   assert.equal(wholeEditorCalls,0,'oversized whole-box nearest scroll does not reveal this caret')
   const kept=scroller.scrollTop
   await resize(720);assert.equal(scroller.scrollTop,kept,'expansion must not adjust scroll')
   caretBase=kept+200;await resize(380);assert.equal(scroller.scrollTop,kept,'visible caret must remain undisturbed')
   await resize(720);caretBase=kept-20;await resize(380)
   assert.ok(caretBase-scroller.scrollTop>=80,'caret above the scrollport must also be revealed')
   await resize(720);el.blur();scroller.scrollTop=100;caretBase=690;await resize(380)
   assert.equal(scroller.scrollTop,100,'background editor cannot scroll')
   assert.deepEqual(ed.state.selection.toJSON(),selection);assert.equal(ed.getHTML(),original)
   // Collection editors can have an outer scrollable workspace in addition
   // to the editor-surface scrollport. A middle scrollport that already fits
   // the newly revealed caret must not prevent an outer clipped one moving.
   vv.height=720
   root.render(createElement('div',{id:'qa-outer-scroll',style:{overflowY:'auto'}},createElement('div',{id:'qa-middle-scroll',style:{overflowY:'auto'}},createElement(RichEditor,{key:'nested-keyboard',initial:'<p>'+('Nested தமிழ் '.repeat(150))+'</p>',onChange:h=>latest=h}))))
   await until(()=>surface()?.textContent.includes('Nested தமிழ்'))
   const nested=surface(),nestedEditor=nested.editor,inner=nested.parentElement,middle=document.getElementById('qa-middle-scroll'),outer=document.getElementById('qa-outer-scroll')
   const geometry=(node,height,full,rect)=>{Object.defineProperty(node,'clientHeight',{value:height});Object.defineProperty(node,'scrollHeight',{value:full});node.getBoundingClientRect=rect}
   Object.defineProperty(inner,'offsetParent',{value:document.body});inner.style.overflowY='auto';inner.scrollTop=100;middle.scrollTop=20;outer.scrollTop=0
   geometry(outer,250,1200,()=>new DOMRect(0,80,390,250))
   geometry(middle,600,1200,()=>new DOMRect(0,100-outer.scrollTop,390,600))
   geometry(inner,620,1800,()=>new DOMRect(0,100-middle.scrollTop-outer.scrollTop,390,620))
   nested.getBoundingClientRect=()=>new DOMRect(0,100-inner.scrollTop-middle.scrollTop-outer.scrollTop,390,1800)
   const nestedCaretTop=()=>710-inner.scrollTop-middle.scrollTop-outer.scrollTop
   nestedEditor.view.coordsAtPos=()=>({left:20,right:20,top:nestedCaretTop(),bottom:nestedCaretTop()+20})
   nested.focus();await sleep(40);assert.equal(document.activeElement,nested)
   inner.scrollTop=100;middle.scrollTop=20;outer.scrollTop=0 // reset simulated geometry after native focus scroll
   const nestedSelection=nestedEditor.state.selection.toJSON(),nestedHTML=nestedEditor.getHTML()
   nested.scrollIntoView=()=>{}
   await resize(720)
   assert.equal(outer.scrollTop,0,'outer clipping without keyboard shrink must not scroll')
   await resize(380)
   assert.equal(middle.scrollTop,20,'already visible middle scrollport remains unchanged')
   assert.ok(inner.scrollTop>100,'inner scrollport reveals caret in visual viewport')
   assert.ok(outer.scrollTop>0&&nestedCaretTop()+20<=330,'outer scrollport must reveal caret despite fitting middle scrollport')
   assert.deepEqual(nestedEditor.state.selection.toJSON(),nestedSelection);assert.equal(nestedEditor.getHTML(),nestedHTML)
  }finally{
   root.render(null);await sleep(60)
   if(width)Object.defineProperty(window,'innerWidth',width);else delete window.innerWidth
   if(visual)Object.defineProperty(window,'visualViewport',visual);else delete window.visualViewport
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
