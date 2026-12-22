/** Actual Chromium checks the in-app accessibility setting independently of
 * the operating system reduced-motion preference; no real study data. */
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile,stat} from 'node:fs/promises'
import {resolve,join,extname} from 'node:path'
import {createRequire} from 'node:module'
const require=createRequire(import.meta.url),{chromium}=require(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const dist=resolve(process.argv[2]||'dist'),prefix='/study-desktop/',mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.wasm':'application/wasm','.woff2':'font/woff2'}
await stat(join(dist,'index.html'));const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://localhost'),leaf=decodeURIComponent(u.pathname.slice(prefix.length))||'index.html';if(req.method!=='GET'||!u.pathname.startsWith(prefix)||leaf.includes('/')||leaf.includes('\\')||leaf==='.'||leaf==='..'){res.writeHead(404);return res.end('not found')}const data=await readFile(join(dist,leaf));res.writeHead(200,{'Content-Type':mime[extname(leaf)]||'application/octet-stream','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'});res.end(data)}catch{if(!res.headersSent)res.writeHead(404);res.end('not found')}})
await new Promise((ok,bad)=>server.listen(0,'127.0.0.1',ok).once('error',bad));const url='http://127.0.0.1:'+server.address().port+prefix
let browser,context
const btn=(scope,name)=>scope.getByRole('button',{name,exact:true})
const active=p=>p.locator('.window.active:not([hidden])')
async function menu(page,name){const create=btn(page,'Create or manage desktop');await create.focus();await create.click();await page.getByRole('menuitem',{name,exact:true}).click();const d=page.locator('dialog[open]');await d.waitFor();return d}
async function state(page){
 const w=active(page);await w.getByRole('switch',{name:'Flashcard mode'}).waitFor()
 return page.evaluate(()=>{const dash=document.querySelector('#dock-trigger .dock-handle-dash'),toggle=document.querySelector('.term-switch input'),dock=document.querySelector('#dock-trigger'),win=document.querySelector('.window.active'),css=getComputedStyle(dash),pseudo=getComputedStyle(toggle,'::before'),d=dock.getBoundingClientRect(),r=win.getBoundingClientRect();return {animation:css.animationName,opacity:Number(css.opacity),transition:pseudo.transitionDuration,hitHeight:d.height,hitWidth:d.width,window:[r.x,r.y,r.width,r.height],reduce:document.documentElement.classList.contains('reduce-motion'),osReduced:matchMedia('(prefers-reduced-motion:reduce)').matches}})
}
const verify=s=>{assert.equal(s.reduce,true);assert.equal(s.osReduced,false);assert.equal(s.animation,'none');assert.equal(s.opacity,.45);assert.ok(s.transition.split(',').every(t=>parseFloat(t)===0),JSON.stringify(s));assert.ok(s.hitHeight>=44&&s.hitWidth>=44)}
try{
 browser=await chromium.launch({headless:true});context=await browser.newContext({viewport:{width:320,height:780},isMobile:true,hasTouch:true,deviceScaleFactor:1,reducedMotion:'no-preference',serviceWorkers:'allow'});const page=await context.newPage();page.setDefaultTimeout(45000);await page.goto(url)
 await page.waitForFunction(()=>document.documentElement.dataset.studyOffline==='ready'&&!!navigator.serviceWorker.controller,undefined,{timeout:120000})
 let d=await menu(page,'New Terms File (.terms)');await d.locator('input[name=name]').fill('Motion QA');await btn(d,'Create').click();await d.waitFor({state:'hidden'})
 const before=await state(page);assert.equal(before.reduce,false);assert.equal(before.osReduced,false);assert.equal(before.animation,'dock-cue');assert.ok(parseFloat(before.transition)>0,JSON.stringify(before))
 await active(page).locator('header button[aria-label="Close window"]:visible').click();await active(page).waitFor({state:'hidden'})
 await context.setOffline(true)
 d=await menu(page,'Change Wallpaper / Appearance');await d.locator('input[name=reduce]').check();await btn(d,'Apply').click();await d.waitFor({state:'hidden'})
 await btn(page,'Motion QA.terms — Terms File').tap();const after=await state(page);verify(after);assert.deepEqual(after.window,before.window);assert.equal(after.hitHeight,before.hitHeight);assert.equal(after.hitWidth,before.hitWidth)
 await page.reload({waitUntil:'domcontentloaded'});await btn(page,'Motion QA.terms — Terms File').tap();const restored=await state(page);verify(restored)
 console.log('APP_REDUCED_MOTION_VERIFIED '+JSON.stringify({before,after,restored,offline:true,noGeometryShift:true}))
}finally{await context?.close();await browser?.close();server.closeAllConnections?.();await new Promise(ok=>server.close(ok))}
