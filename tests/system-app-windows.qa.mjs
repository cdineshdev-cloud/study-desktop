/** Real app system window shell, synthetic JSDOM and IndexedDB. No user records. */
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
dom.window.HTMLDialogElement.prototype.showModal=function(){this.setAttribute('open','')}
dom.window.HTMLDialogElement.prototype.close=function(){this.removeAttribute('open');this.dispatchEvent(new Event('close'))}
set('FileReader',class{ async readAsDataURL(blob){try{this.result='data:'+blob.type+';base64,'+Buffer.from(await blob.arrayBuffer()).toString('base64');this.onload?.()}catch(e){this.error=e;this.onerror?.()}}})
const width=Number(process.env.QA_WIDTH||1280),phone=width<=650;set('innerWidth',width);set('innerHeight',800)
const media=query=>({matches:phone&&query.includes('max-width:650px'),addEventListener(){},removeEventListener(){},addListener(){},removeListener(){}})
set('matchMedia',media);dom.window.matchMedia=media
set('CSS',{escape:s=>String(s).replace(/[^a-zA-Z0-9_-]/g,'\\$&')})
dom.window.HTMLElement.prototype.scrollTo=function(){}

set('BroadcastChannel',dom.window.BroadcastChannel)



const dir=await mkdtemp(join(tmpdir(),'study-system-windows-')),checkout=resolve(dirname(fileURLToPath(import.meta.url)),'..'),target=join(dir,'bundle.mjs')
let m
const sleep=ms=>new Promise(r=>setTimeout(r,ms)),until=async(fn,label)=>{const start=Date.now();while(Date.now()-start<20000){const value=fn();if(value)return value;await sleep(20)}throw Error('Timed out '+label+': '+document.body.textContent.slice(-300))}
const system=name=>document.querySelector('.window[data-system-window="'+name+'"]')
const shortcut=name=>document.querySelector('#desktop .desktop-system-shortcuts button[aria-label="'+name+'"]')
const headerButton=(w,name)=>w.querySelector(':scope > header '+(phone?'button.phone':'div.lights button')+'[aria-label="'+name+'"]')
const click=el=>{assert.ok(el);el.click()}
const active=name=>system(name)&&!system(name).hidden&&system(name).classList.contains('active')
try{
 await build({stdin:{contents:"export * from './src/storage/store';export const startApp=()=>import('./src/app/main')",resolveDir:checkout,loader:'tsx',sourcefile:'system-window.qa.ts'},platform:'node',format:'esm',bundle:true,outfile:target,logLevel:'error'})
 m=await import(pathToFileURL(target).href);await m.startApp()
 const openSystemApp=async(name)=>{const groupBtn=await until(()=>document.querySelector('#desktop button[aria-label="Open System"]'),'System group button');click(groupBtn);const dlg=await until(()=>document.querySelector('dialog[open][aria-label="System"]'),'System dialog');const label=name==='Flowchart Documentation'?'Open Flowchart Docs':'Open '+name;const item=await until(()=>dlg.querySelector('button[aria-label="'+label+'"]'),label);click(item)}
 const names=['Trash','Settings','Shortcuts','Flowchart Documentation','Favourites','Pod']
 
 
 assert.equal(await m.db.entries.count(),0);const positionsBefore=await m.db.positions.count()
 for(const name of names){
  await openSystemApp(name);await until(()=>active(name),name+' active')
  const win=system(name);assert.equal(win.getAttribute('aria-label'),name);assert.equal(win.closest('dialog'),null);assert.equal(win.hasAttribute('data-entry-id'),false)
  if(name==='Shortcuts')assert.match(win.textContent,/Keyboard.*Search everywhere.*Switch windows/s)
  if(name==='Flowchart Documentation'){
   await until(()=>win.querySelector('.flowchart-documentation'),'documentation controls')
   assert.equal(win.querySelectorAll('[aria-label^="Copy example:"]').length,30)
   assert.equal(win.querySelectorAll('[aria-label^="Preview example:"]').length,30)
   assert.equal(win.querySelectorAll('[aria-label^="Use example:"]').length,0,'Desktop docs must not target any editor')
  }
  if(!phone){click(headerButton(win,'Maximize / restore window'));await until(()=>win.classList.contains('maximized'),'maximized');click(headerButton(win,'Maximize / restore window'));await until(()=>!win.classList.contains('maximized'),'restored')}
  click(headerButton(win,'Minimize window'));await until(()=>win.hidden,'minimized')
  await openSystemApp(name);await until(()=>active(name),'raised same system window');assert.equal(system(name),win);assert.equal(document.querySelectorAll('.window[data-system-window="'+name+'"]').length,1)
  click(headerButton(win,'Minimize window'));await until(()=>win.hidden,'minimized again')
 }
 if(phone&&document.querySelector('#dock[hidden]'))click(document.querySelector('#dock-trigger'))
 const dock=await until(()=>document.querySelector('#dock:not([hidden])'),'open windows Dock')
 assert.equal(dock.querySelectorAll('.dock-window').length,6)
 assert.deepEqual([...dock.querySelectorAll('svg[data-system-art]')].map(s=>s.getAttribute('data-system-art')),names)
 const gradientIds=[...document.querySelectorAll('svg[data-system-art] defs [id]')].map(s=>s.id)
 assert.equal(new Set(gradientIds).size,gradientIds.length,'Desktop/Dock gradient IDs must not collide')
 assert.deepEqual([...dock.querySelectorAll('.dock-window .dock-label')].map(b=>b.textContent),names)
 for(const name of names){
  await openSystemApp(name);await until(()=>active(name),'raised '+name);const win=system(name)
  click(headerButton(win,'Close window'));await until(()=>!win.isConnected,'closed '+name)
 }
 assert.equal(document.querySelectorAll('.window[data-system-window]').length,0);assert.equal(document.querySelector('#dock')?.hidden,true);assert.equal(document.querySelectorAll('#dock-shell .dock-window').length,0)
 assert.equal(await m.db.entries.count(),0);assert.equal(await m.db.positions.count(),positionsBefore)
 // Starred nested files/folders remain original records, and stars in
 // trashed ancestors are not available. The path action uses the actual parent ID.
 const base=m.fresh('folder','','Favourite fixture'),nested={...m.fresh('folder',base.id,'Nested folder'),star:true},item={...m.fresh('notes',nested.id,'Nested favourite'),star:true}
 const unstarred=m.fresh('notes',nested.id,'Unstarred file'),trashedParent={...m.fresh('folder',base.id,'Deleted ancestor'),trash:Date.now()},hidden={...m.fresh('notes',trashedParent.id,'Hidden favourite'),star:true}
 await m.put(base,nested,item,unstarred,trashedParent,hidden)
 const storedCount=await m.db.entries.count();await openSystemApp('Favourites');const fav=await until(()=>active('Favourites')&&system('Favourites'),'favourites opened')
 assert.equal(fav.querySelectorAll('.favourite-row').length,2);assert.match(fav.textContent,/Desktop \/ Favourite fixture \/ Nested folder/);assert.ok(!fav.textContent.includes('Hidden favourite')&&!fav.textContent.includes('Unstarred file'))
 const location=()=>fav.querySelector('[aria-label="Open File Location: Nested favourite.notes"]')
 const exactBefore=await m.db.entries.get(item.id)
 const remove=fav.querySelector('[aria-label="Remove from Favourites: Nested favourite.notes"]')
 remove.focus();click(remove);await until(()=>!location(),'unstar updates list');assert.deepEqual(await m.db.entries.get(item.id),{...exactBefore,star:false});assert.equal(await m.db.entries.count(),storedCount)
 assert.equal(document.activeElement,fav.querySelector('input[type="search"],[aria-label="Open search favourites"]'),'removed row returns focus to search')

 await m.patch(item.id,{star:true});await until(location,'re-star updates list')
 click(location())
 const containing=await until(()=>document.querySelector('.window.active[data-entry-id="'+nested.id+'"]'),'exact containing folder opened')
 assert.ok(await until(()=>containing.querySelector('[data-file-id="'+item.id+'"]'),'original file in containing folder'))
 click(headerButton(containing,'Close window'));await until(()=>!containing.isConnected,'folder closed')
 await openSystemApp('Favourites');await until(()=>active('Favourites'),'same Favourites window raised')
 click(fav.querySelector('[aria-label="Open Nested favourite.notes"]'))
 const actualFile=await until(()=>document.querySelector('.window.active[data-entry-id="'+item.id+'"]'),'exact starred file opened')
 assert.equal(await m.db.entries.count(),storedCount,'open/location must not manufacture or mutate entries')
 click(headerButton(actualFile,'Close window'));await until(()=>!actualFile.isConnected,'opened file closed')
 click(headerButton(fav,'Close window'));await until(()=>!fav.isConnected,'favourites closed')
 console.log('PASS nested starred file, folder, live star changes, excluded trashed descendants, exact containing folder, exact file, no synthetic records')
 // Open actual Flowchart collection and launch documentation from its own
 // button; Use example must target only the originating file as an unsaved draft.
 const owner=m.fresh('flowcharts','','Documentation route fixture');await m.put(owner)
 const tile=await until(()=>document.querySelector('#desktop [data-file-id="'+owner.id+'"] .file-tile'),'flowchart fixture tile');click(tile)
 const sourceWin=await until(()=>document.querySelector('.window[data-entry-id="'+owner.id+'"]'),'flowchart file window')
 const launcherInFile=await until(()=>sourceWin.querySelector('button[aria-label="Flowchart Documentation"]:not(:disabled)'),'file documentation launcher')
 click(launcherInFile);const docs=await until(()=>system('Flowchart Documentation')?.querySelector('[aria-label="Use example: Flowchart"]')&&system('Flowchart Documentation'),'documentation opened from file')
 assert.equal(document.querySelectorAll('.window[data-system-window="Flowchart Documentation"]').length,1)
 click(docs.querySelector('[aria-label="Use example: Flowchart"]'))
 const editor=await until(()=>sourceWin.querySelector('textarea[aria-label="Flowchart code"]'),'new flowchart draft')
 assert.ok(editor.value.startsWith('flowchart LR'));assert.ok(sourceWin.classList.contains('active'));assert.equal(await m.db.entries.count(),storedCount+1,'Using documentation creates only an unsaved draft')
 assert.equal(docs.querySelectorAll('[aria-label^="Use example:"]').length,0,'Changed source route removes stale Use action')
 console.log('PASS 30 local examples, desktop copy-only, actual file launch and explicit Use creates unsaved draft, stale action removed')
 // Actual Trash confirmation, Cancel, atomic rollback and exact data isolation.
 const extra={...m.fresh('notes',base.id,'Second deleted entry'),trash:Date.now()}
 await m.put(extra)
 await openSystemApp('Trash');const trashWin=await until(()=>active('Trash')&&system('Trash'),'Trash open')
 const empty=trashWin.querySelector('[aria-label="Empty Trash"]')
 const confirm=()=>document.querySelector('dialog[open]')
 click(empty);await until(confirm,'empty confirmation')
 click(confirm().querySelector('[aria-label="Cancel"]'));await until(()=>!confirm(),'Cancel closes only dialog')
 assert.ok(await m.db.entries.get(trashedParent.id));assert.ok(await m.db.entries.get(hidden.id));assert.ok(await m.db.entries.get(extra.id))
 await assert.rejects(m.purgeTrash([extra.id,item.id]),/Trash changed/)
 assert.ok(await m.db.entries.get(extra.id),'restored/live target prevents whole batch')
 const original=m.db.assets.bulkDelete;m.db.assets.bulkDelete=async()=>{throw Error('QA atomic batch failure')}
 try{await assert.rejects(m.purgeTrash([extra.id,trashedParent.id]),/QA atomic batch failure/)}finally{m.db.assets.bulkDelete=original}
 assert.ok(await m.db.entries.get(extra.id));assert.ok(await m.db.entries.get(trashedParent.id));assert.ok(await m.db.entries.get(hidden.id))
 click(empty);const warning=await until(confirm,'confirm empty');assert.match(warning.textContent,/Permanently delete 2 items and 1 nested item/)
 warning.querySelector('button.danger').click();await until(()=>!confirm(),'confirmed empty finished')
 assert.equal(await m.db.entries.get(extra.id),undefined);assert.equal(await m.db.entries.get(trashedParent.id),undefined);assert.equal(await m.db.entries.get(hidden.id),undefined)
 assert.deepEqual(await m.db.entries.get(item.id),{...exactBefore,star:true});assert.ok(await m.db.entries.get(base.id));assert.ok(await m.db.entries.get(unstarred.id))
 await until(()=>trashWin.textContent.includes('No items in Trash.'),'empty state');assert.equal(empty.disabled,true)
 console.log('PASS Empty Trash confirmation, cancel, stale/live rejection, transaction rollback, nested purge, live files unchanged')

 console.log('PASS six distinct real system windows, no duplicates, Dock, minimize, close, no persistent synthetic entries/positions at '+width+'px')
}finally{m?.db.close();dom.window.close();await rm(dir,{recursive:true,force:true})}
