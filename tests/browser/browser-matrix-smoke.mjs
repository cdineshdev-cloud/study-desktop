/** Actual Playwright Firefox/WebKit/Chromium desktop engines; synthetic local
 * data, disposable on-disk profiles. No real user data or remote app access.
 * Deliberately unsupported capability tests are labeled simulation. */
import assert from 'node:assert/strict'
import {runSmartImageUploads,installImageWorkerFailure,verifySmartImagesAndFallback} from './smart-image-gate.mjs'
import {createServer} from 'node:http'
import {readFile,stat,mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {resolve,join,extname} from 'node:path'
import {createRequire} from 'node:module'
const require=createRequire(import.meta.url)
const playwright=require(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const engines=(process.env.STUDY_BROWSER_ENGINES||'firefox,webkit').split(',').map(x=>x.trim()).filter(Boolean)
assert.ok(engines.length&&engines.every(x=>['chromium','firefox','webkit'].includes(x)))
const dist=resolve(process.argv[2]||'dist')
const prefix='/study-desktop/'
const mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.wasm':'application/wasm','.woff2':'font/woff2'}
await stat(join(dist,'index.html'))
const root=await mkdtemp(join(tmpdir(),'study-engine-matrix-')),results=[]
const btn=(scope,name)=>scope.getByRole('button',{name,exact:true})
const active=page=>page.locator('.window.active:not([hidden])')
async function wait(l){await l.waitFor({state:'visible',timeout:45000});return l}
async function click(scope,name){const control=await wait(btn(scope,name));if(name==='Create or manage desktop')await control.focus();await control.click()}
// Old standalone notes are no longer exposed by New File. Seed one explicit
// historical fixture in this disposable synthetic profile, then reload through
// normal startup. All subsequent editor/media interactions use real UI.
async function createLegacyNote(page,name){
 await page.evaluate(async name=>{
  const pointer=JSON.parse(localStorage.getItem('study.desktop.active-library.v1')||'null')
  const db=await new Promise((resolve,reject)=>{const r=indexedDB.open(pointer?.active.name||'study-desktop');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);r.onupgradeneeded=()=>{r.transaction.abort();reject(Error('Unexpected DB creation'))}})
  try{const now=Date.now(),row={id:crypto.randomUUID(),type:'note',parentId:'',name,updated:now,order:now,html:''}
   await new Promise((resolve,reject)=>{const tx=db.transaction('entries','readwrite');tx.objectStore('entries').add(row);tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error)})
  }finally{db.close()}
 },name)
 await page.reload({waitUntil:'domcontentloaded'});await wait(btn(page,'Create or manage desktop'))
 return openNote(page,name)
}
async function readCollectionNote(page,collection,name){
 return page.evaluate(async({collection,name})=>{
  const pointer=JSON.parse(localStorage.getItem('study.desktop.active-library.v1')||'null')
  const db=await new Promise((resolve,reject)=>{const r=indexedDB.open(pointer?.active.name||'study-desktop');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);r.onupgradeneeded=()=>{r.transaction.abort();reject(Error('Unexpected DB creation'))}})
  try{
   const rows=await new Promise((resolve,reject)=>{const r=db.transaction('entries','readonly').objectStore('entries').getAll();r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)})
   const owners=rows.filter(x=>x.type==='notes'&&x.name===collection)
   if(owners.length!==1)throw Error('Expected one collection fixture')
   return rows.filter(x=>x.type==='note'&&x.parentId===owners[0].id&&x.name===name)
  }finally{db.close()}
 },{collection,name})
}
// Independent durable read for the legacy standalone manual editor.
async function readLegacyNote(page,note){
 return page.evaluate(async note=>{
  const pointer=JSON.parse(localStorage.getItem('study.desktop.active-library.v1')||'null')
  const db=await new Promise((resolve,reject)=>{const r=indexedDB.open(pointer?.active.name||'study-desktop');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);r.onupgradeneeded=()=>{r.transaction.abort();reject(Error('Unexpected DB creation'))}})
  try{
   const rows=await new Promise((resolve,reject)=>{const r=db.transaction('entries','readonly').objectStore('entries').getAll();r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)})
   const matching=rows.filter(x=>x.type==='note'&&x.parentId===''&&x.name===note)
   if(matching.length!==1)throw Error('Expected one legacy note fixture')
   return matching[0]
  }finally{db.close()}
 },note)
}
async function saveLegacyNote(win){
 const actions=win.locator('.legacy-manual-actions')
 await actions.getByText('Unsaved changes',{exact:true}).waitFor({state:'visible',timeout:45000})
 await click(actions,'Save')
 await actions.getByText('Saved · This browser only',{exact:true}).waitFor({state:'visible',timeout:45000})
}
async function createManualNote(page,collection,name,text){
 await click(page,'Create or manage desktop')
 await page.getByRole('menuitem',{name:'New Notes File (.notes)',exact:true}).click()
 const dialog=page.locator('dialog[open]')
 await dialog.locator('input[name=name]').fill(collection);await click(dialog,'Create');await dialog.waitFor({state:'hidden'})
 const win=active(page)
 await wait(win.getByRole('region',{name:'Notes collection'}))
 await click(win,'New note');await win.getByRole('textbox',{name:'Note title',exact:true}).fill(name)
 const editor=await wait(win.locator('.editor.tiptap[contenteditable=true]'))
 await editor.fill(text);await editor.press('Control+a');await click(win,'Bold');await editor.locator('strong').waitFor()
 assert.equal((await editor.locator('strong').innerText()).trim(),text)
 assert.equal((await readCollectionNote(page,collection,name)).length,0,'Manual draft persisted before Save')
 await click(win,'Save note');await wait(win.getByRole('button',{name:'Edit note',exact:true}))
 const rows=await readCollectionNote(page,collection,name);assert.equal(rows.length,1);assert.ok(rows[0].html.includes('<strong>'+text+'</strong>'))
 return win
}
async function openManualNote(page,collection,name){
 await (await wait(btn(page,collection+'.notes — Notes File'))).dblclick()
 const win=active(page);await wait(win.getByRole('region',{name:'Notes collection'}))
 await click(win,'Open note '+name);await wait(win.getByRole('button',{name:'Edit note',exact:true}));return win
}
async function closeNote(win){await win.locator('button[aria-label="Close window"]:visible').click();await win.waitFor({state:'hidden'})}
async function openNote(page,name){await (await wait(btn(page,name+' — Note'))).dblclick();await page.waitForFunction(n=>document.querySelector('.window.active:not([hidden])')?.getAttribute('aria-label')===n,name);return active(page)}
async function capabilities(page){return page.evaluate(()=>({ua:navigator.userAgent,secure:isSecureContext,serviceWorker:'serviceWorker' in navigator,locks:typeof navigator.locks?.request==='function',indexedDB:typeof indexedDB?.open==='function',databases:typeof indexedDB?.databases==='function',opfs:typeof navigator.storage?.getDirectory==='function',persist:typeof navigator.storage?.persist==='function',picker:typeof window.showSaveFilePicker==='function',moduleWorkers:typeof Worker==='function',crypto:typeof crypto?.subtle?.digest==='function'}))}
async function offlineReady(page,url){
 await page.waitForFunction(()=>document.documentElement.dataset.studyOffline==='ready'&&!!navigator.serviceWorker?.controller,undefined,{timeout:120000})
 const status=await page.evaluate(async()=>{
  const registration=await navigator.serviceWorker.ready,channel=new MessageChannel()
  try{
   let timer;const result=await new Promise((resolve,reject)=>{timer=setTimeout(()=>reject(Error('SW status timeout')),10000);channel.port1.onmessage=e=>{clearTimeout(timer);resolve(e.data)};navigator.serviceWorker.controller.postMessage({type:'study-shell-status'},[channel.port2])})
   const cached=await (await caches.open(result.version)).keys()
   return {scope:registration.scope,worker:navigator.serviceWorker.controller.scriptURL,status:result,paths:cached.map(x=>new URL(x.url).pathname)}
  }finally{channel.port1.close()}
 })
 assert.equal(status.scope,url);assert.equal(status.worker,url+'sw.js');assert.equal(status.status.ready,true)
 assert.equal(status.status.expected,status.status.cached);assert.equal(status.paths.length,status.status.expected)
 for(const leaf of ['index.html','app.js','style.css','manifest.webmanifest','flow-worker.js','backup-worker.js'])assert.ok(status.paths.includes(prefix+leaf),'Missing shell asset '+leaf)
 return status.status.cached
}
async function run(name){
 const contextSet=new Set(),pageErrors=[],badRequests=[],serverRequests=[],downloads=[]
 let diagnosticPage
 const server=createServer(async(req,res)=>{
  try{
   const u=new URL(req.url,'http://localhost');serverRequests.push(u.pathname)
   const leaf=decodeURIComponent(u.pathname.slice(prefix.length))||'index.html'
   if(req.method!=='GET'||!u.pathname.startsWith(prefix)||leaf.includes('/')||leaf.includes('\\')||leaf==='.'||leaf==='..'){res.writeHead(404);res.end('not found');return}
   const data=await readFile(join(dist,leaf));res.writeHead(200,{'Content-Type':mime[extname(leaf)]||'application/octet-stream','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'});res.end(data)
  }catch(e){res.writeHead(e.code==='ENOENT'?404:500);res.end('not found')}
 })
 let listening=false
 const stop=async()=>{if(!listening)return;listening=false;await new Promise(resolve=>{server.close(resolve);server.closeAllConnections?.()})}
 let phase='browser launch',actualCapabilities,naturalImages
 const stages=[]
 const engine=playwright[name]
 const launch=async profile=>{
  const context=await engine.launchPersistentContext(join(root,name+'-'+profile),{headless:true,viewport:{width:1280,height:800},acceptDownloads:true,serviceWorkers:'allow'})
  contextSet.add(context)
  context.on('page',p=>p.on('pageerror',e=>pageErrors.push(e.message)))
  const page=context.pages()[0]||await context.newPage();page.setDefaultTimeout(45000);diagnosticPage=page
  page.on('download',file=>downloads.push(file.suggestedFilename()))
  page.on('pageerror',e=>pageErrors.push(e.message))
  page.on('request',req=>{const u=new URL(req.url());if(/^https?:$/.test(u.protocol)&&(u.origin!==origin||!u.pathname.startsWith(prefix)))badRequests.push(req.url())})
  return {context,page}
 }
 const close=async c=>{await c.close();contextSet.delete(c)}
 let origin,url
 try{
  await new Promise((resolve,reject)=>server.listen(0,'127.0.0.1',resolve).once('error',reject));listening=true
  origin='http://127.0.0.1:'+server.address().port;url=origin+prefix
  let {context,page}=await launch('actual')
  phase='online initial launch';const nav=await page.goto(url,{waitUntil:'domcontentloaded'});assert.equal(nav?.status(),200)
  actualCapabilities=await capabilities(page);console.log('ENGINE_CAPABILITIES '+JSON.stringify({name,...actualCapabilities}))
  await wait(btn(page,'Create or manage desktop'));const cached=await offlineReady(page,url)
  stages.push({name:'actual online shell and verified cache',cached})
  phase='rich text and local save'
  const note='Matrix QA '+name,text='தமிழ் Café offline note '+name
  const collection='Matrix collection '+name,manualTitle='Manual note '+name,manualText='தமிழ் manual collection '+name
  let manual=await createManualNote(page,collection,manualTitle,manualText)
  await closeNote(manual)
  let win=await createLegacyNote(page,note);const editor=await wait(win.locator('.editor.tiptap[contenteditable=true]'));const legacyBefore=await readLegacyNote(page,note)
  await editor.fill(text);await editor.press('Control+a');await click(win,'Bold');await editor.locator('strong').waitFor();assert.equal((await editor.locator('strong').innerText()).trim(),text)
  await editor.blur()
  assert.deepEqual(await readLegacyNote(page,note),legacyBefore,'blur must not commit legacy draft')
  assert.equal((await editor.locator('strong').innerText()).trim(),text,'rich draft retained after blur')
  await saveLegacyNote(win)
  const legacySaved=await readLegacyNote(page,note);assert.equal(legacySaved.id,legacyBefore.id)
  assert.ok(legacySaved.html.includes('<strong>'+text+'</strong>'),'manual Save did not durably preserve rich text')
  await closeNote(win);await close(context)
  stages.push({name:'actual manual collection save (no durable draft) and legacy rich-text formatting/local save'})
  phase='safe failure without Web Locks (capability simulation)'
  const blocked=await launch('no-locks')
  await blocked.context.addInitScript(()=>Object.defineProperty(navigator,'locks',{value:undefined,configurable:true}))
  await blocked.page.goto(url,{waitUntil:'domcontentloaded'})
  await blocked.page.getByText('This browser cannot safely coordinate local writes. Please use a current browser.',{exact:true}).waitFor()
  assert.equal(await btn(blocked.page,'Create or manage desktop').count(),0)
  await blocked.page.getByText('No local database was cleared during this startup failure.',{exact:true}).waitFor()
  await close(blocked.context);stages.push({name:'simulated missing Web Locks: explicit safe refusal'})
  phase='missing service worker simulation keeps local writes usable'
  const nosw=await launch('no-sw')
  await nosw.context.addInitScript(()=>Object.defineProperty(navigator,'serviceWorker',{value:undefined,configurable:true}))
  await nosw.page.goto(url,{waitUntil:'domcontentloaded'})
  await nosw.page.waitForFunction(()=>document.documentElement.dataset.studyOffline==='unsupported')
  await wait(btn(nosw.page,'Create or manage desktop'));const n=await createManualNote(nosw.page,'Local-only collection '+name,'Local-only fallback '+name,'தமிழ் local write');await closeNote(n)
  await close(nosw.context);stages.push({name:'simulated missing service worker: truthful unsupported status, local write'})
  phase='actual offline cold browser restart with HTTP origin stopped'
  await stop()
  ;({context,page}=await launch('actual'))
  // Server is shut down; no browser-engine-specific fromServiceWorker() API
  // or network-offline emulation is required to prove there is no server path.
  await page.goto(url,{waitUntil:'domcontentloaded',timeout:60000})
  await wait(btn(page,'Create or manage desktop'));await offlineReady(page,url)
  manual=await openManualNote(page,collection,manualTitle)
  assert.equal((await manual.locator('.notes-reading strong').last().innerText()).trim(),manualText)
  await click(manual,'Edit note');const me=await wait(manual.locator('.editor.tiptap'))
  await me.press('End');await me.press('ArrowRight');await page.keyboard.insertText(' Offline collection edit')
  assert.equal((await readCollectionNote(page,collection,manualTitle))[0].html.includes('Offline collection edit'),false)
  await click(manual,'Save note');await wait(manual.getByRole('button',{name:'Edit note',exact:true}))
  assert.ok((await readCollectionNote(page,collection,manualTitle))[0].html.includes('Offline collection edit'))
  await closeNote(manual)
  win=await openNote(page,note)
  const bold=await wait(win.locator('.editor.tiptap strong'));assert.equal((await bold.innerText()).trim(),text)
  const offlineText=' Offline edit';const ed=win.locator('.editor.tiptap');const offlineBefore=await readLegacyNote(page,note);await ed.press('End');await ed.press('ArrowRight');await page.keyboard.insertText(offlineText)
  await ed.blur()
  assert.deepEqual(await readLegacyNote(page,note),offlineBefore,'offline edit/blur must not auto-save')
  assert.ok((await ed.innerText()).includes(offlineText.trim()),'offline draft retained')
  await saveLegacyNote(win)
  const offlineSaved=await readLegacyNote(page,note);assert.equal(offlineSaved.id,legacyBefore.id);assert.ok(offlineSaved.html.includes(offlineText.trim()),'offline explicit Save did not persist edit')
  assert.ok((await ed.innerText()).includes(offlineText.trim()))
  if(process.env.STUDY_SMART_IMAGE_MATRIX==='1'){phase='actual smart image uploads during offline cold restart';naturalImages=await runSmartImageUploads({page,win,note,engine:name,offlineText});stages.push({name:'actual offline consecutive image uploads; smaller lossless WebP or exact original',decision:naturalImages.second.decision})}
  await closeNote(win)
  stages.push({name:'actual offline cold restart, rich mark persisted, offline edit'})
  phase='small memory-backed .dc export and verified import (forced fallback)'
  // Exercise fallback independent of each engine's actual picker/OPFS support.
  // Shadow Navigator.storage itself with a stable capability proxy rather than
  // an expando on a native StorageManager wrapper (which may be recreated).
  // Preserve/bind all other native methods, including estimate and persist.
  const forced=await page.evaluate(()=>{
   const native=navigator.storage
   Object.defineProperty(window,'showSaveFilePicker',{value:undefined,configurable:true})
   if(native!==undefined&&native!==null){
    const stable=new Proxy(native,{get(target,key){if(key==='getDirectory')return undefined;const value=Reflect.get(target,key,target);return typeof value==='function'?value.bind(target):value}})
    Object.defineProperty(navigator,'storage',{value:stable,configurable:true})
   }
   return {picker:typeof window.showSaveFilePicker,opfs:typeof navigator.storage?.getDirectory,storage:typeof navigator.storage,stable:navigator.storage===navigator.storage,estimate:typeof navigator.storage?.estimate}
  })
  console.log('FORCED_BACKUP_CAPABILITIES '+JSON.stringify({name,...forced}))
  assert.equal(forced.picker,'undefined','native picker was not disabled for fallback test')
  assert.equal(forced.opfs,'undefined','OPFS was not disabled for fallback test')
  await click(page,'Create or manage desktop');await page.getByRole('menuitem',{name:'Backup & Restore',exact:true}).click()
  const dlg=page.locator('dialog[open]').last();await wait(dlg.getByRole('heading',{name:'Portable Study Desktop backup (.dc)',exact:true}))
  const afterOpen=await page.evaluate(()=>({picker:typeof window.showSaveFilePicker,opfs:typeof navigator.storage?.getDirectory,storage:typeof navigator.storage}))
  console.log('FORCED_BACKUP_MODAL '+JSON.stringify({name,...afterOpen,text:(await dlg.innerText()).slice(0,3200)}))
  assert.equal(afterOpen.picker,'undefined','picker override lost before modal rendered')
  assert.equal(afterOpen.opfs,'undefined','OPFS override lost before modal rendered')
  await dlg.getByText(/memory download compatibility mode limited to 64 MiB/).waitFor()
  const [file]=await Promise.all([page.waitForEvent('download',{timeout:120000}),click(dlg,'Export Study Desktop backup')])
  assert.match(file.suggestedFilename(),/\.dc$/);assert.equal(await file.failure(),null)
  const bytes=await readFile(await file.path());assert.equal(bytes.subarray(0,8).toString(),'SDESK01\n')
  await dlg.getByText('Last portable backup prepared',{exact:true}).waitFor({timeout:60000})
  const receipt=await page.evaluate(()=>JSON.parse(localStorage.getItem('study.desktop.last-portable-backup.v1')||'null'))
  console.log('FORCED_BACKUP_RECEIPT '+JSON.stringify({name,receipt,bytes:bytes.length}))
  assert.equal(receipt?.mode,'memory','backup did not use the forced memory compatibility writer')
  assert.equal(receipt?.bytes,bytes.length,'download and preparation byte counts differ')
  assert.equal(receipt?.downloadOffered,true,'download was not offered')
  const fileChooser=page.waitForEvent('filechooser');await click(dlg,'Import Study Desktop backup');await (await fileChooser).setFiles({name:'matrix.sdesk',mimeType:'application/octet-stream',buffer:bytes})
  await dlg.getByRole('button',{name:'Discard verified backup',exact:true}).waitFor({state:'visible',timeout:120000})
  await click(dlg,'Discard verified backup');await dlg.getByText(/Your current library was not changed/).waitFor({timeout:60000});await click(dlg,'Close dialog')
  stages.push({name:'simulated no picker/OPFS backup fallback: actual memory-mode receipt, download and validated import staging',bytes:bytes.length,mode:receipt.mode})
  // Stronger than a navigation-only check: a second offline process restart
  // must retain the unsimulated local database and its offline edit.
  phase='actual offline persistence after second cold restart'
  await close(context);({context,page}=await launch('actual'));if(naturalImages)await installImageWorkerFailure(context);await page.goto(url,{waitUntil:'domcontentloaded',timeout:60000})
  await wait(btn(page,'Create or manage desktop'));manual=await openManualNote(page,collection,manualTitle);assert.ok((await manual.locator('.notes-reading').innerText()).includes('Offline collection edit'));await closeNote(manual);win=await openNote(page,note);assert.ok((await win.locator('.editor.tiptap').innerText()).includes(offlineText.trim()));const afterRestart=await readLegacyNote(page,note);assert.equal(afterRestart.id,legacyBefore.id);assert.ok(afterRestart.html.includes(offlineText.trim()))
  if(naturalImages){phase='actual image persistence and simulated unavailable optimizer worker';const fallback=await verifySmartImagesAndFallback({page,win,note,engine:name,offlineText,natural:naturalImages});stages.push({name:'actual exact image persistence; simulated unavailable image worker kept original',decision:fallback.forced.decision,attempts:fallback.instrumentation.attempts})}
  await close(context);assert.equal(badRequests.length,0,JSON.stringify(badRequests));assert.equal(pageErrors.length,0,JSON.stringify(pageErrors))
  stages.push({name:'actual second offline cold restart and persisted offline edit'})
  return {engine:name,status:'PASS',actualCapabilities,stages,pageErrors,badRequests,serverRequests:serverRequests.length}
 }catch(e){const msg=String(e?.stack||e),missing=phase==='browser launch'&&/Executable doesn't exist|browserType.launchPersistentContext:.*(Failed to launch|Host system is missing dependencies)/is.test(msg)
  const diagnostics=diagnosticPage&&!diagnosticPage.isClosed()?await diagnosticPage.evaluate(()=>{
   const dlg=document.querySelector('dialog[open]'),receipt=localStorage.getItem('study.desktop.last-portable-backup.v1')
   return {url:location.href,offlineStatus:document.documentElement.dataset.studyOffline,controller:!!navigator.serviceWorker?.controller,picker:typeof window.showSaveFilePicker,opfs:typeof navigator.storage?.getDirectory,storage:typeof navigator.storage,modal:dlg?.getAttribute('aria-label'),dialogText:dlg?.innerText.slice(0,4000),buttons:dlg?[...dlg.querySelectorAll('button')].map(b=>({name:b.getAttribute('aria-label')||b.textContent,disabled:b.disabled})):[],warning:document.getElementById('warning')?.innerText,toast:document.getElementById('toast')?.innerText,receipt}
  }).catch(e=>({diagnosticError:String(e)})):null
  return {engine:name,status:missing&&process.env.STUDY_MATRIX_ALLOW_MISSING==='1'?'UNAVAILABLE':'FAIL',phase,error:msg,actualCapabilities,stages,pageErrors,badRequests,downloads,diagnostics}
 }finally{await Promise.allSettled([...contextSet].map(c=>c.close()));await stop()}
}
try{
 for(const name of engines){const r=await run(name);results.push(r);console.log('ENGINE_RESULT '+JSON.stringify(r))}
}finally{
 await rm(root,{recursive:true,force:true})
 console.log('BROWSER_MATRIX '+JSON.stringify({results,disclaimer:'Actual desktop browser engines; not physical devices. Capability simulations clearly labeled.'},null,2))
 if(results.some(x=>x.status==='FAIL')||!results.some(x=>x.status==='PASS'))process.exitCode=1
}
