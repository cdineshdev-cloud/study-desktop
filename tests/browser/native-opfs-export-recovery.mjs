/** Actual browser native OPFS backup/re-download diagnostic. No OPFS mock,
 * no disabled writers, no screenshots masquerading as downloaded files.
 * WebKit may suppress the initial asynchronous browser download; require a
 * complete retained archive and real explicit Download again event, exact
 * byte equality and production restore. Synthetic isolated app profile only.
 * Optional Chromium test-only initial suppression exercises the diagnostic
 * fallback, never claims WebKit behavior. */
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile,stat,mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {resolve,join,extname} from 'node:path'
import {createRequire} from 'node:module'
import {createHash} from 'node:crypto'
import {portableFixture,activateVerifiedFixture} from './portable-fixture-helper.mjs'
import {openDesktopActions,openSettingsTile,closeSettingsWindow} from '../desktop-actions-helper.mjs'
const require=createRequire(import.meta.url),pw=require(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright'),engine=process.env.STUDY_OPFS_BROWSER||'chromium'
assert.ok(['chromium','firefox','webkit'].includes(engine)&&pw[engine])
const suppress=process.env.STUDY_OPFS_SIMULATE_AUTO_SUPPRESSION==='1',throwOffer=process.env.STUDY_OPFS_SIMULATE_AUTO_THROW==='1';assert.ok(!(suppress&&throwOffer)&&(!(suppress||throwOffer)||engine==='chromium'),'Synthetic offer failures are Chromium harness-only')
const dist=resolve(process.argv[2]||'dist'),prefix='/study-desktop/',mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.wasm':'application/wasm','.woff2':'font/woff2','.ttf':'font/ttf'}
await stat(join(dist,'index.html'))
const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://localhost'),leaf=decodeURIComponent(u.pathname.slice(prefix.length))||'index.html';if(req.method!=='GET'||!u.pathname.startsWith(prefix)||leaf.includes('/')||leaf.includes('\\')||leaf==='.'||leaf==='..')throw Error();const data=await readFile(join(dist,leaf));res.writeHead(200,{'Content-Type':mime[extname(leaf)]||'application/octet-stream','Cache-Control':'no-cache'});res.end(data)}catch{if(!res.headersSent)res.writeHead(404);res.end()}})
await new Promise((ok,bad)=>server.listen(0,'127.0.0.1',ok).once('error',bad));const url='http://127.0.0.1:'+server.address().port+prefix
const button=(scope,name)=>scope.getByRole('button',{name,exact:true}),sha=bytes=>createHash('sha256').update(bytes).digest('hex'),sleep=ms=>new Promise(ok=>setTimeout(ok,ms))
const image='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGPgUbL4DwACCgFmeGgpMwAAAABJRU5ErkJggg==',ts=1700000000000,row=(id,parentId,type,name,fields={})=>({id,parentId,type,name,order:0,updated:ts,...fields})
const fixture=await portableFixture({entries:[row('folder','','folder','OPFS fixture'),row('notes','folder','notes','OPFS Notes'),row('note','notes','note','தமிழ் retained note',{html:'<p>தமிழ்மொழி வாழ்க <strong>Exact formatting</strong></p><figure data-asset="raster" data-media="image" data-caption="Exact attachment"></figure>'}),row('terms','folder','deck','OPFS Terms'),row('card','terms','card','Exact term',{answer:'Exact definition',trick:'Tamil memory தமிழ்',html:'<p>Example exact</p>'})],prefs:{id:'prefs',theme:'Light',wall:'Lake',custom:'',size:74,gap:12,opacity:94,reduce:false,view:'grid',sort:'Manual',migrated:true},progress:[],positions:[],history:[],assets:[{id:'raster',name:'fixture.png',mime:'image/png',data:image}]},'native-opfs-fixture.dc')
const ready=page=>page.locator('#desktop .finder-desktop[role="region"]').waitFor({state:'visible',timeout:120000})
async function openBackup(page){await openDesktopActions(page);await openSettingsTile(page,'Backup & Restore');const d=page.getByRole('dialog',{name:'Backups & storage'});await d.getByRole('heading',{name:'Portable Study Desktop backup (.dc)',exact:true}).waitFor();return d}
async function closeBackup(page,d){await button(d,'Close dialog').click();await d.waitFor({state:'hidden'});await closeSettingsWindow(page)}
async function importBytes(page,file){const d=await openBackup(page),pick=page.waitForEvent('filechooser');await button(d,'Import Study Desktop backup').click();await(await pick).setFiles(file);await activateVerifiedFixture(page,d);await ready(page)}
async function snapshot(page){return page.evaluate(async()=>{
 const raw=localStorage.getItem('study.desktop.active-library.v1'),name=raw?JSON.parse(raw).active.name:'study-desktop',db=await new Promise((ok,bad)=>{const r=indexedDB.open(name);r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error);r.onupgradeneeded=()=>{r.transaction.abort();bad(Error('Missing active database'))}})
 try{
  const read=table=>new Promise((ok,bad)=>{const r=db.transaction(table).objectStore(table).getAll();r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error)}),entries=await read('entries'),assets=await read('assets'),preferences=await read('preferences')
  return {entries,assets:await Promise.all(assets.map(async a=>({id:a.id,name:a.name,type:a.blob.type,bytes:a.blob.size,sha:Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await a.blob.arrayBuffer())),x=>x.toString(16).padStart(2,'0')).join('')}))),appearance:preferences.map(p=>({theme:p.theme,wall:p.wall,custom:p.custom})),pointerRaw:raw}
 }finally{db.close()}
})}
const retained=page=>page.evaluate(async()=>{
 const root=await navigator.storage.getDirectory(),dir=await root.getDirectoryHandle('study-desktop-portable-downloads-v1'),pairs=[]
 for await(const [name,h] of dir.entries())if(name.endsWith('.ready.json')){
  const marker=JSON.parse(await(await h.getFile()).text())
  const archive=await(await dir.getFileHandle(marker.id+'.sdesk')).getFile(),data=new Uint8Array(await archive.arrayBuffer()),hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),x=>x.toString(16).padStart(2,'0')).join('')
  pairs.push({name,marker,bytes:data.length,hash,magic:String.fromCharCode(...data.slice(0,8))})
 }
 return pairs
})
async function diagnostics(page,dlg){return page.evaluate(el=>({receipt:JSON.parse(localStorage.getItem('study.desktop.last-portable-backup.v1')||'null'),offers:window.__opfsOffers||[],dialog:el?.innerText,alerts:el?[...el.querySelectorAll('[role="alert"]')].map(e=>e.textContent).filter(Boolean):[],picker:typeof window.showSaveFilePicker,opfs:typeof navigator.storage?.getDirectory,worker:typeof Worker,activation:typeof navigator.userActivation}),await dlg.elementHandle())}
async function nextDownload(events,from,ms){const end=Date.now()+ms;while(Date.now()<end){if(events.length>from)return events[from];await sleep(100)}return null}
async function actualBytes(download){assert.ok(download,'No actual browser download event');assert.match(download.suggestedFilename(),/\.dc$/);assert.equal(await download.failure(),null);const bytes=await readFile(await download.path());assert.equal(bytes.subarray(0,8).toString(),'SDESK01\n');return bytes}
let browser,context,destination
const profiles=[]
const browserOptions={headless:true,...(engine==='chromium'&&process.env.STUDY_CHROMIUM?{executablePath:process.env.STUDY_CHROMIUM,args:['--no-sandbox']}:{}),...(engine==='webkit'&&process.env.STUDY_WEBKIT?{executablePath:process.env.STUDY_WEBKIT}:{})},contextOptions={viewport:{width:1280,height:800},acceptDownloads:true}
async function freshContext(){
 if(engine!=='webkit')return browser.newContext(contextOptions)
 // WebKit's Linux ephemeral contexts expose IndexedDB/OPFS APIs, but can
 // refuse native Blob writes and getDirectory(). A native OPFS durability
 // gate needs a normal persistent profile, as installed/user app browsers
 // use. Both source and restore destination get independent disposable
 // profiles; all real native file/archive assertions below remain required.
 const dir=await mkdtemp(join(tmpdir(),'study-native-opfs-webkit-'));profiles.push(dir)
 return pw.webkit.launchPersistentContext(dir,{...browserOptions,...contextOptions})
}
try{
 if(engine!=='webkit')browser=await pw[engine].launch(browserOptions)
 context=await freshContext()
 // Disable only the platform-specific direct-picker path. Native OPFS is
 // completely untouched; observe the app's actual blob anchor offers.
 await context.addInitScript(({suppress,throwOffer})=>{
  Object.defineProperty(window,'showSaveFilePicker',{value:undefined,configurable:true})
  window.__opfsOffers=[];const original=HTMLAnchorElement.prototype.click
  HTMLAnchorElement.prototype.click=function(){
   if(this.download?.endsWith('.dc')){
    const first=!sessionStorage.getItem('__study_test_suppressed_one'),syntheticSuppression=suppress&&first,syntheticOfferError=throwOffer&&first
    window.__opfsOffers.push({download:this.download,blob:this.href.startsWith('blob:'),activation:navigator.userActivation?.isActive??null,syntheticSuppression,syntheticOfferError})
    if(syntheticSuppression||syntheticOfferError){sessionStorage.setItem('__study_test_suppressed_one','1');if(syntheticOfferError)throw new DOMException('Synthetic first offer failure','NotAllowedError');return}
   }
   return original.call(this)
  }
 },{suppress,throwOffer})
 const page=await context.newPage();page.setDefaultTimeout(45000);const errors=[],downloads=[],offOrigin=[];page.on('pageerror',e=>errors.push(e.message));page.on('download',d=>downloads.push(d));page.on('request',r=>{if(/^https?:/.test(r.url())&&!r.url().startsWith(url))offOrigin.push(r.url())})
 await page.goto(url);await ready(page);await importBytes(page,fixture)
 const before=await snapshot(page),capability=await page.evaluate(async()=>{try{const root=await navigator.storage.getDirectory();return {picker:typeof window.showSaveFilePicker,opfs:typeof navigator.storage.getDirectory,entries:typeof root.entries,worker:typeof Worker,syncHandle:typeof FileSystemFileHandle.prototype.createSyncAccessHandle,writable:typeof FileSystemFileHandle.prototype.createWritable,activation:typeof navigator.userActivation}}catch(e){return {error:String(e),opfs:typeof navigator.storage?.getDirectory}}})
 console.log('NATIVE_OPFS_CAPABILITY '+JSON.stringify({engine,suppress,throwOffer,capability}))
 assert.equal(capability.picker,'undefined')
 if(capability.opfs!=='function')throw Error('Native OPFS API unavailable in this engine; no OPFS route can be verified.')
 let dialog=await openBackup(page);const start=downloads.length;await button(dialog,'Export Study Desktop backup').click()
 const completion=dialog.getByText(/Temporary backup prepared\.|Backup prepared\. Save the downloaded file:/),alert=dialog.getByRole('alert').filter({hasText:/\S/})
 try{await completion.or(alert).first().waitFor({state:'visible',timeout:120000})}catch(e){console.error('NATIVE_OPFS_NO_COMPLETION '+JSON.stringify(await diagnostics(page,dialog)));throw e}
 const receipt=(await diagnostics(page,dialog));console.log('NATIVE_OPFS_RECEIPT '+JSON.stringify(receipt))
 assert.ok(receipt.receipt?.bytes>0&&typeof receipt.receipt?.downloadOffered==='boolean',JSON.stringify(receipt))
 assert.ok(!receipt.dialog.includes('Backup operation cancelled'),JSON.stringify(receipt))
 // An offer error after complete OPFS marker creation is explicitly recoverable: inspect
 // the retained archive and try the real user recovery route instead of aborting early.
 assert.ok(receipt.alerts.every(message=>receipt.receipt.mode==='opfs'&&!receipt.receipt.downloadOffered&&message.includes('The completed temporary file is still available below.')),JSON.stringify(receipt))
 const initial=await nextDownload(downloads,start,8000)
 if(receipt.receipt.mode!=='opfs'){
  // Explicitly report an actual unsupported writer fallback, never claim
  // this passed the native file-backed route.
  assert.equal(receipt.receipt.mode,'memory');assert.equal(receipt.receipt.downloadOffered,true);const mem=await actualBytes(initial);assert.equal(mem.length,receipt.receipt.bytes);console.log('NATIVE_OPFS_UNAVAILABLE_MEMORY_DOWNLOAD_ONLY '+JSON.stringify({engine,bytes:mem.length,sha:sha(mem)}))
  throw Error('Native OPFS was exposed but the application selected its memory compatibility writer; no native OPFS archive was verified.')
 }
 const pairs=await retained(page);assert.equal(pairs.length,1);const first=pairs[0]
 assert.match(first.marker.id,/^backup-[0-9a-f-]{36}$/);assert.equal(first.name,first.marker.id+'.ready.json');assert.equal(first.marker.status,'complete');assert.match(first.marker.transcript,/^[0-9a-f]{64}$/);assert.equal(first.magic,'SDESK01\n');assert.equal(first.bytes,first.marker.bytes);assert.equal(first.bytes,receipt.receipt.bytes);assert.equal(first.marker.displayName,receipt.receipt.name)
 await dialog.getByText(/Ready to download/).waitFor()
 if(initial){const bytes=await actualBytes(initial);assert.equal(sha(bytes),first.hash);assert.equal(bytes.length,first.bytes);console.log('NATIVE_OPFS_AUTO_DOWNLOAD_EXACT '+JSON.stringify({engine,bytes:bytes.length,sha:sha(bytes)}))}
 else console.log('NATIVE_OPFS_AUTO_DOWNLOAD_NOT_OBSERVED '+JSON.stringify({engine,suppress,retained:first,offers:receipt.offers}))
 // Cold reload preserves the verified temporary file and the committed source.
 await closeBackup(page,dialog);await page.reload();await ready(page);dialog=await openBackup(page);await dialog.getByText(/Ready to download/).waitFor()
 const againPairs=await retained(page);assert.deepEqual(againPairs,pairs);assert.deepEqual(await snapshot(page),before)
 const retryStart=downloads.length;await button(dialog,'Download temporary backup again').click()
 const retry=await nextDownload(downloads,retryStart,30000)
 if(!retry){console.error('NATIVE_OPFS_EXPLICIT_RETRY_NOT_OBSERVED '+JSON.stringify(await diagnostics(page,dialog)));throw Error('Complete native OPFS archive exists, but explicit Download again did not produce an observed browser download. User recovery requires investigation; not a passing download gate.')}
 const bytes=await actualBytes(retry);assert.equal(bytes.length,first.bytes);assert.equal(sha(bytes),first.hash);console.log('NATIVE_OPFS_EXPLICIT_RETRY_EXACT '+JSON.stringify({engine,bytes:bytes.length,sha:sha(bytes),diagnostics:await diagnostics(page,dialog)}))
 // Actual downloaded bytes (not OPFS bytes or synthetic substitute) are
 // independently verified and restored by the production import UI.
 destination=await freshContext();const dest=await destination.newPage();await dest.goto(url);await ready(dest);await importBytes(dest,{name:'actual-opfs-retry.dc',mimeType:'application/octet-stream',buffer:bytes})
 const restored=await snapshot(dest);assert.deepEqual(restored.entries,before.entries);assert.deepEqual(restored.assets,before.assets);assert.deepEqual(restored.appearance,before.appearance);assert.equal(restored.assets[0].sha,sha(Buffer.from(image,'base64')))
 await closeBackup(page,dialog);assert.deepEqual(await snapshot(page),before);assert.deepEqual(errors,[]);assert.deepEqual(offOrigin,[])
 console.log('NATIVE_OPFS_RECOVERY_PASS '+JSON.stringify({engine,syntheticInitialSuppression:suppress,syntheticInitialOfferError:throwOffer,automaticDownloadObserved:!!initial,explicitRetryDownloadObserved:true,receiptMode:'opfs',bytes:bytes.length,sha256:sha(bytes),retainedMarkerExact:true,restoredAllFieldsAndAssetsExact:true,sourceUnchanged:true}))
}finally{await destination?.close();await context?.close();await browser?.close();for(const dir of profiles)await rm(dir,{recursive:true,force:true});server.closeAllConnections?.();await new Promise(ok=>server.close(ok))}
