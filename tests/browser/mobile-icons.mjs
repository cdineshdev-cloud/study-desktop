import {openDesktopActions} from '../desktop-actions-helper.mjs'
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
 else{await openDesktopActions(page)}
 await menu(page,'New '+type).click()
 const d=page.locator('dialog[open]');await d.locator('input[name=name]').fill(name);await d.getByRole('button',{name:'Create',exact:true}).click();await d.waitFor({state:'hidden'})
 if(type!=='Folder'){const close=active(page).locator('button[aria-label="Close window"]:visible');await close.waitFor();await close.click();await active(page).waitFor({state:withinFinder?'visible':'hidden'})}
}
async function rects(scope){return scope.locator('.file-tile').evaluateAll(els=>els.map(el=>{const rect=el.getBoundingClientRect(),art=el.querySelector('.fileicon'),r=art.getBoundingClientRect(),label=el.querySelector('.file-name');return{label:el.getAttribute('aria-label'),kind:art.dataset.iconKind,x:rect.x,y:rect.y,w:rect.width,h:rect.height,iw:r.width,ih:r.height,rx:r.x,font:parseFloat(getComputedStyle(label).fontSize),ariaHidden:art.getAttribute('aria-hidden'),radius:parseFloat(getComputedStyle(art).borderRadius)}}))}
function validate(tiles,width,insets=0){assert.ok(tiles.length>=6);const x=new Set(tiles.map(t=>Math.round(t.x)));assert.equal(x.size,insets?3:4,JSON.stringify({width,tiles}));for(const t of tiles){assert.ok(t.w>=44&&t.h>=44&&t.iw>=44&&t.iw<=59&&Math.abs(t.iw-t.ih)<=1,JSON.stringify(t));assert.ok(t.font>=10&&t.font<=12&&t.radius>=9&&t.ariaHidden==='true');assert.ok(t.rx>=0&&t.rx+t.iw<=width+1);assert.ok(t.rx>=t.x&&t.rx+t.iw<=t.x+t.w+1)}}
// A newly created file is selected. Its normal center tap must reach the
// file, not its sibling context-action button; the action is independently
// usable at 44px when intentionally keyboard focused.
async function selectedHit(tile){
 await tile.waitFor();assert.equal(await tile.getAttribute('aria-pressed'),'true','fixture must be selected')
 const action=tile.locator('xpath=../button[contains(@class,"file-actions")]')
 const center=el=>{const r=el.getBoundingClientRect(),hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return {ok:!!hit&&(el===hit||el.contains(hit)),x:r.x,y:r.y,w:r.width,h:r.height,hit:hit?.getAttribute('aria-label')}}
 assert.equal(await action.evaluate(el=>getComputedStyle(el).pointerEvents),'none','selection must not enable overlaid action')
 assert.ok((await tile.evaluate(center)).ok,'selected tile center hit belongs to file')
 await action.focus()
 assert.equal(await action.evaluate(el=>getComputedStyle(el).pointerEvents),'auto');const focused=await action.evaluate(center);assert.ok(focused.ok&&focused.w>=44&&focused.h>=44,JSON.stringify(focused))
 await tile.focus();assert.equal(await action.evaluate(el=>getComputedStyle(el).pointerEvents),'none');assert.ok((await tile.evaluate(center)).ok,'file tap restored after action keyboard focus')
}
async function holdFile(page,tile){
 const rect=await tile.boundingBox();assert.ok(rect)
 const cdp=await page.context().newCDPSession(page)
 try{const x=rect.x+rect.width/2,y=rect.y+rect.height/2;await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});await page.waitForTimeout(560);await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})
 let popup=page.getByRole('menu',{name:'File actions'});await popup.waitFor({state:'visible'});await popup.getByRole('menuitem',{name:'Rename',exact:true}).waitFor();await page.keyboard.press('Escape');await popup.waitFor({state:'hidden'})
 }finally{await cdp.detach()}
}
async function screenshot(page,name){const path=process.env.STUDY_MOBILE_ICON_SCREENSHOTS;if(path){await mkdir(resolve(path),{recursive:true});await page.screenshot({path:join(resolve(path),name+'.png')})}}
try{
 browser=await chromium.launch({headless:true});context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:1,reducedMotion:'reduce'});const page=await context.newPage();page.setDefaultTimeout(45000);await page.goto(url)
 const desktop=page.locator('#desktop .finder-desktop[role="region"]');await desktop.waitFor()
 assert.equal(await page.locator('.desktop-actions').isVisible(),false);assert.equal(await page.locator('.desktop-actions button').count(),0);assert.equal(await page.getByRole('button',{name:'Spotlight search',exact:true}).count(),0);await page.locator('.desktop-creation-hint').waitFor()
 assert.equal(await page.getByRole('main').count(),1);assert.equal(await page.getByRole('heading',{name:'Study Desktop',level:1,exact:true}).count(),1)
 // Existing long-press menu must still create from a visually empty Home.
 const grid=page.locator('#files');const point=await grid.evaluate(el=>{const r=el.getBoundingClientRect(),x=r.left+20,y=Math.min(r.bottom-20,r.top+120),hit=document.elementFromPoint(x,y);return{x,y,ok:!!hit&&el.contains(hit)&&!hit.closest('[data-file-id]')}});assert.ok(point.ok,JSON.stringify(point))
 const cdp=await page.context().newCDPSession(page);try{await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:point.x,y:point.y}]});await menu(page,'New Folder').waitFor();await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})}finally{await cdp.detach()}
 await menu(page,'Search all').waitFor();await menu(page,'Search all').tap()
 await page.getByRole('dialog',{name:'Spotlight'}).waitFor();await page.keyboard.press('Escape');await page.getByRole('dialog',{name:'Spotlight'}).waitFor({state:'hidden'})
 const hold=await page.context().newCDPSession(page);try{await hold.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:point.x,y:point.y}]});await menu(page,'New Folder').waitFor();await hold.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})}finally{await hold.detach()}
 await menu(page,'New Folder').waitFor();await menu(page,'New Folder').tap()
 let d=page.locator('dialog[open]');await d.locator('input[name=name]').fill('Folder');await d.getByRole('button',{name:'Create',exact:true}).click();await d.waitFor({state:'hidden'})
 await openDesktopActions(page);await menu(page,'New Folder').waitFor();await page.keyboard.press('Escape');await desktop.focus();assert.equal(await page.locator('.desktop-creation-hint').count(),0)
 const folderId=await btn(page,'Folder — Folder').evaluate(el=>el.closest('[data-file-id]').getAttribute('data-file-id'));await verifyMobileDesktopIconDrag(page,folderId)
 await page.setViewportSize({width:320,height:844});await page.waitForFunction(()=>innerWidth===320)
 await create(page,'Folder','Tap fixture');const selected=btn(page,'Tap fixture — Folder');await selectedHit(selected);await selected.tap()
 await page.waitForFunction(()=>document.querySelector('.window.active:not([hidden])')?.getAttribute('aria-label')==='Tap fixture')
 await active(page).locator('header button[aria-label="Close window"]:visible').click();await active(page).waitFor({state:'hidden'})
 await holdFile(page,selected)
 
 const fixtures=[['Terms File (.terms)','Terms'],['Notes File (.notes)','Notes'],['Concept File (.concept)','Ideas'],['Flowchart File (.flowchart)','Flows'],['Sticky File (.sticky)','Stickies']]
 for(const [type,name] of fixtures)await create(page,type,name)
 for(const width of [320,360,390,430]){await page.setViewportSize({width,height:844});await page.waitForFunction(w=>innerWidth===w,width);const tiles=await rects(grid);validate(tiles,width);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);await screenshot(page,'home-'+width)}
 await page.setViewportSize({width:390,height:844});await btn(page,'Folder — Folder').tap()
 const finder=active(page);await finder.waitFor();await create(page,'Folder','Nested',true)
 const selectedNested=btn(finder,'Nested — Folder');await selectedHit(selectedNested);await selectedNested.tap()
 await page.waitForFunction(()=>document.querySelector('.window.active:not([hidden])')?.getAttribute('aria-label')==='Nested')
 await finder.locator('header button[aria-label="Back"]:visible').click();await page.waitForFunction(()=>document.querySelector('.window.active:not([hidden])')?.getAttribute('aria-label')==='Folder')
 
 for(const [type,name] of fixtures)await create(page,type,name,true)
 const nested=finder.locator('.finder-grid');validate(await rects(nested),390);await screenshot(page,'finder-390')
 assert.ok(await btn(finder,'Create item').isVisible());assert.ok(await finder.getByRole('textbox',{name:'Search this folder'}).isVisible());console.log('MOBILE_ICONS_VERIFIED '+JSON.stringify({widths:[320,360,390,430],squareIcons:true,touchTargets:true,selectedFileTap:true,focusedAction44:true,longPressFileActions:true,searchOnly:true,focusNew:true,longPressNew:true,finder:true}))
}finally{await context?.close();await browser?.close();server.closeAllConnections?.();await new Promise(ok=>server.close(ok))}
