import {openDesktopActions} from '../desktop-actions-helper.mjs'
/** Native toast / Dynamic Island nonoverlap geometry, isolated synthetic library. */
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile,stat} from 'node:fs/promises'
import {resolve,join,extname} from 'node:path'
import {createRequire} from 'node:module'
const require=createRequire(import.meta.url),{chromium}=require(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const dist=resolve(process.argv[2]||'dist'),prefix='/study-desktop/',mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.wasm':'application/wasm','.woff2':'font/woff2'}
await stat(join(dist,'index.html'));const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://localhost'),leaf=decodeURIComponent(u.pathname.slice(prefix.length))||'index.html';if(req.method!=='GET'||!u.pathname.startsWith(prefix)||leaf.includes('/')||leaf.includes('\\')||leaf==='.'||leaf==='..'){res.writeHead(404);return res.end('not found')}const data=await readFile(join(dist,leaf));res.writeHead(200,{'Content-Type':mime[extname(leaf)]||'application/octet-stream','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'});res.end(data)}catch{if(!res.headersSent)res.writeHead(404);res.end('not found')}})
await new Promise((ok,bad)=>server.listen(0,'127.0.0.1',ok).once('error',bad));const url='http://127.0.0.1:'+server.address().port+prefix

const btn=(page,name)=>page.getByRole('button',{name,exact:true})
const matrix=[{width:1280,height:800,touch:false},{width:320,height:780,touch:true},{width:390,height:844,touch:true},{width:844,height:390,touch:true}]
const cases=[]
async function toast(page,message){
 // Exactly the rendered DOM contract used by store.toast; held only for
 // deterministic geometry tests rather than relying on its 2.45s timeout.
 await page.evaluate(text=>{const el=document.getElementById('toast');el.textContent=text;el.hidden=false},message)
 await page.waitForFunction(()=>Number.parseFloat(document.querySelector('.dynamic-island').style.getPropertyValue('--island-toast-height'))>0&&Number.parseFloat(document.getElementById('toast').style.getPropertyValue('--toast-island-height'))>0)
}
async function hide(page){await page.evaluate(()=>document.getElementById('toast').hidden=true);await page.waitForFunction(()=>!document.querySelector('.dynamic-island').style.getPropertyValue('--island-toast-height')&&!document.getElementById('toast').style.getPropertyValue('--toast-island-height'))}
async function check(page,phase,expanded){
 const d=await page.evaluate(()=>{
  const t=document.getElementById('toast'),i=document.querySelector('.dynamic-island'),p=i.querySelector('.island-pill'),shell=document.getElementById('dock-shell')
  const rect=e=>{const r=e?.getBoundingClientRect();return r?{left:r.left,top:r.top,right:r.right,bottom:r.bottom,width:r.width,height:r.height}:null}
  const pill=rect(p),hit=document.elementFromPoint(pill.left+pill.width/2,pill.top+pill.height/2)
  return{pill, t:rect(t),i:rect(i),dock:rect(shell),safe:[18,12,20,10],viewport:{width:innerWidth,height:innerHeight},role:t.getAttribute('role'),pointer:getComputedStyle(t).pointerEvents,expanded:p.getAttribute('aria-expanded')==='true',hit:!!p.contains(hit)}
 })
 const overlap=(a,b)=>!!(a&&b&&Math.min(a.right,b.right)-Math.max(a.left,b.left)>0.5&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>0.5)
 assert.equal(d.role,'status');assert.equal(d.pointer,'none');assert.equal(d.expanded,expanded,JSON.stringify(d));assert.ok(d.hit,JSON.stringify(d));if(phase!=='Home collapsed taller pill 1280')assert.ok(d.pill.width/d.pill.height>=1.6,'unchanged capsule shape through toast '+JSON.stringify(d))
 assert.ok(d.t.width>0&&d.t.height>0&&d.t.left>=10&&d.t.right<=d.viewport.width-12&&d.t.top>=18&&d.t.bottom<=d.viewport.height-20,JSON.stringify(d))
 assert.ok(!overlap(d.t,d.i),phase+' toast intersects Island '+JSON.stringify(d));if(d.dock)assert.ok(!overlap(d.t,d.dock),phase+' toast intersects Dock '+JSON.stringify(d))
 cases.push({phase,viewport:d.viewport,toast:d.t,island:d.i});console.log('PASS',phase,JSON.stringify(d))
}
try{
 const browser=await chromium.launch({headless:true})
 try{for(const {width,height,touch} of matrix){
  const context=await browser.newContext({viewport:{width,height},hasTouch:touch,isMobile:touch,deviceScaleFactor:1,serviceWorkers:'allow'})
  const page=await context.newPage();page.setDefaultTimeout(60000)
  try{
   await page.goto(url,{waitUntil:'domcontentloaded'});await page.locator('#desktop .finder-desktop[role="region"]').waitFor()
   await page.evaluate(()=>{for(const [k,v] of Object.entries({'--safe-top':'18px','--safe-right':'12px','--safe-bottom':'20px','--safe-left':'10px'}))document.documentElement.style.setProperty(k,v)})
   const island=page.locator('.island-pill'),long='Saved locally. தமிழில் ஒரு குறிப்பும் படங்களும் பாதுகாப்பாகச் சேமிக்கப்பட்டன. '+('Status text for a narrow screen. '.repeat(2))
   await toast(page,'Saved locally.');await check(page,'Home collapsed '+width,false)
   // Actual ResizeObserver updates clearance when a taller pill is rendered.
   // No synthetic geometry or overlap threshold: real viewport, live CSS.
   if(width===1280){
    await page.evaluate(()=>{document.querySelector('.island-pill').style.minHeight='66px'})
    await page.waitForFunction(()=>Number.parseFloat(document.getElementById('toast').style.getPropertyValue('--toast-island-height'))>=66)
    await check(page,'Home collapsed taller pill '+width,false)
    await page.evaluate(()=>{document.querySelector('.island-pill').style.removeProperty('min-height')})
    await page.waitForFunction(()=>Number.parseFloat(document.getElementById('toast').style.getPropertyValue('--toast-island-height'))<66)
    await check(page,'Home collapsed pill restored '+width,false)
   }
   await hide(page)
   await island.click();await toast(page,long);await check(page,'Home expanded '+width,true);await hide(page);await island.click()
   await openDesktopActions(page);await page.getByRole('menuitem',{name:'New Folder',exact:true}).click()
   const dialog=page.locator('dialog[open]');await dialog.locator('input[name=name]').fill('Toast geometry fixture');await btn(dialog,'Create').click();await dialog.waitFor({state:'hidden'})
   const tile=page.locator('#desktop').getByRole('button',{name:/Toast geometry fixture.*Folder/})
   if(touch)await tile.tap();else await tile.dblclick()
   await page.locator('.window.active:not([hidden])').waitFor()
   await toast(page,'Saved locally.');await check(page,'Window collapsed '+width,false);await hide(page)
   await island.click();await toast(page,long);await check(page,'Window expanded '+width,true);await hide(page);await island.click()
   // Home with a minimized retained window exercises the real Dock height.
   await btn(page,'Minimize window').click();await page.waitForFunction(()=>!document.querySelector('.window.active:not([hidden])'))
   await island.click();await toast(page,long);await check(page,'Home retained Dock expanded '+width,true);await hide(page);await island.click()
  }finally{await context.close()}
 }}finally{await browser.close()}
 assert.equal(cases.length,matrix.length*5+2)
 console.log(JSON.stringify({cases,passed:cases.length},null,2))
}finally{await new Promise(resolve=>{server.close(()=>resolve());server.closeAllConnections?.()})}
