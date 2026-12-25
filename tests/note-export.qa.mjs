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
set('innerWidth',1280);set('innerHeight',800)
const media=()=>({matches:false,addEventListener(){},removeEventListener(){},addListener(){},removeListener(){}})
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
async function closeActive(){const a=await until(active,'active window');await click('Close window',a);await until(()=>!a.isConnected,'window closed')}
async function backupPanel(){await click('Desktop actions');await openSettingsTileDOM('Backup & Restore',until);await until(dialog,'backup panel')}
try{
 await build({stdin:{contents:"export * from './src/features/notes/note-export';export * from './src/features/notes/note-export-theme';export * from './src/storage/store';",resolveDir:checkout,loader:'tsx',sourcefile:'qa-note-export.tsx'},platform:'node',format:'esm',bundle:true,outfile:target,jsx:'automatic',logLevel:'error'})
 module=await import(pathToFileURL(target).href);await module.init()
 await test('Prepared local visual note preserves Unicode/rich structure and safe raster while stripping remote CSS/script',async()=>{
  const owner=module.fresh('notes','','QA export');await module.put(owner)
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aW3sAAAAASUVORK5CYII=','base64')
  const id='qa-png',bad='qa-spoof';await module.saveAsset({id,name:'safe.png',blob:new Blob([png],{type:'image/png'})});await module.saveAsset({id:bad,name:'spoof.png',blob:new Blob(['<svg onload=alert(1)>'],{type:'image/png'})})
  const row={...module.fresh('note',owner.id,'தமிழ் exported'),updated:1e100,html:'<h2>தமிழ்</h2><p style="color: red; background-image: url(https://example.invalid/pixel);position:fixed"><strong>Bold</strong></p><table><tbody><tr><td>Value</td></tr></tbody></table><figure data-asset="qa-png" data-media="image" data-caption="Saved image"></figure><figure data-asset="qa-spoof" data-media="image"></figure><figure data-src="https://example.invalid/video" data-media="video"></figure><script>alert(1)</script><a href="https://example.invalid/notes">Reference</a>'}
  await module.put(row)
  const before=await module.db.entries.get(row.id),result=await module.prepareNoteExport(module.get(row.id));assert.equal(result.images,1);assert.equal(result.nonVisual,2)
  const art=result.article;assert.match(art.textContent,/தமிழ் exported/);assert.match(art.textContent,/Unknown date/);assert.ok(art.querySelector('strong'));assert.ok(art.querySelector('table'));assert.ok(art.querySelector('p[style]').style.color);assert.equal(art.querySelector('p[style]').style.backgroundImage,'');assert.equal(art.querySelector('p[style]').style.position,'')
  assert.equal(art.querySelectorAll('img').length,1);assert.equal(art.querySelector('img').dataset.exportSource,'data:image/png;base64,'+png.toString('base64'));assert.match(art.textContent,/Image unavailable: spoof.png/);assert.match(art.textContent,/https:\/\/example.invalid\/video/);assert.equal(art.querySelector('a').hasAttribute('href'),false);assert.equal(art.querySelector('script'),null);assert.deepEqual(await module.db.entries.get(row.id),before)
 })
 await test('Themed reading note preserves authored content and tags only, safe href, no date or blank dark-paper success',async()=>{
  document.documentElement.dataset.theme='Dark';document.documentElement.style.setProperty('--sheet','#192131');document.documentElement.style.setProperty('--ink','#f1f4fa')
  const owner=module.fresh('notes','','DO NOT SHOW FILE');await module.put(owner)
  const row={...module.fresh('note',owner.id,'தமிழ் reading'),label:'Networking தமிழ்',updated:1700000000000,html:'<h2>Authored heading</h2><p><strong>Bold text</strong> <a href="https://example.invalid/a?x=1">Reference</a> <a href="javascript:alert(1)">Unsafe</a></p>'}
  await module.put(row);const before=await module.db.entries.get(row.id),theme=module.captureReadingNoteTheme()
  const prepared=await module.prepareNoteExport(module.get(row.id),[],new AbortController().signal,theme),a=prepared.article
  assert.equal(a.querySelector('h1').textContent,row.name);assert.equal(a.querySelector('.note-export-topic').textContent,row.label)
  assert.equal(a.className,'note-export-themed');assert.equal(a.style.getPropertyValue('--note-paper'),'#192131')
  assert.equal(a.querySelector('.meta'),null);assert.doesNotMatch(a.textContent,/DO NOT SHOW FILE|Topic \/ tags|Updated|2023|https:\/\/example.invalid/)
  assert.equal(a.querySelector('strong').textContent,'Bold text');assert.equal(a.querySelectorAll('a[href]').length,1);assert.equal(a.querySelector('a[href]').getAttribute('href'),'https://example.invalid/a?x=1');assert.match(a.textContent,/Unsafe/)
  const blank=new Uint8ClampedArray(64*4);for(let i=0;i<blank.length;i+=4){blank[i]=25;blank[i+1]=33;blank[i+2]=49;blank[i+3]=255}assert.equal(module.visibleReadingNoteInk(blank,theme.paper,theme.ink),false)
  for(let i=0;i<12*4;i+=4){blank[i]=241;blank[i+1]=244;blank[i+2]=250}assert.equal(module.visibleReadingNoteInk(blank,theme.paper,theme.ink),true)
  assert.deepEqual(await module.db.entries.get(row.id),before)
  document.documentElement.removeAttribute('data-theme');document.documentElement.removeAttribute('style')
 })

}finally{module?.db.close();console.log(JSON.stringify(results,null,2));dom.window.close();await rm(bundleDir,{recursive:true,force:true});process.exit(results.some(r=>r.status==='FAIL')?1:0)}
