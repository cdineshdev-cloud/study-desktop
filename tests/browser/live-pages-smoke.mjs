import {openNewFiles,openDesktopActions} from '../desktop-actions-helper.mjs'
/** Post-deployment, read-only public static-host verification.
 * Exact checked-out commit + all deployed asset bytes, then a disposable
 * Chromium local-only synthetic library and two actual offline cold restarts.
 * No account, credentials, server writes, real user library, or external URLs.
 * This gate does not deploy or roll back a release. */
import assert from 'node:assert/strict'
import {parseOfflinePacks,verifyPackBytes} from '../../scripts/offline-packs.mjs'
import {createHash} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {readFile,lstat,readdir,mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {resolve,join,relative,sep} from 'node:path'
import {createRequire} from 'node:module'
const CANONICAL='https://cdineshdev-cloud.github.io/study-desktop/'
const sha=b=>createHash('sha256').update(b).digest('hex')
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
export function validateLiveBase(input){
 assert.equal(input,CANONICAL,'Reject noncanonical live URL: deploy output must be the exact authorized Study Desktop Pages URL')
 const u=new URL(input)
 assert.equal(u.protocol,'https:');assert.equal(u.username,'');assert.equal(u.password,'');assert.equal(u.port,'');assert.equal(u.search,'');assert.equal(u.hash,'')
 return u
}
export function validateAssetPath(path){
 assert.equal(typeof path,'string')
 assert.match(path,/^\.\/[A-Za-z0-9][A-Za-z0-9._/-]*$/,'unsafe asset path')
 assert.ok(!path.includes('//')&&!path.split('/').slice(1).some(p=>p==='.'||p==='..'||p===''),'unsafe path segment')
 return path
}
if(process.argv.includes('--self-test')){
 assert.equal(validateLiveBase(CANONICAL).href,CANONICAL)
 for(const bad of ['https://evil.example/study-desktop/','http://cdineshdev-cloud.github.io/study-desktop/','https://cdineshdev-cloud.github.io/study-desktop','https://cdineshdev-cloud.github.io/other/','https://cdineshdev-cloud.github.io/study-desktop/?x=1','https://cdineshdev-cloud.github.io.evil.example/study-desktop/','https://user@cdineshdev-cloud.github.io/study-desktop/','https://cdineshdev-cloud.github.io/study-desktop/#x'])assert.throws(()=>validateLiveBase(bad))
 for(const good of ['./index.html','./part-abc.js','./nested/file.wasm'])assert.equal(validateAssetPath(good),good)
 for(const bad of ['../a','./../secrets','./foo/../../a','./foo//a','./foo/','./%2e%2e/a','./foo?x=1','./foo#bar','https://example.com/a','./a\\b'])assert.throws(()=>validateAssetPath(bad))
 console.log('PASS local URL and asset path allowlist self-test; no network or browser used')
 process.exit(0)
}
const base=validateLiveBase(process.env.STUDY_LIVE_BASE_URL)
const expectedCommit=process.env.STUDY_EXPECTED_SHA
assert.match(expectedCommit||'',/^[0-9a-f]{40}$/,'Expected exact Git checkout SHA required')
const head=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim()
assert.equal(head,expectedCommit,'Wrong checked-out commit for exact live-byte comparison')
const trackedDirty=execFileSync('git',['status','--porcelain','--untracked-files=no'],{encoding:'utf8'}).trim()
assert.equal(trackedDirty,'','Tracked source differs from expected commit')
const dist=resolve(process.argv[2]||'dist')
async function walk(dir){const out=[];for(const e of await readdir(dir,{withFileTypes:true})){const file=join(dir,e.name);assert.ok(!e.isSymbolicLink(),'Unexpected symlink in built artifact');if(e.isDirectory())out.push(...await walk(file));else{assert.ok(e.isFile(),'Unexpected non-file artifact');out.push(file)}}return out}
async function localFile(path){validateAssetPath(path);const file=resolve(dist,path.slice(2));assert.ok(file.startsWith(dist+sep),'Local asset escapes dist');const st=await lstat(file);assert.ok(st.isFile()&&!st.isSymbolicLink());return readFile(file)}
const worker=await localFile('./sw.js'),index=await localFile('./index.html'),workerText=worker.toString('utf8')
const start=workerText.indexOf('const assets='),end=workerText.indexOf('.map(entry',start)
assert.ok(start>=0&&end>start,'Missing built worker asset manifest')
const assets=JSON.parse(workerText.slice(start+'const assets='.length,end))
const version=workerText.match(/const version='(study-desktop-shell-[0-9a-f]{24})'/)?.[1]
assert.ok(version&&Array.isArray(assets)&&assets.length>0&&assets.length<=4096,'Invalid local release manifest')
const transport=parseOfflinePacks(workerText,assets)
const permitted=new Map()
for(const asset of assets){
 validateAssetPath(asset.path);assert.match(asset.sha256,/^[0-9a-f]{64}$/)
 // esbuild can emit legitimate zero-byte split chunks. Accept only hashed JS
 // chunk names with the exact empty SHA, and still verify local and live bytes.
 const emptyChunk=asset.bytes===0&&/^\.\/part-[A-Z0-9]+\.js$/.test(asset.path)&&asset.sha256===sha(Buffer.alloc(0))
 assert.ok(Number.isSafeInteger(asset.bytes)&&asset.bytes>=0&&asset.bytes<=128*1024*1024&&(asset.bytes>0||emptyChunk),'Invalid built asset size: '+asset.path+' '+asset.bytes)
 const url=new URL(asset.path,base);assert.equal(url.origin,base.origin);assert.ok(url.pathname.startsWith(base.pathname)&&!url.search&&!url.hash)
 assert.ok(!permitted.has(url.href),'Duplicate built asset URL')
 const data=await localFile(asset.path);assert.equal(data.length,asset.bytes);assert.equal(sha(data),asset.sha256)
 permitted.set(url.href,{path:asset.path,bytes:asset.bytes,sha256:asset.sha256})
}
for(const pack of transport.packs){
 const data=await localFile(pack.path);verifyPackBytes(pack,data,transport.byName)
 const url=new URL(pack.path,base);assert.ok(url.origin===base.origin&&url.pathname.startsWith(base.pathname)&&!permitted.has(url.href))
 permitted.set(url.href,{path:pack.path,bytes:pack.bytes,sha256:pack.sha256})
}
for(const file of await walk(dist)){const name='./'+relative(dist,file).split(sep).join('/');if(name!=='./sw.js')assert.ok(permitted.has(new URL(name,base).href),'Built artifact absent from worker manifest: '+name)}
for(const req of ['./index.html','./app.js','./style.css','./manifest.webmanifest','./flow-worker.js','./backup-worker.js','./opfs-writer-worker.js','./image-optimizer-worker.js'])assert.ok(permitted.has(new URL(req,base).href),'Runtime asset missing '+req)
permitted.set(new URL('./sw.js',base).href,{path:'./sw.js',bytes:worker.length,sha256:sha(worker)})
permitted.set(base.href,{path:'./ (navigation)',bytes:index.length,sha256:sha(index)})
const manifest=JSON.parse((await localFile('./manifest.webmanifest')).toString('utf8'))
for(const key of ['scope','start_url','id'])assert.equal(new URL(manifest[key],base).href,base.href,'Manifest scope escapes canonical project')
for(const icon of manifest.icons)assert.ok(permitted.has(new URL(icon.src,base).href),'Manifest icon not in expected release')
console.log('EXPECTED_RELEASE '+JSON.stringify({commit:head,base:base.href,version,files:assets.length+transport.packs.length+1,indexSha256:sha(index),workerSha256:sha(worker)}))
// Only exact known static assets; no redirects, cookies, authentication or
// arbitrary URLs. Stop on malformed/oversized bodies, bounded retry for Pages
// edge propagation. The verified hashes refer to decoded transfer bytes.
async function fetchExact(url){
 const expected=permitted.get(url);assert.ok(expected,'Disallowed live URL '+url)
 const signal=AbortSignal.timeout(30000)
 const response=await fetch(url,{method:'GET',redirect:'manual',credentials:'omit',cache:'no-store',headers:{'Cache-Control':'no-cache','Accept-Encoding':'identity'},signal})
 assert.equal(response.status,200,expected.path+' unexpected HTTP '+response.status)
 assert.equal(response.url,url,expected.path+' unexpected redirect')
 assert.ok(response.body,expected.path+' empty response')
 let size=0;const hash=createHash('sha256'),reader=response.body.getReader()
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>expected.bytes){await reader.cancel();throw Error(expected.path+' body larger than expected '+expected.bytes)}hash.update(value)}}
 finally{reader.releaseLock()}
 assert.equal(size,expected.bytes,expected.path+' size mismatch')
 assert.equal(hash.digest('hex'),expected.sha256,expected.path+' SHA-256 mismatch')
 return size
}
async function retryExact(url,attempts=3){
 let error
 for(let i=0;i<attempts;i++)try{return await fetchExact(url)}catch(e){error=e;console.log('LIVE_ASSET_RETRY '+JSON.stringify({path:permitted.get(url)?.path,attempt:i+1,error:String(e.message||e)}));if(i+1<attempts)await sleep(10000)}
 throw error
}
// Confirm critical root and worker first, then the remaining exact assets at
// bounded concurrency. A stale cache can never turn into a successful gate.
let fetched=0,totalBytes=0
const core=[base.href,new URL('./sw.js',base).href,new URL('./index.html',base).href,new URL('./manifest.webmanifest',base).href]
for(const u of core){totalBytes+=await retryExact(u);fetched++}
const rest=[...permitted.keys()].filter(u=>!core.includes(u))
for(let i=0;i<rest.length;i+=4){const sizes=await Promise.all(rest.slice(i,i+4).map(u=>retryExact(u,2)));fetched+=sizes.length;totalBytes+=sizes.reduce((a,b)=>a+b,0)}
assert.equal(fetched,permitted.size);console.log('PASS_LIVE_STATIC_BYTES '+JSON.stringify({commit:head,version,urls:fetched,bytes:totalBytes}))
const require=createRequire(import.meta.url)
const {chromium}=require(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const profile=await mkdtemp(join(tmpdir(),'study-live-pages-')),contexts=new Set(),pageErrors=[],blockedRequests=[],observedRequests=[]
let phase='launch',page
const btn=(scope,name)=>scope.getByRole('button',{name,exact:true})
const active=p=>p.locator('.window.active:not([hidden])')
async function wait(l){await l.waitFor({state:'visible',timeout:45000});return l}
async function click(scope,name){const control=await wait(btn(scope,name));await control.click()}
async function launch(offline){
 const context=await chromium.launchPersistentContext(profile,{headless:true,viewport:{width:1280,height:800},serviceWorkers:'allow',acceptDownloads:false})
 contexts.add(context)
 // Guard document/asset requests against unapproved destinations or methods.
 // Chromium may not route every SW-originated request: exact worker/app
 // bytes were verified above, and context request observation checks them too.
 await context.route('**/*',route=>{
  const req=route.request(),u=req.url()
  if(/^(data:|blob:|about:)/.test(u))return route.continue()
  if(req.method()!=='GET'||!permitted.has(u)){blockedRequests.push({method:req.method(),url:u});return route.abort('blockedbyclient')}
  return route.continue()
 })
 context.on('request',req=>{const u=req.url();if(/^https?:/.test(u)){observedRequests.push(u);if(req.method()!=='GET'||!permitted.has(u))blockedRequests.push({method:req.method(),url:u})}})
 const p=context.pages()[0]||await context.newPage();p.setDefaultTimeout(45000);p.on('pageerror',e=>pageErrors.push(e.message))
 if(offline)await context.setOffline(true)
 return {context,page:p}
}
async function close(context){await context.close();contexts.delete(context)}
async function navigation(p,offline){
 const response=await p.goto(base.href,{waitUntil:'domcontentloaded',timeout:90000})
 assert.equal(response?.status(),200,'Live navigation failed')
 assert.equal(response.url(),base.href,'Live navigation redirected')
 assert.equal(response.request().redirectedFrom(),null,'Unexpected redirect')
 if(offline)assert.equal(response.fromServiceWorker(),true,'Offline cold launch not served by service worker')
 await wait(p.locator('#desktop .finder-desktop[role="region"]'))
}
async function offlineReady(p,{verifyAll=false}={}){
 await p.waitForFunction(()=>document.documentElement.dataset.studyOffline==='ready'&&!!navigator.serviceWorker?.controller,undefined,{timeout:180000})
 const state=await p.evaluate(async({expected,verifyAll})=>{
  const registration=await navigator.serviceWorker.ready,channel=new MessageChannel()
  let timer
  try{
   const status=await new Promise((resolve,reject)=>{timer=setTimeout(()=>reject(Error('Worker status timeout')),12000);channel.port1.onmessage=e=>{clearTimeout(timer);resolve(e.data)};navigator.serviceWorker.controller.postMessage({type:'study-shell-status'},[channel.port2])})
   const cache=await caches.open(status.version),urls=(await cache.keys()).map(r=>r.url).sort(),mismatches=[]
   if(verifyAll){
    const hex=buffer=>Array.from(new Uint8Array(buffer),v=>v.toString(16).padStart(2,'0')).join('')
    for(const asset of expected){
     const response=await cache.match(asset.url);if(!response){mismatches.push({path:asset.path,reason:'missing'});continue}
     const bytes=await response.arrayBuffer(),digest=hex(await crypto.subtle.digest('SHA-256',bytes))
     if(bytes.byteLength!==asset.bytes||digest!==asset.sha256)mismatches.push({path:asset.path,reason:'bytes/hash mismatch'})
    }
   }
   return {scope:registration.scope,worker:navigator.serviceWorker.controller.scriptURL,status,urls,mismatches,shell:document.documentElement.dataset.studyOffline}
  }finally{clearTimeout(timer);channel.port1.close()}
 },{expected:assets.map(a=>({...a,url:new URL(a.path,base).href})),verifyAll})
 assert.equal(state.scope,base.href);assert.equal(state.worker,new URL('./sw.js',base).href)
 assert.equal(state.status.version,version,'Wrong active worker revision');assert.equal(state.status.ready,true);assert.equal(state.shell,'ready')
 assert.equal(state.status.expected,assets.length);assert.equal(state.status.cached,assets.length)
 assert.deepEqual(state.urls,assets.map(a=>new URL(a.path,base).href).sort());assert.deepEqual(state.mismatches,[])
 console.log('PASS_LIVE_OFFLINE_READY '+JSON.stringify({commit:head,version,assets:assets.length,verifyAll}))
}
async function named(p,name){await p.waitForFunction(n=>document.querySelector('.window.active:not([hidden])')?.getAttribute('aria-label')===n,name);return active(p)}
async function closeNote(win){
 const key=await win.getAttribute('data-win'),p=win.page();await win.locator('button[aria-label="Close window"]:visible').click()
 await p.locator('[data-win='+JSON.stringify(key)+']').waitFor({state:'detached'})
}
async function openNote(p,owner,name){
 await (await wait(btn(p,owner+'.notes — Notes File'))).dblclick()
 const win=await named(p,owner+'.notes');await click(win,'Open note '+name);return win
}
async function assertSavedNote(win,name,text){
 await wait(btn(win,'Edit note'));await win.getByRole('heading',{name,exact:true}).waitFor({state:'visible'})
 const rich=await wait(win.locator('.notes-reading .rich'))
 await win.page().waitForFunction(({name,text})=>{const el=document.querySelector('.window.active .notes-reading'),heading=el?.querySelector('h1');if(!heading)return false;const title=heading.cloneNode(true);title.querySelectorAll('[aria-hidden=true]').forEach(node=>node.remove());return title.textContent===name&&el.querySelector('.rich')?.innerText.trim()===text},{name,text})
 assert.equal((await rich.innerText()).trim(),text)
 // Independently confirm the exact committed child, not merely the reader DOM.
 // Never initialize a different database while checking a disposable profile.
 const parentId=await win.getAttribute('data-entry-id');assert.ok(parentId)
 const durable=await win.page().evaluate(async({parentId,name})=>{
  const selection=JSON.parse(localStorage.getItem('study.desktop.active-library.v1')||'null'),dbName=selection?.active.name||'study-desktop'
  const db=await new Promise((resolve,reject)=>{const r=indexedDB.open(dbName);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);r.onupgradeneeded=()=>{r.transaction.abort();reject(Error('Expected existing local library'))}})
  try{
   const rows=await new Promise((resolve,reject)=>{const r=db.transaction('entries','readonly').objectStore('entries').getAll();r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)})
   return rows.filter(r=>r.parentId===parentId&&r.type==='note'&&!r.trash&&r.name===name).map(r=>({name:r.name,text:new DOMParser().parseFromString(r.html||'','text/html').body.textContent.trim()}))
  }finally{db.close()}
 },{parentId,name})
 assert.deepEqual(durable,[{name,text}],'Exact saved Note row in active local library')
}
try{
 phase='first live browser launch';let context;({context,page}=await launch(false));await navigation(page,false);await offlineReady(page,{verifyAll:true})
 assert.equal(await page.locator('#files .finder-item').count(),0,'Disposable browser profile unexpectedly has existing user records')
 const owner='Synthetic QA '+head.slice(0,12),name='Synthetic deployment note',text='தமிழ் deployment test · '+head.slice(0,8),edit=' · offline edit'
 phase='synthetic local Notes File and manual Note Save'
 await openDesktopActions(page);await page.getByRole('menuitem',{name:await openNewFiles(page,'New Notes File (.notes)'),exact:true}).click()
 const dialog=page.locator('dialog[open]');await dialog.locator('input[name=name]').fill(owner);await click(dialog,'Create');await dialog.waitFor({state:'hidden'})
 let win=await named(page,owner+'.notes');await click(win,'New note')
 await win.getByRole('textbox',{name:'Note title',exact:true}).fill(name)
 let editor=await wait(win.locator('.editor.tiptap[contenteditable=true]'))
 await editor.fill(text);await editor.blur();await click(win,'Save note');await assertSavedNote(win,name,text);await closeNote(win);await close(context)
 phase='first offline cold browser restart and explicit edit Save';({context,page}=await launch(true));await navigation(page,true);await offlineReady(page)
 win=await openNote(page,owner,name);await assertSavedNote(win,name,text);await click(win,'Edit note');editor=await wait(win.locator('.editor.tiptap[contenteditable=true]'));assert.equal((await editor.innerText()).trim(),text)
 await editor.fill(text+edit);await editor.blur();await click(win,'Save note');await assertSavedNote(win,name,text+edit);await closeNote(win);await close(context)
 phase='second offline cold browser restart persistence';({context,page}=await launch(true));await navigation(page,true);await offlineReady(page)
 win=await openNote(page,owner,name);await assertSavedNote(win,name,text+edit)
 await closeNote(win);await close(context)
 assert.deepEqual(blockedRequests,[],'Unexpected browser requests or methods');assert.deepEqual(pageErrors,[],'Browser UI errors')
 console.log('LIVE_PAGES_VERIFIED '+JSON.stringify({commit:head,base:base.href,version,exactStaticUrls:fetched,offlineCachedAssets:assets.length,syntheticOfflineColdRestarts:2,observedHttpRequests:observedRequests.length,localOnly:true}))
}catch(error){
 const diagnostics=page&&!page.isClosed()?await page.evaluate(()=>({url:location.href,offlineStatus:document.documentElement.dataset.studyOffline,worker:navigator.serviceWorker?.controller?.scriptURL,visibleText:document.body.innerText.slice(0,1200)})).catch(()=>null):null
 console.error('LIVE_PAGES_FAIL '+JSON.stringify({commit:head,base:base.href,phase,error:String(error?.stack||error),diagnostics,pageErrors,blockedRequests}))
 process.exitCode=1
}finally{
 await Promise.allSettled([...contexts].map(c=>c.close()))
 // Only the newly created disposable profile, never a user's browser profile.
 await rm(profile,{recursive:true,force:true})
}
