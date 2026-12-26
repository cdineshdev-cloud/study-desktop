/** Native browser interaction with a disposable synthetic install event.
 * The operating system installation UI is intentionally not automated. */
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile,stat} from 'node:fs/promises'
import {resolve,join,extname} from 'node:path'
import {createRequire} from 'node:module'
const require=createRequire(import.meta.url),{chromium}=require(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const dist=resolve(process.argv[2]||'dist')
const mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.wasm':'application/wasm','.woff2':'font/woff2'}
await stat(join(dist,'index.html'))
const server=createServer(async(req,res)=>{try{const leaf=decodeURIComponent(new URL(req.url,'http://localhost').pathname.slice(1))||'index.html';if(req.method!=='GET'||leaf.includes('/')||leaf.includes('\\')||leaf==='.'||leaf==='..'){res.writeHead(404);return res.end()}const data=await readFile(join(dist,leaf));res.writeHead(200,{'Content-Type':mime[extname(leaf)]||'application/octet-stream','Cache-Control':'no-cache'});res.end(data)}catch{if(!res.headersSent)res.writeHead(404);res.end()}})
await new Promise((ok,bad)=>server.listen(0,'127.0.0.1',ok).once('error',bad))
const url='http://127.0.0.1:'+server.address().port+'/'
let browser
try{
 browser=await chromium.launch({headless:true})
 for(const mode of ['desktop','narrow-desktop','android-guide','android-prompt','ios-guide','installed','android-installed']){
  const touch=!mode.includes('desktop'),ios=mode==='ios-guide'
  const context=await browser.newContext({viewport:{width:mode==='desktop'?1280:mode==='android-guide'?320:390,height:844},hasTouch:touch,isMobile:touch,...(ios?{userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1'}:{})})
  await context.addInitScript(({installed,androidInstalled,androidGuide})=>{
   window.promptCalls=0;window.nativePromptObserved=false
   if(installed)Object.defineProperty(navigator,'standalone',{value:true})
   if(androidInstalled||androidGuide){
    const original=window.matchMedia.bind(window),modes=new Map();let display=androidInstalled?'fullscreen':'browser'
    window.matchMedia=condition=>{const mode=/^\(display-mode: ([a-z-]+)\)$/.exec(condition)?.[1];if(!mode)return original(condition);if(!modes.has(mode)){const m=new EventTarget();Object.defineProperty(m,'matches',{get:()=>display===mode});Object.defineProperty(m,'media',{value:condition});modes.set(mode,m)}return modes.get(mode)}
    window.setFixtureDisplay=next=>{display=next;for(const m of modes.values())m.dispatchEvent(new Event('change'))}
   }
   // Don't actually display a system installation dialog in CI. Observe
   // genuine event availability separately from the deterministic API test.
   window.addEventListener('beforeinstallprompt',e=>{if(e.isTrusted){window.nativePromptObserved=true;e.preventDefault();e.stopImmediatePropagation()}},true)
  },{installed:mode==='installed',androidInstalled:mode==='android-installed',androidGuide:mode==='android-guide'})
  const page=await context.newPage();page.setDefaultTimeout(10000);await page.goto(url)
  const desktop=page.locator('#desktop');await desktop.getByRole('button',{name:'Settings',exact:true}).waitFor()
  const install=desktop.getByRole('button',{name:'Install App',exact:true})
  const visible=touch&&mode!=='installed'&&mode!=='android-installed'
  assert.equal(await install.count(),visible?1:0,mode)
  if(mode==='android-installed'){
   for(const display of ['standalone','fullscreen','minimal-ui','standalone']){await page.evaluate(v=>window.setFixtureDisplay(v),display);await install.waitFor({state:'detached'})}
  }else if(mode==='android-guide'){
   await page.evaluate(()=>window.setFixtureDisplay('fullscreen'));await install.waitFor({state:'detached'});await page.evaluate(()=>window.setFixtureDisplay('browser'));await install.waitFor({state:'visible'})
  }
  const grid=desktop.locator('#files')
  // Actual stationary touch hold (not a synthetic contextmenu event).
  if(touch){const point=await grid.evaluate(el=>{const r=el.getBoundingClientRect();return {x:r.left+20,y:Math.min(r.bottom-20,r.top+120)}});const cdp=await context.newCDPSession(page);try{await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});await page.getByRole('menuitem',{name:'New Folder',exact:true}).waitFor();await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})}finally{await cdp.detach()}}
  else await grid.click({button:'right',position:{x:20,y:20}})
  const menu=page.getByRole('menuitem',{name:'Install App',exact:true})
  assert.equal(await menu.count(),visible?1:0,mode+' Home action')
  if(!visible){await context.close();continue}
  const box=await install.boundingBox();assert.ok(box&&box.width>=44&&box.height>=44)
  const island=await page.locator('.dynamic-island').boundingBox();assert.ok(!island||box.x+box.width<=island.x||box.y+box.height<=island.y||box.y>=island.y+island.height,'Install action must not overlap collapsed island')
  if(mode==='android-prompt'){
   await page.keyboard.press('Escape')
   assert.equal(await page.evaluate(()=>{
    const e=new Event('beforeinstallprompt',{cancelable:true});e.prompt=async()=>{window.promptCalls++;window.promptActivation=navigator.userActivation.isActive};e.userChoice=Promise.resolve({outcome:'dismissed'});return !window.dispatchEvent(e)
   }),true)
   assert.equal(await page.evaluate(()=>window.promptCalls),0)
   await install.tap()
   await page.waitForFunction(()=>window.promptCalls===1)
   assert.equal(await page.evaluate(()=>window.promptActivation),true)
   assert.equal(await page.getByRole('dialog',{name:'Install App',exact:true}).count(),0)
   // The deferred event was consumed. Subsequent user action offers guidance.
   await install.tap();await page.getByRole('dialog',{name:'Install App',exact:true}).waitFor()
   await page.getByRole('dialog',{name:'Install App',exact:true}).getByRole('button',{name:'Close dialog'}).click()
   await page.evaluate(()=>window.dispatchEvent(new Event('appinstalled')))
   await install.waitFor({state:'detached'})
  }else{
   await menu.tap()
   const dialog=page.getByRole('dialog',{name:'Install App',exact:true});await dialog.waitFor()
   assert.match(await dialog.innerText(),ios?/Safari.*Share/s:/browser menu.*Install app/s)
   assert.equal(await page.evaluate(()=>window.promptCalls),0)
   await dialog.getByRole('button',{name:'Close dialog'}).click()
  }
  console.log('INSTALL_APP '+JSON.stringify({mode,visible,geometry:box,nativePromptObserved:await page.evaluate(()=>window.nativePromptObserved)}))
  await context.close()
 }
 console.log('INSTALL_APP PASS: coarse/touch desktop, narrow fine pointer, installed, guide and deferred prompt user gesture')
}finally{await browser?.close();await new Promise(ok=>server.close(ok))}
