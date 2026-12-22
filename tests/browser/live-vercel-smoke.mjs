/** Independent post-native-Git-deployment, read-only public Vercel verification.
 * Exact checked-out commit + all deployed asset bytes, then a disposable
 * Chromium local-only synthetic library and two actual offline cold restarts.
 * No account, credentials, server writes, real user library, or external URLs.
 * This gate does not deploy or roll back a release. */
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {readFile,lstat,readdir,mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {resolve,join,relative,sep} from 'node:path'
import {createRequire} from 'node:module'
const CANONICAL='https://project-8bwkj.vercel.app/'
const sha=b=>createHash('sha256').update(b).digest('hex')
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
export function validateLiveBase(input){
 assert.equal(input,CANONICAL,'Reject noncanonical live URL: must be the exact authorized Study Desktop Vercel URL')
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
 for(const bad of ['https://evil.example/','http://project-8bwkj.vercel.app/','https://project-8bwkj.vercel.app','https://project-8bwkj.vercel.app/other/','https://project-8bwkj.vercel.app/?x=1','https://project-8bwkj.vercel.app.evil.example/','https://user@project-8bwkj.vercel.app/','https://project-8bwkj.vercel.app/#x','https://project-8bwkj.vercel.app:444/','https://cdineshdev-cloud.github.io/study-desktop/'])assert.throws(()=>validateLiveBase(bad))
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
for(const file of await walk(dist)){const name='./'+relative(dist,file).split(sep).join('/');if(name!=='./sw.js')assert.ok(permitted.has(new URL(name,base).href),'Built artifact absent from worker manifest: '+name)}
for(const req of ['./index.html','./app.js','./style.css','./manifest.webmanifest','./flow-worker.js','./backup-worker.js','./opfs-writer-worker.js','./image-optimizer-worker.js'])assert.ok(permitted.has(new URL(req,base).href),'Runtime asset missing '+req)
permitted.set(new URL('./sw.js',base).href,{path:'./sw.js',bytes:worker.length,sha256:sha(worker)})
permitted.set(base.href,{path:'./ (navigation)',bytes:index.length,sha256:sha(index)})
const manifest=JSON.parse((await localFile('./manifest.webmanifest')).toString('utf8'))
for(const key of ['scope','start_url','id'])assert.equal(new URL(manifest[key],base).href,base.href,'Manifest scope escapes canonical project')
for(const icon of manifest.icons)assert.ok(permitted.has(new URL(icon.src,base).href),'Manifest icon not in expected release')
console.log('EXPECTED_RELEASE '+JSON.stringify({commit:head,base:base.href,version,files:assets.length+1,indexSha256:sha(index),workerSha256:sha(worker)}))
// Only exact known static assets; no redirects, cookies, authentication or
// arbitrary URLs. Stop on malformed/oversized bodies, bounded retry for the independently triggered native Git deployment
// alias propagation. The verified hashes refer to decoded transfer bytes.
async function fetchExact(url,timeoutMs=30000){
 const expected=permitted.get(url);assert.ok(expected,'Disallowed live URL '+url)
 const signal=AbortSignal.timeout(timeoutMs)
 const response=await fetch(url,{method:'GET',redirect:'manual',credentials:'omit',cache:'no-store',headers:{'Cache-Control':'no-cache','Accept-Encoding':'identity'},signal})
 if(response.status!==200){
  const error=new Error(expected.path+' unexpected HTTP '+response.status+(url===new URL('./index.html',base).href&&response.status>=300&&response.status<400?' (redirect refused: current offline worker requires direct index.html bytes)':''))
  error.nonRetryable=response.status===401||response.status===403||response.status>=300&&response.status<400
  throw error
 }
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
 for(let i=0;i<attempts;i++)try{return await fetchExact(url)}catch(e){error=e;if(e.nonRetryable)throw e;console.log('LIVE_ASSET_RETRY '+JSON.stringify({path:permitted.get(url)?.path,attempt:i+1,error:String(e.message||e)}));if(i+1<attempts)await sleep(10000)}
 throw error
}
// Native Vercel Git deployment runs independently of Pages. Wait only for the
// exact root/worker pair, at most 5 minutes/15 attempts. No deploy, secrets,
// authentication, cache-busting URLs, preview domains, or account APIs.
async function waitForNativeAlias(urls){
 const deadline=Date.now()+300000
 let lastError
 for(let attempt=1;attempt<=15&&Date.now()<deadline;attempt++){
  try{
   const sizes=[]
   for(const u of urls){const remaining=deadline-Date.now();if(remaining<=0)throw Error('Native deployment propagation deadline reached');sizes.push(await fetchExact(u,Math.min(15000,remaining)))}
   console.log('PASS_VERCEL_NATIVE_ALIAS_BYTES '+JSON.stringify({commit:head,attempt,version}))
   return sizes
  }catch(error){
   if(error.nonRetryable)throw error
   lastError=error
   console.log('VERCEL_ALIAS_PENDING '+JSON.stringify({commit:head,attempt,error:String(error.message||error)}))
   if(attempt<15&&Date.now()<deadline)await sleep(Math.min(15000,deadline-Date.now()))
  }
 }
 throw Error('Canonical alias did not serve exact expected root/worker within the bounded wait: '+String(lastError?.message||'timeout')+'. Native Git deployment may be pending, failed, superseded, or produced different bytes; no deploy/retry action was taken.')
}
let fetched=0,totalBytes=0
const critical=[base.href,new URL('./sw.js',base).href]
const core=[...critical,new URL('./index.html',base).href,new URL('./manifest.webmanifest',base).href]
const criticalSizes=await waitForNativeAlias(critical);fetched+=criticalSizes.length;totalBytes+=criticalSizes.reduce((a,b)=>a+b,0)
// Vercel route behavior for /index.html is not inferred from / success. Direct
// 200 exact bytes are mandatory: the worker itself rejects redirected assets.
for(const u of core.slice(critical.length)){totalBytes+=await retryExact(u);fetched++}
const rest=[...permitted.keys()].filter(u=>!core.includes(u))
for(let i=0;i<rest.length;i+=4){const sizes=await Promise.all(rest.slice(i,i+4).map(u=>retryExact(u,2)));fetched+=sizes.length;totalBytes+=sizes.reduce((a,b)=>a+b,0)}
assert.equal(fetched,permitted.size);console.log('PASS_LIVE_STATIC_BYTES '+JSON.stringify({commit:head,version,urls:fetched,bytes:totalBytes}))
const require=createRequire(import.meta.url)
const {chromium}=require(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const profile=await mkdtemp(join(tmpdir(),'study-live-vercel-')),contexts=new Set(),pageErrors=[],blockedRequests=[],observedRequests=[]
let phase='launch',page
const btn=(scope,name)=>scope.getByRole('button',{name,exact:true})
const active=p=>p.locator('.window.active:not([hidden])')
async function wait(l){await l.waitFor({state:'visible',timeout:45000});return l}
async function click(scope,name){const control=await wait(btn(scope,name));if(name==='Create or manage desktop')await control.focus();await control.click()}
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
 await wait(btn(p,'Create or manage desktop'))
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
 await win.page().waitForFunction(({name,text})=>{const el=document.querySelector('.window.active .notes-reading');return el?.querySelector('h1')?.textContent===name&&el.querySelector('.rich')?.innerText.trim()===text},{name,text})
 assert.equal((await rich.innerText()).trim(),text)
}
try{
 phase='first live browser launch';let context;({context,page}=await launch(false));await navigation(page,false);await offlineReady(page,{verifyAll:true})
 assert.equal(await page.locator('#files .finder-item').count(),0,'Disposable browser profile unexpectedly has existing user records')
 const owner='Synthetic QA '+head.slice(0,12),name='Synthetic deployment note',text='தமிழ் deployment test · '+head.slice(0,8),edit=' · offline edit'
 phase='synthetic local Notes File and manual Note Save'
 await click(page,'Create or manage desktop');await page.getByRole('menuitem',{name:'New Notes File (.notes)',exact:true}).click()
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
 // An independently activated newer native deployment must not be reported
 // as this checkout merely because our disposable offline profile is valid.
 phase='final canonical alias exact-byte recheck';for(const u of critical)await fetchExact(u)
 console.log('LIVE_VERCEL_VERIFIED '+JSON.stringify({commit:head,base:base.href,version,exactStaticUrls:fetched,offlineCachedAssets:assets.length,syntheticOfflineColdRestarts:2,observedHttpRequests:observedRequests.length,localOnly:true}))
}catch(error){
 const diagnostics=page&&!page.isClosed()?await page.evaluate(()=>({url:location.href,offlineStatus:document.documentElement.dataset.studyOffline,worker:navigator.serviceWorker?.controller?.scriptURL,visibleText:document.body.innerText.slice(0,1200)})).catch(()=>null):null
 console.error('LIVE_VERCEL_FAIL '+JSON.stringify({commit:head,base:base.href,phase,error:String(error?.stack||error),diagnostics,pageErrors,blockedRequests}))
 process.exitCode=1
}finally{
 await Promise.allSettled([...contexts].map(c=>c.close()))
 // Only the newly created disposable profile, never a user's browser profile.
 await rm(profile,{recursive:true,force:true})
}
