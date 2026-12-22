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
 const win=new EventTarget();win.setTimeout=setTimeout;win.clearTimeout=clearTimeout
 let readyResolve,reply={type:'study-shell-status',version:'test',ready:true,expected:12,cached:12},registerArgs,updates=0
 const worker=new EventTarget();worker.postMessage=(_data,ports)=>{ports[0].postMessage(reply);ports[0].close()}
 const registration=new EventTarget();Object.assign(registration,{installing:worker,waiting:null,active:null,update:async()=>{updates++}})
 const serviceWorker=new EventTarget();Object.assign(serviceWorker,{controller:null,register:async(...args)=>{registerArgs=args;return registration},ready:new Promise(r=>readyResolve=r)})
 Object.defineProperties(globalThis,{window:{value:win,configurable:true},document:{value:doc,configurable:true},navigator:{value:{serviceWorker},configurable:true},MessageChannel:{value:MessageChannel,configurable:true}})
 const pwa=await import(pathToFileURL(output).href)
 const cleanup=pwa.prepareOffline()
 await until(()=>registerArgs)
 assert.equal(registerArgs[0],'https://study.example.invalid/study/sw.js')
 assert.equal(registerArgs[1].scope,'https://study.example.invalid/study/')
 assert.equal(registerArgs[1].updateViaCache,'none')
 assert.equal(pwa.offlinePreparation(),'preparing')
 serviceWorker.controller=worker;registration.installing=null;registration.active=worker
 readyResolve(registration);serviceWorker.dispatchEvent(new Event('controllerchange'))
 await until(()=>pwa.offlinePreparation()==='ready');assert.equal(doc.documentElement.dataset.studyOffline,'ready')
 reply={...reply,cached:11};serviceWorker.dispatchEvent(new Event('controllerchange'))
 await until(()=>pwa.offlinePreparation()==='not-ready')
 registration.waiting=worker;registration.dispatchEvent(new Event('updatefound'))
 await until(()=>pwa.offlinePreparation()==='update-waiting')
 cleanup();assert.equal(updates,0)
 console.log('PASS scoped registration starts independently, verified readiness only with complete worker response, incomplete and waiting statuses surfaced, no forced activation.')
}finally{await rm(temp,{recursive:true,force:true})}
