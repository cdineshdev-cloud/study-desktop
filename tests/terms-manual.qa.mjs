import {assertCompactToolbar} from './compact-toolbar-helper.mjs'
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

// Hold the actual uploaded synthetic PNG optimizer request, allowing the UI
// operation phase to be asserted deterministically. No fabricated percentage:
// the real application starts/ends its own indeterminate operation.
let finishImage
// Synthetic worker transport, actual production lossless WebP policy and WASM
// codecs. This proves decoded pixel identity and staged Save, not native rendering.
globalThis.ImageData??=class{constructor(data,width,height){Object.assign(this,{data,width,height})}}
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGPgUbL4DwACCgFmeGgpMwAAAABJRU5ErkJggg==','base64')
const paths={'image-webp_enc.wasm':'@jsquash/webp/codec/enc/webp_enc.wasm','image-webp_enc_simd.wasm':'@jsquash/webp/codec/enc/webp_enc_simd.wasm','image-webp_dec.wasm':'@jsquash/webp/codec/dec/webp_dec.wasm','image-squoosh_png_bg.wasm':'@jsquash/png/codec/pkg/squoosh_png_bg.wasm'}
let codecs
function initCodecs(){
 codecs=module.createImageCodecs(async key=>WebAssembly.compile(await readFile(join(checkout,'node_modules',paths[key]))))
 globalThis.createImageBitmap=async blob=>{const decoded=await codecs.webp(await blob.arrayBuffer());return {width:decoded.width,height:decoded.height,close(){}}}
}
async function convert(blob,mime){
 const result=await module.optimizeAdaptiveRaster(blob,mime,codecs,undefined,undefined,true)
 assert.equal(result.kind,'optimized',JSON.stringify(result))
 return result
}
async function assertWebp(blob){
 assert.equal(blob.type,'image/webp');assert.ok(blob.size>0&&blob.size<=300000)
 const p=await codecs.webp(await blob.arrayBuffer())
 assert.equal(p.width,1);assert.equal(p.height,1);assert.deepEqual([...p.data],[12,34,56,255])
}
class HeldImageWorker {
 postMessage({id,blob,mime}){assert.equal(mime,'image/png');assert.ok(blob.size>0);finishImage=(reject=false)=>{finishImage=undefined;void (reject?Promise.resolve({kind:'keep',reason:'codec-unavailable'}):convert(blob,mime)).then(result=>this.onmessage?.({data:{id,result}}),e=>this.onerror?.(e))}}
 terminate(){}
}
set('Worker',HeldImageWorker)
let module
const results=[]
async function test(name,fn){console.log('RUN',name);try{await fn();results.push({name,status:'PASS'});console.log('PASS',name)}catch(e){results.push({name,status:'FAIL',error:e.stack||String(e)});console.log('FAIL',name,e.message)}}
const button=(label,scope=document)=>scope.querySelector('button[aria-label="'+label+'"]')
const dialog=()=>document.querySelector('dialog.term-editor-dialog[open]')
async function click(label,scope=document){const b=await until(()=>{const e=button(label,scope);return e&&!e.disabled&&e},label);b.click();await sleep(45)}
function setValue(input,value){const proto=input.tagName==='TEXTAREA'?dom.window.HTMLTextAreaElement.prototype:dom.window.HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(proto,'value').set.call(input,value);input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}))}
const fill=(label,value)=>setValue(dialog().querySelector('[aria-label="'+label+'"]'),value)
async function formAction(text){const d=await until(dialog,'term modal');const b=await until(()=>[...d.querySelectorAll('button')].find(x=>x.textContent.trim()===text&&!x.disabled),text);b.click();await sleep(60)}
async function showAdd(){await click('Add term');await until(dialog,'Add term');await until(()=>dialog()?.querySelector('.editor.tiptap')?.editor,'editor ready')}
// All new image ingestion is rejected by Terms, even through clipboard and
// file-selection events. Preserve any existing figure/HTML exactly.
async function rejectImages(){
 const scope=dialog(),surface=scope.querySelector('.editor-surface'),ed=scope.querySelector('.editor.tiptap').editor,before=ed.getHTML(),count=await module.db.assets.count()
 assert.equal(button('Insert image',scope),null)
 const file=new File([png],'qa-blocked.png',{type:'image/png'})
 for(const name of ['choose-study-image','insert-study-file'])surface.dispatchEvent(new CustomEvent(name,{detail:file}))
 for(const [name,key] of [['paste','clipboardData'],['drop','dataTransfer']]){
  const event=new Event(name,{bubbles:true,cancelable:true})
  Object.defineProperty(event,key,{value:{files:[file],getData:()=>'',types:['Files'],items:[],dropEffect:'copy'}})
  ed.view.dom.dispatchEvent(event)
 }
 await sleep(80)
 assert.equal(finishImage,undefined,'No optimizer may start for a text-only editor')
 assert.equal(document.querySelector('dialog.image-choice-dialog'),null)
 assert.equal(ed.getHTML(),before)
 assert.equal(await module.db.assets.count(),count)
}
async function historicalAsset(id){
 const result=await convert(new Blob([png],{type:'image/png'}),'image/png')
 assert.equal(result.kind,'optimized')
 const blob=new Blob([result.bytes],{type:'image/webp'})
 await assertWebp(blob)
 const asset={id,name:'historical.webp',blob};await module.saveAsset(asset);return asset
}
try{
 const source="import React,{useState} from 'react';import {createRoot} from 'react-dom/client';import Deck from './src/features/terms/deck';export * from './src/storage/store';export * from './src/desktop/collection-routing';export * from './src/features/media/image-codecs';export * from './src/features/media/image-adaptive';const root=createRoot(document.getElementById('root'));let activeSetter;export function setActive(value){activeSetter(value)}function Harness({id,initial}){const [child,setChild]=useState(initial),[active,setActive]=useState(true);activeSetter=setActive;return <Deck id={id} childId={child} onOpenChild={setChild} active={active}/>;}export function mount(id,initial){root.render(<Harness key={id+':'+(initial||'')} id={id} initial={initial}/>)}"
 await build({stdin:{contents:source,resolveDir:checkout,loader:'tsx',sourcefile:'terms-qa-entry.tsx'},platform:'node',format:'esm',bundle:true,outfile:target,jsx:'automatic',logLevel:'error'})
 module=await import(pathToFileURL(target).href);initCodecs();await module.init()
 const a=module.fresh('deck','','A terms'),b=module.fresh('deck','','B terms')
 const old1=module.fresh('card',a.id,''),old2=module.fresh('card',a.id,'')
 await module.put(a,b,old1,old2);module.mount(a.id)
 await test('New images blocked and dirty form cancel produce no durable record or attachment',async()=>{
  await until(()=>document.querySelector('.term-scroll[aria-busy=false]'),'list ready')
  assert.equal((await module.db.entries.count()),4)
  await showAdd();fill('Text','Cancelled தமிழ்');fill('Meaning','Meaning');fill('Memory Trick','Hook')
  await rejectImages();assert.equal(await module.db.entries.count(),4);assert.equal(await module.db.assets.count(),0)
  await assert.rejects(module.freezePortableSnapshot(),/unsaved/i)
  module.setActive(false);await until(()=>!dialog(),'background hides modal');assert.equal(await module.db.assets.count(),0)
  module.setActive(true);await until(dialog,'restore same draft');assert.equal(dialog().querySelector('[aria-label=Text]').value,'Cancelled தமிழ்');assert.equal(dialog().querySelector('.editor.tiptap figure'),null,'blocked images cannot appear after restore')

  await formAction('Cancel');await formAction('Keep editing');assert.ok(dialog())
  assert.equal(dialog().querySelector('[aria-label=Text]').value,'Cancelled தமிழ்')
  await formAction('Cancel');await formAction('Discard');await until(()=>!dialog(),'modal closed')
  const frozen=await module.freezePortableSnapshot();frozen.release()
  assert.equal(await module.db.assets.count(),0);assert.equal(await module.db.entries.count(),4);assert.equal(module.kids(a.id).length,2)
 })
 await test('Explicit dictionary lookup sends only entered text, no durable changes or automatic fill',async()=>{
  await showAdd();fill('Text','test term');fill('Meaning','Original meaning');fill('Memory Trick','Hook')
  assertCompactToolbar(dialog(),{images:false,tables:true})
  const disclosure=dialog().querySelector('.term-lookup-disclosure')
  assert.match(disclosure.textContent,/Only Text is sent.*Wiktionary.*AI Prompt copies locally/)
  assert.ok(disclosure.id)
  assert.ok([...dialog().querySelectorAll('.term-lookup button')].filter(b=>b.getAttribute('aria-describedby')===disclosure.id).length===2)
  const original=globalThis.fetch,calls=[]
  globalThis.fetch=async(url,opts)=>{calls.push({url:String(url),opts});return Response.json([{meanings:[{definitions:[{definition:'Synthetic dictionary definition',example:'A test example',synonyms:['sample'],antonyms:['real']}]}]}])}
  try{
   assert.equal(calls.length,0);await formAction('Look up (online)');await until(()=>dialog()?.textContent.includes('Synthetic dictionary definition'),'lookup suggestion')
   const result=dialog().querySelector('.term-lookup-result'),content=result.querySelector('.term-lookup-content')
   assert.equal(content.tabIndex,0);assert.equal(content.getAttribute('aria-label'),'Dictionary result text');assert.match(content.textContent,/Synthetic dictionary definition.*A test example.*sample.*real/s)
   assert.ok(result.querySelector('button[aria-label="Use in Meaning (dictionary definition)"]'));assert.ok(result.querySelector('button[aria-label="Add to Extra (dictionary details)"]'))
   assert.equal(calls.length,1);assert.equal(calls[0].url,'https://api.dictionaryapi.dev/api/v2/entries/en/test%20term');assert.equal(calls[0].opts.credentials,'omit');assert.equal(calls[0].opts.redirect,'error')
   assert.equal(dialog().querySelector('[aria-label=Meaning]').value,'Original meaning');await formAction('Use in Meaning');assert.equal(dialog().querySelector('[aria-label=Meaning]').value,'Synthetic dictionary definition')
   assert.equal(await module.db.entries.count(),4);assert.equal(await module.db.assets.count(),0)
   const ed=dialog().querySelector('.editor.tiptap').editor;ed.commands.setContent('<p>Keep my Tamil தமிழ் content</p>',{emitUpdate:true})
   await formAction('Add to Extra')
   assert.match(ed.getHTML(),/Keep my Tamil தமிழ் content/);assert.match(ed.getHTML(),/A test example/);assert.match(ed.getHTML(),/sample/);assert.match(ed.getHTML(),/real/)
   assert.ok([...dialog().querySelectorAll('button')].find(b=>b.textContent==='Details added')?.disabled)
   const before=ed.getHTML();await formAction('Examples');assert.equal(ed.getHTML(),before,'Existing chip heading should focus, not append duplicate')
   await formAction('Antonyms');assert.equal(ed.getHTML(),before)
   let prompt='';Object.defineProperty(navigator,'clipboard',{value:{writeText:async value=>{prompt=value}},configurable:true})
   await formAction('AI Prompt');assert.equal(calls.length,1);assert.match(prompt,/Word: test term/);assert.match(prompt,/Automatically correct spelling mistakes/);assert.match(prompt,/One simple English sentence with its Tamil translation/);assert.match(prompt,/Synonyms: 3–4 words/);assert.match(prompt,/Antonyms: 2–3 words/)
   assert.equal(await module.db.entries.count(),4,'Explicit extra insertion is still only a draft')
   await click('Dismiss dictionary suggestion',dialog());assert.equal(dialog().querySelector('.term-lookup-result'),null)
   assert.equal(dialog().querySelector('[aria-label=Meaning]').value,'Synthetic dictionary definition');assert.equal(ed.getHTML(),before,'Dismissing suggestion preserves applied draft and formatting')
   await formAction('Look up (online)');await until(()=>dialog()?.querySelector('.term-lookup-result'),'reopened suggestion')
   assert.equal(calls.length,2);assert.ok([...dialog().querySelectorAll('button')].find(b=>b.textContent==='Details added')?.disabled)
   assert.equal(ed.getHTML(),before,'Looking up again does not duplicate applied dictionary details')
   let release;const stale=[]
   globalThis.fetch=(url,opts)=>{stale.push(opts.signal);return new Promise(r=>{release=()=>r(Response.json([{meanings:[{definitions:[{definition:'Do not show stale meaning'}]}]}]))})}
   fill('Text','old term');await formAction('Look up (online)');await until(()=>release,'lookup request')
   fill('Text','new term');await sleep(50);assert.equal(stale[0].aborted,true);release();await sleep(70)
   assert.ok(!dialog().querySelector('.term-lookup-result'),'Delayed response for old term cannot attach to new term')
   assert.equal(dialog().querySelector('[aria-label=Meaning]').value,'Synthetic dictionary definition')
   const paste=()=>{const e=new Event('paste',{bubbles:true,cancelable:true});Object.defineProperty(e,'clipboardData',{value:{files:[],getData:type=>type==='text/plain'?'Tamil: தமிழ்\nMemory trick: Paste hook தமிழ்\nAntonyms: no':''}});dialog().querySelector('.editor.tiptap').dispatchEvent(e)}
   paste();await sleep(50);assert.equal(dialog().querySelector('[aria-label="Memory Trick"]').value,'Hook','Paste must not overwrite a user memory trick')
   fill('Memory Trick','');await sleep(40);paste();await until(()=>dialog().querySelector('[aria-label="Memory Trick"]').value==='Paste hook தமிழ்','Paste extracts only explicit Memory Trick')
   assert.equal(await module.db.entries.count(),4)
   await formAction('Cancel');await formAction('Discard');await until(()=>!dialog(),'discarded')
  }finally{globalThis.fetch=original}
 })
 await test('English dictionary caps declared and streamed body, rejects redirects, and cancels stalled streams',async()=>{
  const original=globalThis.fetch,calls=[];await showAdd();fill('Text','English test');fill('Meaning','Preserve my draft');fill('Memory Trick','Hook')
  let declaredCancelled=false,streamedCancelled=false,streamedChunks=0,stalledCancelled=false
  const fixtures=[
   ()=>new Response(new ReadableStream({cancel(){declaredCancelled=true}}),{headers:{'Content-Length':String(256*1024+1)}}),
   ()=>new Response(new ReadableStream({pull(controller){streamedChunks++;controller.enqueue(new Uint8Array(128*1024))},cancel(){streamedCancelled=true}})),
   ()=>Response.redirect('https://unexpected.invalid/dictionary',307),
   ()=>new Response('invalid JSON'),
   ()=>new Response(new ReadableStream({start(controller){controller.enqueue(new TextEncoder().encode('[{"meanings":'))},cancel(){stalledCancelled=true}})),
  ]
  globalThis.fetch=async(url,opts)=>{calls.push({url:String(url),opts});return fixtures.shift()()}
  try{
   await formAction('Look up (online)');await until(()=>dialog()?.textContent.includes('result is too large'),'declared oversized result');assert.ok(declaredCancelled)
   fill('Text','English streamed');await formAction('Look up (online)');await until(()=>dialog()?.textContent.includes('result is too large'),'streamed oversized result');assert.ok(streamedCancelled);assert.ok(streamedChunks<=4)
   fill('Text','Redirect test');await formAction('Look up (online)');await until(()=>dialog()?.textContent.includes('Dictionary unavailable.'),'redirect response rejected')
   fill('Text','Invalid JSON');await formAction('Look up (online)');await until(()=>dialog()?.textContent.includes('unavailable offline'),'malformed JSON rejected')
   fill('Text','Stall test');await formAction('Look up (online)');const cancel=await until(()=>dialog()?.querySelector('[aria-label="Cancel dictionary lookup"]'),'cancel stalled body');cancel.click();await until(()=>dialog()?.textContent.includes('cancelled or timed out'),'cancel pending read');assert.ok(stalledCancelled);assert.ok(calls.at(-1).opts.signal.aborted)
   assert.equal(calls.length,5);for(const call of calls){assert.ok(call.url.startsWith('https://api.dictionaryapi.dev/api/v2/entries/en/'));assert.equal(call.opts.redirect,'error');assert.equal(call.opts.credentials,'omit');assert.equal(call.opts.referrerPolicy,'no-referrer');assert.equal(call.opts.cache,'no-store')}
   assert.equal(dialog().querySelector('.term-lookup-result'),null);assert.equal(dialog().querySelector('[aria-label=Meaning]').value,'Preserve my draft');assert.equal(await module.db.entries.count(),4);assert.equal(await module.db.assets.count(),0)
   await formAction('Cancel');await formAction('Discard');await until(()=>!dialog(),'discarded')
  }finally{globalThis.fetch=original}
 })
 await test('Tamil-only lookup with source attribution, safe text, missing result, offline and cooldown',async()=>{
  const original=globalThis.fetch,calls=[];await showAdd();fill('Text','வணக்கம்');fill('Meaning','Keep my own meaning');fill('Memory Trick','Hook')
  const fixtures=[
   ()=>Response.json({en:[{definitions:[{definition:'Incorrect language result'}]}],ta:[{language:'Tamil',definitions:[{definition:'<a href="/wiki/hello">hello</a> &amp; welcome<script>badScript()</script><img src="https://bad.invalid/x" onerror="badScript()"><span hidden>hidden text</span>',examples:['<b>Example தமிழ்</b>']}]}]}),
   ()=>Response.json({en:[{definitions:[{definition:'Do not guess other language'}]}]}),
   ()=>new Response('{}',{status:404}),
   ()=>new Response('x'.repeat(256*1024+1)),
   ()=>new Response('invalid JSON'),
   ()=>{throw TypeError('Offline')},
   ()=>new Response('{}',{status:429,headers:{'Retry-After':'120'}}),
  ]
  globalThis.fetch=async(url,opts)=>{calls.push({url:String(url),opts});return fixtures.shift()()}
  try{
   assert.equal(calls.length,0);await formAction('Look up (online)');await until(()=>dialog()?.textContent.includes('hello & welcome'),'Tamil suggestion')
   assert.equal(calls.length,1);assert.equal(calls[0].url,'https://en.wiktionary.org/api/rest_v1/page/definition/'+encodeURIComponent('வணக்கம்'));assert.equal(calls[0].opts.credentials,'omit');assert.equal(calls[0].opts.redirect,'error');assert.equal(calls[0].opts.referrerPolicy,'no-referrer');assert.equal(calls[0].opts.method,'GET');assert.equal(calls[0].opts.mode,'cors');assert.deepEqual([...new Headers(calls[0].opts.headers)],[],'public browser GET must not use author headers triggering CORS preflight')
   assert.equal(dialog().querySelector('[aria-label=Meaning]').value,'Keep my own meaning');assert.match(dialog().querySelector('.term-lookup-result a').href,/en\.wiktionary\.org\/wiki\//);assert.doesNotMatch(dialog().querySelector('.term-lookup-result').textContent,/Incorrect language|hidden text|badScript/)
   const result=dialog().querySelector('.term-lookup-result');assert.equal(result.querySelector('img,script'),null)
   await formAction('Use in Meaning');assert.match(dialog().querySelector('[aria-label=Meaning]').value,/hello & welcome\nSource: Wiktionary contributors/);assert.match(dialog().querySelector('[aria-label=Meaning]').value,/CC BY-SA 4\.0/)
   const ed=dialog().querySelector('.editor.tiptap').editor;await formAction('Add to Extra');assert.match(ed.getHTML(),/Wiktionary contributors/);assert.match(ed.getHTML(),/Example தமிழ்/);assert.doesNotMatch(ed.getHTML(),/badScript|<script|<img/)
   fill('Text','கல்வி');await formAction('Look up (online)');await until(()=>dialog()?.textContent.includes('No Tamil dictionary result'),'reject other languages');assert.equal(dialog().querySelector('.term-lookup-result'),null)
   fill('Text','அன்பு');await formAction('Look up (online)');await until(()=>dialog()?.textContent.includes('No Tamil dictionary result'),'missing result')
   fill('Text','நூல்');await formAction('Look up (online)');await until(()=>dialog()?.textContent.includes('result is too large'),'oversized response rejected')
   fill('Text','பாடம்');await formAction('Look up (online)');await until(()=>dialog()?.textContent.includes('unavailable offline'),'invalid JSON rejected')
   fill('Text','பள்ளி');await formAction('Look up (online)');await until(()=>dialog()?.textContent.includes('unavailable offline'),'offline fallback')
   fill('Text','புத்தகம்');await formAction('Look up (online)');await until(()=>dialog()?.textContent.includes('rate limit reached'),'rate limit');assert.equal(calls.length,7)
   fill('Text','கதை');await formAction('Look up (online)');await until(()=>dialog()?.textContent.includes('rate limit reached'),'manual retry cooldown');assert.equal(calls.length,7)
   let release,signal;globalThis.fetch=(url,opts)=>{signal=opts.signal;return new Promise(r=>{release=()=>r(Response.json([{meanings:[{definitions:[{definition:'stale English response'}]}]}]))})}
   fill('Text','English draft');await formAction('Look up (online)');await until(()=>release,'pending English response');fill('Text','தமிழ்');await sleep(50);assert.equal(signal.aborted,true);release();await sleep(70);assert.equal(dialog().querySelector('.term-lookup-result'),null)
   assert.equal(await module.db.entries.count(),4);assert.equal(await module.db.assets.count(),0)
   await formAction('Cancel');await formAction('Discard');await until(()=>!dialog(),'discarded Tamil suggestions')
  }finally{globalThis.fetch=original}
 })
 let saved,second
 await test('Explicit save rejects new media, failed save retains dirty form, retry succeeds; historical image remains exact',async()=>{
  await showAdd();fill('Text','Network தமிழ்');fill('Meaning','பிணையம்');fill('Memory Trick','Hook only தமிழ்')
  const ed=dialog().querySelector('.editor.tiptap').editor;assertCompactToolbar(dialog(),{images:false,tables:true});ed.commands.setContent('<p><strong>Extra example தமிழ்</strong></p>',{emitUpdate:true})
  await rejectImages()
  assert.equal(await module.db.entries.count(),4);assert.equal(await module.db.assets.count(),0)
  const orig=module.db.entries.add;let fail=true;module.db.entries.add=function(...args){if(fail){fail=false;return Promise.reject(new Error('QA disk full'))}return orig.apply(this,args)}
  try{await formAction('Save');await until(()=>dialog()?.querySelector('[role=alert]')?.textContent.includes('QA disk full'),'save error');assert.equal(await module.db.entries.count(),4);assert.equal(await module.db.assets.count(),0);assert.equal(dialog().querySelector('[aria-label=Text]').value,'Network தமிழ்')
  }finally{module.db.entries.add=orig}
  await formAction('Save');await until(()=>!dialog(),'saved modal closed')
  saved=module.kids(a.id).find(x=>x.name==='Network தமிழ்');assert.ok(saved);assert.equal(saved.answer,'பிணையம்');assert.equal(saved.trick,'Hook only தமிழ்');assert.match(saved.html,/Extra example தமிழ்/)
  assert.equal(await module.db.assets.count(),0,'new image events remain blocked after Save')
  // Simulate a previously saved/imported image; existing data is not erased
  // simply because today's editor has become text-only.
  const legacy=await historicalAsset('qa-historical-term-image')
  await module.patch(saved.id,{html:saved.html+'<figure data-asset="'+legacy.id+'" data-media="image" data-caption="Historical term image"></figure>'})
  saved=module.get(saved.id)
  await click('Edit Network தமிழ்');await until(()=>dialog()?.querySelector('.editor.tiptap')?.editor,'legacy term editor')
  assert.match(dialog().querySelector('.editor.tiptap').editor.getHTML(),new RegExp(legacy.id))
  await rejectImages()
  await formAction('Save');await until(()=>!dialog(),'legacy term saved')
  saved=module.get(saved.id)
  const frozen=await module.freezePortableSnapshot();frozen.release();assert.equal(await module.db.assets.count(),1);const asset=(await module.db.assets.toArray())[0];await assertWebp(asset.blob);assert.match(saved.html,new RegExp(asset.id))
 })
 await test('Other Terms collection is isolated and per-card flip shows only Memory Trick plus optional detail',async()=>{
  module.mount(b.id);await until(()=>document.querySelector('.term-scroll[aria-busy=false]')&&!document.body.textContent.includes('Network தமிழ்'),'second collection')
  await showAdd();fill('Text','Second term');fill('Memory Trick','Second hook');await formAction('Save');await until(()=>!dialog(),'saved')
  second=module.kids(b.id).find(x=>x.name==='Second term');assert.ok(second);assert.equal(module.kids(a.id).length,3);assert.equal(module.kids(b.id).length,1)
  module.mount(a.id);await until(()=>document.body.textContent.includes('Network தமிழ்')&&document.querySelector('.term-scroll[aria-busy=false]'),'first deck')
  const mode=document.querySelector('[role=switch]');mode.click()
  const card=await until(()=>document.querySelector('[data-card-id="'+saved.id+'"] .term-paper'),'front')
  assert.match(card.textContent,/Network தமிழ்/);assert.doesNotMatch(card.textContent,/Hook only|பிணையம்|Extra example/)
  card.click();assert.equal(card.dataset.side,'question')
  await click('Tap here to flip Network தமிழ்')
  const back=await until(()=>document.querySelector('[data-card-id="'+saved.id+'"] [data-side=answer]'),'back')
  assert.match(back.textContent,/Hook only தமிழ்/);assert.doesNotMatch(back.textContent,/Network தமிழ்|பிணையம்|Extra example/)
  const detailsOpener=button('Show all details for Network தமிழ்');detailsOpener.focus()
  await click('Show all details for Network தமிழ்')
  const info=await until(()=>document.querySelector('dialog.term-info-dialog[open]'),'info')
  assert.match(info.textContent,/பிணையம்/);assert.match(info.textContent,/Extra example தமிழ்/)
  // Native dialog close dispatches its close event later. Model that ordering
  // explicitly; the user can already focus and activate the flip button.
  let deliverClose;info.close=function(){this.removeAttribute('open');deliverClose=()=>this.dispatchEvent(new Event('close'))}
  button('Close dialog',info).click();assert.ok(deliverClose)
  const flip=button('Flip to text for Network தமிழ்');flip.focus();assert.ok(document.activeElement===flip)
  // JSDOM does not synthesize keyboard default actions. Dispatch the click
  // after focus (the native browser test independently verifies Enter).
  deliverClose();assert.ok(document.activeElement===flip,'Delayed close stole focus before Enter');flip.click();await until(()=>document.querySelector('[data-card-id="'+saved.id+'"] [data-side=question]'),'question restored')
  assert.ok(document.activeElement===flip,'Delayed dialog close stole new flip focus')
 })
 await test('Old Untitled drafts preserved; existing manual edit cancel and explicit Save preserve IDs',async()=>{
  assert.ok(module.get(old1.id)&&module.get(old2.id))
  await click('Edit Network தமிழ்');await until(dialog,'edit')
  fill('Meaning','Cancelled edit');await formAction('Cancel');await formAction('Discard');await until(()=>!dialog(),'cancel')
  assert.equal(module.get(saved.id).answer,'பிணையம்')
  await click('Edit Network தமிழ்');await until(dialog,'edit');fill('Meaning','புதிய meaning');await formAction('Save');await until(()=>!dialog(),'save')
  assert.equal(module.get(saved.id).answer,'புதிய meaning');assert.ok(module.get(old1.id)&&module.get(old2.id));assert.equal(module.kids(a.id).length,3)
  const backup=await module.makeBackup();assert.ok(backup.entries.some(x=>x.id===saved.id&&x.type==='card'&&x.parentId===a.id));assert.equal(backup.assets.length,1)
 })
}finally{
 module?.db.close();dom.window.close();await rm(bundleDir,{recursive:true,force:true})
 const failed=results.filter(x=>x.status==='FAIL').length;console.log(JSON.stringify({environment:'Actual React controlled Deck + JSDOM/fake IndexedDB; no real browser geometry',results,passed:results.length-failed,failed},null,2));process.exit(failed?1:0)
}
