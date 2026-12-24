import {openNewFiles,openDesktopActions} from '../desktop-actions-helper.mjs'
/** Native offline modern-note Image choice and confirmed crop gate. */
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile,stat,mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {resolve,join,extname} from 'node:path'
import {createRequire} from 'node:module'
import {runImageChoiceGate} from './image-choice-gate.mjs'
const require=createRequire(import.meta.url),{chromium}=require(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const dist=resolve(process.argv[2]||'dist'),prefix='/study-desktop/'
const mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.wasm':'application/wasm','.woff2':'font/woff2'}
await stat(join(dist,'index.html'));const profile=await mkdtemp(join(tmpdir(),'study-image-choice-browser-'))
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
 // First offline boot readiness, then create only synthetic modern Notes.
 await context.setOffline(true)
 await openDesktopActions(page);await page.getByRole('menuitem',{name:await openNewFiles(page,'New Notes File (.notes)'),exact:true}).click()
 const name=page.locator('dialog[open]');await name.locator('input[name=name]').fill('QA image choice');await btn(name,'Create').click();await name.waitFor({state:'hidden'})
 const win=page.locator('.window.active:not([hidden])');await win.waitFor({state:'visible'})
 await btn(win,'New note').click();await win.getByRole('textbox',{name:'Note title',exact:true}).fill('Exact crop')
 await win.locator('.editor.tiptap[contenteditable=true]').waitFor({state:'visible'})
 assert.equal(await btn(win,'Insert HD image').count(),0,'Only one Insert image toolbar action')
 await runImageChoiceGate({page,win})
 assert.deepEqual(offOrigin,[],'Unexpected off-origin requests');assert.deepEqual(errors,[],'Unexpected page errors')
 console.log('PASS isolated native image choice and exact crop Chromium gate, offline, no off-origin requests or page errors')
}finally{try{if(context)await context.close()}finally{await new Promise(resolve=>{server.close(()=>resolve());server.closeAllConnections?.()});await rm(profile,{recursive:true,force:true})}}
