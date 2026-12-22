/** Actual Chromium safe-area overlay and manual-save gate, synthetic data only. */
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile,stat} from 'node:fs/promises'
import {resolve,join,extname} from 'node:path'
import {createRequire} from 'node:module'
const require=createRequire(import.meta.url),{chromium}=require(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const dist=resolve(process.argv[2]||'dist'),prefix='/study-desktop/',mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.wasm':'application/wasm','.woff2':'font/woff2'}
await stat(join(dist,'index.html'));const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://localhost'),leaf=decodeURIComponent(u.pathname.slice(prefix.length))||'index.html';if(req.method!=='GET'||!u.pathname.startsWith(prefix)||leaf.includes('/')||leaf.includes('\\')||leaf==='.'||leaf==='..'){res.writeHead(404);return res.end('not found')}const data=await readFile(join(dist,leaf));res.writeHead(200,{'Content-Type':mime[extname(leaf)]||'application/octet-stream','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'});res.end(data)}catch{if(!res.headersSent)res.writeHead(404);res.end('not found')}})
await new Promise((ok,bad)=>server.listen(0,'127.0.0.1',ok).once('error',bad));const url='http://127.0.0.1:'+server.address().port+prefix
let browser,context
const btn=(scope,name)=>scope.getByRole('button',{name,exact:true})
const bounds=async locator=>{await locator.waitFor();const r=await locator.boundingBox();assert.ok(r);return r}
const intersect=(a,b)=>a.x<b.x+b.width&&a.x+a.width>b.x&&a.y<b.y+b.height&&a.y+a.height>b.y
try{
 browser=await chromium.launch({headless:true})
 context=await browser.newContext({viewport:{width:320,height:780},isMobile:true,hasTouch:true,deviceScaleFactor:1,reducedMotion:'reduce',acceptDownloads:true})
 await context.addInitScript(()=>Object.defineProperty(window,'showSaveFilePicker',{value:undefined,configurable:true}));const page=await context.newPage();page.setDefaultTimeout(45000);await page.goto(url)
 const pill=page.locator('.island-pill');await pill.waitFor();assert.ok((await bounds(pill)).height>=44)
 const shortcut=btn(page,'Create or manage desktop');await shortcut.focus();await shortcut.click();await page.getByRole('menuitem',{name:'New Notes File (.notes)',exact:true}).click()
 const dialog=page.locator('dialog[open]');await dialog.locator('input[name=name]').fill('Island QA');await btn(dialog,'Create').click();await dialog.waitFor({state:'hidden'})
 const win=page.locator('.window.active:not([hidden])');await win.waitFor();const windowBefore=await bounds(win),before=await bounds(pill)
 for(const label of ['Back','Minimize window','Close window'])for(const control of await win.locator('header button[aria-label='+JSON.stringify(label)+']:visible').all())assert.ok(!intersect(before,await bounds(control)),label+' overlaps island')
 await btn(win,'New note').click();await win.getByRole('textbox',{name:'Note title',exact:true}).fill('தமிழ் draft')
 await win.locator('.editor.tiptap').fill('தமிழ் local draft')
 await page.waitForFunction(()=>document.querySelector('.island-pill')?.textContent.includes('1 unsaved'))
 await pill.click();const panel=page.getByRole('region',{name:'Activity and focus timer'});const panelRect=await bounds(panel);assert.ok(panelRect.x>=0&&panelRect.x+panelRect.width<=320+1);assert.deepEqual(await bounds(win),windowBefore)
 await btn(panel,'Save selected file').click();await win.getByRole('button',{name:'Edit note',exact:true}).waitFor();assert.match(await win.locator('.notes-reading').innerText(),/தமிழ் local draft/)
 await page.waitForFunction(()=>document.querySelector('.island-unsaved')?.textContent.includes('No unsaved files'))
 await btn(panel,'Start timer').click();await btn(panel,'Pause timer').waitFor();await btn(panel,'Pause timer').click();await btn(panel,'Start timer').waitFor()
 await btn(panel,'Reset timer').click();assert.equal(await panel.locator('.island-time').innerText(),'25:00')
 for(const [width,height,L,R,T,B] of [[390,844,0,0,0,0],[568,320,110,8,12,22],[1280,800,0,0,0,0]]){
  await page.setViewportSize({width,height});await page.evaluate(({L,R,T,B})=>{for(const [key,value] of Object.entries({left:L,right:R,top:T,bottom:B}))document.documentElement.style.setProperty('--safe-'+key,value+'px')},{L,R,T,B})
  await page.waitForFunction(w=>innerWidth===w,width)
  const rect=await bounds(panel);assert.ok(rect.x>=L-1&&rect.x+rect.width<=width-R+1&&rect.y>=T-1&&rect.y+rect.height<=height-B+1,JSON.stringify({rect,width,height,L,R,T,B}))
 }
 // Actual portable export publishes genuine phase progress. Observe the pill
 // through the native dialog rather than attempting to click through its backdrop.
 await page.setViewportSize({width:390,height:844})
 await page.evaluate(()=>{for(const side of ['left','right','top','bottom'])document.documentElement.style.setProperty('--safe-'+side,'0px')})
 await pill.click();await win.locator('header button[aria-label="Close window"]:visible').click();await win.waitFor({state:'hidden'})
 await shortcut.focus();await shortcut.click();await page.getByRole('menuitem',{name:'Backup & Restore',exact:true}).click()
 const backup=page.locator('dialog[open]');await btn(backup,'Export Study Desktop backup').waitFor()
 await page.evaluate(()=>{window.__islandStates=[];const root=document.querySelector('dialog[open][data-operation-dialog]');const record=()=>{const badge=root.querySelector('.dialog-operation-island');if(!badge)return;const r=badge.getBoundingClientRect(),hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);window.__islandStates.push({text:badge.textContent,visible:r.width>0&&r.height>0&&r.y>=0&&r.y+r.height<=innerHeight+1&&!!hit&&badge.contains(hit),rootHidden:getComputedStyle(document.querySelector('.dynamic-island')).visibility==='hidden'})};new MutationObserver(record).observe(root,{childList:true,subtree:true,characterData:true});record()})
 const download=page.waitForEvent('download');await btn(backup,'Export Study Desktop backup').click();const file=await download;assert.ok(file.suggestedFilename().endsWith('.dc'));const payload=await readFile(await file.path());assert.equal(payload.subarray(0,8).toString(),'SDESK01\n')
 await page.waitForFunction(()=>window.__islandStates.some(s=>s.visible&&s.rootHidden&&/Export/.test(s.text)))
 const states=await page.evaluate(()=>window.__islandStates);assert.ok(states.some(s=>s.visible&&s.rootHidden&&/Export/.test(s.text)),JSON.stringify(states))
 console.log('DYNAMIC_ISLAND_VERIFIED '+JSON.stringify({manualSave:true,timer:true,windowGeometryUnchanged:true,viewport:[320,390,568,1280],asymmetricSafeArea:true,actualPortableExport:true,states}))
}finally{await context?.close();await browser?.close();server.closeAllConnections?.();await new Promise(ok=>server.close(ok))}
