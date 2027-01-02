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

set('BroadcastChannel',dom.window.BroadcastChannel)

const dir=await mkdtemp(join(tmpdir(),'media-recovery-audit-')),root=resolve(dirname(fileURLToPath(import.meta.url)),'..'),target=join(dir,'bundle.mjs')
try{
 await build({stdin:{contents:"export * from './src/storage/store';export * from './src/recovery/notes-recovery';export const startApp=()=>import('./src/app/main');",resolveDir:root,loader:'tsx',sourcefile:'audit.ts'},platform:'node',format:'esm',bundle:true,outfile:target,logLevel:'error'})
 const m=await import(pathToFileURL(target).href);await m.startApp()
 const sleep=ms=>new Promise(r=>setTimeout(r,ms)),until=async(fn,label)=>{const start=Date.now();while(Date.now()-start<20000){const value=fn();if(value)return value;await sleep(25)}throw Error('Timed out '+label+' '+document.body.textContent.slice(-400))}
 const button=(name,scope=document)=>scope.querySelector('button[aria-label="'+name+'"]:not(:disabled)')
 const click=async(name,scope=document)=>{(await until(()=>button(name,scope),name)).click();await sleep(40)}
 const dialog=()=>document.querySelector('dialog[open]')
 const desktop=await until(()=>document.querySelector('#desktop .finder-desktop[role="region"]'),'desktop');await sleep(150)
 const actions=async label=>{desktop.focus();desktop.dispatchEvent(new KeyboardEvent('keydown',{key:'F10',shiftKey:true,bubbles:true,cancelable:true}));const item=await until(()=>[...document.querySelectorAll('[role=menuitem]')].find(x=>x.textContent===label),label);item.click();return until(dialog,'opened dialog')}

 const validWebp=Buffer.from('UklGRhwAAABXRUJQVlA4TA8AAAAvAAAAAAfQ//73v/+BiOh/AAA=','base64'),asset={id:'img-shared-recovery',name:'Saved fixture.webp',blob:new Blob([validWebp],{type:'image/webp'})}
 const media='<figure data-asset="'+asset.id+'" data-media="image" data-caption="Saved fixture.webp"></figure>'
 const source={...m.fresh('note','','Source picture'),html:media}
 const owner=m.fresh('notes','','Destination notes'),saved={...m.fresh('note',owner.id,'Existing destination'),html:'<p>Original committed text</p>'}
 await m.saveAsset(asset);await m.put(source,owner,saved)
 const base=m.get(saved.id),html='<p>Unsaved copied image draft தமிழ்</p>'+media
 const journal=m.createStudyRecoveryJournal(owner.id,m.get(owner.id),()=>({base,row:{...base,html},html,assets:new Map(),queued:[]}),()=>{})
 assert.equal(await journal.checkpoint(),true);journal.abandon();assert.equal(m.unsaved(),false)
 const before=await m.studyRecoveryOffer(owner.id);assert.equal(before.restorable,true);assert.equal(await m.db.assets.count(),1)
 await m.patch(source.id,{trash:Date.now()});assert.equal((await m.studyRecoveryOffer(owner.id)).restorable,true)
 // Actual desktop context menu and permanent delete confirmation: visible
 // failure must preserve recovery and original trashed file, not close silently.
 await click('Trash',document.querySelector('#dock-shell'));const trashPanel=await until(()=>document.querySelector('.window[data-system-window="Trash"]'),'Trash window');await click('Permanently delete Source picture',trashPanel)
 const confirm=await until(()=>document.querySelector('dialog[aria-label="Permanently delete?"][open]'),'delete confirmation');
 (await until(()=>[...confirm.querySelectorAll('button')].find(x=>x.textContent==='Delete permanently'&&!x.disabled),'permanent confirmation enabled')).click()
 await until(()=>confirm.querySelector('[role=alert]')?.textContent.includes('Restore or explicitly discard Recovery drafts'),'visible fail-closed error')
 assert.equal(confirm.open,true);assert.ok(await m.db.entries.get(source.id));assert.ok(await m.db.assets.get(asset.id))
 await click('Close dialog',confirm);await click('Close window',trashPanel)
 console.log('PASS actual React permanent delete dialog shows refusal; source, bytes and draft intact')
 await assert.rejects(m.purge(source.id),/Restore or explicitly discard Recovery drafts.*No files or attachments were deleted/)
 const after=await m.studyRecoveryOffer(owner.id);assert.equal(after.restorable,true);assert.ok(m.get(source.id));assert.ok(await m.db.entries.get(source.id));assert.deepEqual(Buffer.from(await (await m.db.assets.get(asset.id)).blob.arrayBuffer()),validWebp);assert.equal(m.get(saved.id).html,saved.html)
 console.log('PASS unresolved existing image ref recovery survives refused atomic permanent delete')
 // No-asset permanent deletion must remain available.
 const noAsset=m.fresh('note','','Unrelated no asset');await m.put(noAsset);await m.patch(noAsset.id,{trash:Date.now()});await m.purge(noAsset.id);assert.equal(await m.db.entries.get(noAsset.id),undefined);assert.equal((await m.studyRecoveryOffer(owner.id)).restorable,true)
 // Shared committed references also make this deletion safe (no asset removed).
 const otherSaved={...m.fresh('note','','Second committed source'),html:media};await m.put(otherSaved);await m.purge(source.id);assert.equal(await m.db.entries.get(source.id),undefined);assert.ok(await m.db.assets.get(asset.id));assert.equal((await m.studyRecoveryOffer(owner.id)).restorable,true)
 console.log('PASS pending recovery does not block deletion removing no asset, including retained committed shared reference')
 await m.patch(otherSaved.id,{trash:Date.now()});await assert.rejects(m.purge(otherSaved.id),/Restore or explicitly discard Recovery drafts/)
 // Preserve distinct library journal records through the same purge. Seed a
 // synthetic other-scope journal copy directly; do not switch the current pointer.
 const jdb=await new Promise((ok,bad)=>{const r=indexedDB.open(m.RECOVERY_DB);r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error)})
 const req=r=>new Promise((ok,bad)=>{r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error)})
 const oldRecord=await req(jdb.transaction('drafts').objectStore('drafts').get(after.summary.key));assert.ok(oldRecord)
 const otherScope=JSON.stringify([JSON.stringify(['study-desktop-other-library','test-transcript',1]),0]),otherKey=JSON.stringify([otherScope,owner.id])
 await new Promise((ok,bad)=>{const tx=jdb.transaction(['drafts','summaries'],'readwrite');tx.objectStore('drafts').put({...oldRecord,scope:otherScope,key:otherKey});tx.objectStore('summaries').put({...after.summary,scope:otherScope,key:otherKey});tx.oncomplete=ok;tx.onabort=()=>bad(tx.error)})
 // Owner explicitly discards the current draft, which is the user's choice.
 await m.discardStudyRecovery(after.summary);assert.equal(await m.studyRecoveryOffer(owner.id),undefined)
 await m.purge(otherSaved.id);assert.equal(await m.db.entries.get(otherSaved.id),undefined);assert.equal(await m.db.assets.get(asset.id),undefined)
 assert.deepEqual(await req(jdb.transaction('summaries').objectStore('summaries').get(otherKey)),{...after.summary,scope:otherScope,key:otherKey})
 assert.deepEqual(await req(jdb.transaction('drafts').objectStore('drafts').get(otherKey)),{...oldRecord,scope:otherScope,key:otherKey})
 jdb.close()
 console.log('PASS explicit current recovery discard allows last-ref permanent delete, other-library journal untouched')
 const plain=m.fresh('note','','No current recovery');await m.put(plain);await m.patch(plain.id,{trash:Date.now()});await m.purge(plain.id);assert.equal(await m.db.entries.get(plain.id),undefined)
 console.log('PASS no current recovery deletion and core data unchanged')
 // Even a saved recovery draft whose owner is inside the deleted folder
 // keeps the existing fail-closed last-reference fence. Explicit discard
 // is still required; do not infer authorization from deleting its parent.
 const subtreeAsset={...asset,id:'img-subtree-recovery'},subtreeMedia='<figure data-asset="'+subtreeAsset.id+'" data-media="image"></figure>'
 const subtree=m.fresh('folder','','Recovery subtree'),subtreeOwner=m.fresh('notes',subtree.id,'Nested Recovery notes'),subtreeNote={...m.fresh('note',subtreeOwner.id,'Nested Recovery note'),html:subtreeMedia}
 await m.saveAsset(subtreeAsset);await m.put(subtree,subtreeOwner,subtreeNote)
 const nestedBase=m.get(subtreeNote.id),nestedHtml='<p>Nested saved recovery தமிழ்</p>'+subtreeMedia
 const nestedJournal=m.createStudyRecoveryJournal(subtreeOwner.id,m.get(subtreeOwner.id),()=>({base:nestedBase,row:{...nestedBase,html:nestedHtml},html:nestedHtml,assets:new Map(),queued:[]}),()=>{})
 assert.equal(await nestedJournal.checkpoint(),true);nestedJournal.abandon()
 const nestedOffer=await m.studyRecoveryOffer(subtreeOwner.id);assert.equal(nestedOffer.restorable,true)
 await m.patch(subtree.id,{trash:Date.now()})
 await assert.rejects(m.purge(subtree.id),/Restore or explicitly discard Recovery drafts.*No files or attachments were deleted/)
 assert.ok(await m.db.entries.get(subtree.id));assert.ok(await m.db.entries.get(subtreeOwner.id));assert.deepEqual(await m.db.entries.get(subtreeNote.id),subtreeNote)
 assert.deepEqual(Buffer.from(await (await m.db.assets.get(subtreeAsset.id)).blob.arrayBuffer()),validWebp)
 assert.ok((await m.currentRecoverySummaries()).some(x=>x.key===nestedOffer.summary.key))
 await m.discardStudyRecovery(nestedOffer.summary);await m.purge(subtree.id)
 assert.equal(await m.db.entries.get(subtree.id),undefined);assert.equal(await m.db.entries.get(subtreeOwner.id),undefined);assert.equal(await m.db.assets.get(subtreeAsset.id),undefined)
 console.log('PASS recovery owner in deleted subtree still requires explicit draft discard before last-ref purge')

 // A checkpoint queued before deletion retains the image and vetoes purge.
 const makeRace=async suffix=>{
  const a={...asset,id:'race-asset-'+suffix};const html='<p>Copied draft '+suffix+'</p><figure data-asset="'+a.id+'" data-media="image"></figure>'
  const src={...m.fresh('note','','Race source '+suffix),html};const dest=m.fresh('notes','','Race owner '+suffix);const child=m.fresh('note',dest.id,'Race child '+suffix)
  await m.saveAsset(a);await m.put(src,dest,child);await m.patch(src.id,{trash:Date.now()});let status=''
  const journal=m.createStudyRecoveryJournal(dest.id,m.get(dest.id),()=>({base:m.get(child.id),row:{...m.get(child.id),html},html,assets:new Map(),queued:[]}),v=>status=v)
  return {a,src,dest,journal,status:()=>status}
 }
 const first=await makeRace('first'),cpFirst=first.journal.checkpoint()
 await assert.rejects(m.purge(first.src.id),/Restore or explicitly discard Recovery drafts/)
 assert.equal(await cpFirst,true);first.journal.abandon();assert.equal((await m.studyRecoveryOffer(first.dest.id)).restorable,true);assert.ok(await m.db.assets.get(first.a.id))
 await m.discardStudyRecovery((await m.studyRecoveryOffer(first.dest.id)).summary);await m.purge(first.src.id)
 console.log('PASS checkpoint queued before purge blocks deletion and preserves previously saved image')
 // If a checkpoint is requested after the guarded content delete has begun,
 // it waits for the fence, then refuses missing referenced bytes; no bad journal.
 const last=await makeRace('last'),original=m.db.assets.bulkDelete;let late
 m.db.assets.bulkDelete=function(...args){late=last.journal.checkpoint();return original.apply(this,args)}
 try{await m.purge(last.src.id)}finally{m.db.assets.bulkDelete=original}
 assert.ok(late);assert.equal(await late,false);assert.match(last.status(),/referenced saved attachment is missing/);last.journal.abandon()
 assert.equal(await m.studyRecoveryOffer(last.dest.id),undefined);assert.equal(await m.db.assets.get(last.a.id),undefined)
 console.log('PASS checkpoint queued during purge waits and refuses missing saved reference without unusable recovery')
 // New saved image reference recovery through actual Notes view: restore form
 // and explicit Save after failed source purge, with no image byte duplication.
 const recovery=await makeRace('ui');assert.equal(await recovery.journal.checkpoint(),true);recovery.journal.abandon()
 const tile=await until(()=>document.querySelector('[data-file-id="'+recovery.dest.id+'"] .file-tile'),'Notes owner tile')
 tile.dispatchEvent(new MouseEvent('dblclick',{bubbles:true,cancelable:true,detail:2}))
 const win=await until(()=>document.querySelector('.window.active:not([hidden])'),'owner window')
 await click('Restore recovery draft',win)
 await until(()=>document.querySelector('.window.active .editor.tiptap')?.textContent.includes('Copied draft ui'),'restored draft HTML')
 assert.ok(await m.db.assets.get(recovery.a.id));assert.equal((await m.studyRecoveryOffer(recovery.dest.id)).restorable,true)
 const save=await until(()=>[...win.querySelectorAll('button')].find(b=>b.textContent.trim()==='Save'&&!b.disabled),'Save recovered draft');save.click()
 await until(()=>m.kids(recovery.dest.id).some(x=>x.html?.includes('Copied draft ui')),'committed recovered note')
 for(let i=0;i<100&&await m.studyRecoveryOffer(recovery.dest.id);i++)await sleep(25)
 assert.equal(await m.studyRecoveryOffer(recovery.dest.id),undefined)
 await m.purge(recovery.src.id);assert.ok(await m.db.assets.get(recovery.a.id));assert.equal(await m.db.entries.get(recovery.src.id),undefined)
 console.log('PASS actual React Restore and explicit Save retain shared image; subsequent source purge preserves bytes')
 // Failed saved-ref check must preserve prior exact recovery revision and bytes.
 const priorRace=await makeRace('prior');assert.equal(await priorRace.journal.checkpoint(),true)
 // Inspect a copy in synthetic recovery storage: offer while owner journal open is
 // still read-only. Inject only a scoped read failure for the second checkpoint.
 const priorOffer=await m.studyRecoveryOffer(priorRace.dest.id);assert.equal(priorOffer.restorable,true)
 const readRefs=m.db.assets.bulkGet;m.db.assets.bulkGet=()=>Promise.reject(new Error('QA transient saved-asset read failure'))
 try{assert.equal(await priorRace.journal.checkpoint(),false);assert.match(priorRace.status(),/QA transient/) }finally{m.db.assets.bulkGet=readRefs}
 const latest=await m.studyRecoveryOffer(priorRace.dest.id);assert.deepEqual(latest.summary,priorOffer.summary);assert.equal(latest.restorable,true);assert.deepEqual(Buffer.from(await (await m.db.assets.get(priorRace.a.id)).blob.arrayBuffer()),validWebp)
 priorRace.journal.abandon();await m.discardStudyRecovery(latest.summary);await m.purge(priorRace.src.id)
 console.log('PASS failed checkpoint read leaves prior revision and saved bytes exactly intact')




 m.db.close()
}finally{dom.window.close();await rm(dir,{recursive:true,force:true})}
