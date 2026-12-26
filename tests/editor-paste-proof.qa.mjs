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

 await test('Actual internal clipboard slice preserves black/white and highlight; external theme decorations removed',async()=>{
  render('note','<p>Paste base</p>')
  const el=await until(surface),ed=el.editor,literal=' authored-white-highlight'
  ed.commands.focus('end');ed.commands.insertContent({type:'text',text:literal,marks:[{type:'textStyle',attrs:{color:'#ffffff'}},{type:'highlight',attrs:{color:'#ffb3b3'}}]})
  const end=ed.state.selection.to
  ed.commands.setTextSelection({from:end-literal.length,to:end})
  const copied=ed.view.serializeForClipboard(ed.state.selection.content()).dom.innerHTML
  console.log('Internal serialized HTML',copied)
  assert.match(copied,/data-pm-slice=/)
  assert.match(module.clean(copied),/data-pm-slice=/)
  ed.commands.setTextSelection(end)
  assert.equal(ed.view.pasteHTML(copied),true)
  const matching=[];ed.state.doc.descendants(node=>{if(node.isText&&node.text.includes('authored-white-highlight'))matching.push({text:node.text,marks:node.marks.map(m=>({type:m.type.name,attrs:m.attrs}))})})
  assert.equal(matching.map(m=>m.text).join('').match(/authored-white-highlight/g)?.length,2)
  assert.ok(matching.every(m=>m.marks.some(mark=>mark.type==='textStyle'&&/^(?:#ffffff|rgb\(255, 255, 255\))$/i.test(mark.attrs.color))&&m.marks.some(mark=>mark.type==='highlight'&&/^(?:#ffb3b3|rgb\(255, 179, 179\))$/i.test(mark.attrs.color))),JSON.stringify(matching))
  ed.commands.focus('end')
  assert.equal(ed.view.pasteHTML('<p style="font-family:serif;background-color:#fefefe"><span style="color:#000;background-color:#fff">external-neutral</span> <span style="color:#c62828">external-red</span> <mark data-color="#fff090" style="background-color:#fff090">external-mark</mark></p>'),true)
  const external=[];ed.state.doc.descendants(node=>{if(node.isText&&node.text.includes('external-'))external.push({text:node.text,marks:node.marks.map(m=>({type:m.type.name,attrs:m.attrs}))})})
  console.log('Actual external paste marks',JSON.stringify(external))
  const neutral=external.find(m=>m.text.includes('external-neutral')),red=external.find(m=>m.text.includes('external-red')),mark=external.find(m=>m.text.includes('external-mark'))
  assert.ok(neutral&&neutral.marks.length===0,JSON.stringify(external))
  assert.ok(red?.marks.some(m=>m.type==='textStyle'&&m.attrs.color),JSON.stringify(external))
  assert.ok(mark?.marks.some(m=>m.type==='highlight'),JSON.stringify(external))
 })

 await test('Malformed or forged ProseMirror slice metadata falls back to safe HTML without losing text',async()=>{
  render('malformed-slices','<p>Preserve தமிழ் anchor</p>')
  const el=await until(()=>surface()?.textContent.includes('Preserve தமிழ் anchor')&&surface()),ed=el.editor
  const values=['1 1 null','1 1 {}','1 1 ["paragraph"]','1 1 ["constructor",null]','1 1 ["__proto__",null]','1 1 ["paragraph",{"__proto__":{"polluted":true}}]','1 1 [','999999999999999999999999 1 []','1 1 -99 []']
  for(const value of values){
   ed.commands.setContent('<p>Preserve தமிழ் anchor</p>')
   ed.commands.focus('end')
   const fragment=document.createElement('p');fragment.setAttribute('data-pm-slice',value)
   fragment.innerHTML='<span style="font-weight:700;color:#ffffff">Safe தமிழ் text</span>'
   assert.equal(ed.view.pasteHTML(fragment.outerHTML),true)
   const actual=ed.getHTML()
   assert.match(ed.state.doc.textContent,/Preserve தமிழ் anchor/)
   assert.match(actual,/<strong>Safe தமிழ் text<\/strong>/,value)
   assert.doesNotMatch(actual,/data-pm-slice|color:\s*(?:#ffffff|rgb\(255, 255, 255\))/i)
   assert.equal(Object.prototype.polluted,undefined)
   console.log('MALFORMED_SLICE_SAFE',JSON.stringify({value,actual}))
  }
  ed.commands.setContent('<p>Preserve தமிழ் anchor</p>')
  ed.commands.focus('end')
  assert.equal(ed.view.pasteHTML('<p data-pm-slice="1 1 -1 []"><strong>First safe sibling</strong></p><p>Second safe sibling தமிழ்</p>'),true)
  assert.match(ed.state.doc.textContent,/First safe sibling/)
  assert.match(ed.state.doc.textContent,/Second safe sibling தமிழ்/)
  console.log('MALFORMED_WRAPPER_PRESERVES_SIBLINGS',ed.getHTML())
 })

 await test('Restricted editor mixed native clipboard preserves rich/plain text but never ingests binary',async()=>{
  const calls=[],plainCalls=[],before=await db.assets.count(),initial='<p>Keep தமிழ் base</p><figure data-asset="legacy-saved" data-media="image"></figure>'
  root.render(createElement(RichEditor,{key:'restricted',initial,toolbarMode:'basic',allowImages:false,onChange:h=>latest=h,onPlainTextPaste:t=>plainCalls.push(t),storeAttachment:async(...args)=>{calls.push(args);return 'unexpected-new-asset'}}))
  const el=await until(()=>surface()?.textContent.includes('Keep தமிழ் base')&&surface()),ed=el.editor
  const png=pngFixture(),file=new File([png],'synthetic.png',{type:'image/png'})
  const event=(html,text,files=[file])=>{const e=new Event('paste',{cancelable:true});Object.defineProperty(e,'clipboardData',{value:{files,getData:type=>type==='text/html'?html:type==='text/plain'?text:''}});return e}
  const html='<p><strong>mixed தமிழ்</strong> <mark data-color="#fff090" style="background-color:#fff090">marked</mark></p><figure data-asset="new-forbidden" data-media="image"></figure>'
  ed.commands.setTextSelection(ed.state.doc.child(0).nodeSize-1)
  assert.equal(ed.view.pasteHTML(html,event(html,'mixed தமிழ் marked')),true)
  // Exact text/marks from PM's sanitized rich paste; no inserted media node.
  const rich=[];ed.state.doc.descendants(node=>{if(node.isText&&(/mixed தமிழ்|marked/.test(node.text)))rich.push({text:node.text,marks:node.marks.map(m=>m.type.name)})})
  assert.deepEqual(rich,[{text:'mixed தமிழ்',marks:['bold']},{text:'marked',marks:['highlight']}])
  const assets=()=>{const ids=[];ed.state.doc.descendants(node=>{if(node.type.name==='media')ids.push(node.attrs.asset)});return ids}
  assert.deepEqual(assets(),['legacy-saved'])
  assert.deepEqual(plainCalls,['mixed தமிழ் marked'])
  const bad='<img src="https://example.invalid/no.png"><figure data-asset="forbidden" data-media="image"></figure>'
  ed.commands.setTextSelection(ed.state.doc.child(0).nodeSize-1)
  assert.equal(ed.view.pasteHTML(bad,event(bad,'fallback தமிழ்')),true)
  assert.match(ed.state.doc.textContent,/fallback தமிழ்/)
  assert.deepEqual(plainCalls,['mixed தமிழ் marked','fallback தமிழ்'])
  const preserved=ed.getHTML()
  ed.commands.setTextSelection({from:1,to:5})
  assert.equal(ed.view.pasteHTML(bad,event(bad,'')),true)
  assert.equal(ed.getHTML(),preserved,'Pure binary paste must not delete the selected existing text')
  assert.match(document.getElementById('toast').textContent,/Images are not available/)
  assert.equal(ed.view.pasteHTML(bad,event(bad,'',[])),true)
  assert.equal(ed.getHTML(),preserved,'Image-only HTML paste must not delete the selected existing text')
  const drop=ed.view.someProp('handleDrop',f=>f(ed.view,{dataTransfer:{files:[file]}},undefined,false))
  assert.equal(drop,true)
  await sleep(150)
  assert.equal(ed.getHTML(),preserved);assert.deepEqual(calls,[]);assert.deepEqual(assets(),['legacy-saved']);assert.equal(await db.assets.count(),before)
  assert.equal(document.querySelector('.rich-editor').hasAttribute('data-attachment-busy'),false)
 })

 await test('New focused TipTap caret supersedes older held toolbar selection',async()=>{
  render('new-selection','<p>தமிழ் QA multiline</p><p>Second line</p>')
  const el=await until(()=>surface()?.textContent.includes('QA multiline')&&surface()),ed=el.editor
  ed.commands.focus();await sleep(100);ed.commands.setTextSelection({from:1,to:7});await sleep(100)
  assert.equal(ed.state.selection.from,1);assert.equal(ed.state.selection.to,7)
  await click('Bold');assert.match(ed.getHTML(),/<strong>தமிழ்/)
  await click('More formatting')
  const expected=ed.state.doc.textContent
  ed.commands.setTextSelection(ed.state.doc.content.size-1)
  await click('Table')
  assert.equal(ed.state.doc.textContent,expected,'Table insertion at newer caret must retain previously selected Tamil')
  assert.match(ed.getHTML(),/<strong>தமிழ்/)
  assert.match(ed.getHTML(),/<table(?: |>)/)
 })
}finally{root?.unmount();module?.db.close();dom.window.close();await rm(bundleDir,{recursive:true,force:true})}
console.log(JSON.stringify(results,null,2));process.exit(results.every(r=>r.status==='PASS')?0:1)
