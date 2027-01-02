/** Native Chromium verifies actual theme changes and first-paint bootstrap.
 * OS chrome pixels are outside headless browser and are NOT claimed tested. */
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile,stat,mkdir} from 'node:fs/promises'
import {resolve,join,extname} from 'node:path'
import {createRequire} from 'node:module'
import {openDesktopActions,openSettingsTile,closeSettingsWindow,openNewFiles} from '../desktop-actions-helper.mjs'
const require=createRequire(import.meta.url),{chromium}=require(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const dist=resolve(process.argv[2]||'dist'),prefix='/study-desktop/',mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.wasm':'application/wasm','.woff2':'font/woff2'}
await stat(join(dist,'index.html'));const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://localhost'),leaf=decodeURIComponent(u.pathname.slice(prefix.length))||'index.html';if(req.method!=='GET'||!u.pathname.startsWith(prefix)||leaf.includes('/')||leaf.includes('\\')||leaf==='.'||leaf==='..'){res.writeHead(404);return res.end('not found')}const data=await readFile(join(dist,leaf));res.writeHead(200,{'Content-Type':mime[extname(leaf)]||'application/octet-stream','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'});res.end(data)}catch{if(!res.headersSent)res.writeHead(404);res.end('not found')}})
await new Promise((ok,bad)=>server.listen(0,'127.0.0.1',ok).once('error',bad));const url='http://127.0.0.1:'+server.address().port+prefix

const btn=(scope,name)=>scope.getByRole('button',{name,exact:true})
const active=page=>page.locator('.window.active:not([hidden])')
const ready=page=>page.locator('#desktop .finder-desktop[role="region"]').waitFor()
const shot=async(page,name)=>{if(process.env.STUDY_DOCK_LABEL_SCREENSHOTS){const dir=resolve(process.env.STUDY_DOCK_LABEL_SCREENSHOTS);await mkdir(dir,{recursive:true});await page.screenshot({path:join(dir,name+'.png')})}}
async function create(page,scope,type,name){
 if(scope===page)await openDesktopActions(page);else await btn(scope,'Create item').click()
 await page.getByRole('menuitem',{name:await openNewFiles(page,'New '+type),exact:true}).click()
 const d=page.locator('dialog[open]');await d.locator('input[name=name]').fill(name);await btn(d,'Create').click();await d.waitFor({state:'hidden'})
}
async function named(page,name){await page.waitForFunction(n=>document.querySelector('.window.active:not([hidden])')?.getAttribute('aria-label')===n,name);return active(page)}
const close=async(win)=>{const key=await win.getAttribute('data-win');await btn(win,'Close window').click();await win.page().locator('[data-win='+JSON.stringify(key)+']').waitFor({state:'detached'})}
const openTile=async(scope,label,touch)=>{const b=btn(scope,label);if(touch)await b.tap();else await b.dblclick()}

let browser,context
const dock=page=>page.locator('#dock')
const home=page=>btn(page.locator('#dock-shell'),'Show desktop')
async function reveal(page){if(!await dock(page).isVisible())await btn(page.locator('#dock-shell'),'Show open windows').click();await dock(page).waitFor({state:'visible'})}
async function showDesk(page){await reveal(page);await home(page).click();await page.waitForFunction(()=>!document.querySelector('.window.active:not([hidden])'))}
async function onDesktop(page,name,touch){const b=btn(page,name+' — Folder');if(touch)await b.tap();else await b.dblclick();return named(page,name)}
async function createFolder(page,name,touch){await create(page,page,'Folder',name);return onDesktop(page,name,touch)}
async function geometry(page){return page.locator('#dock-shell').evaluate(shell=>{
 const rect=n=>{const r=n.getBoundingClientRect();return{x:r.x,y:r.y,w:r.width,h:r.height,right:r.right,bottom:r.bottom}}
 const row=shell.querySelector('.dock-items'),buttons=[...row.querySelectorAll('.dock-window')]
 const rowStyle=getComputedStyle(row);return{shell:rect(shell),row:rect(row),scroll:row.scrollWidth,client:row.clientWidth,gap:parseFloat(rowStyle.columnGap),paddingX:parseFloat(rowStyle.paddingLeft)+parseFloat(rowStyle.paddingRight),items:buttons.map(b=>{
  const label=b.querySelector('.dock-label'),icon=b.querySelector('.fileicon,.dock-system-icon,[class$="-art"]'),l=getComputedStyle(label),p=getComputedStyle(b,'::after')
  return{name:label.textContent,label:rect(label),display:l.display,ellipsis:l.textOverflow,overflow:l.overflow,font:l.fontSize,icon:rect(icon),button:rect(b),description:b.getAttribute('aria-description'),dot:p.backgroundColor,dotX:parseFloat(p.left),dotWidth:parseFloat(p.width),aria:b.getAttribute('aria-label'),current:b.getAttribute('aria-current'),key:b.getAttribute('data-dock-key')}
 }),viewport:{w:innerWidth,h:innerHeight},mobile:shell.classList.contains('mobile-dock'),shortcuts:rect(document.querySelector('.desktop-system-shortcuts')),island:rect(document.querySelector('.island-pill'))}
})}
try{
 browser=await chromium.launch({headless:true})
 for(const width of [1024,1366,1920,320,390,651,820]){
  const touch=width<=390;context=await browser.newContext({viewport:{width,height:width===320?640:900},isMobile:touch,hasTouch:touch,reducedMotion:'reduce',serviceWorkers:'allow'})
  const page=await context.newPage();page.setDefaultTimeout(45000);const errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(url);await ready(page);if(touch||width<900)assert.equal(await page.locator('#dock-shell:visible').count(),0,'No open windows must hide Dock on mobile/narrow');else assert.equal(await page.locator('#dock-shell .dock-window').count(),0,'No open window icons when 0 windows are open')
  let win=await createFolder(page,'Alpha',touch);await create(page,win,'Terms File (.terms)','Same long தமிழ் file name for truncation');win=await named(page,'Same long தமிழ் file name for truncation.terms');await showDesk(page)
  win=await createFolder(page,'Beta',touch);await create(page,win,'Terms File (.terms)','Same long தமிழ் file name for truncation');win=await named(page,'Same long தமிழ் file name for truncation.terms');await showDesk(page)
  for(const n of (width===1024?['Study','Coursework','Reading','Projects','Long title தமிழ் sample for Dock recognition','Practice','Review','Timeline']:['Practice','Review'])){win=await createFolder(page,n,touch);await showDesk(page)}
  if(width===651||width===820){
   // Actual show-desktop hit proof at the non-mobile boundary. The six
   // shortcut labels must remain contained and a usable Dock lane remains.
   await reveal(page);await page.evaluate(async()=>{await document.fonts.ready;await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))})
   const shortcuts=await page.locator('.desktop-system-shortcuts').evaluate(strip=>{
    const box=e=>{const r=e.getBoundingClientRect();return{x:r.x,y:r.y,w:r.width,h:r.height,right:r.right,bottom:r.bottom}}
    const dock=box(document.querySelector('#dock-shell')),row=box(strip),buttons=[...strip.querySelectorAll('button')].map(b=>{
     const bounds=box(b),labelEl=b.lastElementChild,label=box(labelEl),art=box(b.firstElementChild),hit=document.elementFromPoint(bounds.x+bounds.w/2,bounds.y+bounds.h/2),style=getComputedStyle(labelEl)
     const range=document.createRange();range.selectNodeContents(labelEl);const textRects=[...range.getClientRects()].filter(r=>r.width>0).map(r=>({x:r.x,right:r.right,w:r.width}))
     return{name:b.getAttribute('aria-label'),bounds,label,art,textRects,font:style.fontFamily,fontSize:style.fontSize,labelScroll:labelEl.scrollWidth,labelClient:labelEl.clientWidth,hit:!!hit&&b.contains(hit)}
    })
    return {row,dock,buttons,visibleDockWidth:document.querySelector('.dock-items').clientWidth}
   })
   assert.deepEqual(shortcuts.buttons.map(b=>b.name),['Trash','Settings','Shortcuts','Flowchart Documentation','Favourites','Pod'])
   assert.ok(shortcuts.row.right<=shortcuts.dock.x-4&&shortcuts.visibleDockWidth>=120,JSON.stringify({width,shortcuts}))
   console.log('SIX_SYSTEM_DOCK_NARROW_NATIVE '+JSON.stringify({width,shortcuts}))
   assert.ok(shortcuts.buttons.every((b,i)=>b.bounds.w>=44&&b.bounds.h>=44&&b.hit&&b.label.x>=b.bounds.x-.5&&b.label.right<=b.bounds.right+.5&&b.textRects.length&&b.textRects.every(r=>r.x>=b.bounds.x-.5&&r.right<=b.bounds.right+.5)&&Math.abs(b.art.w-shortcuts.buttons[0].art.w)<.1&&Math.abs(b.art.h-shortcuts.buttons[0].art.h)<.1&&Math.abs(b.bounds.y-shortcuts.buttons[0].bounds.y)<.1&&(i===0||b.bounds.x>=shortcuts.buttons[i-1].bounds.right-.1)),JSON.stringify({width,shortcuts}))
   if(width===651){const b=shortcuts.buttons.find(b=>b.name==='Favourites');assert.ok(b.bounds.w>=76&&b.bounds.w-Math.max(...b.textRects.map(r=>r.w))>=2,JSON.stringify({width,b}))}
   else assert.ok(shortcuts.buttons.every(b=>Math.abs(b.bounds.w-shortcuts.buttons[0].bounds.w)<.1),JSON.stringify({width,shortcuts}))
  }
  const betaDuplicate=btn(dock(page),'Show Same long தமிழ் file name for truncation.terms').nth(1)
  await betaDuplicate.scrollIntoViewIfNeeded();if(touch)await betaDuplicate.tap();else await betaDuplicate.click();win=await named(page,'Same long தமிழ் file name for truncation.terms');const before=await win.boundingBox()
  await reveal(page);const g=await geometry(page)
  assert.equal(g.mobile,touch);assert.ok(g.shell.x>=-1&&g.shell.right<=width+1&&g.shell.bottom<=g.viewport.h+1&&g.shell.h<=60,JSON.stringify(g))
  assert.ok(g.shortcuts.bottom<=g.shell.y+1||g.shortcuts.right<=g.shell.x-4,JSON.stringify({width,shortcuts:g.shortcuts,dock:g.shell}));assert.ok(g.island.bottom<=g.shell.y+1||g.island.right<=g.shell.x||g.island.x>=g.shell.right,JSON.stringify(g))
  assert.deepEqual(await win.boundingBox(),before);assert.equal(g.items.length,width===1024?12:6);assert.equal(g.items.filter(i=>i.current==='true').length,1);assert.equal(await page.locator('section[data-win]').count(),g.items.length,'Exactly one Dock item per retained window');assert.equal(new Set(g.items.map(i=>JSON.stringify([i.aria,i.description]))).size,g.items.length,'Fixture-specific duplicate titles retain distinct path identity')
  for(const i of g.items){assert.ok(i.button.h>=44&&i.button.h<=45,JSON.stringify(i));assert.equal(i.display,'none');assert.equal(i.label.w,0);assert.equal(i.label.h,0);assert.equal(i.button.w,44);assert.equal(i.icon.w,32);assert.equal(i.icon.h,32);assert.equal(i.aria,'Show '+i.name);assert.ok(Math.abs(i.dotX+i.dotWidth/2-i.button.w/2)<=1,JSON.stringify(i));if(i.current==='true')assert.ok(i.dotWidth>=4&&i.dot!=='transparent',JSON.stringify(i))}
  if(!touch){const visibleTip=page.locator('.dock-tooltip');if(await visibleTip.isVisible()){const t=await visibleTip.boundingBox(),i=await page.locator('.island-pill').boundingBox();assert.ok(t.x+t.width<=i.x||i.x+i.width<=t.x||t.y+t.height<=i.y||i.y+i.height<=t.y,JSON.stringify({tooltip:t,island:i}))}}
  await shot(page,'compact-dock-'+width);if(!touch){
   assert.equal(g.items.filter(i=>i.description.endsWith('Desktop / Alpha')).length,1);assert.equal(g.items.filter(i=>i.description.endsWith('Desktop / Beta')).length,1)
   const requiredExtent=g.items.reduce((sum,item)=>sum+item.button.w,0)+Math.max(0,g.items.length-1)*g.gap+g.paddingX;const overflow=requiredExtent>g.client+.5;assert.equal(g.scroll>g.client,overflow,JSON.stringify({width,requiredExtent,g}));assert.ok(Math.abs(g.scroll-Math.max(g.client,requiredExtent))<=2,JSON.stringify({width,requiredExtent,g}));if(overflow){const tail=dock(page).locator('.dock-window').last();await tail.focus();assert.ok(await tail.evaluate(el=>{const r=el.getBoundingClientRect(),b=el.closest('.dock-items').getBoundingClientRect();return r.left>=b.left-1&&r.right<=b.right+1}));await page.mouse.move(0,0)}
   const first=btn(dock(page),'Show Same long தமிழ் file name for truncation.terms').first();await first.scrollIntoViewIfNeeded();await first.hover();const tip=page.locator('.dock-tooltip');await tip.waitFor();assert.match(await tip.innerText(),/Desktop \/ Alpha$/)
   await first.click({button:'right'});const menu=page.getByRole('menu',{name:'Window actions for Same long தமிழ் file name for truncation.terms'});await menu.waitFor();await menu.getByRole('menuitem',{name:'Restore window',exact:true}).click();await reveal(page);await first.scrollIntoViewIfNeeded();await first.focus();await page.keyboard.press('Shift+F10');await menu.waitFor();await page.keyboard.press('Escape');await menu.waitFor({state:'hidden'})
   await reveal(page);await first.scrollIntoViewIfNeeded();await first.focus()
   // Hold the next paint frame to reproduce a user's fast second keyboard action.
   await page.evaluate(()=>{const original=window.requestAnimationFrame,queue=[];window.__dockRace={original,queue};window.requestAnimationFrame=cb=>{queue.push(cb);return -queue.length}})
   await page.keyboard.press('Enter');win=await named(page,'Same long தமிழ் file name for truncation.terms')
   assert.ok(await win.locator(':scope>header').evaluate(el=>document.activeElement===el),'Keyboard activation should focus the active window immediately')
   await first.focus();const race=await first.evaluate(el=>{const before=document.activeElement?.getAttribute('aria-label'),{original,queue}=window.__dockRace;window.requestAnimationFrame=original;delete window.__dockRace;for(const cb of queue)cb(performance.now());return{before,after:document.activeElement?.getAttribute('aria-label'),afterTag:document.activeElement?.tagName,queued:queue.length,retained:document.activeElement===el}})
   console.log('DOCK_FOCUS_RACE',JSON.stringify(race));assert.ok(race.retained,'Delayed window focus stole newer deliberate Dock focus')
   await reveal(page);assert.equal(await first.getAttribute('aria-current'),'true');await first.focus();await page.keyboard.press('Shift+F10');await menu.waitFor();await menu.getByRole('menuitem',{name:'Close window',exact:true}).click();await page.waitForFunction(()=>document.querySelectorAll('#dock [aria-label="Show Same long தமிழ் file name for truncation.terms"]').length===1)
   await reveal(page);assert.equal(await btn(dock(page),'Show Same long தமிழ் file name for truncation.terms').count(),1)
  }else{await btn(page.locator('#dock-shell'),'Hide open windows').tap();await dock(page).waitFor({state:'hidden'});assert.deepEqual(await win.boundingBox(),before)}
  assert.deepEqual(errors,[]);console.log('DOCK_LABEL_NATIVE '+JSON.stringify({width,touch,geometry:g}));await context.close();context=undefined
 }
 console.log('DOCK_LABEL_NATIVE_PASS')
}finally{await context?.close();await browser?.close();server.closeAllConnections?.();await new Promise(ok=>server.close(ok))}
