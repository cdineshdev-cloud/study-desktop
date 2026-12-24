import {openNewFilesDOM,openDesktopActionsDOM,openSettingsTileDOM} from './desktop-actions-helper.mjs'
/** Actual React UI integration with synthetic JSDOM + fake IndexedDB. */
import assert from 'node:assert/strict'
import {deflateSync} from 'node:zlib'
import {createRequire} from 'node:module'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {resolve,join,dirname} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {build} from 'esbuild'
import {installWebpFixture,pngFixture} from './webp-ui-fixture.mjs'
const qaDeps=process.argv[2];if(!qaDeps)throw Error('Pass absolute test-only node_modules')
const req=createRequire(join(resolve(qaDeps),'..','package.json'))
const {JSDOM,VirtualConsole}=req('jsdom')
const fake=req('fake-indexeddb')
const dom=new JSDOM('<!doctype html><html><body><main id="root"></main><div id="warning" hidden></div><div id="toast" hidden></div></body></html>',{url:'https://qa-study-desktop.invalid/',pretendToBeVisual:true,virtualConsole:new VirtualConsole()})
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
dom.window.HTMLAnchorElement.prototype.click=function(){if(this.download)downloaded=blobs.get(this.href)}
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

// Native raster/canvas transport is simulated below; actual UI, staging,
// original bytes, and existing WebP WASM policy are used. Native pixel crop
// must also pass browser QA (the canvas mock checks exact draw coordinates).
function chunk(type,data){const body=Buffer.concat([Buffer.from(type),data]);let crc=0xffffffff;for(const b of body){crc^=b;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0)}const len=Buffer.alloc(4),tail=Buffer.alloc(4);len.writeUInt32BE(data.length);tail.writeUInt32BE((crc^0xffffffff)>>>0);return Buffer.concat([len,body,tail])}
function makePng(w,h,pixels){const hdr=Buffer.alloc(13);hdr.writeUInt32BE(w);hdr.writeUInt32BE(h,4);hdr[8]=8;hdr[9]=6;const raw=Buffer.alloc(h*(w*4+1));for(let y=0;y<h;y++)Buffer.from(pixels.slice(y*w*4,(y+1)*w*4)).copy(raw,y*(w*4+1)+1);return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',hdr),chunk('IDAT',deflateSync(raw)),chunk('IEND',Buffer.alloc(0))])}
const original=makePng(2,2,[255,0,0,255,12,34,56,255,0,255,0,255,0,0,255,255]),cropped=makePng(1,1,[12,34,56,255])
let cropDraw
dom.window.HTMLCanvasElement.prototype.getContext=function(){return {drawImage:(_image,...coords)=>{cropDraw=coords}}}
dom.window.HTMLCanvasElement.prototype.toBlob=function(cb,mime){assert.equal(mime,'image/png');assert.equal(this.width,1);assert.equal(this.height,1);cb(new Blob([cropped],{type:'image/png'}))}
set('Image',class{async decode(){const blob=blobs.get(this.src);const bytes=new Uint8Array(await blob.arrayBuffer()),view=new DataView(bytes.buffer);this.naturalWidth=view.getUint32(16);this.naturalHeight=view.getUint32(20)}})
const choice=()=>document.querySelector('dialog.image-choice-dialog[open]')
async function chooseFile(name,bytes=original){await click('Insert image');await selectFile(new File([bytes],name,{type:'image/png'}));return until(()=>choice()?.querySelector('[role=switch]')&&choice(),'Image choice')}
async function choiceAction(label){const b=await until(()=>[...choice()?.querySelectorAll('button')??[]].find(b=>b.textContent===label&&!b.disabled),label);b.click();await sleep(50)}
async function openCrop(){await choiceAction('Crop image');const img=await until(()=>choice()?.querySelector('.image-crop-preview img'),'local crop preview');Object.defineProperties(img,{naturalWidth:{value:2},naturalHeight:{value:2}});img.dispatchEvent(new Event('load'));await until(()=>choice()?.querySelector('.image-crop-rect'),'crop ready')}
function selectOne(){const input=[...choice().querySelectorAll('.image-crop-fields label')].find(label=>label.textContent==='Left').querySelector('input');setValue(input,'1');const height=[...choice().querySelectorAll('.image-crop-fields label')].find(label=>label.textContent==='Height').querySelector('input');setValue(height,'1')}
const chooseHd=()=>{const toggle=choice().querySelector('[role=switch]');assert.equal(toggle.disabled,false);toggle.click();assert.equal(toggle.checked,true);assert.match(choice().textContent,/HD images may increase your backup file size\./)}
try{
 const exact=await installWebpFixture(checkout)
 await build({stdin:{contents:"import React from 'react';import {createRoot} from 'react-dom/client';import {LegacyDocument} from './src/features/legacy/manual-document';import {init,fresh,put} from './src/storage/store';export * from './src/storage/store';export * from './src/recovery/notes-recovery';export * from './src/backup/portable-backup';export {prepareLegacyStagedAttachment} from './src/shared/common';await init();export const owner={...fresh('note','','QA Legacy Note'),html:'<p>Original</p>'};await put(owner);const root=createRoot(document.getElementById('root')!);export function mount(){root.render(<LegacyDocument id={owner.id}/>)};export function crash(){root.render(null)};mount();",resolveDir:checkout,loader:'tsx',sourcefile:'qa-legacy-hd-entry.tsx'},platform:'node',format:'esm',bundle:true,outfile:target,jsx:'automatic',logLevel:'error'})
 module=await import(pathToFileURL(target).href)
 const ed=()=>document.querySelector('.editor.tiptap')?.editor
 await test('Cancel picker dialog, unconfirmed crop and confirmed crop followed by Cancel do not alter note or IDB',async()=>{
  await until(()=>ed()&&!document.querySelector('[aria-label="Note title"]').disabled,'ready legacy editor')
  setValue(document.querySelector('[aria-label="Note title"]'),'Image choices')
  ed().commands.setContent('<p>தமிழ் saved only explicitly</p>',{emitUpdate:true})
  const before=ed().getHTML();await chooseFile('cancel.png');assert.equal(choice().querySelector('input[name=image-destination]:disabled').checked,false);assert.equal(choice().querySelector('input[name=image-destination]:checked').parentElement.textContent.startsWith('Save in File'),true);assert.equal(choice().querySelector('[role=switch]').checked,false);assert.doesNotMatch(choice().textContent,/HD images may increase your backup file size\./)
  await choiceAction('Cancel');await until(()=>!choice(),'canceled');assert.equal(ed().getHTML(),before);assert.equal(await module.db.assets.count(),0)
  await chooseFile('discard.png');await openCrop();selectOne();await choiceAction('Discard crop changes');assert.match(choice().textContent,/Whole image/);await choiceAction('Cancel');assert.equal(ed().getHTML(),before);assert.equal(await module.db.assets.count(),0)
  await chooseFile('confirm-cancel.png');await openCrop();selectOne();await choiceAction('Confirm crop');assert.match(choice().textContent,/Crop confirmed: 1 × 1/);await choiceAction('Cancel');assert.equal(ed().getHTML(),before);assert.equal(await module.db.assets.count(),0);assert.deepEqual(await module.db.entries.get(module.owner.id),module.owner);assert.equal(cropDraw,undefined)
 })
 await test('HD+File preserves whole original pixels after discarded crop; confirmed crop selects exact rectangle; manual Save commits both',async()=>{
  await chooseFile('hd-original.png');await openCrop();selectOne();await choiceAction('Discard crop changes');chooseHd();await choiceAction('Save');await until(()=>ed()?.getHTML().includes('hd-original.png'),'HD original staged');assert.equal(cropDraw,undefined);assert.equal(await module.db.assets.count(),0)
  await chooseFile('hd-cropped.png');await openCrop();selectOne();await choiceAction('Confirm crop');chooseHd();await choiceAction('Save');await until(()=>ed()?.getHTML().includes('hd-cropped.png'),'HD crop staged');assert.deepEqual(cropDraw,[1,0,1,1,0,0,1,1]);assert.equal(await module.db.assets.count(),0)
  await chooseFile('compressed-crop.png');await openCrop();selectOne();await choiceAction('Confirm crop');await choiceAction('Save');await until(()=>ed()?.getHTML().includes('compressed-crop.png'),'Compressed crop staged');assert.equal(await module.db.assets.count(),0);assert.deepEqual(await module.db.entries.get(module.owner.id),module.owner)
  // A genuinely over-cap lossless source is accepted as HD only.
  let seed=0x1234567;const many=new Uint8Array(384*384*4);for(let i=0;i<many.length;i+=4){for(let k=0;k<3;k++){seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;many[i+k]=seed>>>24}many[i+3]=255}
  const large=makePng(384,384,many)
  await chooseFile('hd-large.png',large);chooseHd();await choiceAction('Save');await until(()=>ed()?.getHTML().includes('hd-large.png'),'HD over-cap staged');assert.equal(await module.db.assets.count(),0)
  // The actual journal is checkpointed while the over-cap HD image is unsaved.
  await sleep(1400)
  assert.deepEqual(await module.db.entries.get(module.owner.id),module.owner)
  module.crash();await until(()=>!ed(),'editor unmounted')
  const offer=await module.studyRecoveryOffer(module.owner.id);assert.ok(offer?.restorable,offer?.reason)
  module.mount();const restore=await until(()=>[...document.querySelectorAll('button')].find(b=>b.textContent==='Restore recovery draft'&&!b.disabled),'recovery action');restore.click()
  await until(()=>ed()?.getHTML().includes('hd-large.png'),'recovered HD image')
  assert.equal(await module.db.assets.count(),0);assert.deepEqual(await module.db.entries.get(module.owner.id),module.owner)
  const save=await until(()=>[...document.querySelectorAll('.legacy-manual-actions button')].find(b=>b.textContent==='Save'&&!b.disabled),'manual save');save.click()
  await until(()=>document.querySelector('.legacy-manual-actions')?.textContent.includes('Saved ·'),'manually saved');const assets=await module.db.assets.toArray();assert.equal(assets.length,4)
  const byName=name=>assets.find(a=>a.name===name).blob
  await exact(original,byName('hd-original.png'))
  await exact(cropped,byName('hd-cropped.png'))
  await exact(cropped,byName('compressed-crop.png'));assert.ok(byName('hd-large.png').size>300000);await exact(large,byName('hd-large.png'),16*1024*1024)
  const row=await module.db.entries.get(module.owner.id);assert.match(row.html,/தமிழ் saved only explicitly/);assert.equal((row.html.match(/data-asset=/g)||[]).length,4)
  const signal=new AbortController().signal
  await module.exportPortable({kind:'download',name:'legacy-hd.dc'},signal,()=>{})
  assert.ok(downloaded)
  const restored=await module.preparePortableImport(downloaded,signal,()=>{});assert.equal(restored.report.verified,true)
  const read=(store,id)=>new Promise((res,rej)=>{const req=indexedDB.open(restored.stage.name);req.onsuccess=()=>{const db=req.result,r=db.transaction(store).objectStore(store).get(id);r.onsuccess=()=>{db.close();res(r.result)};r.onerror=()=>{db.close();rej(r.error)}};req.onerror=()=>rej(req.error)})
  assert.deepEqual(await read('entries',row.id),row)
  for(const asset of assets){const copy=await read('assets',asset.id);assert.equal(copy.name,asset.name);assert.equal(copy.blob.type,asset.blob.type);assert.deepEqual(new Uint8Array(await copy.blob.arrayBuffer()),new Uint8Array(await asset.blob.arrayBuffer()))}
  await restored.stage.dispose()
  // No staged bytes or record mutation after an actual Cancel in legacy UI.
  await chooseFile('cancel-hd.png');chooseHd();await choiceAction('Save');await until(()=>ed()?.getHTML().includes('cancel-hd.png'),'cancel HD staged')
  dom.window.confirm=()=>true;const cancel=await until(()=>[...document.querySelectorAll('.legacy-manual-actions button')].find(b=>b.textContent==='Cancel'&&!b.disabled),'cancel draft');cancel.click();await until(()=>ed()&&!ed().getHTML().includes('cancel-hd.png'),'cancel done')
  assert.deepEqual(await module.db.entries.get(row.id),row);assert.equal(await module.db.assets.count(),4)
  // Bound staged HD media without adding bytes to the database.
  const staged=new Map([['synthetic-large',{id:'synthetic-large',name:'placeholder.webp',blob:new Blob([new Uint8Array(12*1024*1024)],{type:'image/webp'})}]])
  await assert.rejects(module.prepareLegacyStagedAttachment(new File([original],'limit.png',{type:'image/png'}),true,staged,'hd'),/12 MiB/);assert.equal(staged.size,1);assert.equal(await module.db.assets.count(),4)
 })
}finally{console.log(JSON.stringify(results,null,2));dom.window.close();await rm(bundleDir,{recursive:true,force:true});process.exit(results.some(r=>r.status==='FAIL')?1:0)}
