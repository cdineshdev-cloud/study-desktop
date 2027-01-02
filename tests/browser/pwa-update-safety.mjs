import {closeSettingsWindow,openNewFiles,openDesktopActions,openSettingsTile} from '../desktop-actions-helper.mjs'
import {legacyCommitted,saveLegacyDraft} from './manual-legacy-save.mjs'
/** Actual Chromium A -> interrupted B -> valid B service-worker update safety.
 * Only localhost, synthetic learning content, disposable persistent profile.
 * B uses the exact same built app bytes plus one harmless hashed marker.
 * Never use a real production site, browser profile, or existing library. */
import assert from 'node:assert/strict'
import {parseOfflinePacks,verifyPackBytes} from '../../scripts/offline-packs.mjs'
import {createHash} from 'node:crypto'
import {createServer} from 'node:http'
import {readFile,lstat,mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {resolve,join,extname} from 'node:path'
import {createRequire} from 'node:module'
const sha=b=>createHash('sha256').update(b).digest('hex')
const makeRevision=(template,assets,packs)=>createHash('sha256').update(template).update('\0').update(JSON.stringify(assets)).update('\0').update(JSON.stringify(packs)).digest('hex').slice(0,24)
const markerPath='./update-qa-revision.txt',marker=Buffer.from('Study Desktop synthetic worker revision B\n')
const entry={path:markerPath,bytes:marker.length,sha256:sha(marker)}
const prefix='/study-desktop/'
const dist=resolve(process.argv[2]||'dist'),template=await readFile(resolve('src/pwa/service.txt'),'utf8')
const swA=await readFile(join(dist,'sw.js'),'utf8')
const start=swA.indexOf('const assets='),end=swA.indexOf('.map(entry',start)
assert.ok(start>=0&&end>start,'Built worker manifest not found')
const assetsA=JSON.parse(swA.slice(start+'const assets='.length,end))
const transportA=parseOfflinePacks(swA,assetsA),packsA=transportA.packs
const revA=makeRevision(template,assetsA,packsA),versionA='study-desktop-shell-'+revA
assert.ok(swA.includes("const version='"+versionA+"'"),'Expected worker A revision differs from built manifest')
assert.equal(swA,template.replace('ASSETS.map',JSON.stringify(assetsA)+'.map').replace('const packs=PACKS;','const packs='+JSON.stringify(packsA)+';').replace('REVISION',revA),'Worker A differs from exact current template')
assert.ok(!assetsA.some(x=>x.path===markerPath),'Test marker unexpectedly present in real build')
const assetsB=[...assetsA,entry].sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0)
const revB=makeRevision(template,assetsB,packsA),versionB='study-desktop-shell-'+revB
assert.notEqual(versionA,versionB)
const swB=template.replace('ASSETS.map',JSON.stringify(assetsB)+'.map').replace('const packs=PACKS;','const packs='+JSON.stringify(packsA)+';').replace('REVISION',revB)
const bytes=new Map()
for(const item of assetsA){
 assert.match(item.path,/^\.\/[A-Za-z0-9][A-Za-z0-9._/-]*$/);assert.ok(!item.path.split('/').slice(1).some(p=>p==='.'||p==='..'||!p),'Unsafe manifest path')
 const leaf=item.path.slice(2),st=await lstat(join(dist,leaf));assert.ok(st.isFile()&&!st.isSymbolicLink());const b=await readFile(join(dist,leaf))
 assert.equal(b.length,item.bytes);assert.equal(sha(b),item.sha256);assert.ok(!bytes.has(leaf));bytes.set(leaf,b)
}
for(const p of packsA){const leaf=p.path.slice(2),st=await lstat(join(dist,leaf));assert.ok(st.isFile()&&!st.isSymbolicLink());const b=await readFile(join(dist,leaf));verifyPackBytes(p,b,transportA.byName);assert.ok(!bytes.has(leaf));bytes.set(leaf,b)}
for(const f of ['index.html','app.js','flow-worker.js','manifest.webmanifest'])assert.ok(bytes.has(f),'Worker A missing '+f)
console.log('PWA_UPDATE_EXPECTED '+JSON.stringify({versionA,versionB,countA:assetsA.length,countB:assetsB.length,markerSha:entry.sha256}))
if(process.env.STUDY_UPDATE_MANIFEST_ONLY==='1'){console.log('PASS exact A/B synthetic worker manifest construction; no browser used');process.exit(0)}
const require=createRequire(import.meta.url),{chromium}=require(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const mime={'.bin':'application/octet-stream','.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.wasm':'application/wasm','.woff2':'font/woff2','.ttf':'font/ttf','.txt':'text/plain; charset=utf-8'}
let release='A'
const served=[],requests=[],errors=[],blocked=[]
const server=createServer((req,res)=>{
 const u=new URL(req.url,'http://localhost'),leaf=decodeURIComponent(u.pathname.slice(prefix.length))||'index.html'
 if(req.method!=='GET'||!u.pathname.startsWith(prefix)||u.search||!['sw.js',markerPath.slice(2),...bytes.keys()].includes(leaf)){blocked.push({method:req.method,path:u.pathname});res.writeHead(404);return res.end('Not found')}
 let data=leaf==='sw.js'?Buffer.from(release==='A'?swA:swB):leaf===markerPath.slice(2)?(release==='broken-B'?Buffer.from('wrong synthetic marker bytes\n'):release==='B'?marker:null):bytes.get(leaf)
 if(!data){res.writeHead(404);return res.end('Not found')}
 served.push({release,leaf,bytes:data.length,sha:sha(data)})
 res.writeHead(200,{'Content-Type':mime[extname(leaf)]||'application/octet-stream','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'})
 res.end(data)
})
async function listen(port){await new Promise((resolve,reject)=>{const failed=e=>reject(e);server.once('error',failed);server.listen(port,'127.0.0.1',()=>{server.off('error',failed);resolve()})})}
async function stopServer(){if(server.listening)await new Promise((resolve,reject)=>{server.close(e=>e?reject(e):resolve());server.closeAllConnections?.()})}
await listen(0)
const port=server.address().port,url='http://127.0.0.1:'+port+prefix,origin=new URL(url).origin
const profile=await mkdtemp(join(tmpdir(),'study-pwa-update-')),contexts=new Set()
const btn=(scope,name)=>scope.getByRole('button',{name,exact:true})
const active=p=>p.locator('.window.active:not([hidden])')
const wait=async l=>{await l.waitFor({state:'visible',timeout:45000});return l}
const click=async(scope,name)=>{const control=await wait(btn(scope,name));await control.click()}
let phase='initial launch',primary
function watch(p,label){p.setDefaultTimeout(45000);p.on('pageerror',e=>errors.push({label,error:e.message}));p.on('request',r=>{const u=new URL(r.url());if(/^https?:$/.test(u.protocol)){requests.push(r.url());if(u.origin!==origin||!u.pathname.startsWith(prefix)||r.method()!=='GET')blocked.push({label,url:r.url(),method:r.method()})}})}
async function launch(){const context=await chromium.launchPersistentContext(profile,{headless:true,viewport:{width:1280,height:800},serviceWorkers:'allow',acceptDownloads:true});contexts.add(context);const page=context.pages()[0]||await context.newPage();watch(page,'primary');primary=page;return {context,page}}
async function closeContext(context){await context.close();contexts.delete(context)}
async function navigate(page,offline=false){const r=await page.goto(url,{waitUntil:'domcontentloaded',timeout:90000});assert.equal(r?.status(),200);if(offline)assert.equal(r.fromServiceWorker(),true);await wait(page.locator('#desktop .finder-desktop[role="region"]'))}
// Await actual browser evaluation results in Node. A Promise returned by
// an async waitForFunction predicate can otherwise be treated as truthy before
// its resolved boolean is true (e.g. waiting worker still installing).
async function pollAwaited(label,probe,accept,timeout=180000){
 const deadline=Date.now()+timeout;let last
 do{last=await probe();if(accept(last))return last;await new Promise(r=>setTimeout(r,500))}while(Date.now()<deadline)
 throw Error(label+' timed out; last='+JSON.stringify(last).slice(0,5000))
}
async function shell(page){
 return page.evaluate(async()=>{
  const registration=await navigator.serviceWorker.ready,controller=navigator.serviceWorker.controller
  if(!controller)throw Error('No service worker controller')
  const channel=new MessageChannel()
  let timer
  try{
   const status=await new Promise((resolve,reject)=>{timer=setTimeout(()=>reject(Error('Worker status timeout')),12000);channel.port1.onmessage=e=>{clearTimeout(timer);resolve(e.data)};controller.postMessage({type:'study-shell-status'},[channel.port2])})
   return {status,scope:registration.scope,worker:controller.scriptURL,waiting:registration.waiting?.state||null,installing:registration.installing?.state||null,active:registration.active?.state||null,offlineUI:document.documentElement.dataset.studyOffline,waitingIdentity:!!window.__studyUpdateAttempt&&registration.waiting===window.__studyUpdateAttempt.worker,unchangedController:!!window.__studyUpdateAttempt&&controller===window.__studyUpdateAttempt.controller,caches:await caches.keys()}
  }finally{clearTimeout(timer);channel.port1.close()}
 })
}
async function assertShell(page,version,count,{waiting=false,readyUI=true}={}){
 const s=await shell(page);console.log('PWA_SHELL '+JSON.stringify(s))
 assert.equal(s.scope,url);assert.equal(s.worker,url+'sw.js');assert.equal(s.status.version,version)
 assert.equal(s.status.ready,true);assert.equal(s.status.expected,count);assert.equal(s.status.cached,count)
 assert.equal(s.waiting,waiting?'installed':null);if(waiting){assert.equal(s.waitingIdentity,true,'Waiting worker identity changed');assert.equal(s.unchangedController,true,'Old A controller changed while B waits')}if(readyUI)assert.equal(s.offlineUI,waiting?'update-waiting':'ready')
 return s
}
async function ready(page,version,count){
 await pollAwaited('exact ready revision '+version,async()=>{
  if(!await page.evaluate(()=>document.documentElement.dataset.studyOffline==='ready'&&!!navigator.serviceWorker?.controller))return null
  return shell(page)
 },s=>s?.status.version===version&&s.status.ready===true&&s.status.expected===count&&s.status.cached===count&&s.offlineUI==='ready')
 return assertShell(page,version,count)
}
async function named(page,name){await page.waitForFunction(n=>document.querySelector('.window.active:not([hidden])')?.getAttribute('aria-label')===n,name);return active(page)}
async function createRoot(page,kind,name,displayName=name){
 await openDesktopActions(page);await page.getByRole('menuitem',{name:await openNewFiles(page,'New '+kind),exact:true}).click()
 const dlg=page.locator('dialog[open]');await dlg.locator('input[name=name]').fill(name);await click(dlg,'Create');await dlg.waitFor({state:'hidden'});return named(page,displayName)
}
async function openRoot(page,name,kind){await (await wait(btn(page,name+' — '+kind))).dblclick();return named(page,name)}
async function closeWin(win){const key=await win.getAttribute('data-win'),p=win.page();await win.locator('button[aria-label="Close window"]:visible').click();await p.locator('[data-win='+JSON.stringify(key)+']').waitFor({state:'detached'})}
async function seedLegacyNote(page,name){
 await page.evaluate(async name=>{
  const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('study-desktop');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);r.onupgradeneeded=()=>{r.transaction.abort();reject(Error('Expected existing synthetic DB'))}})
  try{await new Promise((resolve,reject)=>{const tx=db.transaction('entries','readwrite'),store=tx.objectStore('entries'),count=store.count();count.onsuccess=()=>{if(count.result!==0){tx.abort();return}store.add({id:'qa-legacy-update-note',type:'note',parentId:'',name,html:'',updated:1,order:1});store.add({id:'qa-discard-owner',type:'notes',parentId:'',name:'QA discard',updated:2,order:2});store.add({id:'qa-discard-child',type:'note',parentId:'qa-discard-owner',name:'QA discard child',html:'<p>Exact saved discard child தமிழ்</p>',updated:3,order:3})};tx.oncomplete=resolve;tx.onabort=()=>reject(Error('Synthetic legacy seed refused'));tx.onerror=()=>reject(tx.error)})}finally{db.close()}
 },name)
}
async function exactFlowSource(chart,source){
 const field=chart.getByRole('textbox',{name:'Flowchart code',exact:true})
 if(await field.count())assert.equal(await field.inputValue(),source,'Flowchart source changed')
 else{const pre=chart.locator('.collection-code');if(!await pre.isVisible())await chart.getByText('Original Mermaid code',{exact:true}).click();await pre.waitFor({state:'visible'});assert.equal(await pre.textContent(),source,'Saved Flowchart source changed')}
}
async function save(win,before){await saveLegacyDraft(win,before,true)}
async function startUpdate(page){
 await page.evaluate(async()=>{
  const reg=await navigator.serviceWorker.ready
  window.__studyUpdateWatcherCleanup?.()
  const previous=window.__studyUpdateAttempt,states=[],seen=new Set(),listeners=[]
  // An interrupted installation may automatically retry before our next
  // explicit update. Exclude the worker that actually became redundant,
  // never the mutable latest worker observed by the previous listener.
  const failed=previous?.redundantWorker??null
  if(previous&&(!failed||failed.state!=='redundant'))throw Error('Expected the interrupted worker to be redundant before observing the valid retry')
  const attempt={controller:navigator.serviceWorker.controller,previousWorker:failed,worker:null,redundantWorker:null,states}
  window.__studyUpdateAttempt=attempt;window.__studyUpdateStates=states
  const watch=worker=>{
   if(!worker||seen.has(worker)||worker===attempt.previousWorker)return
   seen.add(worker);attempt.worker=worker
   const log=()=>{states.push(worker.state);if(worker.state==='redundant')attempt.redundantWorker=worker};log();worker.addEventListener('statechange',log);listeners.push([worker,log])
  }
  const found=()=>watch(reg.installing||reg.waiting)
  reg.addEventListener('updatefound',found);watch(reg.installing||reg.waiting)
  window.__studyUpdateWatcherCleanup=()=>{reg.removeEventListener('updatefound',found);for(const [worker,log] of listeners)worker.removeEventListener('statechange',log)}
  try{await reg.update()}catch(e){states.push('update-rejected:'+String(e.message||e))}
  watch(reg.installing||reg.waiting)
 })
}
async function exactWaitingB(page){
 // A single awaited page evaluation checks the actual newly observed worker,
 // the old controller, UI status, complete B cache and every expected digest.
 // It rechecks identity AFTER asynchronous hashing and A worker status.
 const snapshot=await pollAwaited('valid B actually installed and waiting',()=>page.evaluate(async({versionB,versionA,countA,expected})=>{
  const reg=await navigator.serviceWorker.ready,attempt=window.__studyUpdateAttempt,controller=navigator.serviceWorker.controller,waiting=reg.waiting
  const identity=()=>!!attempt&&window.__studyUpdateAttempt===attempt&&!!attempt.worker&&attempt.worker!==attempt.previousWorker&&reg.waiting===attempt.worker&&reg.waiting===waiting&&waiting?.state==='installed'&&navigator.serviceWorker.controller===controller&&controller===attempt.controller
  const details=()=>({states:attempt?.states||[],waiting:reg.waiting?.state||null,installing:reg.installing?.state||null,ui:document.documentElement.dataset.studyOffline,waitingIdentity:identity(),newWorker:!!attempt?.worker&&attempt.worker!==attempt.previousWorker})
  if(!identity()||!attempt.states.includes('installed')||document.documentElement.dataset.studyOffline!=='update-waiting')return {ready:false,...details()}
  const cacheNames=await caches.keys()
  if(!cacheNames.includes(versionA)||!cacheNames.includes(versionB))return {ready:true,...details(),cacheNames,invalid:'completed worker caches absent'}
  const cache=await caches.open(versionB),urls=(await cache.keys()).map(r=>r.url).sort(),mismatches=[]
  const hex=b=>Array.from(new Uint8Array(b),v=>v.toString(16).padStart(2,'0')).join('')
  for(const asset of expected){
   const response=await cache.match(asset.url);if(!response){mismatches.push({path:asset.path,error:'missing'});continue}
   const data=await response.arrayBuffer(),digest=hex(await crypto.subtle.digest('SHA-256',data))
   if(data.byteLength!==asset.bytes||digest!==asset.sha256)mismatches.push({path:asset.path,bytes:data.byteLength,digest})
  }
  const channel=new MessageChannel();let timer,status
  try{status=await new Promise(resolve=>{timer=setTimeout(()=>resolve(null),10000);channel.port1.onmessage=e=>{clearTimeout(timer);resolve(e.data)};controller.postMessage({type:'study-shell-status'},[channel.port2])})}
  finally{clearTimeout(timer);channel.port1.close()}
  const stable=identity()&&document.documentElement.dataset.studyOffline==='update-waiting'
  return {ready:true,...details(),stable,cacheNames,urls,mismatches,status,expectedCountA:countA}
 },{versionB,versionA,countA:assetsA.length,expected:assetsB.map(a=>({...a,url:new URL(a.path,url).href}))}),s=>s?.ready===true,180000)
 console.log('PWA_VALID_B_ATOMIC '+JSON.stringify({states:snapshot.states,waiting:snapshot.waiting,installing:snapshot.installing,ui:snapshot.ui,stable:snapshot.stable,waitingIdentity:snapshot.waitingIdentity,newWorker:snapshot.newWorker,cacheNames:snapshot.cacheNames,cachedB:snapshot.urls?.length,mismatches:snapshot.mismatches,status:snapshot.status,invalid:snapshot.invalid}))
 assert.equal(snapshot.invalid,undefined)
 assert.equal(snapshot.stable,true,'A controller/B waiting/UI changed during atomic proof')
 assert.equal(snapshot.waitingIdentity,true);assert.equal(snapshot.newWorker,true);assert.equal(snapshot.waiting,'installed')
 assert.deepEqual(snapshot.urls,assetsB.map(a=>new URL(a.path,url).href).sort(),'B cache exact URL set differs')
 assert.deepEqual(snapshot.mismatches,[],'B cache contains incorrect bytes/hash')
 assert.equal(snapshot.status?.version,versionA);assert.equal(snapshot.status?.ready,true);assert.equal(snapshot.status?.expected,assetsA.length);assert.equal(snapshot.status?.cached,assetsA.length)
 return snapshot
}
// Mermaid v13 wraps a long label into multiple SVG tspans, so raw XML
// substring matching is not a semantic label check. Verify the actual user
// preview and SVG download, then parse XML and join rendered text lines.
// This avoids fetch(blob:) under offline browser emulation entirely.
async function verifyFlowchartPreviewAndExport(page,chart,source,expectedLabels,phase){
 await exactFlowSource(chart,source)
 const diagram=await wait(chart.locator('.flowchart-diagram'))
 await diagram.scrollIntoViewIfNeeded()
 const preview=await diagram.evaluate(async img=>{
  let timer
  try{await Promise.race([img.decode(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Flowchart preview decode timeout')),20000)})])}
  finally{clearTimeout(timer)}
  const r=img.getBoundingClientRect()
  return {naturalWidth:img.naturalWidth,naturalHeight:img.naturalHeight,complete:img.complete,srcScheme:img.src.split(':')[0],width:r.width,height:r.height,visibleInViewport:r.right>0&&r.left<innerWidth&&r.bottom>0&&r.top<innerHeight,alt:img.alt}
 })
 assert.ok(preview.complete&&preview.naturalWidth>0&&preview.naturalHeight>0&&preview.width>0&&preview.height>0&&preview.visibleInViewport,'Actual flowchart image not decoded/visible: '+JSON.stringify(preview))
 assert.equal(preview.srcScheme,'blob','Preview is not a local SVG blob')
 const [file]=await Promise.all([page.waitForEvent('download',{timeout:45000}),click(chart,'Export diagram SVG')])
 assert.match(file.suggestedFilename(),/\.svg$/);assert.equal(await file.failure(),null)
 const data=await readFile(await file.path());assert.ok(data.length>0&&data.length<=2*1024*1024,'Invalid exported SVG size')
 const semantic=await page.evaluate(svg=>{
  const doc=new DOMParser().parseFromString(svg,'image/svg+xml'),root=doc.documentElement,ns='http://www.w3.org/2000/svg'
  if(doc.querySelector('parsererror')||root.namespaceURI!==ns||root.localName!=='svg')throw Error('Exported diagram is not valid SVG XML')
  const normalize=s=>s.normalize('NFC').replace(/\s+/gu,' ').trim()
  const labels=[...root.getElementsByTagNameNS(ns,'text')].map(t=>{
   const spans=[...t.getElementsByTagNameNS(ns,'tspan')]
   return normalize(spans.length?spans.map(s=>s.textContent||'').join(' '):t.textContent||'')
  }).filter(Boolean)
  return {labels,width:Number(root.getAttribute('width')),height:Number(root.getAttribute('height')),mermaidVersion:root.getAttribute('data-mermaid-version')}
 },data.toString('utf8'))
 console.log('PWA_FLOWCHART_EXPORT_PROOF '+JSON.stringify({phase,preview,semantic,bytes:data.length,sha256:sha(data)}))
 assert.ok(semantic.width>0&&semantic.height>0&&Math.abs(semantic.width-preview.naturalWidth)<=1&&Math.abs(semantic.height-preview.naturalHeight)<=1,'Visible preview and exported SVG intrinsic dimensions differ')
 for(const label of expectedLabels)assert.ok(semantic.labels.includes(label.normalize('NFC')),'Semantic SVG label missing: '+label+'; labels='+JSON.stringify(semantic.labels))
 await exactFlowSource(chart,source)
 return semantic
}
async function recordDirtyDuringWaiting(page,win,editor,text,before){
 await page.evaluate(async()=>{
  const reg=await navigator.serviceWorker.ready,controller=navigator.serviceWorker.controller
  window.__studyDirtyObserver?.disconnect();window.__studyDirtyStates=[]
  const inspect=()=>{const status=document.querySelector('.window.active .legacy-manual-actions [role=status]')?.textContent||'';if(/Unsaved changes|Saving locally/.test(status))window.__studyDirtyStates.push({status,waiting:reg.waiting?.state,unchangedController:navigator.serviceWorker.controller===controller,ui:document.documentElement.dataset.studyOffline})}
  const observer=new MutationObserver(inspect);observer.observe(document.body,{subtree:true,childList:true,characterData:true})
  window.__studyDirtyObserver=observer
 })
 await editor.fill(text)
 await page.waitForFunction(()=>window.__studyDirtyStates?.some(x=>x.waiting==='installed'&&x.unchangedController&&x.ui==='update-waiting'),undefined,{timeout:10000})
 const proof=await page.evaluate(()=>{window.__studyDirtyObserver?.disconnect();return window.__studyDirtyStates})
 assert.ok(proof.some(x=>/Unsaved changes|Saving locally/.test(x.status)&&x.waiting==='installed'&&x.unchangedController),'Could not observe a dirty editor under waiting B and unchanged A')
 console.log('PWA_DIRTY_DURING_WAITING '+JSON.stringify(proof))
 assert.equal((await editor.innerText()).trim(),text)
 const legacyKey=await win.getAttribute('data-win'),legacyWindow=page.locator('[data-win='+JSON.stringify(legacyKey)+']')
 const readDiscard=()=>page.evaluate(async()=>{const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('study-desktop');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);r.onupgradeneeded=()=>{r.transaction.abort();reject(Error('Unexpected DB'))}});try{return await new Promise((resolve,reject)=>{const r=db.transaction('entries','readonly').objectStore('entries').get('qa-discard-child');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)})}finally{db.close()}})
 const exactDiscard=await readDiscard()
 await click(page.locator('#dock-shell'),'Show desktop');await page.waitForFunction(()=>!document.querySelector('.window.active:not([hidden])'));assert.deepEqual(await legacyCommitted(legacyWindow),before)
 const second=await openRoot(page,'QA discard.notes','Notes File')
 await click(second,'Open note QA discard child');await click(second,'Edit note')
 const secondEditor=second.locator('.editor.tiptap[contenteditable=true]');await secondEditor.waitFor();await secondEditor.fill('Unsaved discard candidate தமிழ்')
 const dirtyTime=await page.evaluate(()=>performance.timeOrigin),name=before.row.name
 const restart=()=>page.getByRole('dialog',{name:'Finish Study Desktop update',exact:true})
 const review=()=>page.getByRole('dialog',{name:'Unsaved files',exact:true})
 const openUpdateFromIsland=async()=>{const panel=page.locator('.island-panel');if(!await panel.isVisible())await page.locator('.island-pill').click();await click(panel,'Update')}
 await openUpdateFromIsland();await restart().waitFor();await restart().getByText('Update ready. Close Study Desktop completely, then reopen online.',{exact:true}).waitFor();await restart().getByText('Close every Study Desktop browser tab and installed app window.',{exact:true}).waitFor();await restart().getByText('Reloading does not activate a waiting update. Do not clear browser data or uninstall the app.',{exact:true}).waitFor();assert.equal(await btn(restart(),'Yes').count(),0,'A waiting update must not promise an immediate restart')
 assert.equal(await page.getByRole('dialog',{name:'Software Update',exact:true}).count(),0,'Dynamic Island Update must go directly to closure review')
 await click(restart(),'Cancel');await restart().waitFor({state:'hidden'})
 assert.equal(await page.evaluate(()=>performance.timeOrigin),dirtyTime);assert.deepEqual(await legacyCommitted(legacyWindow),before);assert.deepEqual(await readDiscard(),exactDiscard)
 await openUpdateFromIsland();await click(restart(),'Check if safe to close');await review().waitFor()
 assert.equal(await review().locator('li').count(),2)
 await review().getByText(name,{exact:true}).waitFor();await review().getByText('QA discard.notes',{exact:true}).waitFor();await review().getByText('QA discard child',{exact:true}).waitFor()
 assert.deepEqual(await legacyCommitted(legacyWindow),before,'Review must not auto-save')
 assert.deepEqual(await readDiscard(),exactDiscard)
 const secondName='QA discard.notes · QA discard child'
 // Open takes the user to the actual owning collection editor, retaining draft.
 await click(review(),'Open '+secondName);await review().waitFor({state:'hidden'});await secondEditor.waitFor();assert.equal((await secondEditor.innerText()).trim(),'Unsaved discard candidate தமிழ்')
 await openUpdateFromIsland();await click(restart(),'Check if safe to close');await review().waitFor()
 // Negative and affirmative confirmations on the exact selected item.
 let confirmation=page.waitForEvent('dialog'),intent=click(review(),'Discard '+secondName)
 let dialog=await confirmation;assert.match(dialog.message(),/QA discard\.notes · QA discard child/);await dialog.dismiss();await intent
 assert.equal(await review().locator('li').count(),2)
 confirmation=page.waitForEvent('dialog');intent=click(review(),'Discard '+secondName);dialog=await confirmation;assert.match(dialog.message(),/QA discard\.notes · QA discard child/);await dialog.accept();await intent
 await page.waitForFunction(()=>document.querySelectorAll('dialog[open][aria-label="Unsaved files"] li').length===1);await review().getByText(name,{exact:true}).waitFor();await review().getByText('QA discard child',{exact:true}).waitFor({state:'hidden'})
 assert.equal(await review().locator('li').count(),1);assert.deepEqual(await readDiscard(),exactDiscard);assert.deepEqual(await legacyCommitted(legacyWindow),before)
 await click(review(),'Save '+name);await review().waitFor();await review().getByText('No unsaved files.',{exact:true}).waitFor()
 const after=await legacyCommitted(legacyWindow);assert.notDeepEqual(after,before);assert.ok(after.row.html.includes(text));assert.deepEqual(await readDiscard(),exactDiscard)
 assert.equal(await page.evaluate(()=>performance.timeOrigin),dirtyTime)
 await click(review(),'Cancel');await review().waitFor({state:'hidden'})
 // Close the discarded collection window, leaving the exact saved original.
 const discardWin=page.locator('.window[data-entry-id="qa-discard-owner"]');await btn(page.locator('#dock'),'Show QA discard.notes').click();await discardWin.waitFor({state:'visible'});await closeWin(discardWin)
 await btn(page.locator('#dock'),'Show '+name).click();await legacyWindow.waitFor();assert.equal((await legacyWindow.locator('.editor.tiptap').innerText()).trim(),text)
 console.log('PWA_DIRTY_RELOAD_REFUSED_AND_TWO_FILE_REVIEW_PASS')

}
try{
 let {context,page}=await launch();await navigate(page);assert.equal(await page.evaluate(()=>navigator.onLine),true,'PWA update scenario must start online');console.log('PWA_INITIAL_ONLINE true');await ready(page,versionA,assetsA.length)
 for(const p of packsA)assert.ok(served.some(r=>r.release==='A'&&r.leaf===p.path.slice(2)),'Expected packed asset fetch '+p.path)
 assert.equal(await page.locator('#files .finder-item').count(),0,'Disposable test profile not empty')
 // Unrelated cache sentinel proves this app's update cleanup is namespace scoped.
 await page.evaluate(async()=>{const c=await caches.open('qa-unrelated-synthetic-cache');await c.put(new URL('qa-unrelated.txt',location.href),new Response('preserve unrelated synthetic cache'))})
 const note='QA update safety note',initial='தமிழ் A initial note',interrupted='தமிழ் A draft before interrupted B',valid='தமிழ் A draft before valid B',finalText='தமிழ் A dirty while B waiting · saved'
 // New files use collection UI and explicit Save. Seed exactly one legacy
 // leaf only in this fresh synthetic profile so the A/B test keeps the
 // original explicit dirty-editor safety scenario intact.
 await seedLegacyNote(page,note);await closeContext(context)
 ;({context,page}=await launch());await navigate(page);await ready(page,versionA,assetsA.length)
 let win=await openRoot(page,note,'Note'),editor=await wait(win.locator('.editor.tiptap[contenteditable=true]'))
 const emptyLegacy=await legacyCommitted(win);await editor.fill(initial);await editor.blur();await save(win,emptyLegacy)

 phase='interrupted B install while A editor remains open'
 const beforeInterrupted=await legacyCommitted(win);await editor.fill(interrupted)
 release='broken-B';await startUpdate(page)
 await page.waitForFunction(()=>window.__studyUpdateStates?.includes('redundant'),undefined,{timeout:180000})
 assert.ok(served.some(r=>r.release==='broken-B'&&r.leaf===markerPath.slice(2)&&r.sha!==entry.sha256),'Corrupt marker was never actually served')
 // Chromium may automatically retry the same corrupt release between a
 // cache-absence poll and the next shell snapshot. Stop the real HTTP
 // origin after actual redundant/corrupt-marker proof, so a second attempt
 // cannot fetch/install B. Any in-flight retry must also fail and clean up.
 await stopServer();assert.equal(server.listening,false)
 const quiescent=await pollAwaited('all interrupted B attempts quiescent and A exact',()=>shell(page),s=>s?.installing===null&&s.waiting===null&&s.active==='activated'&&s.unchangedController===true&&s.offlineUI==='ready'&&s.status.version===versionA&&s.status.ready===true&&s.status.expected===assetsA.length&&s.status.cached===assetsA.length&&!s.caches.includes(versionB),60000)
 assert.ok(!quiescent.caches.includes(versionB),'Interrupted B cache survived')
 const failed=await assertShell(page,versionA,assetsA.length)
 assert.equal(failed.installing,null,'Broken retry still installing after origin stopped')
 assert.equal(failed.unchangedController,true,'A controller changed after interrupted B')
 assert.ok(!failed.caches.includes(versionB),'Interrupted B cache survived')
 assert.ok(failed.caches.includes('qa-unrelated-synthetic-cache'))
 assert.equal((await editor.innerText()).trim(),interrupted);await save(win,beforeInterrupted)
 console.log('PASS_INTERRUPTED_B '+JSON.stringify({states:await page.evaluate(()=>window.__studyUpdateStates),active:versionA,corruptMarkerFetched:true}))

 phase='valid B waiting with old A editor open'
 const beforeValid=await legacyCommitted(win);await editor.fill(valid)
 // Observe the short-lived notice while B installs. Its absence after
 // expensive hash verification is not a false failure if it was visible.
 await page.evaluate(()=>{
  window.__waitingCueShown=false
  const check=()=>{const el=document.querySelector('.offline-update-announcement');if(el?.textContent.includes('Update ready')){window.__waitingCueShown=true;window.__waitingCuePointerEvents=getComputedStyle(el).pointerEvents}}
  const observer=new MutationObserver(check);observer.observe(document.body,{subtree:true,childList:true,characterData:true});check()
  window.__waitingCueObserverCleanup=()=>observer.disconnect()
 })
 release='B';await listen(port);assert.equal(server.listening,true);await startUpdate(page)
 const waiting=await exactWaitingB(page)
 await page.waitForFunction(()=>window.__waitingCueShown===true)
 assert.equal(await page.evaluate(()=>window.__waitingCuePointerEvents),'none','Waiting notice must never intercept editor interaction')
 await page.evaluate(()=>window.__waitingCueObserverCleanup?.())
 assert.ok(waiting.cacheNames.includes(versionA)&&waiting.cacheNames.includes(versionB),'Both complete versions must coexist while B waits')
 assert.equal(await page.evaluate(async({version,path})=>(await(await caches.open(version)).match(new URL(path,location.href))).text(),{version:versionB,path:markerPath}),marker.toString())
 assert.equal((await editor.innerText()).trim(),valid)
 await recordDirtyDuringWaiting(page,win,editor,finalText,beforeValid)

 phase='second tab lock safe refusal while A remains open'
 const blockedTab=await context.newPage();watch(blockedTab,'second-tab');await blockedTab.goto(url,{waitUntil:'domcontentloaded'})
 await blockedTab.getByText('Study Desktop is already open in another tab. Please close that tab and click Retry.',{exact:true}).waitFor({timeout:45000})
 await blockedTab.getByText('Don’t worry — none of your saved data was deleted.',{exact:true}).waitFor()
 assert.equal(await blockedTab.locator('#desktop .finder-desktop[role="region"]').count(),0)
 await page.bringToFront();const beforeSecond=await page.evaluate(()=>performance.timeOrigin)
 if(!await page.locator('.island-panel').isVisible())await page.locator('.island-pill').click();await click(page.locator('.island-panel'),'Update');const twoDialog=page.getByRole('dialog',{name:'Finish Study Desktop update',exact:true});await twoDialog.waitFor()
 await click(twoDialog,'Check if safe to close');await twoDialog.getByText(/Another Study Desktop tab or app window is open/).waitFor()
 assert.equal(await page.evaluate(()=>performance.timeOrigin),beforeSecond)
 await click(twoDialog,'Cancel');await twoDialog.waitFor({state:'hidden'})
 await assertShell(page,versionA,assetsA.length,{waiting:true})
 await blockedTab.close();await page.bringToFront()
 assert.equal((await editor.innerText()).trim(),finalText);await assertShell(page,versionA,assetsA.length,{waiting:true})
 console.log('PASS_SECOND_TAB_REFUSAL')

 phase='old A lazy Flowchart worker remains functional with B waiting and network disabled'
 const workers=[];page.on('worker',worker=>workers.push(worker.url()))
 // Minimize, not close, the saved A note window. The old document/client
 // remains open so B must not activate during this offline lazy workflow.
 await click(page.locator('#dock-shell'),'Show desktop')
 await page.waitForFunction(()=>!document.querySelector('.window.active:not([hidden])'))
 const updatePill=await wait(page.locator('.island-pill').filter({hasText:'Update ready'}));
 assert.ok(await updatePill.evaluate(el=>{const r=el.getBoundingClientRect(),hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return r.width>0&&r.height>0&&!!hit&&el.contains(hit)}),'Waiting update Dynamic Island pill is not reachable')
 assert.equal(await page.locator('.offline-update-cue').count(),0,'Duplicate top-right Update ready button must not render')
 for(const [width,height,L,R,T,B] of [[320,780,0,0,0,0],[390,844,0,0,0,0],[568,320,110,8,12,22]]){
  await page.setViewportSize({width,height});await page.evaluate(({L,R,T,B})=>{for(const [k,v] of Object.entries({left:L,right:R,top:T,bottom:B}))document.documentElement.style.setProperty('--safe-'+k,v+'px')},{L,R,T,B})
  const layout=await page.evaluate(()=>{
   const el=document.querySelector('.island-pill'),r=el.getBoundingClientRect(),hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)
   return {pill:{left:r.left,top:r.top,right:r.right,bottom:r.bottom,hit:el.contains(hit)},announcement:getComputedStyle(document.querySelector('.offline-update-announcement')).clipPath}
  })
  assert.ok(layout.pill.hit,JSON.stringify({width,height,layout}))
  console.log('WAITING_UPDATE_PHONE_NOTCH_CLEAR '+JSON.stringify({width,height,L,R,T,B,layout}))
 }
 await page.setViewportSize({width:1280,height:800});await page.evaluate(()=>{for(const k of ['left','right','top','bottom'])document.documentElement.style.setProperty('--safe-'+k,'0px')})
 await updatePill.click()
 await click(page.locator('.island-panel'),'Update')
 const noPrompt=page.getByRole('dialog',{name:'Finish Study Desktop update',exact:true});await noPrompt.waitFor();await click(noPrompt,'Cancel');await noPrompt.waitFor({state:'hidden'})
 await openDesktopActions(page);await openSettingsTile(page,'Display & Offline')
 const waitingDisplay=page.getByRole('dialog',{name:'Display & Offline',exact:true})
 await waitingDisplay.locator('.display-offline-status[data-state=update-waiting]').waitFor()
 await waitingDisplay.getByText('Active app version: '+revA,{exact:true}).waitFor()
 await waitingDisplay.getByText('Offline update prepared. Save changes first, then close all Study Desktop tabs and installed app windows, then reopen online.',{exact:true}).waitFor()
 await page.setViewportSize({width:390,height:844})
 assert.ok(await waitingDisplay.evaluate(el=>el.scrollWidth<=el.clientWidth),'Pending Display panel horizontal clipping')
 await click(waitingDisplay,'Software Update');await waitingDisplay.waitFor({state:'hidden'})
 await page.setViewportSize({width:1280,height:800})
 const updateDialog=page.getByRole('dialog',{name:'Software Update',exact:true})
 await updateDialog.getByText('Offline update prepared. Save changes first, then close all Study Desktop tabs and installed app windows, then reopen online.',{exact:true}).waitFor()
 await updateDialog.getByText('Active app version: '+revA,{exact:true}).waitFor()
 await updateDialog.getByText('Waiting app version: '+revB,{exact:true}).waitFor()
 assert.equal(await updateDialog.getByText('Active app version: '+revB,{exact:true}).count(),0,'Waiting revision displayed as active')
 const beforeManual=await page.evaluate(()=>({timeOrigin:performance.timeOrigin,controllerUnchanged:navigator.serviceWorker.controller===window.__studyUpdateAttempt.controller}))
 assert.equal(beforeManual.controllerUnchanged,true)
 await click(updateDialog,'Check for updates')
 await updateDialog.getByText('Update ready. Save your work and close all Study Desktop windows before reopening.',{exact:true}).waitFor()
 await updateDialog.getByText('Active app version: '+revA,{exact:true}).waitFor()
 assert.equal(await btn(updateDialog,'Check for updates').isEnabled(),true)
 assert.equal(await page.evaluate(()=>performance.timeOrigin),beforeManual.timeOrigin,'Manual check reloaded the old client')
 assert.equal(await page.evaluate(()=>navigator.serviceWorker.controller===window.__studyUpdateAttempt.controller),true)
 await assertShell(page,versionA,assetsA.length,{waiting:true})
 await click(updateDialog,'Finish update');await updateDialog.waitFor({state:'hidden'});const waitingPrompt=page.getByRole('dialog',{name:'Finish Study Desktop update',exact:true});await waitingPrompt.waitFor();await click(waitingPrompt,'Check if safe to close');await waitingPrompt.getByText(/This window is safe to close/).waitFor();assert.equal(await btn(waitingPrompt,'Restart now').count(),0,'Waiting review cannot claim immediate reload');assert.equal(await page.evaluate(()=>performance.timeOrigin),beforeManual.timeOrigin);await assertShell(page,versionA,assetsA.length,{waiting:true})
 // Fresh guard after a successful check: a late old tab must still block
 // closure; closing must not force B or reload A.
 await wait(btn(waitingPrompt,'Close Study Desktop'))
 const lateTab=await context.newPage();watch(lateTab,'late-before-close');await lateTab.goto(url,{waitUntil:'domcontentloaded'})
 await lateTab.getByText('Study Desktop is already open in another tab. Please close that tab and click Retry.',{exact:true}).waitFor()
 await page.bringToFront();await click(waitingPrompt,'Close Study Desktop');await waitingPrompt.getByText(/Another Study Desktop tab or app window is open/).waitFor();assert.equal(page.isClosed(),false);assert.equal(await page.evaluate(()=>performance.timeOrigin),beforeManual.timeOrigin)
 await lateTab.close();await page.bringToFront();await click(waitingPrompt,'Check if safe to close');await waitingPrompt.getByText(/This window is safe to close/).waitFor()
 // The primary browsing context was not opened by a script. Multiple
 // session history entries make Chromium's script-close refusal explicit.
 await page.evaluate(()=>{history.pushState({qa:1},'',location.href);history.pushState({qa:2},'',location.href)})
 await click(waitingPrompt,'Close Study Desktop');await waitingPrompt.getByText(/If Study Desktop is still open, the browser did not close it/).waitFor();assert.equal(page.isClosed(),false);assert.equal(await page.evaluate(()=>performance.timeOrigin),beforeManual.timeOrigin);await assertShell(page,versionA,assetsA.length,{waiting:true})
 await click(waitingPrompt,'Cancel');await waitingPrompt.waitFor({state:'hidden'})
 // Actual Chromium coarse-pointer emulation plus a mobile viewport tests
 // the compact phone guidance and same refused browser-close workflow.
 const cdp=await context.newCDPSession(page);await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1});await page.setViewportSize({width:390,height:844});assert.equal(await page.evaluate(()=>matchMedia('(pointer: coarse)').matches),true)
 await btn(page.locator('.window[data-system-window="Settings"]'),'Software Update').click();await updateDialog.waitFor();await click(updateDialog,'Finish update');await waitingPrompt.waitFor();await waitingPrompt.getByText(/Close all Study Desktop tabs using the browser tab switcher/).waitFor();assert.ok(await waitingPrompt.evaluate(el=>el.scrollWidth<=el.clientWidth),'mobile update guidance clips horizontally')
 const tapUpdate=async(label)=>{const button=btn(waitingPrompt,label);await button.scrollIntoViewIfNeeded();const r=await button.boundingBox();assert.ok(r);await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:r.x+r.width/2,y:r.y+r.height/2}]});await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})}
 await tapUpdate('Check if safe to close');await waitingPrompt.getByText(/This window is safe to close/).waitFor();await tapUpdate('Close Study Desktop');await waitingPrompt.getByText(/If Study Desktop is still open, the browser did not close it/).waitFor()
 assert.equal(page.isClosed(),false);assert.equal(await page.evaluate(()=>performance.timeOrigin),beforeManual.timeOrigin);await assertShell(page,versionA,assetsA.length,{waiting:true});await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:false});await cdp.detach();await page.setViewportSize({width:1280,height:800})
 console.log('PWA_FRESH_SAFE_CLOSE_AND_BROWSER_REFUSAL_PASS desktop + mobile, late tab refused, A unchanged')
 console.log('PWA_SINGLE_WAITING_CLOSE_ONLY_PASS')
 console.log('PWA_MANUAL_WAITING_CHECK_PASS '+JSON.stringify({activeRevision:revA,waitingRevision:revB,controllerUnchanged:true,noReload:true}))
 await click(waitingPrompt,'Cancel');await waitingPrompt.waitFor({state:'hidden'});await closeSettingsWindow(page)
 await assertShell(page,versionA,assetsA.length,{waiting:true})
 // Chromium's browser-level worker update check is not always affected by
  // Playwright context.setOffline. Stop the actual HTTP origin as well, so
  // neither app assets nor the browser update machinery can fetch bytes.
  await stopServer();assert.equal(server.listening,false)
  await context.setOffline(true);const requestsBeforeOffline=served.length
 const chartFile='QA A offline diagrams',chartName='QA A offline lazy Flowchart',source='flowchart LR\n A[QA A old shell] --> B[தமிழ் offline update]'
 let chart=await createRoot(page,'Flowchart File (.flowchart)',chartFile,chartFile+'.flowchart')
 await click(chart,'Create flowchart')
 await chart.getByRole('textbox',{name:'Flowchart title',exact:true}).fill(chartName)
 await chart.getByRole('textbox',{name:'Flowchart code',exact:true}).fill(source);await chart.getByRole('textbox',{name:'Flowchart code',exact:true}).blur()
 await verifyFlowchartPreviewAndExport(page,chart,source,['QA A old shell','தமிழ் offline update'],'A offline while B waits, before manual Save')
 assert.ok(workers.some(u=>u.endsWith('/flow-worker.js'))||page.workers().some(w=>w.url().endsWith('/flow-worker.js')),'Actual lazy Flowchart worker absent')
 await chart.getByRole('button',{name:'Save',exact:true}).click()
 await wait(btn(chart,'All flowcharts'));await exactFlowSource(chart,source)
 await verifyFlowchartPreviewAndExport(page,chart,source,['QA A old shell','தமிழ் offline update'],'A offline saved collection child')
 await assertShell(page,versionA,assetsA.length,{waiting:true})
 await closeWin(chart);await click(page.locator('#dock'),'Show '+note);win=await named(page,note);editor=win.locator('.editor.tiptap')
 assert.equal((await editor.innerText()).trim(),finalText);await save(win);await closeWin(win)
 assert.equal(served.length,requestsBeforeOffline,'Unexpected HTTP network access during old A lazy offline workflow')
 console.log('PASS_OLD_LAZY_FLOWCHART_OFFLINE')

 phase='close all old clients, then valid B cold reopen online'
 await context.setOffline(false)
 await assertShell(page,versionA,assetsA.length,{waiting:true})
 await closeContext(context);await listen(port)
 ;({context,page}=await launch());await navigate(page);const after=await ready(page,versionB,assetsB.length)
 assert.equal(await btn(page,'Update ready').count(),0,'Waiting cue persists after new B activation')
 await openDesktopActions(page)
 await openSettingsTile(page,'Display & Offline')
 const afterAppearance=page.locator('dialog[open]')
 await afterAppearance.getByText('Active app version: '+revB,{exact:true}).waitFor()
 assert.equal(await afterAppearance.getByText('Active app version: '+revA,{exact:true}).count(),0,'Obsolete A revision still shown after natural activation')
 await click(afterAppearance,'Close dialog');await afterAppearance.waitFor({state:'hidden'});await closeSettingsWindow(page)
 await assertShell(page,versionB,assetsB.length)
 console.log('PWA_ACTIVE_B_VERSION_PASS '+revB)
 assert.ok(!after.caches.includes(versionA),'Obsolete A cache not cleaned after successful activation')
 assert.ok(after.caches.includes(versionB)&&after.caches.includes('qa-unrelated-synthetic-cache'),'B or unrelated synthetic cache missing')
 const markerProof=await page.evaluate(async({version,path})=>{const r=await(await caches.open(version)).match(new URL(path,location.href));return r?.text()},{version:versionB,path:markerPath})
 assert.equal(markerProof,marker.toString())
 const unrelated=await page.evaluate(async()=>{const r=await(await caches.open('qa-unrelated-synthetic-cache')).match(new URL('qa-unrelated.txt',location.href));return r?.text()});assert.equal(unrelated,'preserve unrelated synthetic cache')
 win=await openRoot(page,note,'Note');editor=await wait(win.locator('.editor.tiptap[contenteditable=true]'));assert.equal((await editor.innerText()).trim(),finalText);await closeWin(win)
 chart=await openRoot(page,chartFile+'.flowchart','Flowchart File');await click(chart,'Open '+chartName);await exactFlowSource(chart,source)
 await verifyFlowchartPreviewAndExport(page,chart,source,['QA A old shell','தமிழ் offline update'],'B reopened saved Flowchart')
 await closeWin(chart)
 phase='explicit single clean active B reload, preserving exact saved data'
 await openDesktopActions(page);await openSettingsTile(page,'Software Update')
 const reloadDialog=page.getByRole('dialog',{name:'Software Update',exact:true});await reloadDialog.waitFor()
 await reloadDialog.getByText('Active app version: '+revB,{exact:true}).waitFor()
 const reloadStart=await page.evaluate(()=>performance.timeOrigin)
 await click(reloadDialog,'Restart');await reloadDialog.waitFor({state:'hidden'});const activePrompt=page.getByRole('dialog',{name:'Restart Study Desktop',exact:true});await activePrompt.waitFor();await click(activePrompt,'Cancel');await activePrompt.waitFor({state:'hidden'});assert.equal(await page.evaluate(()=>performance.timeOrigin),reloadStart)
 await btn(page.locator('.window[data-system-window="Settings"]'),'Software Update').click();await reloadDialog.waitFor();await click(reloadDialog,'Restart');await activePrompt.waitFor();await click(activePrompt,'Restart now');await page.waitForFunction(start=>performance.timeOrigin!==start,reloadStart)
 await ready(page,versionB,assetsB.length);const reloadedUnrelated=await page.evaluate(async()=>{const r=await(await caches.open('qa-unrelated-synthetic-cache')).match(new URL('qa-unrelated.txt',location.href));return r?.text()});assert.equal(reloadedUnrelated,'preserve unrelated synthetic cache')
 win=await openRoot(page,note,'Note');editor=await wait(win.locator('.editor.tiptap[contenteditable=true]'));assert.equal((await editor.innerText()).trim(),finalText);await closeWin(win)
 console.log('PWA_SINGLE_ACTIVE_RELOAD_PASS')
 await closeContext(context)
 assert.deepEqual(errors,[],'Browser page errors');assert.deepEqual(blocked,[],'Unexpected requests')
 console.log('PWA_UPDATE_SAFETY_PASS '+JSON.stringify({versionA,versionB,interruptedBRetainedA:true,dirtyWhileWaiting:true,oldLazyFlowchartOffline:true,secondTabRefused:true,exactDataAfterB:true,unrelatedCachePreserved:true,serverRequests:served.length}))
}catch(e){
 const diagnostics=primary&&!primary.isClosed()?await primary.evaluate(async()=>({text:document.body.innerText.slice(0,1800),ui:document.documentElement.dataset.studyOffline,updateStates:window.__studyUpdateStates,dirtyStates:window.__studyDirtyStates,caches:await caches.keys(),waiting:(await navigator.serviceWorker.getRegistration())?.waiting?.state})).catch(()=>null):null
 console.error('PWA_UPDATE_SAFETY_FAIL '+JSON.stringify({phase,error:String(e?.stack||e),diagnostics,errors,blocked,lastServerRequests:served.slice(-12)}));process.exitCode=1
}finally{
 await Promise.allSettled([...contexts].map(c=>c.close()))
 await stopServer()
 await rm(profile,{recursive:true,force:true})
}
