/**
 * Synthetic storage regression suite for Study Desktop V2.
 *
 * Run from checkout:
 *   node tests/storage.qa.mjs /absolute/path/to/qa-deps/node_modules
 * Test-only dependencies (installed outside checkout): jsdom, fake-indexeddb.
 * esbuild and application dependencies come from checkout's locked npm install.
 * No browser/user data or Site credentials are accessed.
 */
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {resolve,join,dirname} from 'node:path'
import {pathToFileURL,fileURLToPath} from 'node:url'
import {build} from 'esbuild'

const qaDeps=process.argv[2]
if(!qaDeps)throw Error('Pass the absolute path of QA-only node_modules')
const req=createRequire(join(resolve(qaDeps),'..','package.json'))
console.log('Loading QA dependencies');const {JSDOM}=req('jsdom')
const fake=req('fake-indexeddb')
console.log('Preparing synthetic DOM');const dom=new JSDOM('<!DOCTYPE html><html><body><div id="warning" hidden></div><div id="toast" hidden></div></body></html>',{url:'https://qa-study-desktop.invalid/',virtualConsole:new (req('jsdom').VirtualConsole)()})
// Node-native Blob/File for fake IndexedDB structured clones.
const set=(k,v)=>Object.defineProperty(globalThis,k,{value:v,writable:true,configurable:true})
set('window',dom.window);set('document',dom.window.document);set('localStorage',dom.window.localStorage);set('location',dom.window.location)
set('CustomEvent',dom.window.CustomEvent);set('Event',dom.window.Event)
for(const k of ['indexedDB','IDBKeyRange','IDBCursor','IDBDatabase','IDBIndex','IDBObjectStore','IDBRequest','IDBTransaction','IDBOpenDBRequest'])set(k,fake[k])
// Transparent deterministic Web Locks shim: no real cross-tab browser process tested.
const locks=new Set()
set('navigator',{locks:{request(name,opts,cb){
 if(locks.has(name))return Promise.resolve(cb(null))
 locks.add(name)
 return Promise.resolve(cb({name})).finally(()=>locks.delete(name))
}}})
class NodeFileReader {
 result=null
 async readAsDataURL(blob){try{this.result='data:'+blob.type+';base64,'+Buffer.from(await blob.arrayBuffer()).toString('base64');this.onload?.()}catch(e){this.error=e;this.onerror?.()}}
}
set('FileReader',NodeFileReader)
const d=await mkdtemp(join(tmpdir(),'study-legacy-manual-storage-')),checkout=resolve(dirname(fileURLToPath(import.meta.url)),'..'),bundle=join(d,'store.mjs')
try{
 await build({stdin:{contents:"export * from './src/storage/store'",resolveDir:checkout,loader:'tsx'},bundle:true,platform:'node',format:'esm',outfile:bundle,logLevel:'error'})
 const s=await import(pathToFileURL(bundle).href)


 const {db,get,fresh,put,patch,saveLegacyItemManual:save,markManualDraftPending,markDraftPending,markDraftSaved,makeBackup,STICKY_LABEL}=s
 await s.init()
 const folder=fresh('folder','','Learning'),note=fresh('note','','தமிழ்'),concept=fresh('concept',folder.id,'Concept'),flow=fresh('flowchart',folder.id,'Diagram'),sticky={...fresh('note','','Sticky'),label:STICKY_LABEL,color:'yellow',symbol:'sticky:0:0'},owner=fresh('notes',folder.id,'Notes'),child=fresh('note',owner.id,'Collection item')
 note.html='<p>Original</p>';flow.answer='flowchart TD\nA-->B'
 await put(folder,note,concept,flow,sticky,owner,child)
 const count=await db.entries.count(),old=get(note.id),stage={id:'legacy-stage',name:'synthetic.png',blob:new Blob([Uint8Array.of(2,4,6,8)],{type:'image/png'})},unused={id:'legacy-unused',name:'unused.png',blob:new Blob(['unused'])}
 markManualDraftPending(note.id)
 await assert.rejects(makeBackup(),/Save or cancel the open standalone item/)
 await assert.rejects(s.freezePortableSnapshot(),/unsaved/)
 assert.equal(await db.assets.count(),0);assert.deepEqual(await db.entries.get(note.id),old)
 const saved=await save({...old,html:'<p>தமிழ் updated</p><figure data-asset="legacy-stage"></figure>'},[stage,unused],old)
 assert.equal(await db.entries.count(),count);assert.equal(get(note.id),saved);assert.equal(await db.assets.count(),1)
 assert.deepEqual(new Uint8Array(await (await db.assets.get(stage.id)).blob.arrayBuffer()),Uint8Array.of(2,4,6,8))
 assert.equal(await db.assets.get(unused.id),undefined)
 await assert.rejects(makeBackup(),/Save or cancel/);markDraftSaved(note.id)
 assert.equal((await makeBackup()).entries.length,count)
 // Ordinary historical autosave markers retain previous JSON recovery path.
 markDraftPending(note.id);assert.equal((await makeBackup()).entries.length,count);markDraftSaved(note.id)
 const c=get(concept.id),f=get(flow.id),t=get(sticky.id)
 await save({...c,html:'<p>concept edit</p>'},[],c)
 await save({...f,answer:'flowchart TD\nB-->C'},[],f)
 await patch(t.id,{color:'blue',symbol:'sticky:20:30'})
 const latest=get(t.id);const changed=await save({...latest,html:'<p>sticky content</p>'},[],latest)
 assert.equal(changed.color,'blue');assert.equal(changed.symbol,'sticky:20:30');assert.equal(changed.label,STICKY_LABEL)
 console.log('PASS exact standalone note/concept/flowchart/sticky edits, staged asset only on Save, manual backup guard, existing position metadata preserved')
 await assert.rejects(save({...old,name:'Stale'},[],old),/changed while editing/)
 await assert.rejects(save({...saved,parentId:folder.id},[],saved),/cannot move/)
 await assert.rejects(save({...saved,type:'concept'},[],saved),/cannot move/)
 await assert.rejects(save({...saved,trash:10},[],saved),/cannot move/)
 await assert.rejects(save({...get(child.id),name:'Wrong route'},[],get(child.id)),/standalone item/)
 await assert.rejects(save({...get(folder.id),name:'Invalid'},[],get(folder.id)),/standalone item/)
 assert.throws(()=>save(fresh('note','','New'),[],undefined),/existing standalone/)
 await assert.rejects(save({...saved,html:'<figure data-asset="missing"></figure>'},[],saved),/Attachment unavailable/)
 await assert.rejects(save({...saved,html:'<figure data-asset="legacy-stage"></figure>'},[stage],saved),/already exists/)
 const extra={id:'legacy-rollback',name:'rollback.png',blob:new Blob(['rollback'])}
 markManualDraftPending(note.id)
 const original=fake.IDBObjectStore.prototype.put
 fake.IDBObjectStore.prototype.put=function(value,...args){if(this.name==='entries'&&value.id===note.id)throw Error('Injected write failure');return original.call(this,value,...args)}
 try{await assert.rejects(save({...saved,html:'<figure data-asset="legacy-rollback"></figure>'},[extra],saved))}finally{fake.IDBObjectStore.prototype.put=original}
 assert.equal(await db.assets.get(extra.id),undefined);assert.deepEqual(await db.entries.get(note.id),saved)
 await assert.rejects(makeBackup(),/Save or cancel/);markDraftSaved(note.id)
 assert.equal((await makeBackup()).entries.length,count)
 console.log('PASS stale/invalid legacy route rejected; failed atomic staged transaction rolls back bytes and retains prior row; manual pending survives failure')
 console.log('PASS legacy-manual-storage')
}finally{await rm(d,{recursive:true,force:true});dom.window.close()}
process.exit(0)
