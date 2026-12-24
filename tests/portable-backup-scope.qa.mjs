/** Actual .dc export/import, old wire compatibility and synthetic destination
 * preferences; real ZSTD codec + fake IndexedDB (no user data). */
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {resolve,join,dirname} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {build} from 'esbuild'
const req=createRequire(join(resolve(process.argv[2]),'..','package.json')), {JSDOM}=req('jsdom'),fake=req('fake-indexeddb')
const dom=new JSDOM('<!doctype html><body><div id="warning" hidden></div><div id="toast" hidden></div></body>',{url:'https://disposable-backup-scope.invalid/',pretendToBeVisual:true})
const set=(key,value)=>Object.defineProperty(globalThis,key,{value,writable:true,configurable:true})
for(const k of ['window','document','navigator','localStorage','location'])set(k,k==='window'?dom.window:dom.window[k])
for(const k of ['HTMLElement','HTMLInputElement','HTMLSelectElement','Element','Text','Node','DOMParser','MutationObserver','CustomEvent','Event','MouseEvent','KeyboardEvent','Range','Selection','FormData','DOMRect','HTMLDialogElement'])set(k,dom.window[k])
// Match the JSDOM realm, as in recovery-startup.qa: Node's native
// BroadcastChannel cannot dispatch its MessageEvent with DOM globals replaced.
set('BroadcastChannel',dom.window.BroadcastChannel)
for(const k of ['indexedDB','IDBKeyRange','IDBCursor','IDBDatabase','IDBIndex','IDBObjectStore','IDBRequest','IDBTransaction','IDBOpenDBRequest'])set(k,fake[k])
const locks=new Set();Object.defineProperty(navigator,'locks',{value:{request:(name,_opts,fn)=>{if(locks.has(name))return Promise.resolve(fn(null));locks.add(name);return Promise.resolve(fn({name})).finally(()=>locks.delete(name))}}})
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..'),dir=await mkdtemp(join(tmpdir(),'backup-scope-')),bundle=join(dir,'scope.mjs'),all=[]
const reload=async label=>{locks.clear();const app=await import(pathToFileURL(bundle).href+'?'+label);all.push(app);await app.init();return app}
const preferenceKey='study.desktop.active-library.v1',signal=new AbortController().signal,no=()=>{}
const geometry=[{id:'desktop',x:0,y:0,w:100,h:100,max:false},{id:'note',x:31,y:42,w:413,h:521,max:false,snap:'right'}]
const canonicalControls={size:74,gap:12,opacity:94,reduce:false,view:'grid',sort:'Manual'}
const sourceControls={size:98,gap:28,opacity:85,reduce:true,view:'list',sort:'Name'}
const destinationControls={size:51,gap:7,opacity:91,reduce:false,view:'grid',sort:'Kind'}
const retryControls={size:69,gap:14,opacity:97,reduce:true,view:'list',sort:'Date modified'}
const finalControls={size:80,gap:19,opacity:90,reduce:false,view:'list',sort:'Name'}
const bytes=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aHmQAAAAASUVORK5CYII=','base64')
const appearance=(theme,wall)=>({theme,wall,custom:'custom-wallpaper'})
const expected=(appearance,controls)=>({id:'prefs',...appearance,...controls,migrated:true})
const entries=[
 {id:'folder',parentId:'',type:'folder',name:'Study folder தமிழ்',order:7,slot:9,updated:42,view:'list',sort:'Name',star:true},
 {id:'note',parentId:'folder',type:'note',name:'Exact note',order:2,updated:42,label:'Networking தமிழ்',html:'<h2>தமிழ் heading</h2><p><strong>Exact rich body</strong></p><figure data-asset="study-image" data-media="image"></figure>'},
 {id:'deck',parentId:'folder',type:'deck',name:'Terms',order:3,updated:42,mode:'flashcard'},
 {id:'card',parentId:'deck',type:'card',name:'Word தமிழ்',order:0,updated:42,answer:'Meaning',trick:'Memory trick',html:'<p>Extra</p>'}
]
const progress=[{id:'card',level:'Learning',due:100,wrong:false}],history=[{id:'review',card:'card',level:'Learning',time:200,wrong:false}]
const byId=x=>x.slice().sort((a,b)=>a.id.localeCompare(b.id))
const normalized=x=>JSON.parse(JSON.stringify(x))
const projected=x=>Object.fromEntries(Object.keys(canonicalControls).map(k=>[k,x[k]]))
async function exportArchive(app,offerClear=false){
 const chunks=[];let closed=false
 const handle={name:'scope.dc',async createWritable(){return {async write(x){chunks.push(new Uint8Array(x))},async close(){closed=true},async abort(){chunks.length=0}}}}
 const result=await app.exportPortable({kind:'direct',handle,name:handle.name},signal,no,offerClear);assert.ok(closed)
 return {blob:new Blob(chunks),result}
}
async function setControls(app,controls){Object.assign(app.prefs,controls);await app.setPrefs();await app.flushWrites()}
async function assertAssets(app){for(const id of ['custom-wallpaper','study-image']){const a=await app.db.assets.get(id);assert.equal(a.blob.type,'image/png');assert.deepEqual(new Uint8Array(await a.blob.arrayBuffer()),new Uint8Array(bytes))}}
async function assertContent(app){assert.deepEqual(normalized(byId(await app.db.entries.toArray())),normalized(byId(entries)));assert.deepEqual(await app.db.progress.toArray(),progress);assert.deepEqual(await app.db.history.toArray(),history);await assertAssets(app)}
async function assertStageContent(stage){const rows=[];for await(const row of stage.rows('entries'))rows.push(row);assert.deepEqual(rows,byId(entries));for(const id of ['custom-wallpaper','study-image']){const a=await stage.getAsset(id);assert.deepEqual(new Uint8Array(await a.blob.arrayBuffer()),new Uint8Array(bytes))}}
try{
 await build({stdin:{contents:"export * from './src/storage/store';export * from './src/storage/library-pointer';export * from './src/backup/portable-backup';export {exportSdesk,TABLES} from './src/backup/sdesk';export {createBackupCodec} from './src/backup/backup-codec';",resolveDir:root,loader:'tsx',sourcefile:'backup-scope-qa.tsx'},platform:'node',format:'esm',bundle:true,outfile:bundle,jsx:'automatic',logLevel:'error'})
 const source=await reload('source');await source.saveAsset({id:'custom-wallpaper',name:'wallpaper.png',blob:new Blob([bytes],{type:'image/png'})});await source.saveAsset({id:'study-image',name:'study.png',blob:new Blob([bytes],{type:'image/png'})})
 await source.put(...entries);await source.db.progress.bulkPut(progress);await source.db.history.bulkPut(history)
 Object.assign(source.prefs,appearance('Retro','Blue Glass'),sourceControls);await source.setPrefs()
 for(const p of geometry)source.pos(p);await source.flushWrites()
 // A future device toggle in the raw preference row must never leak into
 // the strict current archive envelope or make the old wire parser fail.
 await source.db.preferences.put({...await source.db.preferences.get('prefs'),futureDeviceToggle:true,appGroupsLocal:'device-only'})
 const priorPrefs=await source.db.preferences.get('prefs'),priorGeometry=await source.db.positions.toArray()
 const {blob:archive,result}=await exportArchive(source)
 assert.equal(await archive.slice(0,8).text(),'SDESK01\n');assert.equal(result.report.counts.preferences,1);assert.equal(result.report.counts.positions,0);assert.equal(result.report.counts.assets,2)
 assert.deepEqual(await source.db.preferences.get('prefs'),priorPrefs);assert.deepEqual(await source.db.positions.toArray(),priorGeometry);await assertContent(source)
 const prepared=await source.preparePortableImport(archive,signal,no);assert.equal(prepared.report.verified,true)
 const exportedPrefs=await prepared.stage.get('preferences','prefs');assert.deepEqual(exportedPrefs,expected(appearance('Retro','Blue Glass'),canonicalControls));assert.equal('futureDeviceToggle' in exportedPrefs,false)
 assert.deepEqual((await Array.fromAsync(prepared.stage.rows('positions'))),[]);await assertStageContent(prepared.stage)
 console.log('PASS actual new .dc keeps selected theme/built-in key/custom bytes & all study content, excludes source controls/window geometry; source untouched')
 // Change destination device controls after export; imported selected
 // appearance comes from .dc, device controls are preserved. Force pointer
 // failure first: original remains active and unchanged, stage retry-safe.
 await setControls(source,destinationControls);const firstActivePrefs=await source.db.preferences.get('prefs'),pointer=localStorage.getItem(preferenceKey)
 const setItem=dom.window.Storage.prototype.setItem
 dom.window.Storage.prototype.setItem=function(key,value){if(key===preferenceKey)throw new DOMException('synthetic pointer quota failure','QuotaExceededError');return setItem.call(this,key,value)}
 try{await assert.rejects(source.confirmPortableReplace(prepared,signal),/pointer quota failure/);assert.equal(localStorage.getItem(preferenceKey),pointer);assert.deepEqual(await source.db.preferences.get('prefs'),firstActivePrefs);assert.deepEqual(await source.db.positions.toArray(),priorGeometry);await assertContent(source)}finally{dom.window.Storage.prototype.setItem=setItem}
 await setControls(source,retryControls)
 const originalPrefs=await source.db.preferences.get('prefs'),selection=await source.confirmPortableReplace(prepared,signal)
 assert.equal(selection.active.name,prepared.stage.name);const restored=await reload('restored-new')
 assert.deepEqual(await restored.db.preferences.get('prefs'),expected(appearance('Retro','Blue Glass'),retryControls));assert.equal(await restored.db.positions.count(),0);await assertContent(restored)
 assert.deepEqual(await source.db.preferences.get('prefs'),originalPrefs);assert.deepEqual(await source.db.positions.toArray(),priorGeometry);await assertContent(source)
 console.log('PASS actual activation uses latest destination controls after failed pointer retry; selected theme/wall/custom retained; original library unchanged')
 // Construct a historic v2 archive using the unchanged wire codec directly:
 // old preferences contain actual source toggles and positions. Verify exact
 // historical bytes/records first; adapt only staged UI after confirmation.
 const oldAppearance=appearance('Dark','Custom'),historicPrefs=expected(oldAppearance,sourceControls)
 const assetRows=await restored.db.assets.toArray(),oldRows={entries:byId(entries),progress,history,positions:byId(geometry),preferences:[historicPrefs]}
 const historicSource={manifest:{schema:'study-desktop-v2',counts:{entries:entries.length,progress:1,history:1,positions:2,preferences:1,assets:2},mediaBytes:assetRows.reduce((n,a)=>n+a.blob.size,0)},records:table=>oldRows[table],assets:()=>byId(assetRows)}
 const chunks=[],codec=await restored.createBackupCodec(signal)
 try{await restored.exportSdesk(historicSource,{write(x){chunks.push(new Uint8Array(x))}},{codec:codec.codec,signal})}finally{codec.close()}
 const oldArchive=new Blob(chunks),historic=await restored.preparePortableImport(oldArchive,signal,no)
 assert.equal(historic.report.verified,true);assert.deepEqual(await historic.stage.get('preferences','prefs'),historicPrefs);assert.deepEqual(await Array.fromAsync(historic.stage.rows('positions')),byId(geometry));await assertStageContent(historic.stage)
 await setControls(restored,finalControls);await restored.confirmPortableReplace(historic,signal)
 const oldRestored=await reload('restored-old');assert.deepEqual(await oldRestored.db.preferences.get('prefs'),expected(oldAppearance,finalControls));assert.equal(await oldRestored.db.positions.count(),0);await assertContent(oldRestored)
 assert.deepEqual(await source.db.positions.toArray(),priorGeometry);assert.equal(await restored.db.positions.count(),0)
 console.log('PASS historic .dc strict original prefs/geometry verify before confirmed policy-only activation; content and custom image exact')
 // Optional clear receipt checks the same projected scope. Changing display
 // controls alone no longer invalidates an exact learning-data receipt, but
 // explicit clear must not erase those excluded device settings.
 const clearExport=await exportArchive(oldRestored,true);assert.ok(clearExport.result.clearReceipt)
 await setControls(oldRestored,destinationControls)
 const proof=await oldRestored.verifyPortableClearFile(clearExport.blob,clearExport.result.clearReceipt,signal,no)
 await oldRestored.clearAfterPortableExport(proof,'CLEAR',signal,no)
 assert.equal(await oldRestored.db.entries.count(),0);assert.equal(await oldRestored.db.assets.count(),0);assert.equal(await oldRestored.db.positions.count(),0)
 const after=await oldRestored.db.preferences.get('prefs');assert.deepEqual(projected(after),destinationControls);assert.equal(after.theme,'Dark');assert.equal(after.wall,'Lake');assert.equal(after.custom,'')
 await assertContent(source);await assertContent(restored);assert.deepEqual(await source.db.positions.toArray(),priorGeometry)
 console.log('PASS explicitly agreed synthetic clear preserves current nonportable device controls; verified custom wallpaper backed up before cleared data')
 console.log('PORTABLE_BACKUP_SCOPE_PASS')
}finally{for(const app of all)try{app.db.close()}catch{};dom.window.close();await rm(dir,{recursive:true,force:true})}
