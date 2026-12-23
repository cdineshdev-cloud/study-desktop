import {openDesktopActionsDOM} from './desktop-actions-helper.mjs'
/** Actual React Appearance UI and synthetic IndexedDB; no real data or backup operations. */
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
const locks=new Set()
Object.defineProperty(navigator,'locks',{value:{request:(name,_opts,fn)=>{
 if(locks.has(name))return Promise.resolve(fn(null))
 locks.add(name);return Promise.resolve(fn({name})).finally(()=>locks.delete(name))
}}})
const simulateReload=()=>locks.clear() // Test-only release: browser navigation would release Web Locks.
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
const dir=await mkdtemp(join(tmpdir(),'study-index-cards-')),checkout=resolve(dirname(fileURLToPath(import.meta.url)),'..'),target=join(dir,'app.mjs')
const wait=ms=>new Promise(r=>setTimeout(r,ms))
const until=async(fn,label)=>{const end=Date.now()+60000;while(Date.now()<end){const r=fn();if(r)return r;await wait(25)}throw Error('Timeout '+label)}
const button=(label,scope=document)=>scope.querySelector('button[aria-label="'+label+'"]')
async function click(label,scope=document){if(label==='Desktop actions'){openDesktopActionsDOM();await new Promise(r=>setTimeout(r,50));return}(await until(()=>button(label,scope),label)).click();await wait(50)}
const dialog=()=>document.querySelector('dialog[open]')
async function appearance(){
 await click('Desktop actions');(await until(()=>[...document.querySelectorAll('[role=menuitem]')].find(el=>el.textContent==='Change Wallpaper / Appearance'),'Appearance menu')).click()
 return until(()=>dialog()?.getAttribute('aria-label')==='Appearance'&&dialog(),'Appearance dialog')
}
const select=(form,value)=>{form.querySelector('select[name=theme]').value=value;form.querySelector('select[name=theme]').dispatchEvent(new Event('change',{bubbles:true}))}
async function apply(form){(await until(()=>[...form.querySelectorAll('button')].find(x=>x.textContent==='Apply'&&!x.disabled),'Apply')).click();await until(()=>!form.isConnected,'applied')}
let mod
try{
 await build({stdin:{contents:"import './src/app/main';export * from './src/storage/store';",resolveDir:checkout,loader:'tsx',sourcefile:'qa-index-cards-entry.tsx'},platform:'node',format:'esm',bundle:true,outfile:target,jsx:'automatic',logLevel:'error'})
 mod=await import(pathToFileURL(target).href);await until(()=>document.querySelector('#desktop .finder-desktop[role="region"]'),'ready');await mod.setPrefs()
 const before=await mod.db.preferences.get('prefs'),wall=document.body.style.backgroundImage,entries=await mod.db.entries.count(),assets=await mod.db.assets.count()
 assert.equal(before.theme,'System')
 let form=await appearance();assert.deepEqual([...form.querySelector('select[name=theme]').options].map(x=>x.value),['System','Light','Dark','Focus','Retro','Sketch','Notebook','Index Cards'])
 select(form,'Index Cards');assert.deepEqual(await mod.db.preferences.get('prefs'),before);assert.equal(document.documentElement.dataset.theme,'System')
 await click('Cancel',form);await until(()=>!form.isConnected,'canceled');assert.deepEqual(await mod.db.preferences.get('prefs'),before)
 form=await appearance();select(form,'Index Cards');await apply(form)
 assert.deepEqual(await mod.db.preferences.get('prefs'),{...before,theme:'Index Cards'});assert.equal(document.documentElement.dataset.theme,'Index Cards');assert.equal(document.body.style.backgroundImage,wall);assert.equal(document.documentElement.classList.contains('dark'),false)
 form=await appearance();assert.equal(form.querySelector('select[name=theme]').value,'Index Cards');select(form,'System');await apply(form)
 assert.deepEqual(await mod.db.preferences.get('prefs'),before);assert.equal(await mod.db.entries.count(),entries);assert.equal(await mod.db.assets.count(),assets);assert.equal(document.body.style.backgroundImage,wall)
 console.log('PASS optional Index Cards explicit theme-only Apply, Cancel, reopening and System restore; no record or asset changes')
}finally{try{mod?.db.close()}catch{};dom.window.close();await rm(dir,{recursive:true,force:true})}
