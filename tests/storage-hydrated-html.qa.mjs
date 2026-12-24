/**
 * Synthetic regression for the hydrated HTML write boundary and legacy preference import.
 *
 * Run from checkout:
 *   node tests/storage-hydrated-html.qa.mjs /absolute/path/to/qa-deps/node_modules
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
const bundleDir=await mkdtemp(join(tmpdir(),'study-html-repair-'))
const checkout=resolve(dirname(fileURLToPath(import.meta.url)),'..')
let store
try {
 const bundled=join(bundleDir,'store.mjs')
 await build({entryPoints:[join(checkout,'src/storage/store.ts')],bundle:true,platform:'node',format:'esm',outfile:bundled,logLevel:'error'})
 store=await import(pathToFileURL(bundled).href)
 const {db,init,prefs,get,fresh,put,clean,makeBackup}=store
 const raw='<p onclick="unsafe()">தமிழ் <strong>record</strong></p><script>unsafe()</script><a href="javascript:alert(1)">unsafe URL</a><pre>one\n  two</pre>'
 const historical={...fresh('note','','Historical fixture'),id:'historical-note',html:raw}
 const safeHtml=clean('<p>தமிழ் <strong>normal</strong></p><pre>line\n  two</pre>')
 const normal={...fresh('note','','Normal fixture'),id:'normal-note',html:safeHtml}
 // Model an existing, older local library containing rich text that is not in the current sanitizer language.
 // No real user origin or database is touched.
 await db.transaction('rw',[db.entries,db.preferences],async()=>{
  await db.entries.bulkAdd([historical,normal]);await db.preferences.put({...prefs})
 })
 await init()
 assert.equal(get(historical.id).html,raw,'fixture must be hydrated without a prior sanitizer pass')
 await put({...get(historical.id),star:true})
 const repaired=await db.entries.get(historical.id),expected=clean(raw)
 assert.equal(repaired.html,expected,'metadata-only whole-record saves must sanitize previously unverified hydrated HTML')
 assert.doesNotMatch(repaired.html,/script|onclick|javascript:/i)
 assert.equal(repaired.star,true)
 await put({...get(normal.id),star:true})
 assert.equal((await db.entries.get(normal.id)).html,safeHtml,'already clean rich text remains exact')
 const snapshot=await makeBackup()
 assert.equal(snapshot.entries.find(x=>x.id===historical.id).html,expected)
 assert.equal(snapshot.entries.find(x=>x.id===normal.id).html,safeHtml)
 console.log('PASS hydrated legacy HTML is sanitized on whole-record metadata save; clean Tamil/code content and backup preserved')
 const toBackup=x=>new File([JSON.stringify(x)],'legacy-test.json',{type:'application/json'})
 const malformed=structuredClone(snapshot)
 delete malformed.prefs.theme
 Object.defineProperty(malformed.prefs,'__proto__',{value:{theme:'Dark',prototypeProbe:true},enumerable:true})
 await assert.rejects(store.readBackup(toBackup(malformed)),/Invalid or incomplete/)
 assert.equal(({}).prototypeProbe,undefined)
 assert.deepEqual(await db.entries.get(historical.id),repaired,'rejected preference payload never changes entries')
 const extraPrefs=structuredClone(snapshot)
 Object.defineProperty(extraPrefs.prefs,'__proto__',{value:{prototypeProbe:true},enumerable:true})
 extraPrefs.prefs.constructor={prototype:{prototypeProbe:true}}
 await (await store.readBackup(toBackup(extraPrefs))).restore()
 assert.deepEqual(await db.preferences.get('prefs'),snapshot.prefs,'allowed preferences are exact, extras and prototype keys ignored')
 assert.equal(({}).prototypeProbe,undefined)
 assert.equal((await db.entries.get(historical.id)).html,expected)
 console.log('PASS malformed/unknown prototype preference fields cannot modify defaults or existing entries')
}finally{
 store?.db.close();dom.window.close();await rm(bundleDir,{recursive:true,force:true})
}
