/** Actual native Chromium integration; advanced wall clock, never real data. */
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile,stat} from 'node:fs/promises'
import {resolve,join,extname} from 'node:path'
import {createRequire} from 'node:module'
import {openDesktopActions,openNewFiles} from '../desktop-actions-helper.mjs'
const require=createRequire(import.meta.url),{chromium}=require(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const dist=resolve(process.argv[2]||'dist'),base='/study-desktop/',mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.wasm':'application/wasm','.woff2':'font/woff2'}
await stat(join(dist,'index.html'))
const server=createServer(async(req,res)=>{try{const path=new URL(req.url,'http://localhost').pathname,leaf=decodeURIComponent(path.slice(base.length))||'index.html';if(!path.startsWith(base)||leaf.includes('/')||leaf.includes('\\')||leaf==='.'||leaf==='..')throw Error('not found');res.writeHead(200,{'Content-Type':mime[extname(leaf)]||'application/octet-stream'});res.end(await readFile(join(dist,leaf)))}catch{if(!res.headersSent)res.writeHead(404);res.end()}})
await new Promise(ok=>server.listen(0,'127.0.0.1',ok))
const url='http://127.0.0.1:'+server.address().port+base,key='study.desktop.focus-timer.v1',t0=1_900_000_000_000
const browser=await chromium.launch({headless:true,...(process.env.STUDY_CHROMIUM_PATH?{executablePath:process.env.STUDY_CHROMIUM_PATH,args:['--no-sandbox']}: {})})
const button=(scope,name)=>scope.getByRole('button',{name,exact:true})
try{
 for(const [width,height,touch] of [[1280,800,false],[390,844,true]]){
  const context=await browser.newContext({viewport:{width,height},isMobile:touch,hasTouch:touch,reducedMotion:'reduce'})
  const page=await context.newPage();page.setDefaultTimeout(20000)
  await page.clock.setFixedTime(t0);await page.goto(url)
  const pill=page.locator('.island-pill'),panel=page.getByRole('region',{name:'Activity and focus timer'}),overlay=page.getByRole('dialog',{name:'Pomodoro break'})
  await pill.waitFor()
  await openDesktopActions(page);await page.getByRole('menuitem',{name:await openNewFiles(page,'New Notes File (.notes)'),exact:true}).click()
  const create=page.locator('dialog[open]');await create.locator('input[name=name]').fill('Timer protected');await button(create,'Create').click();await create.waitFor({state:'hidden'})
  const win=page.locator('.window.active:not([hidden])');await button(win,'New note').click()
  const title=win.getByRole('textbox',{name:'Note title',exact:true}),editor=win.locator('.editor.tiptap')
  await title.fill('Tamil timer draft');await editor.fill('தமிழ் preserved without auto-save')
  await page.waitForFunction(()=>document.querySelector('.island-pill')?.textContent.includes('1 unsaved'))
  await pill.click();await button(panel,'Start timer').click();await button(panel,'Pause timer').waitFor()
  const current=()=>page.evaluate(key=>JSON.parse(localStorage.getItem(key)),key)
  const initial=await current();assert.equal(initial.deadline,t0+1500000)
  await pill.click();await editor.focus()
  // Advance wall time without relying on interval counts. Offline still works.
  await context.setOffline(true);await page.clock.setFixedTime(initial.deadline+12345)
  await overlay.waitFor();await page.waitForFunction(key=>JSON.parse(localStorage.getItem(key)).mode==='break',key)
  const activeBreak=await current();assert.equal(activeBreak.deadline,initial.deadline+300000)
  const ui=await overlay.evaluate(el=>{const r=el.getBoundingClientRect(),timer=el.querySelector('[role=timer]'),s=getComputedStyle(el);const stop=el.querySelector('button').getBoundingClientRect();return {width:r.width,height:r.height,innerWidth,innerHeight,bg:s.backgroundColor,buttons:el.querySelectorAll('button').length,label:timer.textContent,font:parseFloat(getComputedStyle(timer).fontSize),stop:[stop.width,stop.height],hit:el.contains(document.elementFromPoint(2,2)),active:document.activeElement.getAttribute('aria-label')}})
  assert.deepEqual([ui.width,ui.height],[ui.innerWidth,ui.innerHeight]);assert.equal(ui.bg,'rgb(0, 0, 0)');assert.equal(ui.buttons,1);assert.equal(ui.label,'04:48');assert.ok(ui.font>=56&&ui.stop.every(n=>n>=44)&&ui.hit);assert.equal(ui.active,'Stop break')
  // Rotate the real running break on a phone, including asymmetric safe
  // areas. Existing draft/window stays mounted and countdown is unchanged.
  if(touch){
   await page.setViewportSize({width:568,height:320})
   await page.evaluate(()=>{for(const [side,n] of Object.entries({left:88,right:8,top:12,bottom:20}))document.documentElement.style.setProperty('--safe-'+side,n+'px')})
   const landscape=await overlay.evaluate(el=>{const r=el.getBoundingClientRect(),clock=el.querySelector('[role=timer]').getBoundingClientRect(),stop=el.querySelector('button').getBoundingClientRect();return {width:r.width,height:r.height,clock:[clock.left,clock.right,clock.top,clock.bottom],stop:[stop.left,stop.right,stop.top,stop.bottom],label:el.querySelector('[role=timer]').textContent}})
   assert.deepEqual([landscape.width,landscape.height],[568,320])
   assert.ok([landscape.clock,landscape.stop].every(([l,r,t,b])=>l>=88&&r<=560&&t>=12&&b<=300),JSON.stringify(landscape))
   assert.equal(landscape.label,'04:48')
   console.log('POMODORO_ROTATED '+JSON.stringify(landscape))
   await page.setViewportSize({width,height})
   await page.evaluate(()=>{for(const side of ['left','right','top','bottom'])document.documentElement.style.setProperty('--safe-'+side,'0px')})
  }
  // Workspace remains mounted; overlay prevents real pointer input to it.
  const blocked=await win.evaluate(el=>{const r=el.getBoundingClientRect();return !el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))});assert.ok(blocked)
  // An asynchronous task may open a native dialog during break.
  await page.evaluate(()=>{const d=document.createElement('dialog');d.id='synthetic-task-dialog';d.innerHTML='<button>Pending task</button>';document.body.append(d);d.showModal()})
  await page.waitForFunction(()=>document.elementFromPoint(2,2)?.closest('.focus-break-overlay')&&document.activeElement?.getAttribute('aria-label')==='Stop break')
  assert.equal(await page.locator('#synthetic-task-dialog').evaluate(el=>el.open),true)
  if(touch)await button(overlay,'Stop break').tap();else await page.keyboard.press('Escape')
  await overlay.waitFor({state:'hidden'});await page.waitForFunction(key=>JSON.parse(localStorage.getItem(key)).mode==='focus'&&JSON.parse(localStorage.getItem(key)).deadline===null,key)
  assert.equal(await page.locator('#synthetic-task-dialog').evaluate(el=>el.open),true,'underlying pending dialog not closed by Escape/Stop')
  await page.evaluate(()=>{const d=document.querySelector('#synthetic-task-dialog');d.close();d.remove()})
  assert.equal(await title.inputValue(),'Tamil timer draft');assert.match(await editor.innerText(),/தமிழ் preserved without auto-save/)
  assert.ok((await pill.innerText()).includes('1 unsaved'),'draft still unsaved')
  // Manual break has same overlay, normal natural completion resets to idle Focus.
  await pill.click();await button(panel,'Break 5m').click();await button(panel,'Start timer').click();await overlay.waitFor()
  const manual=await current();assert.equal(manual.mode,'break');assert.equal(manual.deadline,initial.deadline+12345+300000)
  await page.clock.setFixedTime(manual.deadline);await overlay.waitFor({state:'hidden'})
  await page.waitForFunction(key=>JSON.parse(localStorage.getItem(key)).mode==='focus'&&JSON.parse(localStorage.getItem(key)).deadline===null,key)
  assert.equal(await title.inputValue(),'Tamil timer draft');assert.match(await editor.innerText(),/தமிழ் preserved without auto-save/)
  await button(win,'Save note').click();await button(win,'Edit note').waitFor()
  assert.match(await win.locator('.notes-reading').innerText(),/தமிழ் preserved without auto-save/)
  await context.setOffline(false)
  // Reopen with persisted running Focus expired 60 s ago: catch-up, not a fresh 5 minutes.
  await page.evaluate(({key,t0})=>localStorage.setItem(key,JSON.stringify({mode:'focus',remainingMs:1500000,deadline:t0+1500000})),{key,t0})
  await page.clock.setFixedTime(t0+1560000);await page.reload();await overlay.waitFor()
  assert.equal(await overlay.getByRole('timer').innerText(),'04:00');assert.equal((await current()).deadline,t0+1800000)
  await button(overlay,'Stop break').click();await overlay.waitFor({state:'hidden'})
  console.log('POMODORO_NATIVE '+JSON.stringify({width,height,touch,autoBreak:activeBreak,geometry:ui,offline:true,dialogRetained:true,draftExact:true,manualBreak:true,reopenedCatchUp:true}))
  await context.close()
 }
}finally{await browser.close();await new Promise(ok=>server.close(ok))}
