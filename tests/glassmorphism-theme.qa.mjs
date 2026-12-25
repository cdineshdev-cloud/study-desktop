import {openDesktopActionsDOM,openSettingsTileDOM} from './desktop-actions-helper.mjs'
/** Actual React Themes gallery, synthetic IndexedDB and unchanged portable .dc roundtrip. */
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {resolve,join,dirname} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {build} from 'esbuild'
const selectedTheme=process.argv.includes('--bubble')?'Bubble Glass':process.argv.includes('--light')?'Glassmorphism Light':'Glassmorphism Dark'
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
const dir=await mkdtemp(join(tmpdir(),'study-glass-theme-')),checkout=resolve(dirname(fileURLToPath(import.meta.url)),'..'),target=join(dir,'app.mjs')
const wait=ms=>new Promise(r=>setTimeout(r,ms))
const until=async(fn,label)=>{const end=Date.now()+60000;while(Date.now()<end){const r=fn();if(r)return r;await wait(25)}throw Error('Timeout '+label)}
const button=(label,scope=document)=>scope.querySelector('button[aria-label="'+label+'"]')
async function click(label,scope=document){if(label==='Desktop actions'){openDesktopActionsDOM();await new Promise(r=>setTimeout(r,50));return}(await until(()=>button(label,scope),label)).click();await wait(50)}
const dialog=()=>document.querySelector('dialog[open]')
async function appearance(){
 await click('Desktop actions');await openSettingsTileDOM('Themes',until)
 return until(()=>dialog()?.getAttribute('aria-label')==='Themes'&&dialog(),'Themes dialog')
}
const select=(form,value)=>form.querySelector('input[name=theme][value='+JSON.stringify(value)+']').click()
async function apply(form){(await until(()=>[...form.querySelectorAll('button')].find(x=>x.textContent==='Apply'&&!x.disabled),'Apply')).click();await until(()=>!form.isConnected,'applied')}
let mod
try{
 await build({stdin:{contents:"import './src/app/main';export * from './src/storage/store';export * from './src/pwa/theme-chrome';export * from './src/backup/sdesk';export {sourceFromFrozenIdb} from './src/backup/idb-source';export {preparePortableImport,confirmPortableReplace} from './src/backup/portable-backup';",resolveDir:checkout,loader:'tsx',sourcefile:'qa-glass-theme-entry.tsx'},platform:'node',format:'esm',bundle:true,outfile:target,jsx:'automatic',logLevel:'error'})
 mod=await import(pathToFileURL(target).href);await until(()=>document.querySelector('#desktop .finder-desktop[role="region"]'),'ready');await mod.setPrefs()
 const before=await mod.db.preferences.get('prefs'),wall=document.body.style.backgroundImage,entries=await mod.db.entries.count(),assets=await mod.db.assets.count()
 assert.equal(before.theme,'System')
 let form=await appearance();assert.deepEqual([...form.querySelectorAll('input[name=theme]')].map(x=>x.value),['System','Light','Dark','Focus','Retro','Sketch','Notebook','Index Cards','Glassmorphism Light','Glassmorphism Dark','Bubble Glass','Sepia'])

 select(form,selectedTheme);assert.deepEqual(await mod.db.preferences.get('prefs'),before);assert.equal(document.documentElement.dataset.theme,'System')
 await click('Cancel',form);await until(()=>!form.isConnected,'canceled');assert.deepEqual(await mod.db.preferences.get('prefs'),before)
 form=await appearance();select(form,selectedTheme);await apply(form)
 assert.deepEqual(await mod.db.preferences.get('prefs'),{...before,theme:selectedTheme});assert.equal(document.documentElement.dataset.theme,selectedTheme);assert.equal(document.body.style.backgroundImage,wall);assert.equal(document.documentElement.classList.contains('dark'),selectedTheme==='Glassmorphism Dark')
 form=await appearance();assert.equal(form.querySelector('input[name=theme]:checked').value,selectedTheme);select(form,'System');await apply(form)
 assert.deepEqual(await mod.db.preferences.get('prefs'),before);assert.equal(await mod.db.entries.count(),entries);assert.equal(await mod.db.assets.count(),assets);assert.equal(document.body.style.backgroundImage,wall)
 // Unknown legacy theme remains untouched until explicit Apply; the paint
 // bootstrap and selected gallery choice agree on a safe System fallback.
 mod.prefs.theme='Unknown legacy theme';await mod.setPrefs();assert.equal(mod.applyThemeChrome(mod.prefs.theme,true),'System')
 form=await appearance();assert.equal(form.querySelector('input[name=theme]:checked').value,'System');assert.equal((await mod.db.preferences.get('prefs')).theme,'Unknown legacy theme')
 select(form,selectedTheme);await apply(form)
 // Pre-release generic glass name normalizes to the dark variant without a silent DB rewrite.
 mod.prefs.theme='Glassmorphism';await mod.setPrefs();assert.equal(mod.applyThemeChrome(mod.prefs.theme,true),'Glassmorphism Dark')
 form=await appearance();assert.equal(form.querySelector('input[name=theme]:checked').value,'Glassmorphism Dark');assert.equal((await mod.db.preferences.get('prefs')).theme,'Glassmorphism');select(form,selectedTheme);await apply(form)
 const expectedPrefs=await mod.db.preferences.get('prefs')
 const folder=mod.fresh('folder','','Synthetic Glass QA'),owner=mod.fresh('notes',folder.id,'Synthetic Notes'),note={...mod.fresh('note',owner.id,'தமிழ் theme'),html:'<h2>தமிழ் glass</h2><p><strong>Preserve exact formatting</strong></p>'}
 await mod.put(folder,owner,note);const expectedEntries=await mod.db.entries.toArray()
 const frozen=await mod.freezePortableSnapshot(),source=await mod.sourceFromFrozenIdb(frozen.connection,frozen.check),writer={chunks:[],write(x){this.chunks.push(new Uint8Array(x))},close(){},abort(){this.chunks=[]}}
 try{await mod.exportSdesk(source,writer)}finally{frozen.release()}
 const archive=new File(writer.chunks,'glass-theme.dc'),candidate=await mod.preparePortableImport(archive,new AbortController().signal,()=>{})
 try{assert.equal(candidate.report.verified,true);assert.deepEqual(await candidate.stage.get('preferences','prefs'),expectedPrefs);assert.equal(candidate.report.counts.entries,3);for(const row of expectedEntries)assert.deepEqual(await candidate.stage.get('entries',row.id),row)}
 catch(error){await candidate.stage.dispose();throw error}
 assert.deepEqual(await mod.db.entries.toArray(),expectedEntries);assert.deepEqual(await mod.db.preferences.get('prefs'),expectedPrefs)
 await mod.confirmPortableReplace(candidate,new AbortController().signal)
 const reload=join(dir,'reopened.mjs');await build({stdin:{contents:"export * from './src/storage/store';export * from './src/pwa/theme-chrome'",resolveDir:checkout,loader:'tsx'},bundle:true,platform:'node',format:'esm',outfile:reload,logLevel:'error'})
 simulateReload();const reopened=await import(pathToFileURL(reload).href);await reopened.init();assert.deepEqual(await reopened.db.preferences.get('prefs'),expectedPrefs);assert.deepEqual(await reopened.db.entries.toArray(),expectedEntries);assert.equal(reopened.applyThemeChrome(reopened.prefs.theme,true),selectedTheme);reopened.db.close()
 console.log('PASS '+selectedTheme+' theme-only Apply/Cancel, unknown legacy fallback, existing preferences and exact .dc export/verified activation/reopen roundtrip '+JSON.stringify({bytes:archive.size,entries:expectedEntries.length,theme:expectedPrefs.theme}))

}finally{try{mod?.db.close()}catch{};dom.window.close();await rm(dir,{recursive:true,force:true})}
