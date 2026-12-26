import {openNewFilesDOM,openDesktopActionsDOM,openDesktopSpotlightDOM,openSettingsTileDOM} from './desktop-actions-helper.mjs'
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
const until=async(fn,label='',ms=10000)=>{const start=Date.now();while(Date.now()-start<ms){const result=fn();if(result)return result;await sleep(25)}throw Error('Timed out waiting for '+label+'; visible: '+document.body.textContent.slice(-650))}
let module
const results=[]
async function recoveryRecords(){
 const database=await new Promise((res,rej)=>{const req=fake.indexedDB.open('study-desktop-recovery-v1');req.onsuccess=()=>res(req.result);req.onerror=()=>rej(req.error)})
 try {
  const tx=database.transaction('drafts','readonly')
  return await new Promise((res,rej)=>{const req=tx.objectStore('drafts').getAll();req.onsuccess=()=>res(req.result.sort((a,b)=>a.ownerId.localeCompare(b.ownerId)));req.onerror=()=>rej(req.error)})
 }finally{database.close()}
}
async function pollRecords(predicate,label){const start=Date.now();while(Date.now()-start<10000){const rs=await recoveryRecords();if(predicate(rs))return rs;await sleep(50)}throw Error("Timed out waiting for journal "+label)}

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
 console.log('Bundling actual React application and store')
 await build({stdin:{contents:"export * from './src/storage/store';export * from './src/shared/editor/drafts';export * from './src/desktop/collection-routing';export const startApp=()=>import('./src/app/main');",resolveDir:checkout,loader:'tsx',sourcefile:'qa-app-entry.tsx'},platform:'node',format:'esm',bundle:true,outfile:target,jsx:'automatic',logLevel:'error'})
 module=await import(pathToFileURL(target).href)



 const base={order:1,updated:1700000000000,type:'notes',parentId:''},a={...base,id:'a',name:'Island A'},b={...base,id:'b',name:'Island B'};let consent=false,confirmations=[],duringConfirm=()=>{};dom.window.confirm=msg=>{confirmations.push(String(msg));duringConfirm();return consent};set('confirm',dom.window.confirm)
 await module.db.open();await module.db.entries.bulkPut([a,b]);await module.db.preferences.put({...module.prefs});module.db.close();await module.startApp();await until(()=>document.querySelector('#desktop .finder-desktop[role="region"]'),'cold startup')
 const rows=()=>module.getCollectionDraftActionsSnapshot(),panel=()=>document.querySelector('.island-panel'),pill=()=>document.querySelector('.island-pill'),visibleRow=name=>[...panel().querySelectorAll('.island-unsaved-row')].find(x=>x.querySelector('.island-unsaved-name strong')?.textContent===name)
 const state=async()=>({children:(await module.db.entries.toArray()).filter(x=>x.parentId==='a'||x.parentId==='b'),drafts:rows().map(x=>({owner:x.ownerId,child:x.childName,saving:x.saving})).sort((a,b)=>a.owner.localeCompare(b.owner))})
 async function dirty(owner,title,body){const el=await until(()=>document.querySelector('[data-file-id="'+owner.id+'"] .file-tile'),'tile '+owner.id);el.dispatchEvent(new MouseEvent('dblclick',{bubbles:true}));const w=await until(()=>active()?.dataset.entryId===owner.id&&active(),'open notes');await click('New note',w);setValue(await until(()=>w.querySelector('input[aria-label="Note title"]')) ,title);const e=await until(()=>w.querySelector('.editor.tiptap')?.editor,'editor');e.commands.setContent('<p>'+body+'</p>');await until(()=>rows().some(x=>x.ownerId===owner.id),'dirty registered');return w}
 await test('two real dirty notes, exact per-owner discard control and isolation',async()=>{const wA=await dirty(a,'Same note','First unsaved தமிழ்');await click('Minimize window',wA);await until(()=>wA.hidden,'A minimized');const wB=await dirty(b,'Same note','Second unsaved தமிழ்');await until(()=>rows().length===2&&pill().textContent.includes('2 unsaved'),'two unsaved');const before=await state();assert.deepEqual(before.children,[]);assert.equal(before.drafts.length,2);pill().click();await until(panel,'expand Island');const ar=await until(()=>visibleRow('Island A.notes'),'Island A row'),br=await until(()=>visibleRow('Island B.notes'),'Island B row');const names=x=>[...x.querySelectorAll('button')].map(c=>c.getAttribute('aria-label'));console.log('ACTUAL_ISLAND_ROW_ACTIONS',JSON.stringify({a:names(ar),b:names(br),before}));const discard=()=>[...visibleRow('Island A.notes').querySelectorAll('button')].find(x=>/^Discard /.test(x.getAttribute('aria-label')||''));
 const baselineJournal=await pollRecords(rs=>rs.length===2&&rs[0].html.includes('First unsaved தமிழ்')&&rs[1].html.includes('Second unsaved தமிழ்'),'baseline');
 const editorA=wA.querySelector('.editor.tiptap').editor,editorB=wB.querySelector('.editor.tiptap').editor;
 const beforeA=editorA.getHTML(),beforeB=editorB.getHTML(),rowA=rows().find(r=>r.ownerId==='a');let revisionBefore=module.collectionDraftRevision(rowA);
 assert.equal(beforeA,'<p>First unsaved தமிழ்</p>');assert.equal(beforeB,'<p>Second unsaved தமிழ்</p>');assert.ok(revisionBefore)
 const beforeCommitted=await module.db.entries.toArray()
 const d=discard();assert.ok(d,'required direct Discard absent');d.click();await until(()=>confirmations.length===1,'confirm requested');assert.match(confirmations[0],/discard/i);await sleep(150);assert.deepEqual(await state(),before,'cancel confirmation changes neither draft nor data');consent=true;
 // Keep the original registry-only stale-revision check, then exercise the actual editor mutation path.
 duringConfirm=()=>module.notifyCollectionDraftActions('a',true);discard().click();await until(()=>confirmations.length===2,'registry revision changed at confirmation');await sleep(150);assert.deepEqual(await state(),before,'stale confirmed registry revision must not discard any draft');assert.notEqual(module.collectionDraftRevision(rowA),revisionBefore);revisionBefore=module.collectionDraftRevision(rowA);let actualMutationCount=0;
 duringConfirm=()=>{actualMutationCount++;assert.equal(module.collectionDraftRevision(rowA),revisionBefore);assert.ok(editorA.commands.setContent('<p>First revised body only தமிழ் <strong>bold</strong></p>'));assert.equal(editorA.getHTML(),'<p>First revised body only தமிழ் <strong>bold</strong></p>');assert.equal(rows().find(r=>r.ownerId==='a'),rowA,'display identity must remain same');assert.notEqual(module.collectionDraftRevision(rowA),revisionBefore,'actual editor update invalidates stale revision synchronously');};
 discard().click();await until(()=>confirmations.length===3,'revision changed at confirmation');assert.equal(actualMutationCount,1);
 await sleep(150);assert.deepEqual(await state(),before,'stale confirmed revision must not discard any draft');
 assert.match(document.querySelector('.island-unsaved [role=status]')?.textContent??'',/changed.*review/i);
 const latestJournal=await pollRecords(rs=>rs.length===2&&rs[0].html==='<p>First revised body only தமிழ் <strong>bold</strong></p>','A body-only revised journal');
 assert.equal(latestJournal[0].childId,baselineJournal[0].childId,'same actual journal child id');assert.equal(latestJournal[0].title,baselineJournal[0].title,'same actual journal title');assert.equal(latestJournal[0].revision,baselineJournal[0].revision+1);assert.deepEqual(latestJournal[1],baselineJournal[1],'B journal must remain byte-for-byte equivalent');assert.equal(editorB.getHTML(),beforeB);assert.deepEqual(await module.db.entries.toArray(),beforeCommitted,'no durable commit');
 console.log('BODY_ONLY_STALE_DISCARD',JSON.stringify({actualMutationCount,oldHtml:beforeA,newHtml:editorA.getHTML(),sameDisplayIdentity:rows().find(r=>r.ownerId==='a')===rowA,title:latestJournal[0].title,childId:latestJournal[0].childId,oldRevision:baselineJournal[0].revision,newRevision:latestJournal[0].revision,BUnchanged:true,durableUnchanged:true,feedback:document.querySelector('.island-unsaved [role=status]')?.textContent}));
 duringConfirm=()=>{};discard().click();await until(()=>confirmations.length===4&&rows().length===1&&rows()[0].ownerId==='b','confirmed exact A discard');assert.deepEqual((await state()).children,[]);assert.deepEqual((await state()).drafts,[before.drafts[1]]);assert.ok(wB.querySelector('.editor.tiptap').textContent.includes('Second unsaved தமிழ்'));await until(()=>!visibleRow('Island A.notes'),'exact row removed');const afterJournal=await pollRecords(rs=>rs.length===1&&rs[0].ownerId==='b','only B after fresh confirm');assert.deepEqual(afterJournal,[baselineJournal[1]]);assert.deepEqual(await module.db.entries.toArray(),beforeCommitted);console.log('FRESH_DISCARD_ONLY_A_JOURNAL',JSON.stringify({remaining:afterJournal.map(r=>({owner:r.ownerId,childId:r.childId,title:r.title,html:r.html,revision:r.revision})),durableUnchanged:true}));console.log('DIRECT_DISCARD_CONFIRMED_EXACT_ONE' ,JSON.stringify({confirmations,state:await state()}))
 })
 await test('a replacement registration during Island Save cannot save a different draft',async()=>{
  if(!panel())pill().click()
  await until(panel,'expanded Island for Save race')
  let replacementCalls=0,unregister=()=>{}
  const replacement={getDraft:()=>({name:'Island B.notes',childId:'@new',childName:'Replacement note'}),save:async()=>{replacementCalls++;return true},discard:async()=>true}
  const race=()=>{unregister=module.registerCollectionDraftActions('b',replacement)}
  window.addEventListener('study-focus-collection-draft',race,{once:true})
  const target=await until(()=>[...visibleRow('Island B.notes').querySelectorAll('button')].find(x=>/^Save /.test(x.getAttribute('aria-label')||'')),'old B Save')
  try{
   target.click()
   await until(()=>document.querySelector('.island-unsaved [role=status]')?.textContent,'Save result')
   await sleep(150)
   console.log('ISLAND_SAVE_REPLACEMENT',JSON.stringify({replacementCalls,rows:rows(),feedback:document.querySelector('.island-unsaved [role=status]')?.textContent}))
   assert.equal(replacementCalls,0,'old Save action must not commit newly registered draft')
   assert.equal((await state()).children.length,0)
  }finally{window.removeEventListener('study-focus-collection-draft',race);unregister()}
 })
 }finally{console.log(JSON.stringify({results,passed:results.filter(x=>x.status==='PASS').length,failed:results.filter(x=>x.status==='FAIL').length}));dom.window.close();await rm(bundleDir,{recursive:true,force:true});process.exitCode=results.some(x=>x.status==='FAIL')?1:0}
