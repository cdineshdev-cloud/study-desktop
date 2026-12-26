/** Regression: mounted editors, external clipboard styles and stale async operations. Synthetic jsdom and isolated IndexedDB only, not native OS selection proof. */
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
set('ClipboardEvent',class extends dom.window.Event{constructor(type,opts){super(type,opts)}})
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
 await build({stdin:{contents:"export {default as RichEditor} from './src/shared/editor/editor';export {StickyFormat} from './src/features/sticky/sticky-collection';export * from './src/desktop/clipboard';export {Rich} from './src/shared/common';export * from './src/storage/store';export {createRoot} from 'react-dom/client';export {createElement} from 'react';",resolveDir:checkout,loader:'tsx',sourcefile:'qa-entry.tsx'},platform:'node',format:'esm',bundle:true,outfile:target,jsx:'automatic',logLevel:'error'})
 module=await import(pathToFileURL(target).href)
 const {createRoot,createElement,RichEditor,StickyFormat,Rich,put,fresh,db,patch,flushWrites,get,saveAsset,makeBackup}=module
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



 const notes=async(key,html,props={})=>{root.render(createElement(RichEditor,{key,initial:html,toolbarMode:'notes',onChange:h=>latest=h,...props}));return await until(()=>surface()?.textContent.includes(html.replace(/<[^>]*>/g,''))&&surface())}
 const marksFor=(ed,token)=>{const rows=[];ed.state.doc.descendants(n=>{if(n.isText&&n.text.includes(token))rows.push(n.marks.map(m=>m.type.name))});assert.equal(rows.length,1,token+' exact unique text run '+JSON.stringify(rows));return rows[0]}
 const position=async(ed,from,to)=>{ed.commands.setTextSelection({from,to});await sleep(50);assert.equal(ed.state.selection.from,from);assert.equal(ed.state.selection.to,to)}
 const pasteEvent=(html,text='',files=[])=>{const ev=new Event('paste',{cancelable:true});Object.defineProperty(ev,'clipboardData',{value:{files,getData:kind=>kind==='text/html'?html:kind==='text/plain'?text:''}});return ev}
 await test('External CSS emphasis and explicit normal weight canonicalize to true PM marks',async()=>{
  const el=await notes('canonical','<p>Base</p>'),ed=el.editor;ed.commands.focus('end');await sleep(80)
  const css='<p><span style="font-weight:700">CSSBold</span> <span style="font-weight:500">Medium500</span> <span style="font-weight:600">Semibold600</span> <span style="font-style:italic">CSSItalic</span> <span style="text-decoration:underline line-through">CSSDecor</span> <strong>SemanticBold</strong> <b style="font-weight:normal">ExplicitNormal</b> <strong>OuterBefore <span style="font-weight:400">InnerNormal</span> OuterAfter</strong></p>'
  assert.equal(ed.view.pasteHTML(css,pasteEvent(css,'CSSBold Medium500 Semibold600 CSSItalic CSSDecor SemanticBold ExplicitNormal OuterBefore InnerNormal OuterAfter')),true)
  const observed=Object.fromEntries(['CSSBold','Medium500','Semibold600','CSSItalic','CSSDecor','SemanticBold','ExplicitNormal','OuterBefore','InnerNormal','OuterAfter'].map(t=>[t,marksFor(ed,t)]))
  console.log('CANONICAL_MARKS',JSON.stringify({observed,html:ed.getHTML()}))
  assert.ok(observed.CSSBold.includes('bold'),'CSS bold must survive')
  assert.ok(!observed.Medium500.includes('bold')&&observed.Semibold600.includes('bold'),'500 medium remains plain; 600 semibold is canonical bold')
  assert.ok(observed.CSSItalic.includes('italic'),'CSS italic must survive')
  assert.ok(observed.CSSDecor.includes('underline')&&observed.CSSDecor.includes('strike'),'CSS underline and strike must both survive')
  assert.ok(observed.SemanticBold.includes('bold'))
  assert.ok(!observed.ExplicitNormal.includes('bold'),'Explicit normal override must not become bold')
  assert.ok(observed.OuterBefore.includes('bold')&&observed.OuterAfter.includes('bold')&&!observed.InnerNormal.includes('bold'),'Nested numeric normal override resets only its own text')
 })
 await test('Delayed clipboard Paste rejects new selection and ABA even if range returns unchanged',async()=>{
  const el=await notes('delay','<p>Alpha Beta Gamma</p>'),ed=el.editor;ed.commands.focus();await sleep(80)
  let release
  Object.defineProperty(navigator,'clipboard',{configurable:true,value:{readText:()=>new Promise(r=>release=r)}})
  const before=ed.getHTML()
  await position(ed,1,6);await click('Paste text');await until(()=>release)
  el.dispatchEvent(new Event('pointerdown',{bubbles:true,cancelable:true}));await position(ed,7,11)
  release('STALE_DIFFERENT');release=undefined;await sleep(150)
  assert.equal(ed.getHTML(),before,'Different selection must reject old paste')
  await position(ed,1,6);await click('Paste text');await until(()=>release)
  el.dispatchEvent(new Event('pointerdown',{bubbles:true,cancelable:true}));await position(ed,7,11)
  el.dispatchEvent(new Event('pointerdown',{bubbles:true,cancelable:true}));await position(ed,1,6)
  release('STALE_ABA');release=undefined;await sleep(150)
  console.log('ABA_RESULT',JSON.stringify({before,after:ed.getHTML()}))
  assert.equal(ed.getHTML(),before,'New A→B→A gesture invalidates old asynchronous paste')
  // Positive control: deliberate fresh paste into exact current selection.
  await position(ed,7,11);await click('Paste text');await until(()=>release);release('FRESH');await sleep(150)
  assert.match(ed.getHTML(),/<p>Alpha FRESH Gamma<\/p>/)
 })
 await test('Restricted HTML-only quoted-caption attachment cannot delete selected existing text',async()=>{
  const el=await notes('restricted','<p>Preserve selected text</p>',{toolbarMode:'basic',allowImages:false}),ed=el.editor
  ed.commands.focus();await sleep(80);await position(ed,1,9)
  const tricky='<figure data-caption="a>b" data-asset="forbidden" data-media="image"></figure>'
  const retained=ed.getHTML();ed.view.pasteHTML(tricky,pasteEvent(tricky));await sleep(50)
  console.log('RESTRICTED_QUOTED_RESULT',JSON.stringify({before:retained,after:ed.getHTML()}))
  assert.equal(ed.getHTML(),retained)
 })
 await test('Audio/video/iframe-only external clipboard cannot delete selected Notes text or introduce new media',async()=>{
  const el=await notes('unsupported','<p>Keep Notes selection safe</p><figure data-src="https://example.invalid/old.mp3" data-media="audio"></figure>'),ed=el.editor
  ed.commands.focus();await sleep(80);await position(ed,1,9)
  const retained=ed.getHTML()
  for(const html of ['<figure data-caption="a>b" data-src="https://example.invalid/new.mp3" data-media="audio"></figure>','<video src="https://example.invalid/new.mp4"></video>','<iframe src="https://example.invalid/embed"></iframe>']){
   ed.view.pasteHTML(html,pasteEvent(html));await sleep(50);assert.equal(ed.getHTML(),retained)
  }
  await position(ed,1,9)
  const mixed='<p><strong>Allowed text</strong></p><figure data-src="https://example.invalid/new.mp4" data-media="video"></figure>'
  ed.view.pasteHTML(mixed,pasteEvent(mixed,'Allowed text'));await sleep(50)
  assert.match(ed.getHTML(),/<strong>Allowed text<\/strong>/)
  assert.match(ed.getHTML(),/https:\/\/example\.invalid\/old\.mp3/)
  assert.doesNotMatch(ed.getHTML(),/new\.mp[34]|example\.invalid\/embed/)
  // A forbidden binary must not swallow otherwise usable rich content.
  const audio=new File([new Uint8Array([73,68,51])],'forbidden.mp3',{type:'audio/mpeg'}),beforeAssets=await db.assets.count()
  ed.commands.setContent('<p>Alpha Beta Gamma</p>');await position(ed,1,6)
  ed.view.pasteHTML(mixed,pasteEvent(mixed,'Allowed text',[audio]));await sleep(80)
  assert.equal(ed.getHTML(),'<p><strong>Allowed text</strong> Beta Gamma</p>')
  assert.doesNotMatch(ed.getHTML(),/new\.mp[34]|forbidden\.mp3/)
  ed.commands.setContent('<p>Delta Beta Gamma</p>');await position(ed,1,6)
  const valid='<p><strong>PlainBinarySafe</strong></p>';ed.view.pasteHTML(valid,pasteEvent(valid,'PlainBinarySafe',[audio]));await sleep(80)
  assert.equal(ed.getHTML(),'<p><strong>PlainBinarySafe</strong> Beta Gamma</p>')
  assert.equal(await db.assets.count(),beforeAssets)

 })
 await test('Quick/linked Sticky rich clipboard preserves approved emphasis and ignores forbidden media',async()=>{
  root.render(createElement(StickyFormat,{initial:'<p>Sticky base</p>',disabled:false,onChange:h=>latest=h}))
  const el=await until(()=>document.querySelector('.sticky-collection-editor.tiptap')),ed=el.editor
  ed.commands.focus('end');await sleep(80)
  const html='<p><strong>StickySemantic</strong> <span style="font-weight:700">StickyCSS</span></p>'
  ed.view.pasteHTML(html,pasteEvent(html,'StickySemantic StickyCSS'));await sleep(80)
  const observed={semantic:marksFor(ed,'StickySemantic'),css:marksFor(ed,'StickyCSS')}
  console.log('STICKY_RICH_MARKS',JSON.stringify({observed,html:ed.getHTML()}))
  assert.ok(observed.semantic.includes('bold'),'Sticky semantic bold survives rich paste')
  assert.ok(observed.css.includes('bold'),'Sticky CSS bold survives rich paste')
  const before=ed.getHTML();await position(ed,1,7);const img='<figure data-caption="a>b" data-asset="forbidden" data-media="image"></figure>';ed.view.pasteHTML(img,pasteEvent(img));await sleep(50);assert.equal(ed.getHTML(),before)
 })
 await test('Safe canonical mark projection preserves emphasis but strips active/remote attributes',async()=>{
  const el=await notes('security','<p>Safe base</p>'),ed=el.editor;ed.commands.focus('end');await sleep(80)
  const html='<p><span style="font-weight:700;background-image:url(https://example.invalid/pixel);position:fixed" onclick="unsafe()">SafeBold</span> <a href="javascript:alert(1)">UnsafeLink</a><script>DO_NOT_PASTE</script><img src="https://example.invalid/pixel" onerror="unsafe()"></p>'
  ed.view.pasteHTML(html,pasteEvent(html,'SafeBold UnsafeLink'))
  const actual=ed.getHTML();console.log('SAFE_CANONICAL_RESULT',actual)
  assert.ok(marksFor(ed,'SafeBold').includes('bold'));assert.doesNotMatch(actual,/javascript:|onclick|onerror|background-image|position:|example\.invalid|<script|DO_NOT_PASTE/i)
 })
 await test('Restricted mixed valid text plus empty attachment ref never creates unsupported media node',async()=>{
  const el=await notes('emptyref','<p>Base</p>',{toolbarMode:'basic',allowImages:false}),ed=el.editor;ed.commands.focus('end');await sleep(80)
  const html='<p><strong>Allowed</strong></p><figure data-asset="" data-media="image"></figure>'
  ed.view.pasteHTML(html,pasteEvent(html,'Allowed'));await sleep(50)
  const media=[];ed.state.doc.descendants(n=>{if(n.type.name==='media')media.push(n.attrs)})
  console.log('EMPTY_REF_RESULT',JSON.stringify({html:ed.getHTML(),media}))
  assert.match(ed.getHTML(),/<strong>Allowed<\/strong>/);assert.deepEqual(media,[])
 })
 await test('Successful empty OS clipboard read never auto-pastes previous Study history',async()=>{
  const el=await notes('emptyos','<p>Alpha Beta Gamma</p>'),ed=el.editor;ed.commands.focus();await sleep(80)
  module.copyText('STALE_HISTORY')
  Object.defineProperty(navigator,'clipboard',{configurable:true,value:{readText:async()=>''}})
  await position(ed,1,6);const before=ed.getHTML();await click('Paste text');await sleep(100)
  console.log('EMPTY_OS_PASTE_RESULT',JSON.stringify({before,after:ed.getHTML()}))
  assert.equal(ed.getHTML(),before)
 })
 await test('Delayed denied OS clipboard does not consume newer background Study history',async()=>{
 const el=await notes('fallback','<p>Delta Beta Gamma</p>'),ed=el.editor;ed.commands.focus();await sleep(80)
 module.copyText('FIRST_HISTORY')
 let decline
 Object.defineProperty(navigator,'clipboard',{configurable:true,value:{readText:()=>new Promise((r,j)=>decline=j)}})
 await position(ed,1,6);const before=ed.getHTML();await click('Paste text');await until(()=>decline)
 module.copyText('NEW_BACKGROUND_HISTORY')
 decline(Error('denied'));await sleep(100)
 console.log('CHANGED_FALLBACK_RESULT',JSON.stringify({before,after:ed.getHTML()}))
 assert.equal(ed.getHTML(),before,'New clipboard history must not be consumed by an old pending request')
 })
 await test('Explicit fallback still works for unchanged history on denied or unavailable OS clipboard',async()=>{
  const el=await notes('fallback-positive','<p>Alpha Beta Gamma</p>'),ed=el.editor;ed.commands.focus();await sleep(80)
  module.copyText('DENIED_FALLBACK')
  Object.defineProperty(navigator,'clipboard',{configurable:true,value:{readText:async()=>{throw Error('denied')}}})
  await position(ed,1,6);await click('Paste text');await sleep(100)
  assert.equal(ed.getHTML(),'<p>DENIED_FALLBACK Beta Gamma</p>')
  module.copyText('NO_API_FALLBACK')
  Object.defineProperty(navigator,'clipboard',{configurable:true,value:{}})
  await position(ed,1,16);await click('Paste text');await sleep(100)
  assert.equal(ed.getHTML(),'<p>NO_API_FALLBACK Beta Gamma</p>')
 })
}finally{root?.unmount();module?.db?.close();dom.window.close();await rm(bundleDir,{recursive:true,force:true})}
console.log(JSON.stringify(results,null,2));process.exit(results.every(r=>r.status==='PASS')?0:1)
