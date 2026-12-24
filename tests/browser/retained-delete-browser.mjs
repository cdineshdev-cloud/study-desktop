/** Native Chromium, disposable origin/IndexedDB only. No production reads. */
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {createRequire} from 'node:module'
import {build} from 'esbuild'
import {resolve} from 'node:path'
assert.equal(process.env.STUDY_RETAINED_DELETE_RUN,'YES','Disposable DB deletion fixture opt-in required')
const {chromium}=createRequire(import.meta.url)(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const root=resolve(import.meta.dirname,'../..')
const result=await build({stdin:{contents:"export * from './src/storage/store';export * from './src/storage/library-pointer';",resolveDir:root,loader:'tsx',sourcefile:'retained-delete-native.tsx'},platform:'browser',format:'esm',bundle:true,write:false,logLevel:'error',define:{'process.env.NODE_ENV':'"production"'}})
const js=result.outputFiles[0].contents
const server=createServer((req,res)=>{if(req.url==='/bundle.mjs'){res.writeHead(200,{'Content-Type':'text/javascript'});res.end(js)}else if(req.url==='/'){res.writeHead(200,{'Content-Type':'text/html'});res.end('<!doctype html><body><script type="module">import * as api from "/bundle.mjs";window.api=api</script></body>')}else{res.writeHead(404);res.end()}})
await new Promise((ok,bad)=>server.listen(0,'127.0.0.1',ok).once('error',bad));const origin='http://127.0.0.1:'+server.address().port
let browser,context;const errors=[]
try{
 browser=await chromium.launch({headless:true,...(process.env.STUDY_CHROMIUM_EXECUTABLE?{executablePath:process.env.STUDY_CHROMIUM_EXECUTABLE,args:['--no-sandbox']}:{})})
 context=await browser.newContext();await context.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort())
 const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));await page.goto(origin);await page.waitForFunction(()=>!!window.api)
 const seeded=await page.evaluate(async()=>{
  const m=window.api,uuid=()=>m.LIBRARY_PREFIX+crypto.randomUUID(),ref=(name,char)=>({name,transcript:name===m.DEFAULT_LIBRARY?null:char.repeat(64)})
  const refs={active:ref(uuid(),'a'),remove:ref(uuid(),'b'),block:ref(uuid(),'c'),recovery:ref(uuid(),'d'),stale:ref(uuid(),'e'),extra:ref(uuid(),'f'),unverified:ref(uuid(),'1'),missing:ref(uuid(),'2'),missingRecovery:ref(uuid(),'4'),omittedExisting:ref(uuid(),'5'),unique:ref(uuid(),'6'),multi:ref(uuid(),'7'),auto:ref(uuid(),'8'),original:ref(m.DEFAULT_LIBRARY,'0'),other:ref(uuid(),'3')}
  const open=(name,schema,extra=false,malformed='')=>new Promise((ok,bad)=>{const request=indexedDB.open(name,10);request.onupgradeneeded=()=>{for(const [table,description] of Object.entries(schema)){const [keyPath,...indexes]=description.split(','),store=request.result.createObjectStore(table,{keyPath,autoIncrement:malformed==='auto'&&table==='entries'});for(const index of indexes)store.createIndex(index,index,{unique:malformed==='unique'&&table==='entries'&&index==='parentId',multiEntry:malformed==='multi'&&table==='entries'&&index==='parentId'})}if(extra)request.result.createObjectStore('unexpected-workspace',{keyPath:'id'})};request.onsuccess=()=>ok(request.result);request.onerror=()=>bad(request.error)})
  const done=tx=>new Promise((ok,bad)=>{tx.oncomplete=ok;tx.onabort=()=>bad(tx.error);tx.onerror=()=>{}})
  async function fixture(r,label,extra=false,unverified=false){const portable=r.transcript!==null,db=await open(r.name,portable?m.PORTABLE_SCHEMA:m.CONTENT_SCHEMA,extra,label),tables=portable?['preferences','entries','assets','workspaceMeta']:['preferences','entries','assets'],tx=db.transaction(tables,'readwrite'),complete=done(tx)
   tx.objectStore('preferences').put({id:'prefs',theme:'System',migrated:true,custom:'shared'})
   tx.objectStore('entries').put({id:'entry',parentId:'',type:'note',name:label,html:'<p>'+label+' தமிழ்</p><figure data-asset="shared"></figure>',order:0,updated:42})
   tx.objectStore('assets').put({id:'shared',name:label+'.png',blob:new Blob([label],{type:'image/png'})})
   if(portable)tx.objectStore('workspaceMeta').put({id:'activation',status:unverified?'receiving':'verified',report:{verified:!unverified,transcript:r.transcript},createdAt:42})
   await complete;db.close()
  }
  for(const [label,r] of Object.entries(refs))if(!['missing','missingRecovery'].includes(label))await fixture(r,label,label==='extra',label==='unverified')
  const otherDb=await open('unrelated-retained-delete-fixture',{privateRecords:'id'});otherDb.close()
  const raw=JSON.stringify({version:1,generation:7,active:refs.active,retained:Object.entries(refs).filter(([k])=>k!=='active').map(([,r])=>r)})
  localStorage.setItem(m.SELECTION_KEY,raw);await m.init();if(m.db.name!==refs.active.name)throw Error('Active fixture failed')
  window.refs=refs;window.raw=raw;window.deletedCalls=[];const nativeDelete=indexedDB.deleteDatabase.bind(indexedDB);window.nativeDelete=nativeDelete
  indexedDB.deleteDatabase=function(name){window.deletedCalls.push(name);return nativeDelete(name)}
  return {refs,raw}
 })
 const names=()=>page.evaluate(async()=> (await indexedDB.databases()).map(x=>x.name))
 const active=()=>page.evaluate(async()=>({raw:localStorage.getItem(window.api.SELECTION_KEY),active:window.api.db.name,entry:await window.api.db.entries.get('entry'),asset:await (await window.api.db.assets.get('shared')).blob.text()}))
 const before=await active(),ref=seeded.refs
 const reject=async(r,raw=seeded.raw)=>page.evaluate(async({r,raw})=>{try{await window.api.deleteRetainedLibrary(r,raw);return null}catch(e){return String(e.message??e)}},{r,raw})
 assert.match(await reject(ref.active),/active library/i)
 assert.match(await reject({name:'unrelated-retained-delete-fixture',transcript:null}),/invalid/i)
 assert.match(await reject({...ref.stale,transcript:'9'.repeat(64)}),/identity|verification/i)
 assert.match(await reject(ref.unverified),/invalid|verification/i)
 assert.match(await reject(ref.extra),/unknown database tables/i)
 for(const r of [ref.unique,ref.multi,ref.auto]){assert.match(await reject(r),/incompatible database indexes/i);assert.ok((await names()).includes(r.name))}
 assert.match(await reject(ref.missing),/missing/i)
 assert.match(await reject(ref.stale,'stale-selection'),/selection changed/i)
 assert.deepEqual(await page.evaluate(()=>window.deletedCalls),[])
 assert.deepEqual(await active(),before)
 // Inactive delete before any recovery journal exists. Pointer raw is preserved,
 // active same-ID assets/entries unaffected, absent DB not silently recreated.
 await page.evaluate(()=>window.api.deleteRetainedLibrary(window.refs.remove,window.raw))
 assert.ok(!(await names()).includes(ref.remove.name));assert.ok(!(await names()).includes('study-desktop-recovery-v1'))
 assert.deepEqual(await active(),before)
 const disappeared=await page.evaluate(async()=>{const names=(await window.api.discoverRetainedLibraries()).map(x=>x.name);let rejected='';try{await window.api.openRetainedLibrary(window.refs.remove.name)}catch(e){rejected=e.message}return {names,rejected,raw:localStorage.getItem(window.api.SELECTION_KEY)}})
 assert.ok(!disappeared.names.includes(ref.remove.name));assert.match(disappeared.rejected,/verified/i);assert.equal(disappeared.raw,seeded.raw);assert.ok(!(await names()).includes(ref.remove.name))
 // Unresolved target draft from an older generation blocks deletion, even
 // without summary; unrelated active draft/asset journal stays untouched.
 await page.evaluate(async()=>{
  const open=indexedDB.open('study-desktop-recovery-v1',10),db=await new Promise((ok,bad)=>{open.onupgradeneeded=()=>{for(const table of ['drafts','summaries']){const s=open.result.createObjectStore(table,{keyPath:'key'});s.createIndex('scope','scope')}open.result.createObjectStore('epochs',{keyPath:'id'})};open.onsuccess=()=>ok(open.result);open.onerror=()=>bad(open.error)})
  const tx=db.transaction(['drafts','summaries'],'readwrite'),done=new Promise((ok,bad)=>{tx.oncomplete=ok;tx.onabort=()=>bad(tx.error)})
  for(const [r,generation,summary] of [[window.refs.recovery,2,false],[window.refs.missingRecovery,3,false],[window.refs.active,7,true]]){const scope=JSON.stringify([JSON.stringify([r.name,r.transcript,generation]),0]),key=JSON.stringify([scope,'draft-owner']);tx.objectStore('drafts').put({key,scope,html:'protected synthetic draft',assets:[new Blob(['draft bytes'])]});if(summary)tx.objectStore('summaries').put({key,scope})}
  await done;db.close()
 })
 assert.match(await reject(ref.recovery),/unresolved Recovery drafts/i);assert.ok((await names()).includes(ref.recovery.name));assert.deepEqual(await active(),before)
 // Unknown/malformed recovery index is fail-closed. Remove only the synthetic
 // corrupted journal record after the refusal; never read a user's journal.
 const badKey=await page.evaluate(async()=>{const request=indexedDB.open('study-desktop-recovery-v1'),db=await new Promise((ok,bad)=>{request.onsuccess=()=>ok(request.result);request.onerror=()=>bad(request.error)}),tx=db.transaction('drafts','readwrite'),done=new Promise((ok,bad)=>{tx.oncomplete=ok;tx.onabort=()=>bad(tx.error)});tx.objectStore('drafts').put({key:'malformed-synthetic-journal'});await done;db.close();return 'malformed-synthetic-journal'})
 assert.match(await reject(ref.original),/Recovery journal index/i)
 await page.evaluate(async key=>{const request=indexedDB.open('study-desktop-recovery-v1'),db=await new Promise((ok,bad)=>{request.onsuccess=()=>ok(request.result);request.onerror=()=>bad(request.error)}),tx=db.transaction('drafts','readwrite'),done=new Promise((ok,bad)=>{tx.oncomplete=ok;tx.onabort=()=>bad(tx.error)});tx.objectStore('drafts').delete(key);await done;db.close()},badKey)
 // Stale pointer introduced during asynchronous verification (before IDB delete
 // issuance). Assert backend refuses and the old target remains exact.
 const race=await page.evaluate(async()=>{
  const raw=window.raw,m=window.api,original=indexedDB.open.bind(indexedDB),target=window.refs.stale
  let triggered=false;indexedDB.open=function(name,...rest){const request=original(name,...rest);if(name===target.name&&!triggered){triggered=true;queueMicrotask(()=>{const next=JSON.parse(raw);next.generation++;localStorage.setItem(m.SELECTION_KEY,JSON.stringify(next))})}return request}
  try{await m.deleteRetainedLibrary(target,raw);return {triggered,error:null}}catch(e){return {triggered,error:e.message}}finally{indexedDB.open=original;localStorage.setItem(m.SELECTION_KEY,raw)}
 })
 assert.ok(race.triggered);assert.match(race.error,/changed/i);assert.ok((await names()).includes(ref.stale.name));assert.deepEqual(await active(),before)
 // Inject a request issuance error: no deletion, active freeze released.
 const failure=await page.evaluate(async()=>{const old=indexedDB.deleteDatabase;indexedDB.deleteDatabase=()=>{throw new DOMException('Synthetic delete request failure','UnknownError')};try{await window.api.deleteRetainedLibrary(window.refs.stale,window.raw);return null}catch(e){return e.message}finally{indexedDB.deleteDatabase=old}})
 assert.match(failure,/Synthetic delete request failure/);assert.ok((await names()).includes(ref.stale.name))
 await page.evaluate(()=>window.api.assertWrite())
 // Native Web Lock and blocked delete: a second app context cannot take the
 // workspace lock; same-tab switch/startup recovery fail while request pending.
 const second=await context.newPage();await second.goto(origin);await second.waitForFunction(()=>!!window.api)
 await second.evaluate(async name=>{const req=indexedDB.open(name),db=await new Promise((ok,bad)=>{req.onsuccess=()=>ok(req.result);req.onerror=()=>bad(req.error)});db.onversionchange=()=>{};window.blocking=db},ref.block.name)
 await page.evaluate(()=>{window.blocked=false;window.pendingDeletion=window.api.deleteRetainedLibrary(window.refs.block,window.raw,()=>window.blocked=true)})
 await page.waitForFunction(()=>window.blocked===true)
 assert.equal(await second.evaluate(async()=>{try{await window.api.init();return false}catch(e){return /another tab/.test(e.message)}}),true)
 const parallel=await page.evaluate(async()=>{let switched='',startup='';try{await window.api.openRetainedLibrary(window.refs.block.name)}catch(e){switched=e.message}try{await window.api.recoverLibraryAtStartup(window.refs.block.name)}catch(e){startup=e.message}return {switched,startup}})
 assert.match(parallel.switched,/portable backup is running/i);assert.match(parallel.startup,/active workspace/i)
 assert.equal(await page.evaluate(()=>localStorage.getItem(window.api.SELECTION_KEY)),seeded.raw)
 await second.evaluate(()=>window.blocking.close());await page.evaluate(()=>window.pendingDeletion)
 assert.ok(!(await names()).includes(ref.block.name));assert.deepEqual(await active(),before)
 // Original default DB is deletable only when truly inactive and verified.
 await page.evaluate(()=>window.api.deleteRetainedLibrary(window.refs.original,window.raw))
 assert.ok(!(await names()).includes(ref.original.name));assert.deepEqual(await active(),before)
 assert.ok((await names()).includes('unrelated-retained-delete-fixture'));assert.ok((await names()).includes(ref.recovery.name));assert.ok((await names()).includes(ref.stale.name))
 const calls=await page.evaluate(()=>window.deletedCalls);assert.deepEqual(calls,[ref.remove.name,ref.block.name,ref.original.name])
 // The deletion itself leaves the current pointer byte-for-byte. An
 // active unresolved draft still blocks any normal switch.
 const stillProtected=await page.evaluate(async()=>{const m=window.api;try{await m.openRetainedLibrary(window.refs.other.name);return null}catch(e){return e.message}})
 assert.match(stillProtected,/unresolved Recovery drafts/i)
 assert.deepEqual(await active(),before)
 // Explicitly resolve the active fixture draft only, to permit a normal
 // selection change in this disposable test. Leave the target's orphan draft.
 const journal=await page.evaluate(async()=>{const request=indexedDB.open('study-desktop-recovery-v1'),db=await new Promise((ok,bad)=>{request.onsuccess=()=>ok(request.result);request.onerror=()=>bad(request.error)}),tx=db.transaction(['drafts','summaries'],'readwrite'),done=new Promise((ok,bad)=>{tx.oncomplete=ok;tx.onabort=()=>bad(tx.error)})
  const activeScope=JSON.stringify([JSON.stringify([window.refs.active.name,window.refs.active.transcript,7]),0]),activeKey=JSON.stringify([activeScope,'draft-owner']),targetScope=JSON.stringify([JSON.stringify([window.refs.recovery.name,window.refs.recovery.transcript,2]),0]),targetKey=JSON.stringify([targetScope,'draft-owner'])
  const read=(store,key)=>new Promise((ok,bad)=>{const r=tx.objectStore(store).get(key);r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error)})
  const [activeDraft,targetDraft,activeSummary]=await Promise.all([read('drafts',activeKey),read('drafts',targetKey),read('summaries',activeKey)])
  tx.objectStore('drafts').delete(activeKey);tx.objectStore('summaries').delete(activeKey);await done;db.close();return {active:activeDraft.html,target:targetDraft.html,summary:activeSummary.scope,activeAsset:await activeDraft.assets[0].text(),targetAsset:await targetDraft.assets[0].text()}
 })
 assert.equal(journal.active,'protected synthetic draft');assert.equal(journal.target,'protected synthetic draft');assert.equal(journal.activeAsset,'draft bytes');assert.equal(journal.targetAsset,'draft bytes');assert.ok(journal.summary)
 // Cross-browser conservative fallback: the app remains usable even without
 // enumeration, and the existing normal switch preserves all uncertain refs.
 const fallback=await page.evaluate(async()=>{const m=window.api,native=indexedDB.databases;indexedDB.databases=undefined;try{await m.openRetainedLibrary(window.refs.other.name);return JSON.parse(localStorage.getItem(m.SELECTION_KEY))}finally{indexedDB.databases=native}})
 for(const r of [ref.remove,ref.block,ref.original,ref.missing,ref.missingRecovery,ref.omittedExisting])assert.ok(fallback.retained.some(x=>x.name===r.name),'Unsupported enumeration lost '+r.name)
 assert.equal(fallback.generation,8)
 await page.reload();await page.waitForFunction(()=>!!window.api);await page.evaluate(async refs=>{window.refs=refs;await window.api.init()},ref)
 // Incomplete enumeration missing one known-existing sentinel is not evidence.
 const incomplete=await page.evaluate(async()=>{const m=window.api,native=indexedDB.databases.bind(indexedDB),raw=m.selectionRaw();indexedDB.databases=async()=> (await native()).filter(x=>x.name!==window.refs.other.name);try{return [...await m.definitelyMissingRetainedRefs(raw,window.refs.active,()=>{})]}finally{indexedDB.databases=native}})
 assert.deepEqual(incomplete,[])
 // Even a seemingly well-formed list omitting an existing DB cannot cause a
 // false prune: independent open succeeds and the probe keeps that ref.
 const partial=await page.evaluate(async()=>{const m=window.api,native=indexedDB.databases.bind(indexedDB),raw=m.selectionRaw();indexedDB.databases=async()=> (await native()).filter(x=>x.name!==window.refs.omittedExisting.name);try{return [...await m.definitelyMissingRetainedRefs(raw,window.refs.active,()=>{})]}finally{indexedDB.databases=native}})
 assert.ok(partial.includes(ref.remove.name)&&partial.includes(ref.missingRecovery.name));assert.ok(!partial.includes(ref.omittedExisting.name))
 // Unreadable journal fallback: preserve all metadata while allowing the normal
 // switch, because the ambiguous orphan is not an active-scope draft.
 await page.evaluate(async()=>{const request=indexedDB.open('study-desktop-recovery-v1'),db=await new Promise((ok,bad)=>{request.onsuccess=()=>ok(request.result);request.onerror=()=>bad(request.error)}),tx=db.transaction('drafts','readwrite'),done=new Promise((ok,bad)=>{tx.oncomplete=ok;tx.onabort=()=>bad(tx.error)});tx.objectStore('drafts').put({key:'malformed-prune-journal'});await done;db.close()})
 const ambiguous=await page.evaluate(async()=>{await window.api.openRetainedLibrary(window.refs.active.name);return JSON.parse(localStorage.getItem(window.api.SELECTION_KEY))})
 for(const r of [ref.remove,ref.block,ref.original,ref.missing,ref.missingRecovery,ref.omittedExisting])assert.ok(ambiguous.retained.some(x=>x.name===r.name),'Ambiguous journal lost '+r.name)
 assert.equal(ambiguous.generation,9)
 await page.reload();await page.waitForFunction(()=>!!window.api);await page.evaluate(async refs=>{window.refs=refs;await window.api.init()},ref)
 await page.evaluate(async()=>{const request=indexedDB.open('study-desktop-recovery-v1'),db=await new Promise((ok,bad)=>{request.onsuccess=()=>ok(request.result);request.onerror=()=>bad(request.error)}),tx=db.transaction('drafts','readwrite'),done=new Promise((ok,bad)=>{tx.oncomplete=ok;tx.onabort=()=>bad(tx.error)});tx.objectStore('drafts').delete('malformed-prune-journal');await done;db.close()})

 // A slow optional *second* enumeration never holds the writer freeze or
 // pointer switch indefinitely. Resolve it only after the real switch returns.
 const slowListing=await page.evaluate(async()=>{const m=window.api,native=indexedDB.databases.bind(indexedDB);let calls=0;window.lateListing=null;indexedDB.databases=()=>{if(++calls!==2)return native();return new Promise(resolve=>window.lateListing=()=>native().then(resolve))};const started=performance.now()
  try{await m.openRetainedLibrary(window.refs.other.name);return {ms:performance.now()-started,calls,pointer:JSON.parse(m.selectionRaw())}}finally{indexedDB.databases=native}
 })
 assert.equal(slowListing.calls,2);assert.ok(slowListing.ms<2500,'Optional listing exceeded budget: '+slowListing.ms)
 for(const r of [ref.remove,ref.block,ref.original,ref.missing,ref.missingRecovery])assert.ok(slowListing.pointer.retained.some(x=>x.name===r.name))
 assert.equal(slowListing.pointer.generation,10)
 await page.evaluate(()=>window.lateListing());await page.waitForTimeout(100);assert.deepEqual(await page.evaluate(()=>JSON.parse(window.api.selectionRaw())),slowListing.pointer)
 await page.reload();await page.waitForFunction(()=>!!window.api);await page.evaluate(async refs=>{window.refs=refs;await window.api.init()},ref)
 // A real pending journal versionchange blocks the optional readonly open.
 // The mandatory active-recovery check has already completed before the
 // second enumeration. Keep the native blocker open through pointer commit.
 await second.evaluate(async()=>{const req=indexedDB.open('study-desktop-recovery-v1'),db=await new Promise((ok,bad)=>{req.onsuccess=()=>ok(req.result);req.onerror=()=>bad(req.error)});db.onversionchange=()=>{};window.journalBlocker=db})
 await page.evaluate(()=>{
  const m=window.api,native=indexedDB.databases.bind(indexedDB),open=indexedDB.open.bind(indexedDB);let calls=0
  window.optionalEnumeration=false;window.optionalRecoveryOpen=false
  indexedDB.databases=async()=>{const list=await native();if(++calls===2){window.optionalEnumeration=true;await new Promise(resolve=>window.releaseOptionalEnumeration=resolve)}return list}
  indexedDB.open=function(name,...args){if(window.optionalEnumeration&&name==='study-desktop-recovery-v1')window.optionalRecoveryOpen=true;return open(name,...args)}
  const started=performance.now()
  window.pendingSwitch=m.openRetainedLibrary(window.refs.active.name).then(()=>({ms:performance.now()-started,pointer:JSON.parse(m.selectionRaw()),calls})).finally(()=>{indexedDB.databases=native;indexedDB.open=open})
 })
 await page.waitForFunction(()=>window.optionalEnumeration===true)
 await second.evaluate(()=>{window.upgradeBlocked=false;window.upgradeSettled=false;const req=indexedDB.open('study-desktop-recovery-v1',11);req.onblocked=()=>window.upgradeBlocked=true;req.onupgradeneeded=()=>req.transaction.abort();req.onerror=()=>window.upgradeSettled=true;req.onsuccess=()=>{req.result.close();window.upgradeSettled=true}})
 await second.waitForFunction(()=>window.upgradeBlocked===true)
 await page.evaluate(()=>window.releaseOptionalEnumeration())
 await page.waitForFunction(()=>window.optionalRecoveryOpen===true)
 const blockedRecovery=await page.evaluate(()=>window.pendingSwitch)
 assert.equal(blockedRecovery.calls,2);assert.ok(blockedRecovery.ms<2500,'Optional journal open exceeded budget: '+blockedRecovery.ms)
 assert.equal(blockedRecovery.pointer.generation,11)
 for(const r of [ref.remove,ref.block,ref.original,ref.missing,ref.missingRecovery])assert.ok(blockedRecovery.pointer.retained.some(x=>x.name===r.name))
 assert.equal(await second.evaluate(()=>window.upgradeSettled),false,'Journal blocker should remain held through switch')
 await second.evaluate(()=>window.journalBlocker.close());await second.waitForFunction(()=>window.upgradeSettled===true)
 await page.waitForTimeout(100)
 assert.deepEqual(await page.evaluate(()=>JSON.parse(window.api.selectionRaw())),blockedRecovery.pointer)
 // A subsequent journal upgrade can proceed without blocking, proving the
 // late optional open was closed instead of retaining a hidden connection.
 const lateClosed=await second.evaluate(()=>new Promise(resolve=>{let blocked=false;const req=indexedDB.open('study-desktop-recovery-v1',11),timer=setTimeout(()=>resolve(false),1000);req.onblocked=()=>blocked=true;req.onupgradeneeded=()=>req.transaction.abort();req.onerror=()=>{clearTimeout(timer);resolve(!blocked)};req.onsuccess=()=>{req.result.close();clearTimeout(timer);resolve(!blocked)}}))
 assert.equal(lateClosed,true,'Timed-out optional journal connection remained open')
 await page.reload();await page.waitForFunction(()=>!!window.api);await page.evaluate(async refs=>{window.refs=refs;await window.api.init()},ref)
 const existingBeforePrune=(await names()).sort()
 const pruned=await page.evaluate(async()=>{await window.api.openRetainedLibrary(window.refs.other.name);return JSON.parse(localStorage.getItem(window.api.SELECTION_KEY))})
 for(const r of [ref.remove,ref.block,ref.original,ref.missing])assert.ok(!pruned.retained.some(x=>x.name===r.name),'Definitely absent metadata remained '+r.name)
 for(const r of [ref.active,ref.recovery,ref.stale,ref.extra,ref.unverified,ref.missingRecovery,ref.omittedExisting,ref.unique,ref.multi,ref.auto])assert.ok(pruned.retained.some(x=>x.name===r.name),'Existing/uncertain/recovery metadata lost '+r.name)
 assert.deepEqual((await names()).sort(),existingBeforePrune,'Pruning must never create/delete a database')
 assert.equal(pruned.generation,12)
 assert.equal(pruned.active.name,ref.other.name)
 assert.deepEqual(errors,[])
 console.log('RETAINED_DELETE_NATIVE_PASS '+JSON.stringify({deletedVerifiedInactive:3,activeUnchanged:true,activePointerByteExact:true,missingNeverRecreated:true,unrelatedDBUnchanged:true,activeAndTargetRecoveryProtected:true,staleSelectionRejected:true,malformedRecoveryRejected:true,blockedRequestHeldFreeze:true,crossTabWriterRejected:true,refusalCases:10,strictMalformedIndexOptionsRefused:true,optionalEnumerationTimeoutMs:slowListing.ms,optionalBlockedJournalTimeoutMs:blockedRecovery.ms,lateJournalConnectionClosed:true,injectedRequestErrorSafe:true,unsupportedEnumerationPreserved:true,incompleteEnumerationPreserved:true,omittedRealDbProtectedByProbe:true,ambiguousRecoveryPreserved:true,definitelyMissingRefsPrunedOnNormalSwitch:4,missingRefWithRecoveryPreserved:true,noDatabaseChangedByPruning:true,generationDeltaForFiveNormalSwitches:5}))
}finally{await context?.close();await browser?.close();await new Promise(ok=>server.close(ok))}
