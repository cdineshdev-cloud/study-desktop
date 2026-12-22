/** Actual Chromium geometry for compact original mobile icons and Search-only workspace. */
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile,stat,mkdir} from 'node:fs/promises'
import {resolve,join,extname} from 'node:path'
import {createRequire} from 'node:module'
import {verifyMobileDesktopIconDrag} from '../desktop-icon-drag.browser.mjs'
const require=createRequire(import.meta.url),{chromium}=require(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const dist=resolve(process.argv[2]||'dist'),prefix='/study-desktop/',mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.wasm':'application/wasm','.woff2':'font/woff2'}
await stat(join(dist,'index.html'));const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://localhost'),leaf=decodeURIComponent(u.pathname.slice(prefix.length))||'index.html';if(req.method!=='GET'||!u.pathname.startsWith(prefix)||leaf.includes('/')||leaf.includes('\\')||leaf==='.'||leaf==='..'){res.writeHead(404);return res.end('not found')}const data=await readFile(join(dist,leaf));res.writeHead(200,{'Content-Type':mime[extname(leaf)]||'application/octet-stream','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'});res.end(data)}catch{if(!res.headersSent)res.writeHead(404);res.end('not found')}})
await new Promise((ok,bad)=>server.listen(0,'127.0.0.1',ok).once('error',bad));const url='http://127.0.0.1:'+server.address().port+prefix
let browser,context
const btn=(scope,name)=>scope.getByRole('button',{name,exact:true})
const active=p=>p.locator('.window.active:not([hidden])')
const menu=(page,text)=>page.getByRole('menuitem',{name:text,exact:true})
async function create(page,type,name,withinFinder=false){
 if(withinFinder)await btn(active(page),'Create item').click()
 else{const create=btn(page,'Create or manage desktop');await create.focus();await create.click()}
 await menu(page,'New '+type).click()
 const d=page.locator('dialog[open]');await d.locator('input[name=name]').fill(name);await d.getByRole('button',{name:'Create',exact:true}).click();await d.waitFor({state:'hidden'})
 if(type!=='Folder'){const close=active(page).locator('button[aria-label="Close window"]:visible');await close.waitFor();await close.click();await active(page).waitFor({state:withinFinder?'visible':'hidden'})}
}
async function rects(scope){return scope.locator('.file-tile').evaluateAll(els=>els.map(el=>{const rect=el.getBoundingClientRect(),art=el.querySelector('.fileicon'),r=art.getBoundingClientRect(),label=el.querySelector('.file-name');return{label:el.getAttribute('aria-label'),kind:art.dataset.iconKind,x:rect.x,y:rect.y,w:rect.width,h:rect.height,iw:r.width,ih:r.height,rx:r.x,font:parseFloat(getComputedStyle(label).fontSize),ariaHidden:art.getAttribute('aria-hidden'),radius:parseFloat(getComputedStyle(art).borderRadius)}}))}
function validate(tiles,width,insets=0){assert.ok(tiles.length>=6);const x=new Set(tiles.map(t=>Math.round(t.x)));assert.equal(x.size,insets?3:4,JSON.stringify({width,tiles}));for(const t of tiles){assert.ok(t.w>=44&&t.h>=44&&t.iw>=44&&t.iw<=59&&Math.abs(t.iw-t.ih)<=1,JSON.stringify(t));assert.ok(t.font>=10&&t.font<=12&&t.radius>=9&&t.ariaHidden==='true');assert.ok(t.rx>=0&&t.rx+t.iw<=width+1);assert.ok(t.rx>=t.x&&t.rx+t.iw<=t.x+t.w+1)}}
async function screenshot(page,name){const path=process.env.STUDY_MOBILE_ICON_SCREENSHOTS;if(path){await mkdir(resolve(path),{recursive:true});await page.screenshot({path:join(resolve(path),name+'.png')})}}
try{
 browser=await chromium.launch({headless:true});context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:1,reducedMotion:'reduce'});const page=await context.newPage();page.setDefaultTimeout(45000);await page.goto(url)
 const search=btn(page,'Spotlight search');await search.waitFor();const createShortcut=btn(page,'Create or manage desktop'),sticky=btn(page,'New sticky file')
 const hidden=async l=>l.evaluate(el=>getComputedStyle(el).clipPath!=='none'&&el.getBoundingClientRect().width<=1)
 assert.ok(await hidden(createShortcut));assert.ok(await hidden(sticky));assert.ok((await search.boundingBox()).width>=44)
 // Existing long-press menu must still create from a visually empty Home.
 const grid=page.locator('#files');await grid.dispatchEvent('pointerdown',{pointerType:'touch',button:0,clientX:20,clientY:200});await menu(page,'New Folder').waitFor();await grid.dispatchEvent('pointerup',{pointerType:'touch',button:0,clientX:20,clientY:200});await menu(page,'New Folder').click()
 let d=page.locator('dialog[open]');await d.locator('input[name=name]').fill('Folder');await d.getByRole('button',{name:'Create',exact:true}).click();await d.waitFor({state:'hidden'})
 await createShortcut.focus();assert.ok((await createShortcut.boundingBox()).width>=44);await search.focus();assert.ok(await hidden(createShortcut))
 const folderId=await btn(page,'Folder — Folder').evaluate(el=>el.closest('[data-file-id]').getAttribute('data-file-id'));await verifyMobileDesktopIconDrag(page,folderId)
 const fixtures=[['Terms File (.terms)','Terms'],['Notes File (.notes)','Notes'],['Concept File (.concept)','Ideas'],['Flowchart File (.flowchart)','Flows'],['Sticky File (.sticky)','Stickies']]
 for(const [type,name] of fixtures)await create(page,type,name)
 for(const width of [320,360,390,430]){await page.setViewportSize({width,height:844});await page.waitForFunction(w=>innerWidth===w,width);const tiles=await rects(grid);validate(tiles,width);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);await screenshot(page,'home-'+width)}
 await page.setViewportSize({width:390,height:844});await btn(page,'Folder — Folder').tap()
 const finder=active(page);await finder.waitFor();await create(page,'Folder','Nested',true)
 for(const [type,name] of fixtures)await create(page,type,name,true)
 const nested=finder.locator('.finder-grid');validate(await rects(nested),390);await screenshot(page,'finder-390')
 assert.ok(await btn(finder,'Create item').isVisible());assert.ok(await finder.getByRole('textbox',{name:'Search this folder'}).isVisible());console.log('MOBILE_ICONS_VERIFIED '+JSON.stringify({widths:[320,360,390,430],squareIcons:true,touchTargets:true,searchOnly:true,focusNew:true,longPressNew:true,finder:true}))
}finally{await context?.close();await browser?.close();server.closeAllConnections?.();await new Promise(ok=>server.close(ok))}
