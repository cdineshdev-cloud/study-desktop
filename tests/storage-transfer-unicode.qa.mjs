/**
 * Synthetic regression for moves/copies of legacy long and Unicode filenames.
 *
 * Run from checkout:
 *   node tests/storage-transfer-unicode.qa.mjs /absolute/path/to/qa-deps/node_modules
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
const bundleDir=await mkdtemp(join(tmpdir(),'study-transfer-unicode-'))
const checkout=resolve(dirname(fileURLToPath(import.meta.url)),'..')
let store
try {
 const bundled=join(bundleDir,'store.mjs')
 await build({entryPoints:[join(checkout,'src/storage/store.ts')],bundle:true,platform:'node',format:'esm',outfile:bundled,logLevel:'error'})
 store=await import(pathToFileURL(bundled).href)
 const {db,init,prefs,get,fresh,transfer,makeBackup}=store
 const longName='தமிழ் '+('a'.repeat(164))+'😀 original'
 const historical={...fresh('note','','Historical fixture'),id:'historical-long-name',name:longName,html:'<p>தமிழ்</p>'}
 const folder={...fresh('folder','','Destination'),id:'destination'}
 const unicodeName='a'.repeat(154)+'😀bbbb'
 assert.equal(unicodeName.length,160)
 const normal={...fresh('note','','Unicode fixture'),id:'unicode-copy',name:unicodeName,html:'<p>தமிழ் <strong>original</strong></p>'}
 // Existing databases and valid portable archives can contain names >160 code units.
 await db.transaction('rw',[db.entries,db.preferences],async()=>{
  await db.entries.bulkAdd([historical,folder,normal]);await db.preferences.put({...prefs})
 })
 await init()
 const [moved]=await transfer([historical.id],folder.id)
 assert.equal(moved.name,longName,'a nonconflicting move must preserve the complete historical filename')
 assert.equal((await db.entries.get(historical.id)).name,longName)
 const [copiedElsewhere]=await transfer([historical.id],'',true)
 assert.equal(copiedElsewhere.name,longName,'copying to a different destination without conflict preserves the whole historical name')
 const [single]=await transfer([normal.id],'',true)
 assert.equal(single.name.isWellFormed(),true,'a generated name may not split a surrogate pair')
 assert.ok(single.name.endsWith(' copy'));assert.ok(single.name.length<=160)
 const [second]=await transfer([normal.id],'',true)
 assert.equal(second.name.isWellFormed(),true)
 assert.ok(second.name.endsWith(' copy 2'));assert.ok(second.name.length<=160)
 assert.notEqual(single.name,second.name)
 assert.equal(get(normal.id).name,unicodeName)
 const snapshot=await makeBackup()
 assert.equal(snapshot.entries.find(x=>x.id===historical.id).name,longName)
 assert.equal(snapshot.entries.find(x=>x.id===normal.id).html,normal.html)
 console.log('PASS nonconflicting moves preserve historical filename; copied names are bounded, well-formed, unique and retain their suffix')
}finally{store?.db.close();dom.window.close();await rm(bundleDir,{recursive:true,force:true})}
