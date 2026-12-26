/** Native Display & Offline preferences, staged values and exact Apply/Cancel. */
import assert from 'node:assert/strict'
import {verifyUiContrast} from './ui-contrast-probe.mjs'
import {openDesktopActions,openSettingsTile,closeSettingsWindow} from '../desktop-actions-helper.mjs'
import {createServer} from 'node:http'
import {readFile,stat,mkdir} from 'node:fs/promises'
import {resolve,join,extname} from 'node:path'
import {createRequire} from 'node:module'
const require=createRequire(import.meta.url),{chromium}=require(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const dist=resolve(process.argv[2]||'dist'),screens=process.env.STUDY_DISPLAY_OFFLINE_SCREENSHOTS
const mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.wasm':'application/wasm','.woff2':'font/woff2','.bin':'application/octet-stream'}
await stat(join(dist,'index.html'))
const server=createServer(async(req,res)=>{try{const leaf=decodeURIComponent(new URL(req.url,'http://localhost').pathname.slice(1))||'index.html';if(req.method!=='GET'||leaf.includes('/')||leaf.includes('\\')||leaf==='.'||leaf==='..'){res.writeHead(404);return res.end()}const data=await readFile(join(dist,leaf));res.writeHead(200,{'Content-Type':mime[extname(leaf)]||'application/octet-stream','Cache-Control':'no-cache'});res.end(data)}catch{if(!res.headersSent)res.writeHead(404);res.end()}})
await new Promise((ok,bad)=>server.listen(0,'127.0.0.1',ok).once('error',bad))
const url='http://127.0.0.1:'+server.address().port+'/'
const btn=(scope,name)=>scope.getByRole('button',{name,exact:true})
let browser
try{
 browser=await chromium.launch({headless:true})
 for(const [width,height,touch] of [[1280,800,false],[390,844,true],[320,640,true]]){
  const context=await browser.newContext({viewport:{width,height},hasTouch:touch,isMobile:touch})
  const page=await context.newPage();page.setDefaultTimeout(30000);await page.goto(url)
  const desktop=page.locator('#desktop')
  const act=async l=>touch?l.tap():l.click()
  const display=page.getByRole('dialog',{name:'Display & Offline',exact:true})
  const open=async()=>{await act(btn(desktop,'Settings'));await act(btn(page.locator('.window[data-system-window="Settings"]'),'Display & Offline'));await display.waitFor()}
  const rerender=async()=>{await act(btn(page.locator('.window[data-system-window="Settings"]'),'Display & Offline'));await display.waitFor()}
  const committed=()=>page.evaluate(()=>{const r=document.documentElement,style=r.style;return {size:style.getPropertyValue('--icon-size'),gap:style.getPropertyValue('--grid-gap'),opacity:style.getPropertyValue('--window-opacity'),reduce:r.classList.contains('reduce-motion')}})
  const state=()=>display.locator('.display-offline-status').getAttribute('data-state')
  const theme=width===1280?'Glassmorphism Light':width===390?'Glassmorphism Dark':'Bubble Glass'
  await openDesktopActions(page);await openSettingsTile(page,'Themes');const themeDialog=page.getByRole('dialog',{name:'Themes'});await themeDialog.getByRole('radio',{name:theme+' theme',exact:true}).check();await btn(themeDialog,'Apply').click();await themeDialog.waitFor({state:'hidden'});await closeSettingsWindow(page);await page.waitForFunction(theme=>document.documentElement.dataset.theme===theme,theme)
  await open()
  assert.deepEqual(await display.locator('.display-setting-section>h3').allTextContents(),['Desktop','Windows & motion','Pronunciation','Offline & updates'])
  assert.equal(await display.getByRole('slider').count(),3)
  const size=display.getByRole('slider',{name:'Icon size',exact:true}),gap=display.getByRole('slider',{name:'Grid spacing',exact:true}),opacity=display.getByRole('slider',{name:'Window opacity',exact:true}),reduce=display.getByRole('checkbox',{name:'Reduce motion',exact:true})
  for(const [control,min,max] of [[size,'45','100'],[gap,'4','28'],[opacity,'85','100']]){
   assert.equal(await control.getAttribute('min'),min);assert.equal(await control.getAttribute('max'),max)
   if(touch){const box=await control.boundingBox();assert.ok(box.height>=44,'44px native touch slider')}
  }
  const geometry=await display.evaluate(el=>({width:el.clientWidth,scrollWidth:el.scrollWidth,height:el.clientHeight,scrollHeight:el.scrollHeight,viewport:innerWidth,rect:el.getBoundingClientRect().toJSON()}))
  assert.ok(geometry.scrollWidth<=geometry.width&&geometry.rect.left>=0&&geometry.rect.right<=width,'Display panel horizontal clipping '+JSON.stringify(geometry))
  if(screens){await mkdir(screens,{recursive:true});await page.screenshot({path:join(screens,'display-offline-'+width+'.png')})}
  await verifyUiContrast(display,'.display-setting-section h3,.display-setting-head,.display-setting-head output,.display-offline-head strong,.display-offline-status,.display-offline-card p,button','Display '+theme)
  const before=await committed(),oldReduce=await reduce.isChecked(),rotate=display.getByRole('checkbox',{name:'Always rotate flashcards',exact:true}),oldRotate=await rotate.isChecked()
  const reduceRow=reduce.locator('xpath=..')
  if(touch){const box=await size.boundingBox(),old=await size.inputValue();await size.tap({position:{x:box.width-8,y:box.height/2}});assert.notEqual(await size.inputValue(),old,'Actual touch slider changed value')}
  await size.focus();await size.press('End');assert.equal(await size.getAttribute('aria-valuetext'),'100 pixels')
  await gap.focus();await gap.press('Home');assert.equal(await gap.getAttribute('aria-valuetext'),'4 pixels')
  await opacity.focus();await opacity.press('Home');assert.equal(await opacity.getAttribute('aria-valuetext'),'85 percent')
  await act(reduceRow);assert.equal(await reduce.isChecked(),!oldReduce);assert.equal(await rotate.isChecked(),oldRotate,'Independent flashcard rotation preference must not change with Reduce motion')
  assert.deepEqual(await committed(),before,'Display changes must remain staged')
  assert.equal(await btn(display,'Software Update').isEnabled(),false)
  await act(btn(display,'Cancel'));await display.waitFor({state:'hidden'});assert.deepEqual(await committed(),before)
  await rerender()
  assert.equal(await reduce.isChecked(),oldReduce);assert.equal(await rotate.isChecked(),oldRotate)
  assert.equal(await btn(display,'Software Update').isEnabled(),true)
  const actualStatus=await state()
  assert.ok(['ready','preparing','not-ready','unsupported','update-waiting'].includes(actualStatus))
  await act(btn(display,'Software Update'));await display.waitFor({state:'hidden'})
  const update=page.getByRole('dialog',{name:'Software Update',exact:true});await update.waitFor()
  assert.ok(await btn(update,'Check for updates').isVisible())
  await act(btn(update,'Close dialog'));await update.waitFor({state:'hidden'})
  await rerender()
  await size.focus();await size.press('End')
  await gap.focus();await gap.press('Home')
  await opacity.focus();await opacity.press('Home')
  await act(reduceRow)
  await act(btn(display,'Apply'));await display.waitFor({state:'hidden'})
  const saved={size:'100px',gap:'4px',opacity:'0.85',reduce:!oldReduce}
  assert.deepEqual(await committed(),saved)
  await page.reload();await btn(desktop,'Settings').waitFor();assert.deepEqual(await committed(),saved,'Preferences persisted after reload')
  console.log('DISPLAY_OFFLINE '+JSON.stringify({width,height,touch,theme,geometry,actualStatus,staged:true,cancel:true,applied:saved,persisted:true,softwareUpdate:true}))
  await context.close()
 }
 console.log('DISPLAY_OFFLINE PASS: all sliders, toggle, staged Cancel, Commit Apply, reload persistence, status and update route.')
}finally{await browser?.close();await new Promise(ok=>server.close(ok))}
