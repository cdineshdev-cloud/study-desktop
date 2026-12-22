/** Standard Parquet wire format regression. Synthetic local records only.
 * node tests/parquet.qa.mjs ../qa-deps/node_modules
 */
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {resolve,join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {build} from 'esbuild'
import {parquetMetadata} from 'hyparquet'
const require=createRequire(join(resolve(process.argv[2]||'../qa-deps/node_modules'),'..','package.json'))
const {JSDOM,VirtualConsole}=require('jsdom'),idb=require('fake-indexeddb')
const dom=new JSDOM('<div id="warning" hidden></div><div id="toast" hidden></div>',{url:'https://study-parquet-qa.invalid/',virtualConsole:new VirtualConsole()})
for(const [k,v] of Object.entries({window:dom.window,document:dom.window.document,localStorage:dom.window.localStorage,location:dom.window.location,CustomEvent:dom.window.CustomEvent,Event:dom.window.Event,indexedDB:idb.indexedDB,IDBKeyRange:idb.IDBKeyRange,navigator:{locks:{request(_n,_o,cb){return Promise.resolve(cb({}))}}}}))Object.defineProperty(globalThis,k,{value:v,configurable:true,writable:true})
globalThis.FileReader=class {async readAsDataURL(blob){try{this.result='data:'+blob.type+';base64,'+Buffer.from(await blob.arrayBuffer()).toString('base64');this.onload?.()}catch(e){this.onerror?.(e)}}}
const dir=await mkdtemp(join(tmpdir(),'study-parquet-qa-'))
let mod
try{
 const entry=join(dir,'entry.ts')
 await build({stdin:{contents:"export * from './src/storage/store';export * from './src/backup/parquet';",resolveDir:process.cwd(),sourcefile:"parquet-test.ts",loader:"ts"},bundle:true,platform:'node',format:'esm',outfile:join(dir,'test.mjs')})
 mod=await import(pathToFileURL(join(dir,'test.mjs')).href)
 await mod.init()
 const folder=mod.fresh('folder','','தமிழ் folder'),deck=mod.fresh('deck',folder.id,'QA deck'),card={...mod.fresh('card',deck.id,'தமிழ் question'),answer:'<answer>',trick:'memory 📝',html:'<p>Unicode தமிழ் 😀</p><figure data-asset="asset-qa" data-media="file"></figure>'}
 const asset=new Uint8Array([0,1,127,128,255,10])
 await mod.saveAsset({id:'asset-qa',name:'QA.png',blob:new Blob([asset],{type:'image/png'})})
 await mod.put(folder,deck,card);await mod.rate(card.id,'Mastered')
 const data=await mod.makeBackup(),bytes=mod.encodeParquet(data)
 const a=new Uint8Array(bytes)
 assert.equal(new TextDecoder().decode(a.slice(0,4)),'PAR1')
 assert.equal(new TextDecoder().decode(a.slice(-4)),'PAR1')
 const metadata=parquetMetadata(bytes)
 assert.ok(metadata.row_groups.every(g=>g.columns.every(c=>c.meta_data.codec==='SNAPPY')))
 const restored=await mod.decodeParquet(new Blob([bytes]))
 assert.deepEqual(restored,JSON.parse(JSON.stringify(data)))
 const validated=await mod.readParquet(new File([bytes],'qa.parquet'));assert.equal(validated.count,3)
 await assert.rejects(()=>mod.readParquet(new File([new Uint8Array([1,2,3])],'bad.parquet')))
 const corrupted=a.slice();corrupted[corrupted.length-1]=0
 await assert.rejects(()=>mod.readParquet(new File([corrupted],'bad.parquet')))
 const empty={...data,entries:[],history:[],progress:[],assets:[],positions:[]}
 assert.deepEqual(await mod.decodeParquet(new Blob([mod.encodeParquet(empty)])),JSON.parse(JSON.stringify(empty)))
 // Export receipt and clear gate: capture the selected synthetic download in-memory.
 let selected
 const createObjectURL=URL.createObjectURL,click=dom.window.HTMLAnchorElement.prototype.click
 URL.createObjectURL=blob=>{selected=blob;return 'blob:qa-receipt'}
 dom.window.HTMLAnchorElement.prototype.click=function(){}
 const legacyRaw=JSON.stringify({version:1,theme:'system',view:'grid',items:[]})
 localStorage.setItem('study.desktop.1',legacyRaw)
 const receipt=await mod.exportBackupReceipt('json')
 const exact=new File([selected],receipt.filename,{type:'application/json'})
 const sameSizeDifferent=new Uint8Array(await exact.arrayBuffer());sameSizeDifferent[0]=sameSizeDifferent[0]===0?1:0
 await assert.rejects(()=>mod.verifyBackupReceipt(new File([sameSizeDifferent],receipt.filename),receipt))
 await assert.rejects(()=>mod.clearWorkspace({count:3,revision:receipt.revision}))
 const verified=await mod.verifyBackupReceipt(exact,receipt)
 const added=mod.fresh('folder','','QA changed after backup')
 await mod.put(added)
 await assert.rejects(()=>mod.clearWorkspace(verified))
 assert.equal(await mod.db.entries.count(),4)
 const parquetReceipt=await mod.exportBackupReceipt('parquet')
 const exactParquet=new File([selected],parquetReceipt.filename,{type:'application/vnd.apache.parquet'})
 const verified2=await mod.verifyBackupReceipt(exactParquet,parquetReceipt)
 assert.equal(verified2.count,4)
 await mod.clearWorkspace(verified2)
 for(const table of [mod.db.entries,mod.db.assets,mod.db.history,mod.db.progress,mod.db.positions])assert.equal(await table.count(),0)
 assert.equal((await mod.db.preferences.get('prefs')).migrated,true)
 assert.equal(localStorage.getItem('study.desktop.1'),legacyRaw)
 URL.createObjectURL=createObjectURL;dom.window.HTMLAnchorElement.prototype.click=click
 console.log(JSON.stringify({passed:9,failed:0,syntheticRoundTripRecords:3,binaryBytes:[...asset],compression:'SNAPPY',receiptHashMismatchRejected:true,forgedConfirmationRejected:true,changedWorkspaceRejected:true,verifiedClear:true,v1Preserved:true,environment:'Node, jsdom, fake-indexeddb; not a mobile or browser performance benchmark'}))
}finally{mod?.db.close();dom.window.close();await rm(dir,{recursive:true,force:true})}

// Node test harness only: discard deferred URL-revocation timers after cleanup.
process.exit(0)
