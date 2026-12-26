import {openNewFiles,openDesktopActions} from '../desktop-actions-helper.mjs'
/** Native reader selection, manual Terms and read-time term matches. Synthetic only. */
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile,stat} from 'node:fs/promises'
import {resolve,join,extname} from 'node:path'
import {createRequire} from 'node:module'
const require=createRequire(import.meta.url),{chromium}=require(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const dist=resolve(process.argv[2]||'dist'),prefix='/study-desktop/'
const mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.wasm':'application/wasm','.woff2':'font/woff2'}
await stat(join(dist,'index.html'));const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://localhost'),leaf=decodeURIComponent(u.pathname.slice(prefix.length))||'index.html';if(req.method!=='GET'||!u.pathname.startsWith(prefix)||leaf.includes('/')||leaf.includes('\\')||leaf==='.'||leaf==='..'){res.writeHead(404);return res.end('not found')}const data=await readFile(join(dist,leaf));res.writeHead(200,{'Content-Type':mime[extname(leaf)]||'application/octet-stream','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'});res.end(data)}catch{if(!res.headersSent)res.writeHead(404);res.end('not found')}})
await new Promise((ok,bad)=>server.listen(0,'127.0.0.1',ok).once('error',bad));const url='http://127.0.0.1:'+server.address().port+prefix
let browser;const contexts=[]
const btn=(scope,name)=>scope.getByRole('button',{name,exact:true})
const win=page=>page.locator('.window.active:not([hidden])')
async function create(page,type,name){await openDesktopActions(page);await page.getByRole('menuitem',{name:await openNewFiles(page,'New '+type),exact:true}).click();const d=page.locator('dialog[open]');await d.locator('input[name=name]').fill(name);await btn(d,'Create').click();await d.waitFor({state:'hidden'})}
async function close(page,current,next){
 const active=win(page);await active.waitFor();assert.equal(await active.getAttribute('aria-label'),current)
 const key=await active.getAttribute('data-win');assert.ok(key,'active window has stable identity')
 // Closing a file promotes another open window. Wait for the original
 // identity to be detached, not the live .active locator to disappear.
 const target=page.locator('.window[data-win='+JSON.stringify(key)+']')
 await target.locator('header button[aria-label="Close window"]:visible').click()
 await target.waitFor({state:'detached'})
 if(next){await page.locator('.window.active:not([hidden])[aria-label='+JSON.stringify(next)+']').waitFor();assert.equal(await win(page).getAttribute('aria-label'),next)}
 else await win(page).waitFor({state:'hidden'})
}
async function point(locator,start=0,end=10,select=false){
 await locator.scrollIntoViewIfNeeded();return locator.evaluate((el,{start,end,select})=>{const text=el.firstChild,range=document.createRange();range.setStart(text,start);range.setEnd(text,end);if(select){const s=window.getSelection();s.removeAllRanges();s.addRange(range)}const r=range.getBoundingClientRect();return{x:r.left+r.width/2,y:r.top+r.height/2}},{start,end,select})
}
async function selectTerm(page,phone,paragraph){
 const p=await point(paragraph,0,10,false),textMenu=page.getByRole('menu',{name:'Selected text',exact:true})
 if(phone){
  // Real trusted touch-origin gesture, not a synthetic DOM Range after a
  // mouse click. The renderer may provide native selection or the app's
  // stationary-hold fallback in emulation; Add to Terms must be exact.
  const cdp=await page.context().newCDPSession(page)
  try{await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[p]});await page.waitForTimeout(800);await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await page.waitForTimeout(260)}finally{await cdp.detach()}
  assert.equal(await page.evaluate(()=>window.getSelection()?.toString().trim()),'Networking')
  if(!await textMenu.isVisible())await btn(page,'Text actions').tap()
 }else{await page.mouse.dblclick(p.x,p.y);assert.equal(await page.evaluate(()=>window.getSelection()?.toString().trim()),'Networking');await page.mouse.click(p.x,p.y,{button:'right'})}
 await textMenu.waitFor()
 const add=textMenu.getByRole('menuitem',{name:'Add to Terms',exact:true});if(phone)await add.tap();else await add.click()
 const choose=page.getByRole('dialog',{name:'Add to Terms'});await choose.waitFor();await choose.locator('select[name=destination]').selectOption({label:'Desktop / Native Terms.terms (current folder)'});await btn(choose,'Continue').click();await choose.waitFor({state:'hidden'})
 return page.getByRole('dialog',{name:'Add term'})
}
async function showNote(page){
 const dock=page.locator('#dock')
 if(!await dock.isVisible())await btn(page,'Show open windows').click()
 await btn(dock,'Show Native Notes.notes').click();await page.locator('.notes-reading').waitFor()
}
async function previewAt(page,phone,p){
 if(phone)await page.touchscreen.tap(p.x,p.y);else await page.mouse.move(p.x,p.y)
 const preview=page.getByRole('region',{name:'Saved Terms preview'});await preview.waitFor();assert.match(await preview.innerText(),/பிணையம்/);assert.match(await preview.innerText(),/Shared memory cue/);await btn(preview,'Close term preview').click()
}
try{
 browser=await chromium.launch({headless:true});for(const phone of [false,true]){
  const context=await browser.newContext({viewport:phone?{width:390,height:844}:{width:1280,height:800},isMobile:phone,hasTouch:phone,reducedMotion:'reduce'});contexts.push(context)
  const page=await context.newPage();page.setDefaultTimeout(45000);const offOrigin=[],errors=[];page.on('request',r=>{if(/^https?:/.test(r.url())&&!r.url().startsWith(url))offOrigin.push(r.url())});page.on('pageerror',e=>errors.push(e.message))
  await page.goto(url);await page.locator('#desktop .finder-desktop[role="region"]').waitFor();await page.waitForFunction(()=>document.documentElement.dataset.studyOffline==='ready'&&!!navigator.serviceWorker.controller,undefined,{timeout:120000});await context.setOffline(true)
  await create(page,'Terms File (.terms)','Native Terms');await close(page,'Native Terms.terms')
  await create(page,'Notes File (.notes)','Native Notes');await btn(win(page),'New note').click();await page.getByRole('textbox',{name:'Note title',exact:true}).fill('Reader fixture')
  let editor=page.locator('.editor.tiptap');await editor.waitFor();await editor.evaluate(el=>el.editor.commands.setContent('<p>Networking and NetworkingX and net<strong>work</strong>ing.</p><p>Net</p><p>working</p><pre><code>Networking</code></pre><p><a href="https://example.invalid/Networking">Networking</a></p>',{emitUpdate:true}));await btn(win(page),'Save note').click();await page.locator('.notes-reading .rich').waitFor()
  const reader=page.locator('.notes-reading .rich');await reader.locator('pre code').waitFor();assert.equal(await reader.locator('pre code').textContent(),'Networking','reader preserves zero-relevance authored code');const source=await reader.innerHTML(),paragraph=reader.locator('p').first()
  let term=await selectTerm(page,phone,paragraph);await term.waitFor();assert.equal(await term.getByRole('textbox',{name:'Text',exact:true}).inputValue(),'Networking');await btn(term,'Cancel').click();await term.waitFor({state:'hidden'})
  await showNote(page);assert.equal(await reader.locator('pre code').textContent(),'Networking');assert.equal(await reader.innerHTML(),source)
  term=await selectTerm(page,phone,paragraph);await term.waitFor();await term.getByRole('textbox',{name:'Meaning',exact:true}).fill('பிணையம்');await term.getByRole('textbox',{name:'Memory Trick',exact:true}).fill('Shared memory cue');await term.locator('.editor.tiptap').waitFor();await btn(term,'Save').click();await term.waitFor({state:'hidden'})
  await showNote(page);await page.evaluate(()=>window.getSelection()?.removeAllRanges())
  await page.waitForFunction(()=>CSS.highlights?.get('study-saved-term')?.size===2)
  await previewAt(page,phone,await point(paragraph))
  await previewAt(page,phone,await point(paragraph.locator("strong"),0,4))
  assert.equal(await reader.innerHTML(),source,'saved reader HTML changed by highlight')
  // Saved reader only: the editor must not generate highlights, suggestions
  // or previews during actual typing. Measure locally without magic threshold.
  await btn(win(page),'Edit note').click();editor=page.locator('.editor.tiptap');await editor.waitFor();await page.waitForFunction(()=>!CSS.highlights?.has('study-saved-term'))
  const t=performance.now();await editor.fill('Networking typing while editing');await page.waitForTimeout(250);const typingMs=Math.round(performance.now()-t-250)
  assert.equal(await page.evaluate(()=>CSS.highlights?.has('study-saved-term')),false);assert.equal(await page.locator('.saved-term-preview').count(),0)
  page.once('dialog',d=>d.accept());await btn(win(page),'Cancel note editing').click();await reader.waitFor();assert.equal(await reader.innerHTML(),source)
  await close(page,'Native Notes.notes','Native Terms.terms');await close(page,'Native Terms.terms')
  await create(page,'Concept File (.concept)','Native Concepts');await btn(win(page),'Add concept').click();await page.getByRole('textbox',{name:'Concept text',exact:true}).fill('Concept fixture');await page.getByRole('textbox',{name:'Concept memory trick',exact:true}).fill('Networking');editor=page.locator('.editor.tiptap');await editor.waitFor();await editor.fill('Networking extra content');await btn(win(page),'Save').click();const concept=page.locator('.concepts-collection .collection-extra .rich p');await concept.waitFor();await page.waitForFunction(()=>CSS.highlights?.get('study-saved-term')?.size>=2)
  await previewAt(page,phone,await point(concept));assert.match(await concept.innerText(),/Networking extra content/)
  assert.deepEqual(offOrigin,[]);assert.deepEqual(errors,[]);console.log('SAVED_TERMS_READER_NATIVE '+JSON.stringify({phone,typingMs,offline:true,sourceHTMLUnchanged:true,conceptPreview:true,hoverOrTap:true}))
  await context.close()
 }
}finally{await Promise.allSettled(contexts.map(c=>c.close()));await browser?.close();server.closeAllConnections?.();await new Promise(ok=>server.close(ok))}
