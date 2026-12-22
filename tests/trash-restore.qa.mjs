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
const d=await mkdtemp(join(tmpdir(),'study-trash-restore-')),checkout=resolve(dirname(fileURLToPath(import.meta.url)),'..'),bundle=join(d,'store.mjs')
try{
 await build({stdin:{contents:"export * from './src/storage/store'",resolveDir:checkout,loader:'tsx'},bundle:true,platform:'node',format:'esm',outfile:bundle,logLevel:'error'})
 const s=await import(pathToFileURL(bundle).href)
 const {db,items,groups,get,kids,fresh,put,patch,saveAsset,restoreLocation,restoreNameTaken,restoreSuggestedName,restoreTrash,rate,progress}=s
 await s.init()
 const folder=fresh('folder','','Networking'),old=fresh('note',folder.id,'TCP'),nested=fresh('folder',folder.id,'Subtree'),child=fresh('note',nested.id,'தமிழ்')
 const bytes=new Uint8Array([1,3,5,7,9]),assetId='qa-binary-asset'
 await saveAsset({id:assetId,name:'original.png',blob:new Blob([bytes],{type:'image/png'})})
 old.html='<p>original</p><figure data-asset="'+assetId+'"></figure>'
 child.html='<p>தமிழ்</p><figure data-asset="'+assetId+'"></figure>'
 await put(folder,old,nested,child)
 await patch(old.id,{trash:10})
 const current=fresh('note',folder.id,'tcp');current.html='<p>new content</p>';await put(current)
 const oldBefore=structuredClone(get(old.id)),newBefore=structuredClone(get(current.id))
 assert.equal(restoreNameTaken(get(old.id)),true)
 await assert.rejects(restoreTrash(old.id),/name is already used/)
 assert.deepEqual(await db.entries.get(old.id),oldBefore);assert.deepEqual(await db.entries.get(current.id),newBefore)
 const suggestion=restoreSuggestedName(get(old.id));assert.equal(suggestion,'TCP 2')
 await restoreTrash(old.id,{name:suggestion})
 assert.equal(get(old.id).name,'TCP 2');assert.equal(get(old.id).html,oldBefore.html);assert.equal(get(old.id).trash,undefined)
 assert.deepEqual(await db.entries.get(current.id),newBefore)
 assert.deepEqual(new Uint8Array(await (await db.assets.get(assetId)).blob.arrayBuffer()),bytes)
 console.log('PASS collision rejects without write; Keep both preserves original and live file and exact bytes')
 // A separately trashed descendant stays in Trash even when parent is restored.
 await patch(child.id,{trash:20});await patch(nested.id,{trash:21})
 const childBefore=structuredClone(get(child.id))
 await assert.rejects(restoreTrash(child.id),/original parent/)
 await assert.rejects(restoreTrash(child.id,{destination:''}),/original parent/)
 await restoreTrash(nested.id)
 assert.deepEqual(await db.entries.get(child.id),childBefore)
 assert.equal(kids(nested.id).length,0);await restoreTrash(child.id)
 assert.equal(get(child.id).parentId,nested.id);assert.equal(get(child.id).html,childBefore.html)
 assert.deepEqual(new Uint8Array(await (await db.assets.get(assetId)).blob.arrayBuffer()),bytes)
 console.log('PASS nested parent-first restore preserves separate Trash markers, hierarchy, bytes')
 // Synthetic damaged historical database only: remove parent from DB and cache.
 const orphanFolder=fresh('folder','','Missing folder'),orphan=fresh('note',orphanFolder.id,'Orphan')
 await put(orphanFolder,orphan);await patch(orphan.id,{trash:25});await db.entries.delete(orphanFolder.id);items.delete(orphanFolder.id);groups.get('')?.delete(orphanFolder.id)
 assert.equal(restoreLocation(get(orphan.id)),'missing')
 await assert.rejects(restoreTrash(orphan.id),/original folder is unavailable/)
 assert.equal((await db.entries.get(orphan.id)).trash,25)
 await restoreTrash(orphan.id,{destination:''})
 assert.equal(get(orphan.id).parentId,'');assert.equal(get(orphan.id).trash,undefined)
 console.log('PASS missing parent does not make restoration invisible; explicit Desktop choice works')
 const deck=fresh('deck','','Missing deck'),card=fresh('card',deck.id,'Question'),destination=fresh('deck','','Available deck')
 card.answer='Answer';await put(deck,card,destination);await rate(card.id,'Learning');const beforeProgress=structuredClone(progress.get(card.id))
 const historyBefore=await db.history.where('card').equals(card.id).toArray()
 await patch(card.id,{trash:30});await db.entries.delete(deck.id);items.delete(deck.id);groups.get('')?.delete(deck.id)
 await assert.rejects(restoreTrash(card.id,{destination:''}),/flashcard file/)
 await restoreTrash(card.id,{destination:destination.id})
 assert.equal(get(card.id).parentId,destination.id);assert.equal(get(card.id).answer,'Answer');assert.deepEqual(progress.get(card.id),beforeProgress);assert.deepEqual(await db.history.where('card').equals(card.id).toArray(),historyBefore)
 console.log('PASS orphan card requires live deck and retains progress/review history')
 // Queued restore must revalidate collisions committed before its transaction.
 const race=fresh('note','','Race');await put(race);await patch(race.id,{trash:31})
 const racer=fresh('note','','race')
 const queued=put(racer);const restore=restoreTrash(race.id)
 await queued;await assert.rejects(restore,/name is already used/)
 assert.equal((await db.entries.get(race.id)).trash,31)
 console.log('PASS queued collision revalidated at transaction execution')
 // Inject a synthetic quota failure, confirm Trash can be retried.
 const retry=fresh('note','','Retry');await put(retry);await patch(retry.id,{trash:40})
 const saved=db.entries.put.bind(db.entries)
 db.entries.put=()=>Promise.reject(new Error('synthetic quota failure'))
 try{await assert.rejects(restoreTrash(retry.id),/synthetic quota failure/)}finally{db.entries.put=saved}
 assert.equal(get(retry.id).trash,40);assert.equal((await db.entries.get(retry.id)).trash,40);await restoreTrash(retry.id)
 assert.equal((await db.entries.get(retry.id)).trash,undefined)
 console.log('PASS failed atomic restore leaves Trash intact and retryable')
 db.close()
}finally{await rm(d,{recursive:true,force:true});dom.window.close()}
