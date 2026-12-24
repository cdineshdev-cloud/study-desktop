/** Exact, DOM-equivalent archive HTML may retain upper/mixed-case attribute
 * spelling. Real .dc export, verified stage/activation/reopen and actual purge
 * must all preserve referenced binaries in disposable synthetic libraries. */
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {resolve,join,dirname} from 'node:path'
import {pathToFileURL,fileURLToPath} from 'node:url'
import {build} from 'esbuild'
const qaDeps=process.argv[2];if(!qaDeps)throw Error('Pass absolute test-only node_modules')
const req=createRequire(join(resolve(qaDeps),'..','package.json')),{JSDOM,VirtualConsole}=req('jsdom'),fake=req('fake-indexeddb')
const dom=new JSDOM('<!doctype html><html><body><div id="warning" hidden></div><div id="toast" hidden></div></body></html>',{url:'https://qa-case-asset.invalid/',virtualConsole:new VirtualConsole()})
const set=(k,v)=>Object.defineProperty(globalThis,k,{value:v,writable:true,configurable:true})
for(const k of ['window','document','localStorage','location','CustomEvent','Event','BroadcastChannel'])set(k,k==='window'?dom.window:dom.window[k])
for(const k of ['indexedDB','IDBKeyRange','IDBCursor','IDBDatabase','IDBIndex','IDBObjectStore','IDBRequest','IDBTransaction','IDBOpenDBRequest'])set(k,fake[k])
const locks=new Set()
set('navigator',{locks:{request(name,_opts,cb){if(locks.has(name))return Promise.resolve(cb(null));locks.add(name);return Promise.resolve(cb({name})).finally(()=>locks.delete(name))}}})
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..'),dir=await mkdtemp(join(tmpdir(),'study-case-purge-')),bundle=join(dir,'store.mjs')
let original,reopened
try{
 await build({stdin:{contents:"export * from './src/storage/store';export * from './src/backup/portable-backup';export * from './src/backup/idb-source';export * from './src/backup/sdesk'",resolveDir:root,loader:'tsx'},format:'esm',platform:'node',bundle:true,outfile:bundle,logLevel:'error'})
 original=await import(pathToFileURL(bundle).href)
 const a='qa-case-shared-upper',b='qa-case-shared-mixed',c='qa-case-exclusive-upper'
 const upper=id=>'<FIGURE DATA-ASSET="'+id+'" DATA-MEDIA="image"></FIGURE>'
 const mixed=id=>'<FiGuRe DaTa-AsSeT="'+id+'" DaTa-MeDiA="image"></FiGuRe>'
 const lower=id=>'<figure data-asset="'+id+'" data-media="image"></figure>'
 const row=(id,name,html,extra={})=>({id,parentId:'',type:'note',name,html,updated:1,order:1,...extra})
 const retainUpper=row('qa-retained-upper','Retained exact upper HTML',upper(a))
 const retainMixed=row('qa-retained-mixed','Retained mixed-case HTML',mixed(b),{trash:3})
 const deletedLower=row('qa-trashed-lower','Trash shared lowercase',lower(a)+lower(b),{trash:3})
 const deletedUpper=row('qa-trashed-upper','Trash unique uppercase',upper(c),{trash:3})
 assert.deepEqual(original.portableHtmlRefs(retainUpper.html),[a])
 assert.deepEqual(original.portableHtmlRefs(retainMixed.html),[b])
 assert.deepEqual(original.portableHtmlRefs(deletedUpper.html),[c])
 for(const row of [retainUpper,retainMixed,deletedUpper])assert.equal(row.html.includes('data-asset'),false)
 const bytes=Buffer.from('UklGRhwAAABXRUJQVlA4TA8AAAAvAAAAAAfQ//73v/+BiOh/AAA=','base64')
 // Simulate an existing local library with DOM-equivalent legacy backup text.
 // Bypass normal canonicalizing editor writes only to construct this fixture.
 await original.db.open()
 await original.db.assets.bulkAdd([a,b,c].map(id=>({id,name:id+'.webp',blob:new Blob([bytes],{type:'image/webp'})})))
 await original.db.entries.bulkAdd([retainUpper,retainMixed,deletedLower,deletedUpper])
 await original.db.preferences.put({...original.prefs});original.db.close();await original.init()
 const frozen=await original.freezePortableSnapshot(),parts=[]
 let exported
 try{const source=await original.sourceFromFrozenIdb(frozen.connection,frozen.check);exported=await original.exportSdesk(source,{write(chunk){parts.push(new Uint8Array(chunk))}})}finally{frozen.release()}
 const archive=new Blob(parts)
 assert.equal(await archive.slice(0,8).text(),'SDESK01\n')
 const candidate=await original.preparePortableImport(archive,new AbortController().signal,()=>{})
 assert.equal(candidate.report.verified,true);assert.equal(candidate.report.transcript,exported.transcript)
 for(const row of [retainUpper,retainMixed,deletedLower,deletedUpper])assert.deepEqual(await candidate.stage.get('entries',row.id),row,'Exact archive HTML preserved across verified stage')
 for(const id of [a,b,c])assert.deepEqual(Buffer.from(await (await candidate.stage.getAsset(id)).blob.arrayBuffer()),bytes)
 const selected=await original.activatePortableStage(candidate.stage);assert.equal(selected.active.name,candidate.stage.name)
 // Hypothetical tab reload after explicit activation: close old writer and
 // release only the synthetic navigator.locks shim, then fresh app module.
 original.db.close();locks.clear()
 reopened=await import(pathToFileURL(bundle).href+'?reopened');await reopened.init()
 assert.equal(reopened.db.name,selected.active.name)
 for(const row of [retainUpper,retainMixed,deletedLower,deletedUpper])assert.deepEqual(reopened.get(row.id),row)
 await reopened.purge(deletedLower.id)
 assert.equal(await reopened.db.entries.get(deletedLower.id),undefined)
 const retainedAfter=[await reopened.db.assets.get(a),await reopened.db.assets.get(b)]
 console.log('PORTABLE_CASE_PURGE',JSON.stringify({verified:candidate.report.verified,exactHTML:(await reopened.db.entries.get(retainUpper.id)).html===retainUpper.html&&(await reopened.db.entries.get(retainMixed.id)).html===retainMixed.html,lowerSourceRemoved:!(await reopened.db.entries.get(deletedLower.id)),retainedUpperAsset:!!retainedAfter[0],retainedMixedAsset:!!retainedAfter[1]}))
 assert.ok(retainedAfter.every(Boolean),'Surviving uppercase/mixed-case portable references must protect the shared assets')
 for(const saved of retainedAfter)assert.deepEqual(Buffer.from(await saved.blob.arrayBuffer()),bytes)
 await reopened.restoreTrash(retainMixed.id);assert.equal(reopened.get(retainMixed.id).html,retainMixed.html)
 await reopened.purge(deletedUpper.id);assert.equal(await reopened.db.entries.get(deletedUpper.id),undefined)
 assert.equal(await reopened.db.assets.get(c),undefined,'Uppercase-only last reference must still reclaim the unique asset')
 for(const row of [retainUpper,retainMixed])assert.equal((await reopened.db.entries.get(row.id)).html,row.html)
 for(const id of [a,b])assert.deepEqual(Buffer.from(await (await reopened.db.assets.get(id)).blob.arrayBuffer()),bytes)
 console.log('PASS exact valid portable restore, actual shared asset purge and separately-trashed recovery preserve all surviving image bytes; unique uppercase ref reclaimed')
}finally{reopened?.db.close();original?.db.close();dom.window.close();await rm(dir,{recursive:true,force:true})}
