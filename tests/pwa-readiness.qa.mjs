import assert from 'node:assert/strict'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {build} from 'esbuild'
import {MessageChannel} from 'node:worker_threads'
const temp=await mkdtemp(join(tmpdir(),'study-pwa-readiness-'))
const wait=ms=>new Promise(r=>setTimeout(r,ms))
const until=async fn=>{for(let i=0;i<80;i++){if(fn())return;await wait(10)}throw Error('Offline readiness status did not update')}
try {
 const output=join(temp,'pwa.mjs')
 await build({entryPoints:['src/pwa/pwa.ts'],outfile:output,platform:'node',format:'esm',bundle:true,logLevel:'error'})
 const doc=new EventTarget();doc.documentElement={dataset:{}};doc.baseURI='https://study.example.invalid/study/index.html';doc.visibilityState='visible'
 const win=new EventTarget();win.setTimeout=setTimeout;win.clearTimeout=clearTimeout;let reloads=0,closes=0;win.location={reload:()=>reloads++};win.close=()=>closes++
 let clock=0,finishCheck,readyResolve,reply={type:'study-shell-status',version:'study-desktop-shell-'+'a'.repeat(24),ready:true,expected:12,cached:12},registerArgs,updates=0
 let auditReply;const worker=new EventTarget();worker.postMessage=(data,ports)=>{ports[0].postMessage(data.type==='study-update-safety'?(auditReply??reply):reply);ports[0].close()}
 const registration=new EventTarget();Object.assign(registration,{installing:worker,waiting:null,active:null,update:()=>{updates++;return new Promise(r=>finishCheck=r)}})
 const serviceWorker=new EventTarget();Object.assign(serviceWorker,{controller:null,register:async(...args)=>{registerArgs=args;return registration},ready:new Promise(r=>readyResolve=r)})
 Object.defineProperties(globalThis,{window:{value:win,configurable:true},document:{value:doc,configurable:true},navigator:{value:{serviceWorker,onLine:true},configurable:true},performance:{value:{now:()=>clock},configurable:true},MessageChannel:{value:MessageChannel,configurable:true}})
 const pwa=await import(pathToFileURL(output).href)
 const cleanup=pwa.prepareOffline()
 await until(()=>registerArgs)
 assert.equal(registerArgs[0],'https://study.example.invalid/study/sw.js')
 assert.equal(registerArgs[1].scope,'https://study.example.invalid/study/')
 assert.equal(registerArgs[1].updateViaCache,'none')
 assert.equal(pwa.offlinePreparation(),'preparing')
 serviceWorker.controller=worker;registration.installing=null;registration.active=worker
 readyResolve(registration);serviceWorker.dispatchEvent(new Event('controllerchange'))
 await until(()=>pwa.offlinePreparation()==='ready');assert.equal(doc.documentElement.dataset.studyOffline,'ready');assert.equal(pwa.activeOfflineRevision(),'a'.repeat(24))
 reply={...reply,cached:11};serviceWorker.dispatchEvent(new Event('controllerchange'))
 await until(()=>pwa.offlinePreparation()==='not-ready')
 // Direct foreground + visibility + online events share one in-flight
 // update and one monotonic minute throttle; only visible online clients.
 reply={...reply,cached:12}
 doc.visibilityState='hidden';doc.dispatchEvent(new Event('visibilitychange'));win.dispatchEvent(new Event('focus'));win.dispatchEvent(new Event('online'));await wait(20);assert.equal(updates,0)
 doc.visibilityState='visible';navigator.onLine=false;doc.dispatchEvent(new Event('visibilitychange'));await wait(20);assert.equal(updates,0)
 navigator.onLine=true;win.dispatchEvent(new Event('online'));await until(()=>updates===1)
 for(const type of ['focus','online'])win.dispatchEvent(new Event(type));doc.dispatchEvent(new Event('visibilitychange'));await wait(20);assert.equal(updates,1)
 clock=61000;win.dispatchEvent(new Event('focus'));await wait(20);assert.equal(updates,1,'must not overlap update checks')
 finishCheck();await wait(30);win.dispatchEvent(new Event('focus'));await until(()=>updates===2)
 finishCheck();await wait(30);clock=119000;win.dispatchEvent(new Event('focus'));await wait(20);assert.equal(updates,2,'must throttle recent checks')
 clock=122000;registration.installing=worker;win.dispatchEvent(new Event('focus'));await wait(20);assert.equal(updates,2,'do not interrupt install')
 registration.installing=null;registration.waiting=worker;registration.dispatchEvent(new Event('updatefound'))
 await until(()=>pwa.offlinePreparation()==='update-waiting');assert.equal(pwa.activeOfflineRevision(),'a'.repeat(24))
 const result=await pwa.checkOfflineUpdate();assert.match(result,/Update ready/);assert.equal(updates,2);assert.equal(pwa.activeOfflineRevision(),'a'.repeat(24))
 win.dispatchEvent(new Event('focus'));win.dispatchEvent(new Event('online'));await wait(20);assert.equal(updates,2,'do not touch waiting worker');assert.equal(serviceWorker.controller,worker)
 const guard={blocked:()=>undefined,recovery:async()=>undefined,isCurrent:()=>true}
 assert.match(await pwa.requestSafeOfflineReload({...guard,blocked:()=> 'Unsaved fixture'}),/Unsaved fixture/)
 auditReply={type:'study-update-safety',version:reply.version,ready:true,sourcePresent:true,clients:2}
 assert.match(await pwa.requestSafeOfflineReload(guard),/Another Study Desktop tab/)
 auditReply={...auditReply,clients:1}
 let approved=0
 assert.match(await pwa.requestSafeOfflineReload({...guard,mode:'close-only',onSafeToClose:()=>approved++}),/This window is safe to close/)
 assert.equal(approved,1);assert.equal(closes,0,'Safety check must never close the browser')
 auditReply={...auditReply,clients:2}
 assert.match(await pwa.requestSafeOfflineReload({...guard,mode:'close-window'}),/Another Study Desktop tab/)
 assert.equal(closes,0,'Fresh second-client check blocks closure')
 auditReply={...auditReply,clients:1}
 let nearClose=0
 assert.match(await pwa.requestSafeOfflineReload({...guard,mode:'close-window',blocked:()=>++nearClose===3?'New operation started':undefined}),/New operation started/)
 assert.equal(closes,0,'Late operation blocks closure')
 assert.match(await pwa.requestSafeOfflineReload({...guard,mode:'close-window',onSafeToClose:()=>approved++}),/browser did not close it/)
 assert.equal(approved,2);assert.equal(closes,1,'Only explicit, newly verified closure invokes browser close')
 assert.equal(reloads,0,'Close action must not reload or activate a waiting worker')
 auditReply={...auditReply,version:'study-desktop-shell-'+'b'.repeat(24)}
 assert.match(await pwa.requestSafeOfflineReload(guard),/cannot verify which Study Desktop windows/)
 auditReply=undefined
 assert.match(await pwa.requestSafeOfflineReload(guard),/cannot verify which Study Desktop windows/,'Legacy worker lacks audit protocol; fail closed')
 assert.equal(reloads,0)
 registration.waiting=null;reply={...reply,version:'study-desktop-shell-'+'b'.repeat(24),cached:12};serviceWorker.dispatchEvent(new Event('controllerchange'));await until(()=>pwa.activeOfflineRevision()==='b'.repeat(24));assert.equal(pwa.offlinePreparation(),'ready')
 auditReply={type:'study-update-safety',version:reply.version,ready:true,sourcePresent:true,clients:1}
 let guardCalls=0
 assert.match(await pwa.requestSafeOfflineReload({...guard,blocked:()=>++guardCalls===3?'New operation started':undefined}),/New operation started/)
 assert.equal(reloads,0,'Late local blocker must prevent reload')
 assert.match(await pwa.requestSafeOfflineReload({...guard,mode:'close-only'}),/No waiting update remains/)
 assert.equal(reloads,0,'A stale close-only review must not turn into an active reload')
 assert.match(await pwa.requestSafeOfflineReload({...guard,mode:'close-window'}),/No waiting update remains/)
 assert.equal(closes,1,'Stale close action never closes the active release')
 assert.match(await pwa.requestSafeOfflineReload({...guard,mode:'reload'}),/Reloading the verified active release/)
 assert.equal(reloads,1)
 navigator.onLine=false;assert.match(await pwa.checkOfflineUpdate(),/Connect to the internet/);assert.equal(updates,2);navigator.onLine=true
 const manual=pwa.checkOfflineUpdate();await until(()=>updates===3);assert.match(await pwa.checkOfflineUpdate(),/already in progress/);finishCheck();assert.match(await manual,/Update check complete/)
 cleanup();registration.waiting=null;clock=200000;win.dispatchEvent(new Event('focus'));win.dispatchEvent(new Event('online'));win.dispatchEvent(new Event('pageshow'));doc.dispatchEvent(new Event('visibilitychange'));await wait(20);assert.equal(updates,3,'cleanup removes listeners')
 console.log('PASS scoped registration starts independently, verified readiness only with complete worker response, incomplete and waiting statuses surfaced, foreground and online throttling/cleanup verified, no forced activation; guarded active reload, stale worker and late blockers fail closed.')
}finally{await rm(temp,{recursive:true,force:true})}
