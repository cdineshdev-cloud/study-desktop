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


 const cloneHtml=html=>{const t=document.createElement('template');t.innerHTML=html;return t}
 const marker=html=>cloneHtml(html).content.querySelector('[data-pm-slice]')?.getAttribute('data-pm-slice')
 const sanitized=(ed,html)=>{let output;ed.view.someProp('transformPastedHTML',fn=>{output=fn(html,ed.view);return true});return output}
 const selectionPos=(ed,word)=>{let ret;ed.state.doc.descendants((node,p)=>{if(node.isText&&node.text.includes(word))ret=p+node.text.indexOf(word)});assert.ok(Number.isInteger(ret),word);return ret}
 const pasteAtEnd=async(ed,html)=>{ed.commands.setTextSelection(ed.state.doc.content.size-1);assert.equal(ed.view.pasteHTML(html,pasteEvent(html)),true);await sleep(50);return ed.getHTML()}
 const verifyInternal=async(ed,label)=>{
 const serialized=ed.view.serializeForClipboard(ed.state.selection.content()).dom.innerHTML
 assert.ok(marker(serialized),label+' genuine serializer marker')
 const cleaned=sanitized(ed,serialized);console.log('INTERNAL_SLICE',label,JSON.stringify({marker:marker(serialized),sanitizedMarker:marker(cleaned),html:serialized}))
 assert.equal(marker(cleaned),marker(serialized),'marker preserved')
 const actual=await pasteAtEnd(ed,serialized);console.log('INTERNAL_PASTE',label,actual)
 return actual
 }
 await test('Genuine partial nested-list slice retains context, authored white and highlight on paste',async()=>{
 const initial='<ul><li><p>Outer item</p><ol start="3"><li><p><span style="color:#ffffff"><mark data-color="#ffb3b3" style="background-color:#ffb3b3">Nested unique Tamil தமிழ்</mark></span></p></li><li><p><strong>Second unique nested</strong></p></li></ol></li></ul><p>Destination</p>'
 const el=await notes('list',initial),ed=el.editor;ed.commands.focus();await sleep(80)
 const word='Nested unique Tamil தமிழ்',from=selectionPos(ed,word);await position(ed,from,from+word.length)
 const result=await verifyInternal(ed,'nested list partial')
 assert.equal(result.match(/Nested unique Tamil தமிழ்/g)?.length,2);assert.match(result,/color: rgb\(255, 255, 255\)/);assert.match(result,/<mark/)
 })
 await test('Genuine native table cell selection serializer/wrapper retains all cell content and marks',async()=>{
 const initial='<table><tbody><tr><td><p><strong>First cell unique</strong></p></td><td><p><em>Second cell unique</em></p></td></tr><tr><td><p>Third cell unique</p></td><td><p>Fourth cell unique</p></td></tr></tbody></table><p>Destination table</p>'
 const el=await notes('table',initial),ed=el.editor;ed.commands.focus();await sleep(80)
 const cells=[];ed.state.doc.descendants((n,p)=>{if(n.type.name==='tableCell')cells.push(p)})
 assert.equal(cells.length,4);assert.equal(typeof ed.commands.setCellSelection,'function')
 assert.ok(ed.commands.setCellSelection({anchorCell:cells[0],headCell:cells[1]}));await sleep(50)
 const result=await verifyInternal(ed,'table first row cells')
 assert.equal(result.match(/First cell unique/g)?.length,2);assert.equal(result.match(/Second cell unique/g)?.length,2);assert.match(result,/<strong>First cell unique<\/strong>/);assert.match(result,/<em>Second cell unique<\/em>/)
 })

 await test('Genuine text range across table cells serializer uses actual table wrappers and retains selected text',async()=>{
 const initial='<table><tbody><tr><td><p>Start first Αlpha</p></td><td><p>End second Beta</p></td></tr></tbody></table><p>Destination across cells</p>'
 const el=await notes('tablecross',initial),ed=el.editor;ed.commands.focus();await sleep(80)
 const first='first Αlpha',second='End second',from=selectionPos(ed,first),to=selectionPos(ed,second)+second.length;await position(ed,from,to)
 const result=await verifyInternal(ed,'table partial text across two cells')
 assert.equal(result.match(/first Αlpha/g)?.length,2);assert.equal(result.match(/End second/g)?.length,2)
 })
 await test('Malformed nested placement and array context fall back to safe external text, no selected loss',async()=>{
 const html='<p>Marker base</p>',el=await notes('malformed',html),ed=el.editor;ed.commands.focus('end');await sleep(80)
 for(const [label,raw] of [['nested marker','<div><p data-pm-slice="1 1 []"><span style="font-weight:700">NestedSafe</span></p></div>'],['odd array','<p data-pm-slice=\'1 1 ["paragraph"]\'><span style="font-weight:700">OddSafe</span></p>'],['array attrs','<p data-pm-slice=\'1 1 ["paragraph",[]]\'><span style="font-weight:700">ArraySafe</span></p>']]){
 const cleaned=sanitized(ed,raw);console.log('MALFORMED_FALLBACK',label,cleaned);assert.equal(marker(cleaned),undefined);assert.match(cleaned,/<strong>/)
 assert.equal(ed.view.pasteHTML(raw),true)
 }
 assert.match(ed.getHTML(),/NestedSafe/);assert.match(ed.getHTML(),/OddSafe/);assert.match(ed.getHTML(),/ArraySafe/)
 })
 await test('Malformed claimed table wrapper on ordinary P must preserve all safe sibling text',async()=>{
 const el=await notes('wrapper-malformed','<p>Original</p>'),ed=el.editor;ed.commands.focus('end');await sleep(80)
 const raw='<p data-pm-slice="1 1 -1 []">First safe sibling</p><p>Second safe sibling</p>'
 const cleaned=sanitized(ed,raw);console.log('WRAPPER_FALLBACK',cleaned)
 assert.equal(ed.view.pasteHTML(raw),true);console.log('WRAPPER_ACTUAL',ed.getHTML())
 assert.match(ed.getHTML(),/First safe sibling/);assert.match(ed.getHTML(),/Second safe sibling/)
 })
}finally{root?.unmount();module?.db?.close();dom.window.close();await rm(bundleDir,{recursive:true,force:true})}
console.log(JSON.stringify(results,null,2));process.exit(results.every(r=>r.status==='PASS')?0:1)
