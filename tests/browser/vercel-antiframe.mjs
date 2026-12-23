/** Real Chromium, disposable local origin: deny framing even by same-origin
 * parent while an intentionally unrestricted fixture iframe positively loads.
 * The app receives the exact HTTP headers from vercel.json, unchanged meta CSP. */
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile,stat} from 'node:fs/promises'
import {resolve,join,extname} from 'node:path'
import {createRequire} from 'node:module'
import {assertVercelFrameHeaders,vercelFixtureHeaders} from './vercel-header-fixture.mjs'
const require=createRequire(import.meta.url),{chromium}=require(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const dist=resolve(process.argv[2]||'dist'),prefix='/study-desktop/'
const mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.wasm':'application/wasm','.woff2':'font/woff2'}
await stat(join(dist,'index.html'))
let appResponses=0,controlResponses=0
const server=createServer(async(req,res)=>{try{
 const u=new URL(req.url,'http://localhost')
 if(req.method!=='GET'){res.writeHead(405);return res.end()}
 if(u.pathname==='/frame-parent'){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8',...vercelFixtureHeaders('frame-parent')})
  return res.end('<!doctype html><title>Same-origin framing fixture</title><iframe id="control" src="/frame-control"></iframe><iframe id="blocked" src="/study-desktop/"></iframe>')}
 if(u.pathname==='/frame-control'){controlResponses++;res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});return res.end('<!doctype html><p id="positive-control">Allowed same-origin control</p>')}
 const leaf=decodeURIComponent(u.pathname.slice(prefix.length))||'index.html'
 if(!u.pathname.startsWith(prefix)||leaf.includes('/')||leaf.includes('\\')||leaf==='.'||leaf==='..'){res.writeHead(404);return res.end()}
 const data=await readFile(join(dist,leaf));if(leaf==='index.html')appResponses++
 res.writeHead(200,{'Content-Type':mime[extname(leaf)]||'application/octet-stream','Cache-Control':'no-cache',...vercelFixtureHeaders(leaf)});res.end(data)
}catch{if(!res.headersSent)res.writeHead(404);res.end()}})
await new Promise((ok,bad)=>server.listen(0,'127.0.0.1',ok).once('error',bad))
const origin='http://127.0.0.1:'+server.address().port,url=origin+prefix
let browser,context
try{
 browser=await chromium.launch({headless:true});context=await browser.newContext({serviceWorkers:'allow'});let page=await context.newPage();page.setDefaultTimeout(30000)
 const offOrigin=[],errors=[],consoleMessages=[]
 const observe=p=>{
  p.on('request',r=>{if(/^https?:/.test(r.url())&&new URL(r.url()).origin!==origin)offOrigin.push(r.url())})
  p.on('pageerror',e=>errors.push(e.message));p.on('console',m=>consoleMessages.push(m.text()))
 }
 observe(page)
 // Independent top-level GET proves the protected app is served, not a 404.
 const response=await context.request.get(url);assert.ok(response.ok());assertVercelFrameHeaders(response.headers())
 assert.match(await response.text(),/<title>Study Desktop<\/title>/)
 const top=await page.goto(url);assert.ok(top?.ok());assertVercelFrameHeaders(top.headers())
 await page.locator('#desktop .finder-desktop[role="region"]').waitFor()
 await page.waitForFunction(()=>document.documentElement.dataset.studyOffline==='ready'&&!!navigator.serviceWorker.controller,undefined,{timeout:120000})
 await context.setOffline(true);const offline=await page.reload();assert.ok(offline?.ok()&&offline.fromServiceWorker());assertVercelFrameHeaders(offline.headers());await page.locator('#desktop .finder-desktop[role="region"]').waitFor()
 // A new disposable context has no existing service worker/cache. The
 // positive/negative iframe requests therefore test actual HTTP responses,
 // not a cached app shell from the preceding offline validation.
 await context.close();context=await browser.newContext({serviceWorkers:'block'});page=await context.newPage();page.setDefaultTimeout(30000);observe(page)
 const start=appResponses
 await page.goto(origin+'/frame-parent')
 await page.frameLocator('#control').locator('#positive-control').waitFor()
 await page.waitForFunction(()=>{const f=document.querySelector('#blocked');return f&&f.contentDocument===null})
 assert.ok(appResponses>start,'Protected iframe request did not reach real app HTTP response')
 assert.ok(controlResponses>0,'Positive control request missing')
 const blocked=await page.evaluate(()=>{const f=document.querySelector('#blocked');return {noAccessibleDocument:f.contentDocument===null,controlText:document.querySelector('#control').contentDocument.querySelector('#positive-control').textContent}})
 assert.equal(blocked.controlText,'Allowed same-origin control');assert.ok(blocked.noAccessibleDocument)
 assert.ok(consoleMessages.some(s=>/frame-ancestors|X-Frame-Options|Refused to (frame|display)/i.test(s)),JSON.stringify(consoleMessages))
 assert.deepEqual(offOrigin,[]);assert.deepEqual(errors,[])
 console.log('PASS HTTP anti-framing same-origin denied, positive same-origin fixture loaded, direct/offline app works',JSON.stringify({appResponses,controlResponses,blocked,consoleMessages:consoleMessages.filter(s=>/frame-ancestors|X-Frame-Options|Refused to (frame|display)/i.test(s))}))
}finally{await context?.close();await browser?.close();server.closeAllConnections?.();await new Promise(ok=>server.close(ok))}
