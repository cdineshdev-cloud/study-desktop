import {legacyImageRecovery} from './legacy-rich-image-fixture.mjs'
import {openNewFilesDOM,openDesktopActionsDOM,openSettingsTileDOM} from './desktop-actions-helper.mjs'
/** Actual React UI integration with synthetic JSDOM + fake IndexedDB. */
import assert from 'node:assert/strict'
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

let unmount
const ed=()=>document.querySelector('.term-editor-dialog[open] .editor.tiptap')?.editor
const form=()=>document.querySelector('.term-editor-dialog[open]')
async function mount(owner){unmount=module.mount(owner.id);await until(()=>button('Add term'),'terms mounted')}
async function lostApp(){unmount?.();unmount=undefined;await until(()=>!document.querySelector('.terms-view'),'terms closed')}
async function textAction(label,scope=form()){const b=await until(()=>[...scope?.querySelectorAll('button')??[]].find(b=>b.textContent.trim()===label&&!b.disabled),label);b.click();await sleep(50)}
function field(label,value){setValue(form().querySelector('[aria-label="'+label+'"]'),value)}
async function checkpoint(owner,title){let item;const end=Date.now()+20000;while(Date.now()<end){item=await module.studyRecoveryOffer(owner.id);if(item?.summary.title===title&&document.body.textContent.includes('Recovery checkpoint kept locally'))return item;await sleep(50)}throw Error('Recovery checkpoint unavailable: '+title+' '+document.body.textContent.slice(-400))}
try{
 const exact=await installWebpFixture(checkout),png=pngFixture()
 await build({stdin:{contents:`import React,{useState} from 'react';import{createRoot}from'react-dom/client';import Deck from './src/features/terms/deck';import {canLeaveCollection} from './src/desktop/collection-routing';let external;export const navigate=next=>external(next);export * from './src/storage/store';export * from './src/recovery/notes-recovery';export {prepareStagedAttachment} from './src/shared/common';export function mount(id){const root=createRoot(document.getElementById('root'));function App(){const [child,setChild]=useState();external=async next=>{if(!await canLeaveCollection(id))return false;setChild(next);return true};return <Deck id={id} childId={child} onOpenChild={setChild}/>};root.render(<App/>);return ()=>root.unmount()}`,resolveDir:checkout,loader:'tsx'},bundle:true,platform:'node',format:'esm',outfile:target,logLevel:'error'})
 module=await import(pathToFileURL(target).href);await module.init();dom.window.confirm=()=>true
 const owner=module.fresh('deck','','Recovered Terms'),existing={...module.fresh('card',owner.id,'Existing term'),answer:'Old meaning',trick:'Old memory',html:'<p>Old rich content</p>'};await module.put(owner,existing)
 let original
 await test('New Terms text/meaning/memory/rich Extra and staged WebP recover separately; no archive or committed data',async()=>{
  await mount(owner);await click('Add term');await until(ed,'Term extra editor');field('Text','தமிழ் recovered term');field('Meaning','தமிழ் meaning');field('Memory Trick','தமிழ் memory trick');ed().commands.setContent('<p>Extra <strong>bold</strong> தமிழ்</p>',{emitUpdate:true})
  assert.equal(button('Insert image',form()),null);const textOnly=ed().getHTML();form().querySelector('.editor-surface').dispatchEvent(new CustomEvent('insert-study-file',{detail:new File([png],'term-draft.png',{type:'image/png'})}));await sleep(150);assert.equal(ed().getHTML(),textOnly);original=await checkpoint(owner,'தமிழ் recovered term')
  await assert.rejects(()=>module.discardStudyRecovery(original.summary),/open in an editor/);assert.equal(await module.db.assets.count(),0);assert.equal(module.kids(owner.id).length,1)
  await lostApp();assert.equal(module.unsaved(),false);original=await legacyImageRecovery(module,owner,{offer:original},new File([png],'term-draft.png',{type:'image/png'}));const restored=await module.restoreStudyRecovery(original);assert.equal(restored.row.answer,'தமிழ் meaning');assert.equal(restored.row.trick,'தமிழ் memory trick');assert.equal(restored.assets.size,1);module.releaseRecoveryReservation(restored)
  const backup=await module.makeBackup();assert.equal(backup.entries.length,2);assert.equal(backup.assets.length,0);assert.doesNotMatch(JSON.stringify(backup),/recovered term|term-draft.png/)
 })
 await test('Explicit Restore recovers exact Term child ID and data, explicit Save atomically commits exact WebP, removes journal',async()=>{
  await mount(owner);await until(()=>button('Restore recovery draft'),'recovery offer');assert.equal(button('Add term').disabled,true);assert.equal(form(),null);await click('Restore recovery draft');await until(ed,'restored Term extra')
  assert.equal(form().querySelector('[aria-label="Text"]').value,'தமிழ் recovered term');assert.equal(form().querySelector('[aria-label="Meaning"]').value,'தமிழ் meaning');assert.equal(form().querySelector('[aria-label="Memory Trick"]').value,'தமிழ் memory trick');assert.match(ed().getHTML(),/<strong>bold<\/strong>/);assert.match(ed().getHTML(),/term-draft.png/);assert.equal(await module.db.assets.count(),0);assert.equal(module.kids(owner.id).length,1)
  await textAction('Save');await until(()=>!form()&&module.get(original.summary.childId),'explicit term saved')
  const saved=module.get(original.summary.childId);assert.equal(saved.name,'தமிழ் recovered term');assert.equal(saved.answer,'தமிழ் meaning');assert.equal(saved.trick,'தமிழ் memory trick');assert.match(saved.html,/term-draft.png/);const assets=await module.db.assets.toArray();assert.equal(assets.length,1);await exact(png,assets[0].blob)
  assert.equal(await module.studyRecoveryOffer(owner.id),undefined);await lostApp()
 })
 await test('Existing recovered edit can be canceled explicitly without altering exact committed item',async()=>{
  await mount(owner);await click('Edit Existing term');await until(ed,'existing Terms editor');field('Meaning','changed only in recovery');field('Memory Trick','new memory hint');await checkpoint(owner,'Existing term');assert.equal(module.get(existing.id).answer,'Old meaning');await lostApp()
  await mount(owner);await click('Restore recovery draft');await until(ed,'restored existing term');assert.equal(form().querySelector('[aria-label="Meaning"]').value,'changed only in recovery');assert.equal(form().querySelector('[aria-label="Memory Trick"]').value,'new memory hint');assert.equal(module.get(existing.id).answer,'Old meaning')
  await textAction('Cancel');await textAction('Discard');await until(()=>!form(),'explicit cancel');assert.equal(module.get(existing.id).answer,'Old meaning');assert.equal(module.get(existing.id).trick,'Old memory');assert.equal(await module.studyRecoveryOffer(owner.id),undefined);await lostApp()
 })
 await test('Discard without Restore removes only recovery; legacy and existing note untouched',async()=>{
  await mount(owner);await click('Edit Existing term');await until(ed,'edit again');field('Meaning','remove recovery only');await checkpoint(owner,'Existing term');await lostApp()
  await mount(owner);await click('Discard recovery draft');await until(()=>!button('Restore recovery draft'),'offer discarded');assert.equal(form(),null);assert.equal(module.get(existing.id).answer,'Old meaning');assert.equal(await module.studyRecoveryOffer(owner.id),undefined);await lostApp()
 })

 await test('External guarded navigation from restored item clears handoff and opens another fresh editable Term',async()=>{
  await mount(owner);await click('Edit Existing term');await until(ed,'existing edit');field('Meaning','recover before external navigation');await checkpoint(owner,'Existing term');await lostApp()
  await mount(owner);await click('Restore recovery draft');await until(ed,'restored term');assert.equal(form().querySelector('[aria-label="Meaning"]').value,'recover before external navigation')
  assert.equal(await module.navigate('@new'),true);await until(()=>form()?.getAttribute('aria-label')==='Add term'&&ed(),'new editable term after guard')
  assert.equal(form().querySelector('[aria-label="Text"]').value,'');assert.equal(module.get(existing.id).answer,'Old meaning');assert.equal(await module.studyRecoveryOffer(owner.id),undefined)
  await textAction('Cancel');await until(()=>!form(),'clean next term closed');await lostApp()
 })
}finally{unmount?.();console.log(JSON.stringify({results,passed:results.filter(r=>r.status==='PASS').length,failed:results.filter(r=>r.status==='FAIL').length},null,2));module?.db.close();dom.window.close();await rm(bundleDir,{recursive:true,force:true});process.exit(results.some(r=>r.status==='FAIL')?1:0)}
