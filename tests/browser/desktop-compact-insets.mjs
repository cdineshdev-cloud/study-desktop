/** Actual native compact Home geometry, safe overlay clearance and single composite focus. */
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile,stat} from 'node:fs/promises'
import {resolve,join,extname} from 'node:path'
import {createRequire} from 'node:module'
import {openDesktopActions,openSettingsTile} from '../desktop-actions-helper.mjs'
const require=createRequire(import.meta.url),{chromium}=require(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const dist=resolve(process.argv[2]||'dist'),prefix='/study-desktop/'
const mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.wasm':'application/wasm','.woff2':'font/woff2'}
await stat(join(dist,'index.html'))
const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://localhost'),leaf=decodeURIComponent(u.pathname.slice(prefix.length))||'index.html';if(req.method!=='GET'||!u.pathname.startsWith(prefix)||leaf.includes('/')||leaf.includes('\\\\')){res.writeHead(404);return res.end('not found')}const bytes=await readFile(join(dist,leaf));res.writeHead(200,{'Content-Type':mime[extname(leaf)]||'application/octet-stream','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'});res.end(bytes)}catch{if(!res.headersSent)res.writeHead(404);res.end('not found')}})
await new Promise((ok,bad)=>server.listen(0,'127.0.0.1',ok).once('error',bad))
const url='http://127.0.0.1:'+server.address().port+prefix,btn=(s,n)=>s.getByRole('button',{name:n,exact:true})
const stamp=1700000000000
const fixture=(n,theme)=>({version:2,entries:Array.from({length:n},(_,i)=>({id:'home'+i,parentId:'',type:'folder',name:'Home '+i,updated:stamp+i,order:stamp+i,slot:i})),prefs:{id:'prefs',theme,wall:'Lake',custom:'',size:74,gap:12,opacity:94,reduce:true,view:'grid',sort:'Manual',migrated:true},progress:[],positions:[],history:[],assets:[]})
let browser,context
try{
 browser=await chromium.launch({headless:true})
 for(const {n,width,height,touch,theme} of [{n:5,width:1366,height:768,touch:false,theme:'Index Cards'},{n:16,width:1366,height:768,touch:false,theme:'Dark'},{n:5,width:390,height:844,touch:true,theme:'Retro'}]){
  context=await browser.newContext({viewport:{width,height},isMobile:touch,hasTouch:touch,deviceScaleFactor:1,reducedMotion:'reduce'});const page=await context.newPage();page.setDefaultTimeout(30000)
  await page.goto(url);await page.locator('#files').waitFor();await openDesktopActions(page);await openSettingsTile(page,'Backup & Restore')
  const backup=page.getByRole('dialog',{name:'Backups & storage'}),chooser=page.waitForEvent('filechooser')
  await backup.locator('summary').filter({hasText:'Import older backup'}).click();await btn(backup,'Import older backup').click();await (await chooser).setFiles({name:'fixture.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(fixture(n,theme)))})
  await btn(page.getByRole('dialog',{name:'Replace this desktop?'}),'Replace').click()
  const tile=btn(page,'Home 0 — Folder');await tile.waitFor()
  if(!touch)await page.waitForFunction(expected=>document.getElementById('desktop').dataset.compactHomeTop===expected,n===5?'compact':'reserved')
  const report=await page.evaluate(()=>{const d=document.getElementById('desktop'),a=d.querySelector('#files .file-tile'),s=d.querySelector('.desktop-system-shortcuts'),r=a.getBoundingClientRect(),t=s.getBoundingClientRect(),st=getComputedStyle(d),controls=[document.querySelector('.desktop-actions'),document.querySelector('.island-pill')].filter(e=>e&&e.getClientRects().length).map(e=>e.getBoundingClientRect()),tiles=[...d.querySelectorAll('#files .file-tile')].map(e=>e.getBoundingClientRect());return {left:r.left,top:r.top,shortcutLeft:t.left,padTop:parseFloat(st.paddingTop),padLeft:parseFloat(st.paddingLeft),flag:d.dataset.compactHomeTop,overlap:tiles.some(r=>controls.some(c=>r.left<c.right&&r.right>c.left&&r.top<c.bottom&&r.bottom>c.top))}})
  if(!touch){assert.equal(report.overlap,false,JSON.stringify(report));assert.ok(Math.abs(report.left-report.shortcutLeft)<=2,JSON.stringify(report));if(n===5){assert.ok(report.padTop<=12&&report.padLeft<=12,JSON.stringify(report));await tile.click();assert.equal(await page.locator('#desktop').getAttribute('data-compact-home-top'),'compact')}}
  if(touch)await tile.tap();else await tile.dblclick()
  const win=page.locator('.window.active:not([hidden])');await win.waitFor();await btn(win,'Search folder').click()
  const input=win.getByRole('textbox',{name:'Search this folder'});await input.waitFor();await input.focus()
  const focus=await input.evaluate(el=>{const outer=el.closest('.finder-search'),s=getComputedStyle(el),o=getComputedStyle(outer);return {inputOutline:s.outlineStyle,inputShadow:s.boxShadow,outerOutline:o.outlineStyle,outerWidth:o.outlineWidth,outerShadow:o.boxShadow}})
  assert.equal(focus.inputOutline,'none',JSON.stringify(focus));assert.equal(focus.inputShadow,'none');assert.equal(focus.outerOutline,'solid');assert.ok(parseFloat(focus.outerWidth)>=2);assert.equal(focus.outerShadow,'none')
  console.log('DESKTOP_COMPACT_INSETS '+JSON.stringify({n,width,height,touch,theme,report,focus}))
  await context.close();context=undefined
 }
}finally{await context?.close();await browser?.close();server.close()}
