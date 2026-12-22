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
let phoneMode=false;const media=q=>({matches:phoneMode&&/max-width|pointer:coarse/.test(q||''),addEventListener(){},removeEventListener(){},addListener(){},removeListener(){}})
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
 if(kind==='Note'){
  const parentId=root?'':active()?.getAttribute('data-entry-id')||'';
  const row=module.fresh('note',parentId,name);await module.put(row);
  const tile=await until(()=>document.querySelector('[data-file-id="'+row.id+'"] .file-tile'),'legacy note fixture tile');tile.click();
  await until(()=>active()?.getAttribute('data-entry-id')===row.id,'legacy note open');return;
 }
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
async function closeActive(){const a=await until(active,'active window');await click('Close window',a);await until(()=>!a.isConnected,'window closed')}
async function backupPanel(){await click('Create or manage desktop');await menu('Backup & Restore');await until(dialog,'backup panel')}
try{
 console.log('Bundling actual React application and store')
 await build({stdin:{contents:"import './src/app/main';export * from './src/storage/store';export * from './src/shared/editor/drafts';export {prepareStagedAttachment,storeFile} from './src/shared/common';",resolveDir:checkout,loader:'tsx',sourcefile:'qa-app-entry.tsx'},platform:'node',format:'esm',bundle:true,outfile:target,jsx:'automatic',logLevel:'error'})
 module=await import(pathToFileURL(target).href)
 
 let terms,notes,concept,chart,sticky;dom.window.confirm=()=>true
 const win=id=>document.querySelector('[data-entry-id="'+id+'"]')
 const openCount=()=>document.querySelectorAll('[data-win]').length
 const owner=async(kind,name,type)=>{
   await create(kind,name,true);const x=await until(()=>[...module.items.values()].find(x=>x.name===name&&x.type===type),'created '+type);
   await until(()=>active()?.dataset.entryId===x.id,'owner active');return x
 }
 const desktop=async()=>{const w=active();if(w){await click('Minimize window',w);await until(()=>!active(),'desktop shown')}}
 const change=async(label,value,scope=document)=>{const input=await until(()=>scope.querySelector('[aria-label="'+label+'"]'),label);setValue(input,value);await sleep(40)}
 const textClick=async(label,scope=document)=>{const b=await until(()=>[...scope.querySelectorAll('button')].find(x=>x.textContent.trim()===label&&!x.disabled),label);b.click();await sleep(60)}
 const baseline=process.argv[3]==='baseline'
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6D6YAAAAASUVORK5CYII=','base64')
 const payloads=[new File(['<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'],'fake.png',{type:'image/png'}),new File(['%PDF-1.7 synthetic'],'file.pdf',{type:'application/pdf'}),new File(['ID3 synthetic audio bytes'],'sound.mp3',{type:'audio/mpeg'})]
 async function upload(w,file,way){
   const editor=await until(()=>w.querySelector('.editor.tiptap')?.editor,'editor ready')
   if(way==='picker'){
    await click('Insert image',w);const picker=await until(()=>document.querySelector('input[type=file]'),'image picker')
    Object.defineProperty(picker,'files',{value:[file],configurable:true});picker.dispatchEvent(new Event('change',{bubbles:true}))
   }else{
    const ev=new Event(way,{bubbles:true,cancelable:true}),data={files:[file],getData:()=>'',types:['Files']}
    if(way==='paste')Object.defineProperty(ev,'clipboardData',{value:data})
    else{Object.defineProperty(ev,'dataTransfer',{value:data});Object.defineProperty(ev,'clientX',{value:1});Object.defineProperty(ev,'clientY',{value:1});editor.view.posAtCoords=()=>({pos:editor.state.selection.to,inside:-1})}
    editor.view.dom.dispatchEvent(ev)
   }
   await sleep(100);await until(()=>!w.querySelector('[data-attachment-busy]'),'attachment queue completed')
 }
 async function openOwner(row){const tile=await until(()=>document.querySelector('[data-file-id="'+row.id+'"] .file-tile'),'owner tile');tile.click();return await until(()=>active()?.dataset.entryId===row.id&&active(),'active owner')}
 async function runUploads(w,item,kind){
   await until(()=>w.querySelector('.editor.tiptap')?.editor,'rich editor')
   const d=w.querySelector('.editor.tiptap'),count=()=>d.querySelectorAll('figure').length
   await click('More formatting',w);assert.equal(!!button('Attach file',w),baseline,'new generic attachment toolbar only existed before fix');if(!baseline){assert.ok(button('Insert link',w));for(const k of ['audio','video','youtube'])assert.equal(button('Insert '+k,w),null)}
   for(let i=0;i<payloads.length;i++){
    const prior=count();await upload(w,payloads[i],['picker','paste','drop'][i])
    if(baseline)assert.equal(count(),prior+1,'baseline accepted nonimage from '+['picker','paste','drop'][i])
    else{assert.equal(count(),prior,'nonimage rejected from '+['picker','paste','drop'][i]);assert.match(document.getElementById('toast').textContent,/image/i);assert.equal(module.get(item.id).html,item.html);await module.flushWrites()}
   }
   if(!baseline){
    // Former embed URLs are now inserted only as ordinary text hyperlinks.
    await click('Insert link',w);const linkDialog=await until(dialog,'hyperlink form');setValue(linkDialog.querySelector('input[name=url]'),'https://example.invalid/video.mp4');await submit('Insert')
    await until(()=>d.querySelector('a[href="https://example.invalid/video.mp4"]'),'ordinary text link')
    assert.equal(d.querySelectorAll('figure[data-src],video,audio,iframe').length,0)
    const pasted=new Event('paste',{bubbles:true,cancelable:true});Object.defineProperty(pasted,'clipboardData',{value:{files:[],getData:type=>type==='text/html'?'<figure data-media="youtube" data-src="https://www.youtube.com/watch?v=abcdefghijk"></figure>':''}})
    d.dispatchEvent(pasted);await until(()=>d.querySelector('a[href="https://www.youtube.com/watch?v=abcdefghijk"]'),'pasted old embed becomes text link');assert.equal(d.querySelectorAll('figure[data-src],video,audio,iframe').length,0)
   }
   const prior=count();await upload(w,new File([png],'real.png',{type:'image/png'}),'picker')
   await until(()=>count()===prior+1,'valid image inserted');assert.equal(module.get(item.id).html,item.html)
   const save=await until(()=>[...w.querySelectorAll('button')].find(b=>b.textContent.trim()==='Save'&&!b.disabled),'explicit Save');save.click()
   const committed=await until(()=>module.get(item.id).html!==item.html&&module.get(item.id),'durable Save')
   assert.match(committed.html,/Original/)
   const refs=[...committed.html.matchAll(/data-asset="([^"]+)"/g)].map(m=>m[1]);assert.equal(refs.length,baseline?4:1)
   const assets=await Promise.all(refs.map(id=>module.db.assets.get(id)));assert.ok(assets.every(Boolean))
   assert.deepEqual(Buffer.from(await assets.find(a=>a.name==='real.png').blob.arrayBuffer()),png)
   if(!baseline)assert.ok(assets.every(a=>a.blob.type==='image/png'))
   console.log((baseline?'REPRO accepted nonimages':'PASS image-only rejection')+' '+kind+' picker/paste/drop and valid PNG explicit Save')
 }
 await test('Modern Concept and legacy Note actual upload routes enforce image-only',async()=>{
   await until(()=>button('Create or manage desktop'),'boot')
   if(!baseline){await assert.rejects(module.prepareStagedAttachment(payloads[0],false),/images can be uploaded/);await assert.rejects(module.storeFile(payloads[1],false),/images can be uploaded/);assert.equal(await module.db.assets.count(),0);await module.flushWrites()}
   const collection=module.fresh('concepts','','QA upload owner'),child={...module.fresh('concept',collection.id,'Existing concept'),html:'<p>Original modern</p>'};await module.put(collection,child)
   const modern=await openOwner(collection);await click('Edit Existing concept',modern);await runUploads(modern,child,'modern')
   await click('Minimize window',modern);await until(()=>modern.hidden,'modern minimized')
   const legacy={...module.fresh('note','','QA legacy uploads'),html:'<p>Original legacy</p>'};await module.put(legacy)
   const legacyWin=await openOwner(legacy);await runUploads(legacyWin,legacy,'legacy')
 })
}catch(e){results.push({name:'boot',status:'FAIL',error:e.stack||String(e)})}finally{
 module?.db.close();dom.window.close();await rm(bundleDir,{recursive:true,force:true})
 const failed=results.filter(x=>x.status==='FAIL').length
 console.log(JSON.stringify({environment:'Actual React UI + jsdom/fake-indexeddb; synthetic origin and files only',results,passed:results.length-failed,failed},null,2))
 if(failed)process.exitCode=1
 // Application export uses 30s Blob cleanup; synthetic process can end now.
 process.exit(failed?1:0)
}
