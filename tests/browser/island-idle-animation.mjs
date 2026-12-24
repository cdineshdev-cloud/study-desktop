/** Native idle face geometry, sparse expressions and accessible preference.
 * Real timer/dirty/export integration also runs in dynamic-island.mjs. */
import {openDesktopActions,openSettingsTile,closeSettingsWindow} from '../desktop-actions-helper.mjs'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile,stat,mkdir} from 'node:fs/promises'
import {resolve,join,extname} from 'node:path'
import {createRequire} from 'node:module'
const require=createRequire(import.meta.url),{chromium}=require(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const dist=resolve(process.argv[2]||'dist'),screens=process.env.STUDY_IDLE_CAT_SCREENSHOTS
const mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.wasm':'application/wasm','.woff2':'font/woff2','.bin':'application/octet-stream'}
await stat(join(dist,'index.html'))
const server=createServer(async(req,res)=>{try{const leaf=decodeURIComponent(new URL(req.url,'http://localhost').pathname.slice(1))||'index.html';if(req.method!=='GET'||leaf.includes('/')||leaf.includes('\\')||leaf==='.'||leaf==='..'){res.writeHead(404);return res.end()}const data=await readFile(join(dist,leaf));res.writeHead(200,{'Content-Type':mime[extname(leaf)]||'application/octet-stream','Cache-Control':'no-cache'});res.end(data)}catch{if(!res.headersSent)res.writeHead(404);res.end()}})
await new Promise((ok,bad)=>server.listen(0,'127.0.0.1',ok).once('error',bad))
const url='http://127.0.0.1:'+server.address().port+'/'
const btn=(scope,name)=>scope.getByRole('button',{name,exact:true})
const snap=async(page,name)=>{if(screens){await mkdir(screens,{recursive:true});await page.screenshot({path:join(screens,name+'.png')})}}
const box=async l=>{const r=await l.boundingBox();assert.ok(r);return r}
let browser
try{
 browser=await chromium.launch({headless:true})
 const context=await browser.newContext({viewport:{width:1280,height:800},reducedMotion:'no-preference'})
 const page=await context.newPage();page.setDefaultTimeout(30000);await page.goto(url)
 const pill=page.locator('.island-pill'),face=pill.locator('.island-idle-cat'),panel=page.getByRole('region',{name:'Activity and focus timer'})
 const key='study-desktop.island-idle-animation.v1'
 await face.waitFor();await page.waitForFunction(()=>document.querySelector('.island-idle-cat')?.dataset.motion==='running')
 assert.equal(await pill.getAttribute('aria-label'),'Dynamic Island: Focus');assert.equal(await face.getAttribute('aria-hidden'),'true')
 const initial=await box(pill),faceBounds=await box(face)
 assert.ok(initial.width/initial.height>=1.6&&faceBounds.width<initial.width&&faceBounds.height<initial.height)
 await face.evaluate(el=>{window.__idleCycle=[el.dataset.expression];window.__idleCycleObserver=new MutationObserver(()=>{const mood=el.dataset.expression;if(mood!==window.__idleCycle.at(-1))window.__idleCycle.push(mood)});window.__idleCycleObserver.observe(el,{attributes:true,attributeFilter:['data-expression']})})
 const seen=[],signatures=new Set()
 const expected=['calm','look-left','look-right','look-up','look-down','curious','surprised','sleepy','wink-left','wink-right','side-eye-left','side-eye-right','glare','thoughtful','shy','sad','smile','content','excited','confused','unimpressed','skeptical','worried','playful','determined','dreamy','laugh','embarrassed','serene','blink']
 assert.equal(expected.length,30);assert.equal(new Set(expected).size,30)
 for(const expression of expected){
  await page.waitForFunction(m=>document.querySelector('.island-idle-cat')?.dataset.expression===m,expression,{timeout:15000})
  assert.deepEqual(await box(pill),initial,'Idle expression must not shift pill geometry')
  seen.push(expression)
  // Distinct path/shape/eye positions, not just data-expression labels.
  const signature=await face.evaluate(el=>el.innerHTML)
  assert.ok(!signatures.has(signature),'Reaction must have distinct authored visible vector geometry: '+expression)
  signatures.add(signature)
  if(expression!=='blink')await snap(page,'idle-desktop-'+expression)
 }
 assert.equal(signatures.size,30);assert.deepEqual(seen,expected)
 await page.waitForFunction(()=>document.querySelector('.island-idle-cat')?.dataset.expression==='calm')
 const actualCycle=await page.evaluate(()=>{window.__idleCycleObserver.disconnect();return window.__idleCycle});assert.deepEqual(actualCycle,[...expected,'calm'],'No duplicate or intervening reaction before complete cycle')
 await page.emulateMedia({reducedMotion:'reduce'})
 await page.waitForFunction(()=>document.querySelector('.island-idle-cat')?.dataset.motion==='paused')
 await page.waitForTimeout(4500);assert.equal(await face.getAttribute('data-expression'),'calm')
 await page.emulateMedia({reducedMotion:'no-preference'})
 // Headless pages may never actually background; explicitly simulate only
 // the browser visibility signal, not application mood/timer state.
 await page.evaluate(()=>{window.__idleHidden=true;Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>window.__idleHidden?'hidden':'visible'});document.dispatchEvent(new Event('visibilitychange'))})
 await page.waitForFunction(()=>document.querySelector('.island-idle-cat')?.dataset.motion==='paused')
 await page.waitForTimeout(4500);assert.equal(await face.getAttribute('data-expression'),'calm')
 await page.evaluate(()=>{delete document.visibilityState;delete window.__idleHidden;document.dispatchEvent(new Event('visibilitychange'))})
 await page.waitForFunction(()=>document.querySelector('.island-idle-cat')?.dataset.motion==='running')
 await pill.click();await panel.waitFor();assert.equal(await face.count(),0)
 const toggle=panel.getByRole('switch',{name:'Idle animation',exact:true});assert.equal(await toggle.getAttribute('aria-checked'),'true');assert.ok((await box(toggle)).height>=44)
 await snap(page,'idle-control-center')
 await toggle.focus();await toggle.press('Space');assert.equal(await toggle.getAttribute('aria-checked'),'false')
 await pill.click();await panel.waitFor({state:'hidden'});assert.equal(await face.count(),0);assert.equal(await pill.locator('.island-summary').innerText(),'Focus')
 assert.equal(await page.evaluate(k=>localStorage.getItem(k),key),'off')
 await page.reload();await pill.waitFor();assert.equal(await face.count(),0)
 await pill.click();await panel.waitFor();assert.equal(await toggle.getAttribute('aria-checked'),'false')
 await btn(panel,'Start timer').click();await btn(panel,'Pause timer').waitFor();await pill.click();assert.equal(await face.count(),0)
 await pill.click();await panel.waitFor();await btn(panel,'Pause timer').click();await btn(panel,'Resume timer').waitFor();await btn(panel,'Reset timer').click();assert.equal(await panel.locator('.island-time').innerText(),'25:00')
 await toggle.click();assert.equal(await toggle.getAttribute('aria-checked'),'true');await pill.click();await face.waitFor()
 // Actual app Reduce Motion setting (independent of OS preference) must
 // freeze mood as well, without removing the idle switch.
 await openDesktopActions(page);await openSettingsTile(page,'Display & Offline')
 const display=page.getByRole('dialog',{name:'Display & Offline'});await display.waitFor();const reduce=display.getByRole('checkbox',{name:'Reduce motion'});await reduce.check()
 await btn(display,'Apply').click();await display.waitFor({state:'hidden'});await closeSettingsWindow(page)
 await page.waitForFunction(()=>document.querySelector('.island-idle-cat')?.dataset.motion==='paused')
 await page.waitForTimeout(4500);assert.equal(await face.getAttribute('data-expression'),'calm')
 console.log('IDLE_DESKTOP '+JSON.stringify({seen,distinctGeometry:signatures.size,cycleReturnsToCalm:true,initial,faceBounds,persisted:true,osReduce:true,appReduce:true,simulatedHiddenVisibility:true,actualTimerWithAnimationOff:true}))
 await context.close()
 for(const width of [320,390]){
  const mobile=await browser.newContext({viewport:{width,height:844},hasTouch:true,isMobile:true,reducedMotion:'reduce'})
  const p=await mobile.newPage();await p.goto(url)
  const button=p.locator('.island-pill'),cat=button.locator('.island-idle-cat'),pop=p.getByRole('region',{name:'Activity and focus timer'})
  await cat.waitFor();const geometry=await button.evaluate(el=>{const r=el.getBoundingClientRect(),s=getComputedStyle(el,'::before'),f=el.querySelector('svg').getBoundingClientRect();return{width:r.width,height:r.height,painted:r.height-parseFloat(s.top)-parseFloat(s.bottom),hit:el.contains(document.elementFromPoint(r.x+r.width/2,r.y+2)),faceInside:f.left>=r.left&&f.right<=r.right&&f.top>=r.top&&f.bottom<=r.bottom}})
  assert.equal(geometry.width,108);assert.ok(geometry.height>=44&&geometry.painted>=27&&geometry.painted<=32&&geometry.hit&&geometry.faceInside,JSON.stringify(geometry))
  assert.equal(await cat.getAttribute('data-motion'),'paused');await snap(p,'idle-mobile-'+width)
  const b=await box(button);await p.touchscreen.tap(b.x+b.width/2,b.y+2);await pop.waitFor()
  const sw=pop.getByRole('switch',{name:'Idle animation'});assert.ok((await box(sw)).height>=44);await sw.tap();assert.equal(await sw.getAttribute('aria-checked'),'false')
  await button.tap();await pop.waitFor({state:'hidden'});assert.equal(await cat.count(),0);assert.deepEqual(await box(button),b)
  console.log('IDLE_PHONE '+JSON.stringify({width,geometry,accessibleSwitch:true,offRestoresFocus:true}))
  await mobile.close()
 }
 console.log('ISLAND_IDLE_ANIMATION_PASS')
}finally{await browser?.close();await new Promise(ok=>server.close(ok))}
