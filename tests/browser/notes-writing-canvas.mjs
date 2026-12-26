import {portableFixture,activateVerifiedFixture} from './portable-fixture-helper.mjs'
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
// Known synthetic floating geometry, equivalent to the original 390×844
// default. React fits this saved rect per viewport while phone CSS fills it.
const floating={x:25,y:81.28,w:920,h:641.44,max:false}
const fixture={version:2,entries:[
 row('notes','','notes','QA Notes'),row('note','notes','note','QA note',{html:'<p>தமிழ் content</p>'}),
 row('terms','','deck','QA Terms'),row('term','terms','card','QA term',{trick:'தமிழ் memory',answer:'Meaning',html:'<p>Extra</p>'}),
 row('concepts','','concepts','QA Concepts'),row('concept','concepts','concept','QA concept',{trick:'தமிழ் memory',html:'<p>Extra</p>'}),
 row('flows','','flowcharts','QA Flows'),row('flow','flows','flowchart','QA diagram',{answer:'flowchart LR\n A[தமிழ்] --> B[Review]'}),
 row('stickies','','stickies','QA Stickies'),row('sticky','stickies','note','QA sticky',{label:'Study Desktop Sticky Note v1',color:'yellow',html:'<p>தமிழ் sticky</p>'})
],prefs:{id:'prefs',theme:'Light',wall:'Lake',custom:'',size:74,gap:12,opacity:94,reduce:true,view:'grid',sort:'Manual',migrated:true},progress:[],positions:['notes','terms','concepts','flows','stickies'].map(id=>({id,...floating})),history:[],assets:[]}
const viewports=[
 {width:320,height:780,top:12,right:0,bottom:18,left:0},
 {width:390,height:844,top:20,right:8,bottom:24,left:8},
 {width:844,height:390,top:8,right:8,bottom:15,left:56},
 {width:820,height:1180,top:0,right:0,bottom:0,left:0}
]
const btn=(scope,name)=>scope.getByRole('button',{name,exact:true})
const active=(page,id)=>page.locator('.window.active:not([hidden])[data-entry-id='+JSON.stringify(id)+']')
let browser,context,page,phase='launch';const results=[],errors=[],offsite=[]
async function viewport(v){
 await page.setViewportSize({width:v.width,height:v.height})
 await page.waitForFunction(v=>innerWidth===v.width&&innerHeight===v.height,v)
 await page.evaluate(v=>{for(const k of ['top','right','bottom','left'])document.documentElement.style.setProperty('--safe-'+k,v[k]+'px')},v)
 assert.ok(await page.evaluate(()=>matchMedia('(pointer:coarse)').matches),'Chromium touch emulation required')
}
try{
 browser=await chromium.launch({headless:true});context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:1,reducedMotion:'reduce',serviceWorkers:'allow'})
 page=await context.newPage();page.setDefaultTimeout(45000);page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{const u=new URL(r.url());if(/^https?:$/.test(u.protocol)&&(u.origin!==origin||!u.pathname.startsWith(prefix)))offsite.push(r.url())})
 await page.goto(url);await page.locator('#files').waitFor();assert.equal(await page.locator('#files [data-file-id]').count(),0)
 await openDesktopActions(page);await openSettingsTile(page,'Backup & Restore')
 const backup=page.getByRole('dialog',{name:'Backups & storage'}),chooser=page.waitForEvent('filechooser');await btn(backup,'Import Study Desktop backup').click();await (await chooser).setFiles(await portableFixture(fixture,'touch-fixture.json'))
 await activateVerifiedFixture(page);
 await btn(page,'QA Notes.notes — Notes File').waitFor()


 for(const v of [viewports[0],viewports[1],{width:1280,height:900,top:0,right:0,bottom:0,left:0}]){
  await viewport(v)
  phase='Notes writing canvas '+v.width
  const tile=btn(page,'QA Notes.notes — Notes File')
  await tile.waitFor();await tile.tap()
  const win=active(page,'notes');await win.waitFor()
  await btn(win,'Open note QA note').click();await btn(win,'Edit note').click()
  const editor=win.getByRole('textbox',{name:'Rich text content'}),title=win.getByRole('textbox',{name:'Note title'})
  await editor.waitFor();await title.waitFor()
  const geo=await win.evaluate(w=>{
   const box=s=>{const el=w.querySelector(s),r=el.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width,height:r.height,font:parseFloat(getComputedStyle(el).fontSize),scroll:el.scrollWidth,client:el.clientWidth}}
   return {page:box('.notes-edit'),title:box('.notes-title-input'),actions:box('.notes-editor-header'),toolbar:box('.notes-editor-fields .editor-tools'),body:box('.notes-editor-fields .editor-surface .editor'),collection:box('.notes-collection'),save:box('[aria-label="Save note"]'),cancel:box('[aria-label="Cancel note editing"]')}
  })
  // The approved Notes header is one inline document row: title, Cancel,
  // and Save. Keep the full writing canvas aligned while proving all actual
  // controls occupy separate inside-header touch targets.
  assert.ok(geo.title.font>=15.9&&geo.title.height>=43.9&&geo.title.width>=43.9,JSON.stringify(geo))
  for(const control of [geo.title,geo.cancel,geo.save])assert.ok(control.left>=geo.actions.left-1&&control.right<=geo.actions.right+1&&control.top>=geo.actions.top-1&&control.bottom<=geo.actions.bottom+1&&Math.abs((control.top+control.bottom)-(geo.actions.top+geo.actions.bottom))<=2,JSON.stringify(geo))
  assert.ok(geo.title.right<=geo.cancel.left+1&&geo.cancel.right<=geo.save.left+1&&geo.actions.bottom<=geo.toolbar.top+1&&geo.toolbar.bottom<=geo.body.top+1,JSON.stringify(geo))
  assert.ok(geo.body.height>=189&&geo.page.width<=821&&geo.collection.scroll<=geo.collection.client+1,JSON.stringify(geo))
  assert.ok(Math.abs(geo.title.left-geo.actions.left)<=2&&Math.abs(geo.body.left-geo.actions.left)<=2&&Math.abs(geo.body.right-geo.actions.right)<=2,JSON.stringify(geo))
  for(const control of [geo.cancel,geo.save])assert.ok(control.width>=43.9&&control.height>=43.9,JSON.stringify(geo))
  const dir=process.env.STUDY_NOTES_SCREENSHOTS||join(process.env.RUNNER_TEMP||tmpdir(),'study-notes-visual')
  await mkdir(dir,{recursive:true});await page.screenshot({path:join(dir,'notes-writing-'+v.width+'.png')})
  await btn(win,'Cancel note editing').click()
  await win.locator('.notes-reading').waitFor()
  const readerFont=await win.locator('.notes-reader-body .rich').evaluate(el=>parseFloat(getComputedStyle(el).fontSize))
  assert.equal(readerFont,geo.body.font)
  const readerGeo=await win.evaluate(w=>{
   const box=s=>{const el=w.querySelector(s),r=el.getBoundingClientRect(),style=getComputedStyle(el);return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width,height:r.height,font:parseFloat(style.fontSize),align:style.textAlign,justify:style.justifyContent,text:el.textContent}}
   return {heading:box('.notes-reader-heading'),title:box('.notes-reader-heading>h1'),meta:box('.notes-reader-heading>.notes-meta'),body:box('.notes-reader-body>.rich'),actions:box('.notes-detail-toolbar')}
  })
  assert.ok(readerGeo.title.font<=18&&readerGeo.title.align==='center'&&readerGeo.meta.justify==='center'&&readerGeo.title.text==='QA note',JSON.stringify(readerGeo))
  assert.ok(Math.abs(readerGeo.title.left-readerGeo.heading.left)<=1&&Math.abs(readerGeo.title.right-readerGeo.heading.right)<=1&&readerGeo.meta.top>=readerGeo.title.bottom-1&&readerGeo.heading.height<=64,JSON.stringify(readerGeo))
  assert.ok(readerGeo.heading.top-readerGeo.actions.bottom<=8&&readerGeo.body.top-readerGeo.heading.bottom<=3,JSON.stringify(readerGeo))
  assert.equal(await win.locator('.notes-reader-heading button').count(),0);assert.equal(await win.locator('.notes-reader-disclosure').count(),0)
  await win.locator('.notes-reader-heading h1').click();assert.equal(await win.locator('.notes-reader-heading h1').innerText(),'QA note')
  await win.locator('.notes-reader-body .rich').waitFor();assert.ok(await win.locator('.notes-reader-body').isVisible())
  assert.equal(await btn(win,'Export').count(),0);for(const format of ['PDF','PNG','HTML'])assert.ok(await btn(win,'Save as '+format).isEnabled());assert.ok(await win.getByRole('region',{name:'Linked sticky notes'}).isVisible())
  console.log('PASS_NOTES_COMPACT_READER '+JSON.stringify({viewport:v,readerGeo}))
  await page.screenshot({path:join(dir,'notes-reader-'+v.width+'.png')})
  // Wave4 reading-scale remains visually meaningful in the reader and preview.
  await btn(win,'Large reading text').click()
  const largeFont=await win.locator('.notes-reader-body .rich').evaluate(el=>parseFloat(getComputedStyle(el).fontSize))
  assert.ok(largeFont>readerFont+1,'Large size must increase actual text')
  await btn(win,'Edit note').click()
  await editor.waitFor()
  await btn(win,'Preview draft').click()
  const preview=win.locator('.notes-draft-preview .rich')
  await preview.waitFor()
  assert.equal(await preview.evaluate(el=>parseFloat(getComputedStyle(el).fontSize)),largeFont)
  await btn(win,'Edit draft').click()
  const topic=win.getByRole('combobox',{name:'Topic / tags'})
  await topic.fill('Keyboard test '+v.width)
  await topic.press('Control+s')
  await win.locator('.notes-reading').waitFor()
  assert.ok((await win.locator('.notes-page-heading').innerText()).includes('Keyboard test '+v.width),'Explicit Ctrl+S retains metadata')
  await btn(win,'Compact reading text').click()
  assert.ok(await win.locator('.notes-reader-body .rich').evaluate(el=>parseFloat(getComputedStyle(el).fontSize))<readerFont)
  await btn(win,'Standard reading text').click()
  await win.locator('button[aria-label="Close window"]:visible').click()
  await win.waitFor({state:'detached'})
  console.log('PASS_NOTES_WRITING_GEOMETRY '+JSON.stringify({viewport:v,geometry:geo}))
 }
 assert.deepEqual(errors,[]);assert.deepEqual(offsite,[])
}catch(error){console.error('FAIL_NOTES_WRITING_GEOMETRY '+JSON.stringify({phase,error:String(error?.stack||error),errors,offsite}));process.exitCode=1}
finally{await context?.close();await browser?.close();await new Promise(ok=>server.close(ok))}
