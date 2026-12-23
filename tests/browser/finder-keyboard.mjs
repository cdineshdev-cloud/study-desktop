/** Actual trusted Chromium keyboard Finder gate at desktop and touch-sized
 * viewport. Tiny disposable synthetic folders only; no user content, backup
 * activation, or direct application database writes. */
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile,stat} from 'node:fs/promises'
import {resolve,join,extname} from 'node:path'
import {createRequire} from 'node:module'
const require=createRequire(import.meta.url),{chromium}=require(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const dist=resolve(process.argv[2]||'dist'),prefix='/study-desktop/'
const mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.wasm':'application/wasm','.woff2':'font/woff2'}
await stat(join(dist,'index.html'))
const server=createServer(async(req,res)=>{
 try{
  const u=new URL(req.url,'http://localhost'),leaf=decodeURIComponent(u.pathname.slice(prefix.length))||'index.html'
  if(req.method!=='GET'||!u.pathname.startsWith(prefix)||leaf.includes('/')||leaf.includes('\\')||leaf==='.'||leaf==='..'){res.writeHead(404);res.end('not found');return}
  const data=await readFile(join(dist,leaf));res.writeHead(200,{'Content-Type':mime[extname(leaf)]||'application/octet-stream','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'});res.end(data)
 }catch{if(!res.headersSent)res.writeHead(404);res.end('not found')}
})
await new Promise((ok,bad)=>server.listen(0,'127.0.0.1',ok).once('error',bad))
const url='http://127.0.0.1:'+server.address().port+prefix,origin=new URL(url).origin
const btn=(scope,name)=>scope.getByRole('button',{name,exact:true})
async function wait(locator){await locator.waitFor({state:'visible',timeout:30000});return locator}
async function createFolder(page,scope,name){
 const launch=btn(scope,scope===page?'Create or manage desktop':'Create item')
 await launch.focus();await launch.press('Enter')
 const menu=await wait(page.getByRole('menu',{name:'File actions'}))
 await menu.getByRole('menuitem',{name:'New Folder',exact:true}).press('Enter')
 const dlg=await wait(page.locator('dialog[open]'))
 // Native close() clears [open] before its queued close event runs cleanup
 // and restores focus. Wait for the actual mounted dialog to be removed.
 const mounted=page.locator('dialog[aria-label='+JSON.stringify(await dlg.getAttribute('aria-label'))+']')
 assert.equal(await mounted.count(),1);await dlg.locator('input[name=name]').fill(name)
 await btn(dlg,'Create').click();await mounted.waitFor({state:'detached'})
}
async function keyboardFinderItems(page,scope){
 await wait(btn(scope,'Finder QA Alpha — Folder'));await wait(btn(scope,'Finder QA Beta — Folder'))
 const tiles=scope.locator('.file-tile')
 assert.equal(await tiles.count(),2,'Expected exactly the two synthetic Finder items')
 const first=tiles.first(),last=tiles.last()
 const firstId=await first.evaluate(el=>el.closest('[data-file-id]').dataset.fileId),lastId=await last.evaluate(el=>el.closest('[data-file-id]').dataset.fileId)
 assert.notEqual(firstId,lastId)
 // Read only the two exact synthetic records so accidental mutations can't be
 // masked by an unchanged DOM or by merely closing a Properties modal.
 const stored=()=>page.evaluate(async ids=>{
  const pointer=JSON.parse(localStorage.getItem('study.desktop.active-library.v1')||'null')
  const db=await new Promise((resolve,reject)=>{const r=indexedDB.open(pointer?.active.name||'study-desktop');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);r.onupgradeneeded=()=>{r.transaction.abort();reject(Error('Unexpected DB creation'))}})
  try{const tx=db.transaction('entries','readonly');return await Promise.all(ids.map(id=>new Promise((resolve,reject)=>{const r=tx.objectStore('entries').get(id);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)})))}finally{db.close()}
 },[firstId,lastId])
 const before=await stored();assert.ok(before.every(x=>x?.id&&x.type==='folder'))
 const focused=loc=>loc.evaluate(el=>document.activeElement===el)
 const waitFocus=async(loc,label)=>{
  const id=await loc.evaluate(el=>el.closest('[data-file-id]').dataset.fileId)
  await page.waitForFunction(id=>document.activeElement?.classList.contains('file-tile')&&document.activeElement?.closest('[data-file-id]')?.dataset.fileId===id,id)
  assert.ok(await focused(loc),label)
 }
 const selection=async(a,b)=>page.waitForFunction(({firstId,lastId,a,b})=>{
  const pressed=id=>document.querySelector('[data-file-id='+JSON.stringify(id)+'] .file-tile')?.getAttribute('aria-pressed')
  return pressed(firstId)===String(a)&&pressed(lastId)===String(b)
 },{firstId,lastId,a,b})
 await first.focus();await page.keyboard.press('Escape');await selection(false,false)
 assert.equal(await first.getAttribute('aria-pressed'),'false');assert.equal(await last.getAttribute('aria-pressed'),'false')
 await page.keyboard.press('Space');await selection(true,false);assert.equal(await first.getAttribute('aria-pressed'),'true')
 await page.keyboard.press('End');await waitFocus(last,'Finder End must focus last file')
 assert.equal(await first.getAttribute('tabindex'),'-1');assert.equal(await last.getAttribute('tabindex'),'0')
 assert.equal(await first.getAttribute('aria-pressed'),'true','navigation must not discard selected file')
 assert.equal(await last.getAttribute('aria-pressed'),'false','navigation is not selection')
 await page.keyboard.press('Home');await waitFocus(first,'Finder Home must focus first file')
 await page.keyboard.press('End');await waitFocus(last,'Finder End restores second focus')
 const menu=page.getByRole('menu',{name:'File actions'}),enabled=menu.locator('button[role=menuitem]:not(:disabled)')
 const openMenu=async()=>{
  assert.ok(await focused(last),'item context menu must originate from second file')
  await page.keyboard.press('Shift+F10');await wait(menu);await selection(false,true)
  assert.equal(await first.getAttribute('aria-pressed'),'false','context selection must follow focused item')
  assert.equal(await last.getAttribute('aria-pressed'),'true')
  assert.ok(await enabled.count()>2);assert.ok(await focused(enabled.first()),'menu opens with first enabled item focused')
  assert.ok(await enabled.evaluateAll(items=>items.every(el=>el.tabIndex===-1)),'menu commands must not each add a Tab stop')
 }
 const dismiss=async(key)=>{
  await page.keyboard.press(key);await menu.waitFor({state:'hidden'})
  await page.waitForFunction(id=>document.activeElement?.closest('[data-file-id]')?.dataset.fileId===id&&document.activeElement?.classList.contains('file-tile'),lastId)
  assert.ok(await focused(last),'dismissal must restore the exact originating item')
 }
 await openMenu()
 await page.keyboard.press('End');assert.ok(await focused(enabled.last()),'menu End must focus last enabled command')
 await page.keyboard.press('ArrowDown');assert.ok(await focused(enabled.first()),'menu ArrowDown wraps to first command')
 await page.keyboard.press('ArrowUp');assert.ok(await focused(enabled.last()),'menu ArrowUp wraps to last command')
 await page.keyboard.press('Home');assert.ok(await focused(enabled.first()),'menu Home must focus first enabled command')
 await dismiss('Tab')
 // Next real browser Tab is not intercepted by a stale menu or focus trap.
 await page.keyboard.press('Tab')
 const itemActions=scope.locator('[data-file-id='+JSON.stringify(lastId)+'] .file-actions')
 assert.ok(await focused(itemActions),'ordinary Tab after menu closes must reach the item actions button')
 assert.equal(await menu.count(),0)
 await last.focus();await openMenu();await dismiss('Shift+Tab')
 await page.keyboard.press('Shift+Tab')
 assert.ok(await page.evaluate(id=>document.activeElement!==document.body&&!document.activeElement?.closest('.finder-menu')&&document.activeElement?.closest('[data-file-id]')?.dataset.fileId!==id,lastId),'ordinary backward Tab did not escape the originating tile')
 await last.focus();await openMenu();await dismiss('Escape')
 // Open a harmless action via real keyboard navigation, inspect the exact
 // selected file, then cancel without changing its durable record.
 await openMenu();await page.keyboard.press('End');await page.keyboard.press('ArrowUp')
 const properties=menu.getByRole('menuitem',{name:'Properties',exact:true})
 assert.ok(await focused(properties),'Properties is keyboard-reachable from item menu')
 await page.keyboard.press('Enter')
 const info=await wait(page.getByRole('dialog',{name:'Properties',exact:true}))
 const expectedName=(await last.getAttribute('aria-label')).replace(/ — Folder$/,'')
 assert.equal(await info.locator('input[name=name]').inputValue(),expectedName,'Properties opened wrong file')
 await page.keyboard.press('Escape');await info.waitFor({state:'hidden'})
 await page.waitForFunction(id=>document.activeElement?.closest('[data-file-id]')?.dataset.fileId===id&&document.activeElement?.classList.contains('file-tile'),lastId)
 assert.ok(await focused(last),'dialog cancellation returns to selected origin')
 assert.equal(await tiles.count(),2);assert.deepEqual(await stored(),before,'Keyboard context inspection must not write either record')
 console.log('PASS actual trusted keyboard Finder selection, sparse focus, menu Tab/Shift+Tab escape, Home/End, and exact Properties cancellation')
}

let browser,context
try{
 browser=await chromium.launch({headless:true})
 for(const phone of [false,true]){
  context=await browser.newContext({viewport:phone?{width:390,height:844}:{width:1280,height:800},isMobile:phone,hasTouch:phone,deviceScaleFactor:phone?2:1,reducedMotion:'reduce',serviceWorkers:'allow'})
  const page=await context.newPage(),errors=[],unexpectedRequests=[];page.setDefaultTimeout(30000)
  page.on('pageerror',e=>errors.push(e.message))
  page.on('request',r=>{const u=new URL(r.url());if(/^https?:$/.test(u.protocol)&&(u.origin!==origin||!u.pathname.startsWith(prefix)))unexpectedRequests.push(r.url())})
  const response=await page.goto(url,{waitUntil:'domcontentloaded'});assert.equal(response?.status(),200)
  await wait(btn(page,'Create or manage desktop'))
  await createFolder(page,page,'Finder keyboard QA')
  const tile=await wait(btn(page,'Finder keyboard QA — Folder'))
  try{
   await tile.focus();assert.ok(await tile.evaluate(el=>document.activeElement===el),'Created folder must own keyboard focus after dialog cleanup');await page.keyboard.press('Enter')
   await page.waitForFunction(()=>document.querySelector('.window.active:not([hidden])')?.getAttribute('aria-label')==='Finder keyboard QA')
  }catch(error){
   const detail=await page.evaluate(()=>({focus:{tag:document.activeElement?.tagName,label:document.activeElement?.getAttribute('aria-label'),className:String(document.activeElement?.className??'')},dialogs:[...document.querySelectorAll('dialog')].map(d=>({label:d.getAttribute('aria-label'),open:d.open})),windows:[...document.querySelectorAll('.window')].map(w=>({label:w.getAttribute('aria-label'),active:w.classList.contains('active'),hidden:w.hidden}))}))
   console.error('FINDER_INITIAL_KEYBOARD_OPEN_FAILURE '+JSON.stringify({phone,detail}));throw error
  }
  const win=page.locator('.window.active:not([hidden])'),key=await win.getAttribute('data-win'),scope=page.locator('[data-win='+JSON.stringify(key)+']')
  await createFolder(page,scope,'Finder QA Alpha');await createFolder(page,scope,'Finder QA Beta')
  assert.equal(await page.locator('[data-win]').count(),1,'opening folder fixtures must not open other windows')
  await keyboardFinderItems(page,scope)
  assert.equal(await scope.getAttribute('data-win'),key);assert.equal(await page.locator('[data-win]').count(),1)
  assert.deepEqual(errors,[]);assert.deepEqual(unexpectedRequests,[])
  console.log('FINDER_KEYBOARD_VERIFIED '+JSON.stringify({viewport:page.viewportSize(),phone,trustedKeyboard:true,recordsUnchanged:true,focusEscapes:true}))
  await context.close();context=undefined
 }
}finally{
 await context?.close();await browser?.close()
 await new Promise(ok=>{server.close(ok);server.closeAllConnections?.()})
}
