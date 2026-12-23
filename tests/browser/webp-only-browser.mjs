/** Native Chromium WebP-only gate in its own disposable profile.
 * Separate from the portable sdesk/duplicate-count fixture. */
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile,stat,mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {resolve,join,extname} from 'node:path'
import {createRequire} from 'node:module'
import {seedLegacyNote} from './legacy-note-fixture.mjs'
import {runWebpOnlyGate} from './webp-only-gate.mjs'
const require=createRequire(import.meta.url),{chromium}=require(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const dist=resolve(process.argv[2]||'dist'),prefix='/study-desktop/'
const mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.wasm':'application/wasm','.woff2':'font/woff2'}
await stat(join(dist,'index.html'));const profile=await mkdtemp(join(tmpdir(),'study-webp-only-browser-'))
const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://localhost'),leaf=decodeURIComponent(u.pathname.slice(prefix.length))||'index.html';if(req.method!=='GET'||!u.pathname.startsWith(prefix)||leaf.includes('/')||leaf.includes('\\')||leaf==='.'||leaf==='..'){res.writeHead(404);return res.end('not found')}const data=await readFile(join(dist,leaf));res.writeHead(200,{'Content-Type':mime[extname(leaf)]||'application/octet-stream','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'});res.end(data)}catch{if(!res.headersSent)res.writeHead(404);res.end('not found')}})
await new Promise((ok,bad)=>server.listen(0,'127.0.0.1',ok).once('error',bad))
const url='http://127.0.0.1:'+server.address().port+prefix,origin=new URL(url).origin
let context;const errors=[],offOrigin=[]
const btn=(scope,label)=>scope.getByRole('button',{name:label,exact:true})
try{
 context=await chromium.launchPersistentContext(profile,{headless:true,viewport:{width:1280,height:800},serviceWorkers:'allow'})
 context.on('request',r=>{const u=new URL(r.url());if(['http:','https:'].includes(u.protocol)&&u.origin!==origin)offOrigin.push(u.href)})
 const page=context.pages()[0]||await context.newPage();page.setDefaultTimeout(60000);page.on('pageerror',e=>errors.push(e.message))
 const response=await page.goto(url,{waitUntil:'domcontentloaded'});assert.equal(response?.status(),200)
 await page.locator('#desktop .finder-desktop[role="region"]').waitFor({state:'visible'})
 await page.waitForFunction(()=>document.documentElement.dataset.studyOffline==='ready'&&!!navigator.serviceWorker.controller,undefined,{timeout:120000})
 const name='QA WebP native isolated note';await seedLegacyNote(page,name)
 await page.waitForFunction(()=>document.documentElement.dataset.studyOffline==='ready'&&!!navigator.serviceWorker.controller,undefined,{timeout:120000})
 await btn(page,name+' — Note').press('Enter')
 const win=page.locator('.window.active:not([hidden])');await win.waitFor({state:'visible'});assert.equal(await win.getAttribute('aria-label'),name)
 await win.locator('.editor.tiptap[contenteditable=true]').waitFor({state:'visible'})
 // All image decoding, conversion and verification must work offline.
 await context.setOffline(true)
 await runWebpOnlyGate({page,win})
 assert.deepEqual(offOrigin,[],'Unexpected off-origin requests');assert.deepEqual(errors,[],'Unexpected page errors')
 console.log('PASS isolated native WebP-only Chromium gate, offline, no off-origin requests or page errors')
}finally{try{if(context)await context.close()}finally{await new Promise(resolve=>{server.close(()=>resolve());server.closeAllConnections?.()});await rm(profile,{recursive:true,force:true})}}
