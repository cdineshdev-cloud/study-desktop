/** Opt-in actual Chromium mobile geometry gate. Only synthetic loopback fixture. */
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile,stat,mkdtemp,rm,mkdir} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {resolve,join,extname} from 'node:path'
import {createRequire} from 'node:module'
const require=createRequire(import.meta.url),{chromium}=require(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const dist=resolve(process.argv[2]||'dist'),prefix='/study-desktop/'
await stat(join(dist,'index.html'))
const mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.wasm':'application/wasm','.woff2':'font/woff2'}
const server=createServer(async(req,res)=>{
 try{const u=new URL(req.url,'http://localhost'),leaf=decodeURIComponent(u.pathname.slice(prefix.length))||'index.html';if(req.method!=='GET'||!u.pathname.startsWith(prefix)||leaf.includes('/')||leaf.includes('\\')||['.','..'].includes(leaf)){res.writeHead(404);res.end('not found');return}
  if(leaf==='radial-fixture.html'){res.writeHead(200,{'Content-Type':'text/html'});res.end('<!doctype html><title>Synthetic radial fixture</title>');return}
  const data=await readFile(join(dist,leaf));res.writeHead(200,{'Content-Type':mime[extname(leaf)]||'application/octet-stream','Cache-Control':'no-cache'});res.end(data)
 }catch(e){res.writeHead(e.code==='ENOENT'?404:500);res.end('not found')}
})
await new Promise((resolve,reject)=>server.listen(0,'127.0.0.1',resolve).once('error',reject))
const origin='http://127.0.0.1:'+server.address().port,root=await mkdtemp(join(tmpdir(),'study-radial-mobile-'))
// Deliberately known saved floating rectangle. Mobile CSS fills the
// viewport; the React inline rectangle still fits the saved desktop geometry.
const floating={x:43,y:93,w:340,h:641,max:false}
const expectedFit=(width,height)=>{const w=Math.min(floating.w,width),h=Math.min(floating.h,height);return {x:Math.min(floating.x,width-w),y:Math.min(floating.y,height-h),w,h}}
let context
try{
 context=await chromium.launchPersistentContext(root,{headless:true,isMobile:true,hasTouch:true,viewport:{width:390,height:844},deviceScaleFactor:1})
 const page=context.pages()[0]??await context.newPage()
 await context.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort())
 await page.goto(origin+prefix+'radial-fixture.html')
 await page.evaluate(async floating=>{
  const schema={entries:'id,parentId,type,updated',assets:'id',progress:'id,due',history:'id,card,time',preferences:'id',positions:'id'}
  const r=indexedDB.open('study-desktop',10)
  r.onupgradeneeded=()=>{for(const [table,desc] of Object.entries(schema)){const [key,...indexes]=desc.split(','),store=r.result.createObjectStore(table,{keyPath:key});for(const index of indexes)store.createIndex(index,index)}}
  const db=await new Promise((resolve,reject)=>{r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)})
  const tx=db.transaction(['entries','preferences','positions'],'readwrite');for(let i=0;i<5;i++){const id='radial-'+i;tx.objectStore('entries').put({id,parentId:'',name:'Radial '+i,type:'folder',order:i,updated:i});tx.objectStore('positions').put({id,...floating})}
  tx.objectStore('preferences').put({id:'prefs',theme:'System',wall:'Lake',custom:'',size:74,gap:12,opacity:94,reduce:true,view:'grid',sort:'Manual',migrated:true})
  await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error)});db.close()
 },floating)
 await page.goto(origin+prefix)
 const btn=(scope,name)=>scope.getByRole('button',{name,exact:true}),dock=page.locator('#dock'),handle=page.locator('#dock-trigger')
 const tap=async(scope,name)=>{const b=btn(scope,name);await b.waitFor({state:'visible',timeout:30000});await b.tap()}
 const show=async()=>{if(!await dock.isVisible()){await handle.tap();await dock.waitFor({state:'visible'})}}
 const swipe=async(dx,dy)=>{const hit=await handle.boundingBox();assert.ok(hit);const start={pointerId:7,pointerType:'touch',isPrimary:true,button:0,clientX:hit.x+hit.width/2,clientY:hit.y+hit.height/2,bubbles:true,cancelable:true};await handle.dispatchEvent('pointerdown',start);await handle.dispatchEvent('pointerup',{...start,clientX:start.clientX+dx,clientY:start.clientY+dy})}
 // Actual browser touch events, including pointer capture, pointerup and any
 // synthesized trailing click (rather than dispatching pointerup alone).
 const cdp=await context.newCDPSession(page)
 const nativeSwipe=async(dx,dy,cancel=false,at=.5)=>{const hit=await handle.boundingBox();assert.ok(hit);const x=hit.x+hit.width*at,y=hit.y+hit.height/2;assert.ok(await handle.evaluate((el,{x,y})=>el.contains(document.elementFromPoint(x,y)),{x,y}),'native gesture hit wrong surface');await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y,id:1}]});for(const fraction of [.35,.7,1])if(dx||dy)await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x+dx*fraction,y:y+dy*fraction,id:1}]});await cdp.send('Input.dispatchTouchEvent',{type:cancel?'touchCancel':'touchEnd',touchPoints:[]})}
 const nativeBandGate=async()=>{const before=await page.locator('.window.active:not([hidden])').getAttribute('data-win'),count=await page.locator('section[data-win]').count()
  for(const at of [.08,.92]){
   await nativeSwipe(0,0,false,at);assert.equal(await dock.isVisible(),false,'edge short tap must not open')
   // Start at a safe vertical point for a 20px downward swipe without
   // leaving the physical viewport. Movement must not activate the tap.
   await nativeSwipe(0,15,false,at);assert.equal(await dock.isVisible(),false,'downward touch must not open')
   await nativeSwipe(0,-55,true,at);assert.equal(await dock.isVisible(),false,'cancelled swipe must not open')
  }
  for(const at of [.08,.5,.92]){await nativeSwipe(0,-55,false,at);await dock.waitFor({state:'visible'});assert.equal(await page.locator('.window.active:not([hidden])').getAttribute('data-win'),before);assert.equal(await page.locator('section[data-win]').count(),count);await tap(page.locator('#dock-shell'),'Hide open windows');await dock.waitFor({state:'hidden'})}
 }
 for(let i=0;i<5;i++){
  await tap(page.locator('#desktop'),'Radial '+i+' — Folder');await page.waitForFunction(n=>document.querySelectorAll('section[data-win]').length===n,i+1);
  if(i<2){const identity=await page.locator('.window.active:not([hidden])').getAttribute('data-win');await nativeSwipe(0,-55,true);assert.equal(await dock.isVisible(),false);await nativeSwipe(0,-55);await dock.waitFor({state:'visible'});await page.waitForTimeout(350);assert.equal(await dock.isVisible(),true,'completed native swipe must not close its own Dock');assert.equal(await page.locator('.window.active:not([hidden])').getAttribute('data-win'),identity);assert.equal(await page.locator('section[data-win]').count(),i+1);await tap(page.locator('#dock-shell'),'Hide open windows');await dock.waitFor({state:'hidden'})}
  if(i===0){
   // A real completed swipe can be followed by a trusted Hide touch with
   // pointerdown/up but no compatibility click (observed in native tests).
   // Repeat that physical target sequence, suppressing only the next
   // synthesized click to reproduce the missing-click case deterministically.
   await nativeSwipe(0,-55);await dock.waitFor({state:'visible'})
   const hide=btn(page.locator('#dock-shell'),'Hide open windows')
   const dragHide=async(cancel)=>{const r=await hide.boundingBox();assert.ok(r);const x=r.x+r.width/2,y=r.y+r.height/2;await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y,id:2}]});await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x-30,y,id:2}]});await cdp.send('Input.dispatchTouchEvent',{type:cancel?'touchCancel':'touchEnd',touchPoints:[]})}
   await dragHide(true);assert.equal(await dock.isVisible(),true,'cancelled touch on Hide must not dismiss')
   await dragHide(false);assert.equal(await dock.isVisible(),true,'moving touch on Hide must not dismiss')
   await page.evaluate(()=>{
    const block=event=>{if(event.detail!==0&&event.target instanceof Element&&event.target.closest('#dock-shell')){event.preventDefault();event.stopImmediatePropagation()}}
    window.addEventListener('click',block,true);window.__finishMissingDockClickFixture=()=>{window.removeEventListener('click',block,true);delete window.__finishMissingDockClickFixture}
   })
   await hide.tap();await dock.waitFor({state:'hidden',timeout:3000})
   await page.evaluate(()=>window.__finishMissingDockClickFixture())
   await page.waitForTimeout(350);assert.equal(await dock.isVisible(),false,'trailing click must not reopen dismissed Dock')
   await show();await hide.focus();await page.keyboard.press('Enter');await dock.waitFor({state:'hidden'})
   await show();const mouse=await hide.boundingBox();assert.ok(mouse);await page.mouse.click(mouse.x+mouse.width/2,mouse.y+mouse.height/2);await dock.waitFor({state:'hidden'})
   console.log('NATIVE_DOCK_DISMISS_MISSING_CLICK_PASS '+JSON.stringify({touch:true,moveNoDismiss:true,cancelNoDismiss:true,keyboard:true,mouse:true}))
  }
  if(i<4){await show();await tap(page.locator('#dock-shell'),'Show desktop')}
 }
 await show();const home=btn(page.locator('#dock-shell'),'Show desktop');await home.focus();await page.keyboard.press('Enter');await page.waitForFunction(()=>!document.querySelector('.window.active:not([hidden])'));assert.equal(await page.locator('section[data-win]').count(),5);await page.waitForFunction(()=>document.activeElement?.classList.contains('dock-window'));assert.equal(await home.count(),0);await tap(dock,'Show Radial 4')
 for(const [width,height] of [[320,568],[390,844],[844,390],[390,220]]){
  await page.setViewportSize({width,height});await handle.waitFor({state:'visible'})
  // Viewport resizing updates CSS immediately and React fitted inline
  // geometry asynchronously. Wait for the known fixture's *new* inline
  // rectangle as well as the actual fullscreen mobile box before measuring.
  await page.waitForFunction(({width,height,fit})=>{const w=document.querySelector('.window.active:not([hidden])');if(!w||innerWidth!==width||innerHeight!==height)return false;const b=w.getBoundingClientRect();return parseFloat(w.style.left)===fit.x&&parseFloat(w.style.top)===fit.y&&parseFloat(w.style.width)===fit.w&&parseFloat(w.style.height)===fit.h&&Math.abs(b.x)<=1&&Math.abs(b.y)<=1&&Math.abs(b.width-width)<=1&&Math.abs(b.height-height)<=1},{width,height,fit:expectedFit(width,height)})
  const hit=await handle.boundingBox();assert.ok(hit.height>=44&&hit.width>=44&&hit.width>=width-13&&hit.x>=0&&hit.y+hit.height<=height+1);assert.equal(await page.locator('.corner-gesture,.corner-switcher,.window-switch-button').count(),0)
  const dash=await handle.locator('.dock-handle-dash').boundingBox();assert.ok(dash.width>=39&&dash.width<=41&&dash.height<=5);assert.ok(Math.abs((dash.x+dash.width/2)-width/2)<=1);await nativeBandGate()
  const geometry=()=>page.locator('.window.active:not([hidden])').evaluate(w=>{const b=w.getBoundingClientRect();return {win:w.dataset.win,entry:w.dataset.entryId,style:w.getAttribute('style'),box:{x:b.x,y:b.y,w:b.width,h:b.height}}})
  // On ordinary portrait/landscape Finder layouts, keep the path and item
  // count independent of the app's floating UI, with no reveal-induced jump.
  // At 220px the existing short-height Finder scrolls instead; its controls
  // remain tested below without assuming simultaneous visibility.
  const finderChrome=()=>page.locator('.window.active:not([hidden])').evaluate(w=>{
   const rect=el=>{const r=el.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height,right:r.right,bottom:r.bottom,cy:r.top+r.height/2}}
   const shell=document.querySelector('#dock-shell'),nav=shell.querySelector('#dock:not([hidden])'),controls=nav?[shell.querySelector('.dock-shell-actions button'),...nav.querySelectorAll('.dock-window'),shell.querySelector('.dock-dismiss')].filter(Boolean).map(rect):[]
   return {path:rect(w.querySelector('.finder-path-bar')),footer:rect(w.querySelector('.finder-window>footer')),shell:rect(shell),pill:rect(document.querySelector('.island-pill')),controls,direction:getComputedStyle(shell).flexDirection}
  })
  const closedChrome=await finderChrome()
  if(height>=331){assert.ok(closedChrome.footer.bottom<=closedChrome.shell.y-1,'collapsed Dock intersects Finder count '+JSON.stringify(closedChrome));assert.ok(closedChrome.pill.bottom<=closedChrome.path.y-1,'Island intersects Finder path '+JSON.stringify(closedChrome))}
  const previous=await geometry();await swipe(0,-56);await dock.waitFor({state:'visible'});assert.equal(await handle.count(),0)
  const openedChrome=await finderChrome()
  assert.equal(openedChrome.direction,'row')
  assert.ok(openedChrome.shell.h<=64&&openedChrome.controls.length===7,JSON.stringify(openedChrome))
  assert.ok(openedChrome.controls.every(c=>c.w>=44&&c.h>=44&&Math.abs(c.cy-openedChrome.controls[0].cy)<=3),'Dock controls must share one 44px row '+JSON.stringify(openedChrome))
  assert.deepEqual(openedChrome.path,closedChrome.path,'Dock reveal moved Finder path')
  assert.deepEqual(openedChrome.footer,closedChrome.footer,'Dock reveal moved Finder item count')
  if(height>=331){assert.ok(openedChrome.footer.bottom<=openedChrome.shell.y-1,'expanded Dock intersects Finder count '+JSON.stringify(openedChrome));assert.ok(openedChrome.pill.bottom<=openedChrome.path.y-1,'expanded Dock moved Island over Finder path '+JSON.stringify(openedChrome))}
  const report=await dock.evaluate(el=>{const b=el.getBoundingClientRect(),items=el.querySelector('.dock-items');return {x:b.x,y:b.y,w:b.width,h:b.height,count:items.querySelectorAll('.dock-window').length,utility:items.querySelectorAll('.dock-desktop').length,scrollWidth:items.scrollWidth,clientWidth:items.clientWidth}})
  assert.equal(report.count,5);assert.equal(report.utility,0);assert.equal(await dock.locator('.dock-items>button').count(),5);const shellBox=await page.locator('#dock-shell').boundingBox();assert.ok(shellBox.x>=-1&&shellBox.y>=-1&&shellBox.x+shellBox.width<=width+1&&shellBox.y+shellBox.height<=height+1,JSON.stringify(shellBox));const utility=btn(page.locator('#dock-shell'),'Show desktop');assert.ok(await utility.evaluate(el=>{const r=el.getBoundingClientRect(),hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return r.width>=44&&r.height>=44&&!!hit&&el.contains(hit)}));assert.ok(report.x>=-1&&report.y>=-1&&report.x+report.w<=width+1&&report.y+report.h<=height+1);assert.deepEqual(await geometry(),previous,'Dock reveal changed active identity, fitted style or actual fullscreen geometry')
  if(process.env.STUDY_MOBILE_DOCK_SCREENSHOTS){const dir=resolve(process.env.STUDY_MOBILE_DOCK_SCREENSHOTS);await mkdir(dir,{recursive:true});await page.screenshot({path:join(dir,'dock-'+width+'x'+height+'.png')})}
  const target=btn(dock,'Show Radial 1');await target.scrollIntoViewIfNeeded();await target.tap();await dock.waitFor({state:'hidden'});await page.waitForFunction(()=>document.querySelector('.window.active')?.getAttribute('aria-label')==='Radial 1')
  await swipe(55,0);await page.waitForFunction(()=>document.querySelector('.window.active')?.getAttribute('aria-label')==='Radial 2')
  await swipe(-55,0);await page.waitForFunction(()=>document.querySelector('.window.active')?.getAttribute('aria-label')==='Radial 1')
  await page.waitForTimeout(540);await show();await page.locator('.window.active header strong').tap();await dock.waitFor({state:'hidden'});console.log(JSON.stringify({width,height,report}))
 }
 // A system window, not just Finder, uses the same safe bottom band.
 await page.setViewportSize({width:390,height:844});await handle.waitFor({state:'visible'});await show();await tap(page.locator('#dock-shell'),'Show desktop');await tap(page.locator('#desktop'),'Settings')
 const settings=page.getByRole('region',{name:'Settings',exact:true});await settings.waitFor();await handle.waitFor({state:'visible'});await nativeBandGate();await btn(settings,'Close window').tap();await settings.waitFor({state:'detached'})
 console.log('PASS actual mobile full-width Dock layout: left/centre/right native swipes at all tested sizes, Settings, safe overlay geometry, guarded edge taps/down/cancel, neighboring switch, outside dismissal')
}finally{await context?.close().catch(()=>{});await new Promise(resolve=>server.close(resolve));await rm(root,{recursive:true,force:true})}
