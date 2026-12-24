import {openDesktopActions,openSettingsTile} from '../desktop-actions-helper.mjs'
/** Focused actual Chromium collection touch layout; synthetic local-only fixture.
 * This does not repeat the full responsive matrix, persistence or backup suite.
 * Actual main 84b01c modern collection types only; no legacy behavior changes or future queue.
 * Coarse pointer/viewport emulation is not physical-device/native certification. */
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile,stat,mkdir} from 'node:fs/promises'
import {resolve,join,extname} from 'node:path'
import {tmpdir} from 'node:os'
import {createRequire} from 'node:module'
const require=createRequire(import.meta.url),{chromium}=require(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const dist=resolve(process.argv[2]||'dist'),prefix='/study-desktop/'
const mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.wasm':'application/wasm','.woff2':'font/woff2'}
await stat(join(dist,'index.html'))
const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://localhost'),leaf=decodeURIComponent(u.pathname.slice(prefix.length))||'index.html';if(req.method!=='GET'||!u.pathname.startsWith(prefix)||leaf.includes('/')||leaf.includes('\\')||leaf==='.'||leaf==='..'){res.writeHead(404);return res.end('not found')}const bytes=await readFile(join(dist,leaf));res.writeHead(200,{'Content-Type':mime[extname(leaf)]||'application/octet-stream','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'});res.end(bytes)}catch{if(!res.headersSent)res.writeHead(404);res.end('not found')}})
await new Promise((ok,bad)=>server.listen(0,'127.0.0.1',ok).once('error',bad));const url='http://127.0.0.1:'+server.address().port+prefix,origin=new URL(url).origin
const ts=1700000000000,row=(id,parentId,type,name,fields={})=>({id,parentId,type,name,updated:ts,order:ts,...fields})
const fixture={version:2,entries:[row('stickies','','stickies','Palette'),row('old','stickies','note','Old sticky',{label:'Study Desktop Sticky Note v1',color:'pink',html:'<p>தமிழ் old</p>'})],prefs:{id:'prefs',theme:'Dark',wall:'Lake',custom:'',size:74,gap:12,opacity:94,reduce:true,view:'grid',sort:'Manual',migrated:true},progress:[],positions:[],history:[],assets:[]}
const btn=(scope,name)=>scope.getByRole('button',{name,exact:true}),colors=['yellow','pink','mint','blue','lavender','peach','coral','rose','lilac','periwinkle','sky','aqua','sage','lime','cream']
let browser,context;const evidence=[]
try{
 browser=await chromium.launch({headless:true,...(process.env.STUDY_CHROMIUM?{executablePath:process.env.STUDY_CHROMIUM,args:['--no-sandbox']}:{})})
 for(const v of [{width:390,height:844,touch:true},{width:1280,height:900,touch:false}]){
  context=await browser.newContext({viewport:{width:v.width,height:v.height},isMobile:v.touch,hasTouch:v.touch,deviceScaleFactor:1,reducedMotion:'reduce',serviceWorkers:'allow'})
  const page=await context.newPage();page.setDefaultTimeout(30000);await page.goto(url);await page.locator('#files').waitFor()
  await openDesktopActions(page);await openSettingsTile(page,'Backup & Restore')
  const backup=page.getByRole('dialog',{name:'Backups & storage'}),chooser=page.waitForEvent('filechooser')
  await backup.locator('summary').filter({hasText:'Import older backup'}).click();await btn(backup,'Import older backup').click()
  await (await chooser).setFiles({name:'palette.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(fixture))})
  await btn(page.getByRole('dialog',{name:'Replace this desktop?'}),'Replace').click()
  const tile=btn(page,'Palette.sticky — Sticky File');await tile.waitFor()
  if(v.touch)await tile.tap();else await tile.dblclick()
  const win=page.locator('.window.active:not([hidden])[data-entry-id="stickies"]')
  await btn(win,'Edit sticky: Old sticky').click()
  const group=win.getByRole('group',{name:'Sticky colour'}),swatches=group.locator('button')
  // Existing child navigation flushes and guards the previous editor
  // asynchronously. evaluateAll alone returns [] before the form mounts.
  await group.waitFor({state:'visible'});await swatches.nth(colors.length-1).waitFor({state:'attached'})
  assert.deepEqual(await swatches.evaluateAll(nodes=>nodes.map(b=>b.dataset.colour)),colors)
  assert.equal(await btn(group,'pink sticky colour').getAttribute('aria-pressed'),'true')
  const geometry=await swatches.evaluateAll(nodes=>nodes.map(b=>{const r=b.getBoundingClientRect(),s=getComputedStyle(b);return {width:r.width,height:r.height,left:r.left,right:r.right,bg:s.backgroundColor,fg:s.color,radius:s.borderRadius}}))
  assert.equal(new Set(geometry.map(g=>g.bg)).size,15)
  assert.ok(geometry.every(g=>g.width>=(v.touch?43.9:33.9)&&g.height>=(v.touch?43.9:33.9)&&g.left>=0&&g.right<=v.width+1&&g.radius==='50%'))
  const fresh=btn(group,'periwinkle sticky colour');await fresh.click();assert.equal(await fresh.getAttribute('aria-pressed'),'true');assert.equal(await fresh.textContent(),'✓')
  await fresh.focus();const focus=await fresh.evaluate(b=>getComputedStyle(b).outlineWidth);assert.ok(parseFloat(focus)>=2)
  await btn(win,'Save sticky').click();await win.locator('[data-sticky-id="old"][data-colour="periwinkle"]').waitFor()
  await btn(win,'Edit sticky: Old sticky').click();assert.equal(await btn(group,'periwinkle sticky colour').getAttribute('aria-pressed'),'true')
  await btn(win,'Cancel sticky').click();evidence.push({viewport:v.width,colors:geometry.length,minWidth:Math.min(...geometry.map(g=>g.width)),minHeight:Math.min(...geometry.map(g=>g.height)),focus})
  await context.close();context=undefined
 }
 console.log(JSON.stringify({nativeChromium:true,evidence}))
}finally{await context?.close();await browser?.close();server.close()}
