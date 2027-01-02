import {openDesktopActions} from '../desktop-actions-helper.mjs'
/** Native tablet touch opens a folder on pointerup. WebKit may then dispatch
 * compatibility mouse events at the new window's Close button. Keep that
 * window open while preserving genuinely new mouse/touch/keyboard gestures. */
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile,stat} from 'node:fs/promises'
import {resolve,join,extname} from 'node:path'
import {createRequire} from 'node:module'
const require=createRequire(import.meta.url)
const playwright=require(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const engine=process.env.STUDY_TOUCH_ENGINE||'webkit'
assert.ok(['chromium','firefox','webkit'].includes(engine))
const dist=resolve(process.argv[2]||'dist'),prefix='/study-desktop/',mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.wasm':'application/wasm','.woff2':'font/woff2'}
await stat(join(dist,'index.html'))
const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://localhost'),leaf=decodeURIComponent(u.pathname.slice(prefix.length))||'index.html';if(req.method!=='GET'||!u.pathname.startsWith(prefix)||leaf.includes('/')||leaf.includes('\\')||leaf==='.'||leaf==='..'){res.writeHead(404);return res.end('not found')}const data=await readFile(join(dist,leaf));res.writeHead(200,{'Content-Type':mime[extname(leaf)]||'application/octet-stream','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'});res.end(data)}catch{if(!res.headersSent)res.writeHead(404);res.end('not found')}})
await new Promise((ok,bad)=>server.listen(0,'127.0.0.1',ok).once('error',bad))
const url='http://127.0.0.1:'+server.address().port+prefix
const btn=(scope,name)=>scope.getByRole('button',{name,exact:true})
const active=page=>page.locator('.window.active:not([hidden])')
let browser,context
try{
 browser=await playwright[engine].launch({headless:true})
 context=await browser.newContext({viewport:{width:820,height:1000},...(engine==='firefox'?{}:{isMobile:true}),hasTouch:true,deviceScaleFactor:2,reducedMotion:'reduce'})
 const page=await context.newPage();page.setDefaultTimeout(10000);await page.goto(url)
 await page.locator('#desktop .finder-desktop[role="region"]').waitFor()
 const name='தமிழ் QA Folder 820'
 await openDesktopActions(page);await page.getByRole('menuitem',{name:'New Folder',exact:true}).click()
 const dialog=page.locator('dialog[open]');await dialog.locator('input[name=name]').fill(name);await btn(dialog,'Create').click();await dialog.waitFor({state:'hidden'})
 const tile=btn(page,name+' — Folder')
 await page.evaluate(()=>{
  window.__touchEvents=[]
  for(const type of ['pointerdown','pointerup','mousedown','mouseup','click'])document.addEventListener(type,e=>{
   const target=e.target?.closest?.('button')||e.target
   const item={type:e.type,trusted:e.isTrusted,pointerType:e.pointerType??null,detail:e.detail??null,target:target?.getAttribute?.('aria-label')||target?.tagName,x:e.clientX,y:e.clientY,prevented:false}
   window.__touchEvents.push(item);setTimeout(()=>{item.prevented=e.defaultPrevented},0)
  },true)
 })
 const trace=()=>page.evaluate(()=>window.__touchEvents)
 const clearTrace=()=>page.evaluate(()=>{window.__touchEvents=[]})
 async function open(){
  await tile.tap()
  await page.waitForFunction(n=>document.querySelector('.window.active:not([hidden])')?.getAttribute('aria-label')===n,name)
 }
 async function closed(){await active(page).waitFor({state:'hidden'});await tile.waitFor()}
 // Align the window's Close button directly over the desktop tile center using normal
 // window drag (persisted by Study Desktop) so WebKit's compatibility mouse click
 // lands on Close window regardless of the top-left System App Group padding.
 const tileBox=await tile.boundingBox();assert.ok(tileBox,'Expected folder tile bounding box')
 await open()
 const header=active(page).locator('> header')
 const headerBox=await header.boundingBox();assert.ok(headerBox)
 const closeBox=await btn(active(page),'Close window').boundingBox();assert.ok(closeBox)
 const dx=(tileBox.x+tileBox.width/2)-(closeBox.x+closeBox.width/2)
 const dy=(tileBox.y+tileBox.height/2)-(closeBox.y+closeBox.height/2)
 if(Math.abs(dx)>2||Math.abs(dy)>2){
  const startX=headerBox.x+headerBox.width/2,startY=headerBox.y+headerBox.height/2
  await page.mouse.move(startX,startY);await page.mouse.down();await page.mouse.move(startX+dx,startY+dy,{steps:8});await page.mouse.up()
  await page.waitForTimeout(120)
 }
 await btn(active(page),'Close window').click();await closed()
 await clearTrace()
 await open();await page.waitForTimeout(450)
 const openingEvents=await trace()
 console.log('TOUCH_OPEN_NATIVE '+JSON.stringify({engine,width:820,events:openingEvents,active:await active(page).getAttribute('aria-label')}))
 assert.ok(openingEvents.some(e=>e.trusted&&e.pointerType==='touch'&&e.type==='pointerup'&&e.target===name+' — Folder'),'Actual trusted touch pointerup required')
 assert.equal(await active(page).getAttribute('aria-label'),name,'Compatibility click must not close newly opened folder')
 const ghost=openingEvents.find(e=>e.trusted&&e.type==='click'&&e.pointerType==='mouse'&&e.target==='Close window')
 if(engine==='webkit'){
  assert.ok(ghost,'Expected WebKit compatibility mouse click at the actual overlapping Close control')
  assert.ok(ghost.prevented,'WebKit retargeted compatibility click was not prevented')
  assert.ok(!openingEvents.some((e,i)=>e.type==='pointerdown'&&e.pointerType==='mouse'&&i>openingEvents.findIndex(r=>r.type==='pointerup'&&r.pointerType==='touch')),'Ghost sequence unexpectedly had a new mouse pointerdown')
 }
 const close=btn(active(page),'Close window')
 // New genuine mouse click at the retargeted point, followed by new genuine
 // touch and keyboard activation. None may be mistaken for a ghost click.
 if(ghost){const hit=await page.evaluate(({x,y})=>document.elementFromPoint(x,y)?.closest('button')?.getAttribute('aria-label'),ghost);assert.equal(hit,'Close window');await page.mouse.click(ghost.x,ghost.y)}
 else await close.click()
 await closed()
 await open();await btn(active(page),'Close window').tap();await closed()
 await open();await btn(active(page),'Close window').press('Enter');await closed()
 console.log('TOUCH_ACTIVATION_PASS '+JSON.stringify({engine,width:820,ghostPrevented:ghost?.prevented??null,freshMouse:true,freshTouch:true,keyboard:true}))
}finally{await context?.close();await browser?.close();server.closeAllConnections?.();await new Promise(ok=>server.close(ok))}
