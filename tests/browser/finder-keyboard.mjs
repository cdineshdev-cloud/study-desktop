import {openDesktopActions} from '../desktop-actions-helper.mjs'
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
 if(scope===page)await openDesktopActions(page);else{const launch=btn(scope,'Create item');await launch.focus();await launch.press('Enter')}
 const menu=await wait(page.getByRole('menu',{name:'File actions'}))
 await menu.getByRole('menuitem',{name:'New Folder',exact:true}).press('Enter')
 // Closing a native dialog removes open before its queued close handler restores focus.
 const dlg=await wait(page.locator('dialog[aria-label="New Folder"]'));await dlg.locator('input[name=name]').fill(name)
 await btn(dlg,'Create').click();await dlg.waitFor({state:'detached'})
}
async function keyboardFinderItems(page,scope,phone){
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
 // The per-row overflow has its own exact-item context semantics even
 // when a different file remains selected. Real Shift+F10 must match a
 // click on the overflow, including returning focus after modal cancel.
 await first.focus();await page.keyboard.press('Escape');await selection(false,false)
 await page.keyboard.press('Space');await selection(true,false)
 await last.focus();await itemActions.focus();assert.ok(await focused(itemActions))
 await page.keyboard.press('Shift+F10');await wait(menu);await selection(false,true)
 await properties.press('Enter');await wait(info)
 assert.equal(await info.locator('input[name=name]').inputValue(),expectedName,'keyboard overflow opened wrong Properties')
 await page.keyboard.press('Escape');await info.waitFor({state:'hidden'})
 await page.waitForFunction(id=>document.activeElement?.classList.contains('file-actions')&&document.activeElement?.closest('[data-file-id]')?.dataset.fileId===id,lastId)
 assert.ok(await focused(itemActions),'keyboard overflow Properties returns exact opener')
 assert.deepEqual(await stored(),before,'keyboard overflow inspection must not write any record')
 console.log('PASS trusted per-item overflow Shift+F10 with stale selection')
 // Native nested navigation and independent child-window identity. Preserve
 // both synthetic records and the already-verified keyboard assertions.
 const key=await scope.getAttribute('data-win'),parentId=await scope.getAttribute('data-entry-id')
 const alpha=btn(scope,'Finder QA Alpha — Folder'),beta=btn(scope,'Finder QA Beta — Folder')
 const idOf=loc=>loc.evaluate(el=>el.closest('[data-file-id]').dataset.fileId)
 const alphaId=await idOf(alpha),betaId=await idOf(beta)
 const activeId=id=>page.locator('.window.active:not([hidden])[data-entry-id='+JSON.stringify(id)+']')
 const parentActive=async()=>{await wait(activeId(parentId));assert.equal(await activeId(parentId).getAttribute('data-win'),key)}
 await alpha.focus();await page.keyboard.press('Escape');await selection(false,false)
 if(phone)await alpha.tap();else await alpha.dblclick()
 await wait(activeId(alphaId))
 assert.equal(await activeId(alphaId).getAttribute('data-win'),key,'ordinary folder open must retain the same window')
 assert.equal(await page.locator('[data-win]').count(),1)
 const back=btn(scope.locator(phone?':scope > header':'.finder-breadcrumb'),'Back')
 if(phone)await back.tap();else await back.click()
 await parentActive();assert.equal(await page.locator('[data-win]').count(),1)
 await wait(beta)
 if(phone){
  // Focus exposes the existing compact action without relying on a hidden
  // pointer target; the actual menu opening remains a native touch tap.
  const action=btn(scope,'Actions for Finder QA Beta')
  await action.focus();await action.tap()
 }else{await beta.focus();await page.keyboard.press('Shift+F10')}
 await wait(menu)
 const separate=menu.getByRole('menuitem',{name:'Open in New Window',exact:true})
 if(phone)await separate.tap();else await separate.press('Enter')
 await wait(activeId(betaId))
 const childKey=await activeId(betaId).getAttribute('data-win'),child=page.locator('[data-win='+JSON.stringify(childKey)+']')
 assert.notEqual(childKey,key,'separate action must create an independent child window')
 assert.equal(await page.locator('[data-win]').count(),2)
 assert.equal(await scope.getAttribute('data-entry-id'),parentId,'new window must not navigate original folder')
 if(phone)assert.equal(await page.locator('.window:not([hidden])').count(),1,'mobile must display one active fullscreen window')
 const showWindow=async label=>{
  const dock=page.locator('#dock')
  if(!await dock.isVisible()){const handle=btn(page,'Show open windows');if(phone)await handle.tap();else await handle.click()}
  const item=await wait(btn(dock,'Show '+label));if(phone)await item.tap();else await item.click()
 }
 await showWindow('Finder keyboard QA');await parentActive()
 assert.equal(await child.getAttribute('data-entry-id'),betaId)
 assert.equal(await page.locator('[data-win]').count(),2)
 // A different new-tab request for an already open folder must reuse its
 // one existing window rather than silently create a duplicate owner.
 if(phone){const action=btn(scope,'Actions for Finder QA Beta');await action.focus();await action.tap()}else{await beta.focus();await page.keyboard.press('Shift+F10')}
 await wait(menu);const duplicateTab=menu.getByRole('menuitem',{name:'Open in New Tab',exact:true});if(phone)await duplicateTab.tap();else await duplicateTab.press('Enter')
 await wait(activeId(betaId));assert.equal(await activeId(betaId).getAttribute('data-win'),childKey,'Open in New Tab must raise the already open separate owner')
 assert.equal(await scope.getByRole('tablist',{name:'Open folder tabs'}).count(),0,'Existing owner must not be duplicated as a tab')
 await showWindow('Finder QA Beta');await wait(activeId(betaId))
 assert.equal(await activeId(betaId).getAttribute('data-win'),childKey)
 const closeChild=btn(child.locator(':scope > header'),'Close window')
 if(phone){
  // A real touch outside the open Dock context menu (over the active
  // window Close button) dismisses only. Hit-test the transparent
  // coarse-pointer shield, then use a fresh deliberate Close below.
  const dock=page.locator('#dock');if(!await dock.isVisible())await btn(page,'Show open windows').tap()
  const dockParent=btn(dock,'Show Finder keyboard QA');await dockParent.focus();await page.keyboard.press('Shift+F10')
  const dockContext=await wait(page.getByRole('menu',{name:'Window actions for Finder keyboard QA'}))
  const closeBox=await closeChild.boundingBox();assert.ok(closeBox)
  const target={x:closeBox.x+closeBox.width/2,y:closeBox.y+closeBox.height/2}
  assert.ok(await page.evaluate(({x,y})=>document.elementFromPoint(x,y)?.classList.contains('dock-menu-dismiss-shield'),target),'coarse dismissal surface must cover underlying Close')
  await page.touchscreen.tap(target.x,target.y);await dockContext.waitFor({state:'hidden'})
  await dock.waitFor({state:'hidden'});assert.equal(await page.locator('[data-win]').count(),2,'dismissal must preserve both logical windows')
  assert.equal(await activeId(betaId).getAttribute('data-win'),childKey,'dismissal must preserve active child')
  console.log('PASS native Dock menu outside touch consumes underlying Close')
 }
 if(phone)await closeChild.tap();else await closeChild.click()
 await child.waitFor({state:'detached'});await parentActive()
 assert.equal(await page.locator('[data-win]').count(),1)
 assert.equal(await scope.getAttribute('data-entry-id'),parentId)
 // Same actual child can instead become a folder tab of the current window.
 const betaAction=btn(scope,'Actions for Finder QA Beta')
 if(phone){await betaAction.focus();await betaAction.tap()}else{await beta.focus();await page.keyboard.press('Shift+F10')}
 await wait(menu);const newTab=menu.getByRole('menuitem',{name:'Open in New Tab',exact:true});if(phone)await newTab.tap();else await newTab.press('Enter')
 await wait(activeId(betaId));assert.equal(await activeId(betaId).getAttribute('data-win'),key);assert.equal(await page.locator('[data-win]').count(),1)
 const tabs=scope.getByRole('tablist',{name:'Open folder tabs'}),parentTab=tabs.getByRole('tab',{name:'Finder keyboard QA',exact:true}),betaTab=tabs.getByRole('tab',{name:'Finder QA Beta',exact:true})
 await tabs.waitFor();assert.equal(await betaTab.getAttribute('aria-selected'),'true');assert.equal(await tabs.getByRole('tab').count(),2)
 if(phone){const t=await betaTab.boundingBox(),c=await tabs.getByRole('button',{name:'Close tab Finder QA Beta'}).boundingBox();assert.ok(t&&c&&t.width>=44&&t.height>=44&&c.width>=44&&c.height>=44);await parentTab.tap()}else{await betaTab.focus();await betaTab.press('ArrowLeft')}
 await parentActive();assert.equal(await parentTab.getAttribute('aria-selected'),'true')
 // Normal open of a sibling already in an inactive tab must switch to
 // that tab, preserving the original parent tab and its history.
 if(phone)await beta.tap();else await beta.dblclick()
 await wait(activeId(betaId));assert.equal(await activeId(betaId).getAttribute('data-win'),key)
 assert.equal(await tabs.getByRole('tab').count(),2);assert.equal(await parentTab.count(),1,'Opening existing sibling tab must preserve original parent')
 assert.equal(await betaTab.getAttribute('aria-selected'),'true')
 if(phone)await parentTab.tap();else await parentTab.click()
 await parentActive()
 const closeTab=tabs.getByRole('button',{name:'Close tab Finder QA Beta'});if(phone)await closeTab.tap();else await closeTab.click();await tabs.waitFor({state:'detached'});assert.equal(await page.locator('[data-win]').count(),1);await parentActive()
 // Deterministic delayed-frame regression, independent of actual
 // machine paint scheduling. Hold only the old Finder-tab focus callbacks;
 // ordinary frames, window routing, and trusted keyboard input stay real.
 {
  const failures=[],evidence=[],search=btn(scope,'Search folder'),header=scope.locator(':scope > header')
  const hold=async kind=>page.evaluate(kind=>{
   const original=window.requestAnimationFrame,held=[]
   window.requestAnimationFrame=function(callback){const source=String(callback),wanted=kind==='arrow'?source.includes('finder-tab-'):source.includes('.window.active .finder-tabs');if(wanted){held.push(callback);return original.call(window,()=>{})}return original.call(window,callback)}
   window.__releaseFinderTabFocus=()=>{window.requestAnimationFrame=original;delete window.__releaseFinderTabFocus;for(const callback of held)callback(performance.now());return held.length}
  },kind)
  const release=()=>page.evaluate(()=>window.__releaseFinderTabFocus?.()??0)
  const expectedFocus=async(loc,label)=>{await loc.waitFor();await page.waitForFunction(el=>document.activeElement===el,await loc.elementHandle());assert.ok(await focused(loc),label)}
  const stale=async(label,kind,action,committed)=>{
   await hold(kind)
   let released=false
   try{
    await action();await committed();await search.focus();assert.ok(await focused(search),'The newer real Finder Search focus must be acquired')
    const held=await release();released=true;const retained=await focused(search),actual=await page.evaluate(()=>({aria:document.activeElement?.getAttribute('aria-label'),id:document.activeElement?.id,className:document.activeElement?.className}))
    const result={phone,label,held,retained,actual};evidence.push(result);console.log('FINDER_TAB_STALE_FOCUS '+JSON.stringify(result));if(!retained)failures.push(result)
   }finally{if(!released)await release()}
  }
  const newBetaTab=async()=>{await beta.focus();await page.keyboard.press('Shift+F10');await menu.waitFor({state:'visible'});await menu.getByRole('menuitem',{name:'Open in New Tab',exact:true}).press('Enter');await activeId(betaId).waitFor();assert.equal(await tabs.getByRole('tab').count(),2);assert.equal(await activeId(betaId).getAttribute('data-win'),key)}
  const chooseParent=async()=>{await betaTab.focus();await betaTab.press('ArrowLeft');await parentActive();assert.equal(await parentTab.getAttribute('aria-selected'),'true')}
  const closeBeta=async()=>{const control=btn(tabs,'Close tab Finder QA Beta');await control.focus();await control.press('Enter');await tabs.waitFor({state:'detached'});await parentActive();assert.equal(await page.locator('[data-win]').count(),1)}
  // Ordinary keyboard open/arrow focus lands on selected owner, without any
  // intervening focus request; closing last peer lands on surviving header.
  await newBetaTab();await expectedFocus(betaTab,'Ordinary tab open focuses selected tab')
  await chooseParent();await expectedFocus(parentTab,'Ordinary arrow switch focuses selected tab')
  await stale('arrow-to-inactive','arrow',async()=>{await parentTab.focus();await parentTab.press('ArrowRight')},async()=>{await activeId(betaId).waitFor();assert.equal(await betaTab.getAttribute('aria-selected'),'true')})
  await chooseParent();await expectedFocus(parentTab,'Ordinary arrow switch remains usable after newer focus')
  await stale('close-inactive','open-close',closeBeta,async()=>{await tabs.waitFor({state:'detached'});await parentActive()})
  await stale('open-new-tab','open-close',newBetaTab,async()=>{await activeId(betaId).waitFor();assert.equal(await betaTab.getAttribute('aria-selected'),'true')})
  await chooseParent();await expectedFocus(parentTab,'Ordinary selected tab focus survives new-tab race')
  await closeBeta();await expectedFocus(header,'Ordinary final close focuses surviving Finder header')
  assert.deepEqual(await stored(),before,'Delayed tab focus must preserve exact saved folders');assert.equal(await page.locator('[data-win]').count(),1);assert.equal(await scope.getAttribute('data-entry-id'),parentId)
  assert.deepEqual(failures,[],'Old Finder-tab focus steals a newer real control focus: '+JSON.stringify(evidence))
  console.log('FINDER_TAB_FOCUS_NATIVE_PASS '+JSON.stringify({phone,evidence,recordsUnchanged:true,oneWindow:true}))
 }
 console.log('PASS native folder tab same-window switch/close and independent window identity')
 assert.deepEqual(await stored(),before,'nested navigation and separate window must not mutate the folder records')
 console.log('PASS native nested folder same-window navigation, separate child window, Dock restoration and exact child close')
 console.log('PASS actual trusted keyboard Finder selection, sparse focus, menu Tab/Shift+Tab escape, Home/End, and exact Properties cancellation')
}


/** Real coarse-pointer toolbar geometry, including a narrow floating
 * tablet window. Respect actual panel width rather than viewport alone. */
async function nativeCompactToolbar(page,scope){
 const panel=scope.locator('.finder-window')
 const search=scope.getByRole('textbox',{name:'Search this folder'})
 const measure=()=>panel.evaluate(el=>{
  const rect=node=>{const r=node.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height,right:r.right,bottom:r.bottom,cy:r.top+r.height/2}}
  const history=el.querySelector('.finder-history-bar'),toolbar=el.querySelector('.finder-toolbar'),search=el.querySelector('.finder-search'),path=el.querySelector('.finder-path-bar')
  const controls=[...history.querySelectorAll('button'),...toolbar.querySelectorAll('button'),...search.querySelectorAll('input,button')].map(node=>{const r=rect(node),hit=document.elementFromPoint(r.x+r.w/2,r.y+r.h/2);return {label:node.getAttribute('aria-label'),disabled:node.disabled,...r,hit:!!hit&&(node===hit||node.contains(hit))}})
  return {panel:rect(el),history:rect(history),toolbar:rect(toolbar),search:rect(search),path:rect(path),controls,overflow:el.scrollWidth>el.clientWidth+1,rootOverflow:document.documentElement.scrollWidth>innerWidth+1}
 })
 const check=state=>{
  const report=JSON.stringify(state)
  assert.ok(!state.overflow&&!state.rootOverflow,report)
  assert.ok(Math.abs(state.history.cy-state.toolbar.cy)<=5&&state.toolbar.x>=state.history.right-1,report)
  // The controls may take up a second row on narrow safe-area insets.
  const sameRow=Math.abs(state.search.cy-state.toolbar.cy)<=5
  if(sameRow)assert.ok(state.search.x>=state.toolbar.right-1,report)
  else assert.ok(state.search.y>=state.toolbar.bottom-1,report)
  if(state.panel.w>=440)assert.ok(sameRow,report)
  assert.ok(state.search.right<=state.panel.right+1,report)
  for(const control of state.controls)assert.ok(control.w>=44&&control.h>=44&&(control.disabled||control.hit),report)
 }
 assert.equal((await btn(scope,'Create item').innerText()).trim(),'')
 assert.equal(await search.count(),0,'Search collapsed by default')
 assert.equal(await btn(scope,'Search folder').getAttribute('aria-expanded'),'false')
 const idle=await measure();check(idle)
 assert.ok(Math.abs(idle.search.cy-idle.toolbar.cy)<=5,'Collapsed search occupies only the command row')
 await btn(scope,'Search folder').tap();await search.waitFor();assert.ok(await search.evaluate(el=>document.activeElement===el))
 check(await measure())
 await search.fill('tablet search fixture');await btn(scope,'Clear search').waitFor();await search.press('Escape');assert.equal(await search.inputValue(),'tablet search fixture')
 check(await measure());await btn(scope,'Clear search').tap();await search.waitFor({state:'detached'});assert.ok(await btn(scope,'Search folder').evaluate(el=>document.activeElement===el));check(await measure())
 await btn(scope,'Search folder').tap();assert.equal(await search.inputValue(),'');await search.press('Escape');await search.waitFor({state:'detached'})
 console.log('COARSE_FINDER_TOOLBAR '+JSON.stringify({viewport:page.viewportSize(),minTarget:44}))
}

/** Grid overflow occupies its own reserved rail, not the tile's icon or name.
 * Coarse pointers must be hittable before focus at standard phone and Android
 * desktop-site widths. Fine pointers reveal the same rail on real hover. */
async function nativeGridActionHitTest(page,scope,touch,phone){
 const toggle=btn(scope,'Switch to grid view')
 if(await toggle.isVisible()){if(touch)await toggle.tap();else await toggle.click()}
 await wait(scope.locator('.finder-grid'))
 const alpha=await wait(btn(scope,'Finder QA Alpha — Folder')),beta=await wait(btn(scope,'Finder QA Beta — Folder'))
 const action=btn(scope,'Actions for Finder QA Beta'),parentId=await scope.getAttribute('data-entry-id'),betaId=await beta.evaluate(el=>el.closest('[data-file-id]').dataset.fileId)
 const tapAt=async(x,y)=>{if(touch)await page.touchscreen.tap(x,y);else await page.mouse.click(x,y)}
 const relativeGeometry=()=>scope.locator('.finder-grid').evaluate(el=>{const tiles=[...el.querySelectorAll('.file-tile')],base=tiles[0].getBoundingClientRect();return tiles.map(t=>{const r=t.getBoundingClientRect();return [r.x-base.x,r.y-base.y,r.width,r.height]})})
 const before=await relativeGeometry()
 if(!touch){const tile=await beta.boundingBox();await page.mouse.move(tile.x+tile.width/2,tile.y+tile.height/2)}
 await action.scrollIntoViewIfNeeded()
 const bounds=await action.evaluate(el=>{const r=el.getBoundingClientRect(),tile=el.previousElementSibling.getBoundingClientRect(),style=getComputedStyle(el);return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width,height:r.height,tileBottom:tile.bottom,opacity:Number(style.opacity),pointerEvents:style.pointerEvents}})
 assert.ok(bounds.width>=(touch?44:30)-1&&bounds.height>=(touch?44:30)-1,'independent grid overflow target dimensions')
 assert.ok(bounds.tileBottom<=bounds.top+1,'grid overflow must not cover the file open button')
 assert.equal(bounds.opacity,1,'grid action is visibly available without focusing');assert.notEqual(bounds.pointerEvents,'none')
 const edge={x:bounds.right-2,y:bounds.bottom-2}
 const snapshot=()=>scope.locator('.finder-grid').evaluate((grid,point)=>{
  const rect=el=>{if(!el)return null;const r=el.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height}}
  const pane=grid.parentElement,act=pane.querySelector('[aria-label="Actions for Finder QA Beta"]'),selection=pane.querySelector('.finder-selection-actions'),hit=document.elementFromPoint(point.x,point.y)
  return {action:rect(act),tiles:[...grid.querySelectorAll('.file-tile')].map(rect),grid:rect(grid),selection:rect(selection),selectionAfterGrid:!!selection&&!!(grid.compareDocumentPosition(selection)&Node.DOCUMENT_POSITION_FOLLOWING),scroll:{top:grid.scrollTop,left:grid.scrollLeft,clientWidth:grid.clientWidth,clientHeight:grid.clientHeight,scrollWidth:grid.scrollWidth,scrollHeight:grid.scrollHeight},pane:{top:pane.scrollTop,left:pane.scrollLeft},viewport:{x:window.scrollX,y:window.scrollY,width:innerWidth,height:innerHeight},active:document.activeElement?.getAttribute('aria-label')||document.activeElement?.textContent?.slice(0,40),hit:{tag:hit?.tagName,cls:typeof hit?.className==='string'?hit.className:hit?.getAttribute('class'),button:hit?.closest('button')?.getAttribute('aria-label')},shield:!!document.querySelector('.finder-menu-dismiss-shield')}
 },edge)
 const absoluteBefore=await snapshot()
 assert.ok(await page.evaluate(({x,y})=>document.elementFromPoint(x,y)?.closest('.file-actions')?.getAttribute('aria-label')==='Actions for Finder QA Beta',edge),'grid action edge must hit the overflow button')
 await tapAt(edge.x,edge.y)
 const menu=await wait(page.getByRole('menu',{name:'File actions'}))
 assert.equal(await scope.getAttribute('data-entry-id'),parentId,'grid overflow must never navigate to the folder')
 assert.deepEqual(await relativeGeometry(),before,'selection cannot change relative file tile positions/sizes')
 const openLayout=await snapshot()
 console.log('FINDER_MENU_GEOMETRY_OPEN '+JSON.stringify({viewport:page.viewportSize(),before:absoluteBefore,open:openLayout}))
 assert.deepEqual(openLayout.action,absoluteBefore.action,'menu selection must preserve absolute grid overflow bounds')
 assert.deepEqual(openLayout.tiles,absoluteBefore.tiles,'menu selection must preserve absolute file tile bounds')
 if(touch)assert.ok(openLayout.selection?.h>=44&&openLayout.selectionAfterGrid,'Selection commands retain 44px height after the file viewport')
 for(const name of ['Rename','Copy','Cut','Duplicate','Move to Trash'])assert.ok(await menu.getByRole('menuitem',{name,exact:true}).isVisible(),name+' missing from grid item menu')
 assert.equal(await alpha.getAttribute('aria-pressed'),'false');assert.equal(await beta.getAttribute('aria-pressed'),'true')
 if(touch){
  const dismissPoint=await alpha.evaluate(el=>{const r=el.getBoundingClientRect();const candidates=[[r.left+2,r.top+2],[r.right-2,r.top+2],[r.left+2,r.bottom-2],[r.right-2,r.bottom-2],[r.left+r.width/2,r.top+r.height/2]];const point=candidates.find(([x,y])=>document.elementFromPoint(x,y)?.closest('.finder-menu-dismiss-shield'));return point?{x:point[0],y:point[1]}:null})
  // A narrow phone menu can overlap the entire sibling. Fall back to a
  // real underlying control (not arbitrary blank space) outside the menu.
  const fallback=await scope.evaluate(el=>{
   const nodes=el.querySelectorAll('.finder-toolbar button,.finder-history-bar button,.finder-path-bar button,header button')
   for(const node of nodes){const r=node.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;if(document.elementFromPoint(x,y)?.closest('.finder-menu-dismiss-shield'))return {x,y}}
   return null
  })
  const outside=dismissPoint||fallback
  assert.ok(outside,'an underlying interactive target outside menu is owned by dismissal shield')
  await tapAt(outside.x,outside.y);await menu.waitFor({state:'hidden'})
  assert.equal(await scope.getAttribute('data-entry-id'),parentId,'dismissal must not open the underlying sibling')
  assert.equal(await alpha.getAttribute('aria-pressed'),'false','dismissal must not select the underlying sibling')
  const dismissedLayout=await snapshot()
  console.log('FINDER_MENU_GEOMETRY_DISMISSED '+JSON.stringify({viewport:page.viewportSize(),before:absoluteBefore,open:openLayout,dismissed:dismissedLayout}))
  assert.deepEqual(dismissedLayout.action,absoluteBefore.action,'dismissal must preserve absolute overflow bounds')
  assert.deepEqual(dismissedLayout.tiles,absoluteBefore.tiles,'dismissal must preserve absolute file tile bounds')
  assert.equal(dismissedLayout.scroll.top,absoluteBefore.scroll.top,'dismissal must not scroll the file viewport')
  assert.equal(dismissedLayout.pane.top,absoluteBefore.pane.top,'dismissal must not scroll the Finder pane')
  assert.ok(await page.evaluate(({x,y})=>document.elementFromPoint(x,y)?.closest('.file-actions')?.getAttribute('aria-label')==='Actions for Finder QA Beta',edge),'dismissal must preserve the same live grid overflow hit target')
  await tapAt(edge.x,edge.y);await menu.waitFor({state:'visible'})
 }
 const properties=menu.getByRole('menuitem',{name:'Properties',exact:true});if(touch)await properties.tap();else await properties.click()
 const info=await wait(page.getByRole('dialog',{name:'Properties',exact:true}));assert.equal(await info.locator('input[name=name]').inputValue(),'Finder QA Beta')
 await page.keyboard.press('Escape');await info.waitFor({state:'hidden'})
 const tile=await beta.boundingBox();assert.ok(tile)
 const center={x:tile.x+tile.width/2,y:tile.y+tile.height/2}
 assert.ok(await page.evaluate(({x,y})=>document.elementFromPoint(x,y)?.closest('.file-tile')?.getAttribute('aria-label')==='Finder QA Beta — Folder',center),'grid center must still hit file')
 if(touch)await tapAt(center.x,center.y);else await page.mouse.dblclick(center.x,center.y)
 await page.waitForFunction(id=>document.querySelector('.window.active:not([hidden])')?.getAttribute('data-entry-id')===id,betaId)
 assert.equal(await page.locator('[data-win]').count(),1)
 const back=btn(scope.locator(phone?':scope > header':'.finder-breadcrumb'),'Back')
 if(touch)await back.tap();else await back.click()
 await page.waitForFunction(id=>document.querySelector('.window.active:not([hidden])')?.getAttribute('data-entry-id')===id,parentId)
 console.log('PASS trusted grid overflow and fresh file open '+JSON.stringify({viewport:page.viewportSize(),touch,width:bounds.width,height:bounds.height}))
}

/** Regression: the visible row ellipsis occupies its own non-overlapping cell,
 * including Android Desktop-site mode (wide layout but coarse touch pointer).
 * Use trusted coordinate events, not locators touching the center by default. */
async function nativeListActionHitTest(page,scope,touch){
 const toggle=btn(scope,'Switch to list view')
 if(await toggle.isVisible()){if(touch)await toggle.tap();else await toggle.click()}
 await wait(scope.locator('.finder-list'))
 const alpha=await wait(btn(scope,'Finder QA Alpha — Folder')),beta=await wait(btn(scope,'Finder QA Beta — Folder'))
 const target=btn(scope,'Actions for Finder QA Beta')
 const parentId=await scope.getAttribute('data-entry-id'),betaId=await beta.evaluate(el=>el.closest('[data-file-id]').dataset.fileId)
 const tapAt=async(x,y)=>{if(touch)await page.touchscreen.tap(x,y);else await page.mouse.click(x,y)}
 const bounds=await target.evaluate(el=>{const r=el.getBoundingClientRect(),t=el.previousElementSibling.getBoundingClientRect(),row=el.parentElement.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width,height:r.height,tileRight:t.right,rowRight:row.right}})
 assert.ok(bounds.width>=(touch?56:38)-1&&bounds.height>=(touch?48:36)-1,'row actions must keep an accessible independent target')
 assert.ok(bounds.tileRight<=bounds.left+1&&Math.abs(bounds.rowRight-bounds.right)<2,'action cell must not overlay the open tile or leave a dead strip')
 const edge={x:Math.min(bounds.right-2,page.viewportSize().width-2),y:(bounds.top+bounds.bottom)/2}
 assert.ok(await page.evaluate(({x,y})=>document.elementFromPoint(x,y)?.closest('.file-actions')?.getAttribute('aria-label')==='Actions for Finder QA Beta',edge),'far-right touch hit must resolve to the file action, not tile')
 await tapAt(edge.x,edge.y)
 const menu=await wait(page.getByRole('menu',{name:'File actions'}))
 assert.equal(await scope.getAttribute('data-entry-id'),parentId,'ellipsis must not open the folder')
 for(const name of ['Rename','Copy','Cut','Duplicate','Move to Trash'])assert.ok(await menu.getByRole('menuitem',{name,exact:true}).isVisible(),name+' missing from exact item actions')
 assert.equal(await alpha.getAttribute('aria-pressed'),'false');assert.equal(await beta.getAttribute('aria-pressed'),'true')
 const properties=menu.getByRole('menuitem',{name:'Properties',exact:true});if(touch)await properties.tap();else await properties.click()
 const info=await wait(page.getByRole('dialog',{name:'Properties',exact:true}));assert.equal(await info.locator('input[name=name]').inputValue(),'Finder QA Beta')
 await page.keyboard.press('Escape');await info.waitFor({state:'hidden'})
 // Fresh open gesture: same row remains an ordinary tile, never intercepted by the action.
 const tile=await beta.boundingBox();assert.ok(tile)
 const center={x:tile.x+tile.width/2,y:tile.y+tile.height/2}
 assert.ok(await page.evaluate(({x,y})=>document.elementFromPoint(x,y)?.closest('.file-tile')?.getAttribute('aria-label')==='Finder QA Beta — Folder',center))
 if(touch)await tapAt(center.x,center.y);else await page.mouse.dblclick(center.x,center.y)
 await page.waitForFunction(id=>document.querySelector('.window.active:not([hidden])')?.getAttribute('data-entry-id')===id,betaId)
 assert.equal(await page.locator('[data-win]').count(),1,'fresh file tile opening retains one Finder window')
 console.log('PASS trusted list action edge and fresh tile open '+JSON.stringify({viewport:page.viewportSize(),touch,actionWidth:bounds.width,actionHeight:bounds.height}))
}

/** Native nested Trash confirmation: the synthetic invoking file row is
 * removed only after explicit Delete, but focus must remain in Trash. */
async function nativeTrashFocus(page,scope){
 await btn(scope.locator(':scope > header'),'Close window').press('Enter')
 await scope.waitFor({state:'detached'})
 await createFolder(page,page,'Trash focus QA')
 const tile=await wait(btn(page,'Trash focus QA — Folder')),id=await tile.evaluate(el=>el.closest('[data-file-id]').dataset.fileId)
 await tile.focus();await page.keyboard.press('Shift+F10')
 const menu=await wait(page.getByRole('menu',{name:'File actions'}))
 await menu.getByRole('menuitem',{name:'Move to Trash',exact:true}).press('Enter')
 const move=await wait(page.getByRole('dialog',{name:'Move to Trash?',exact:true}))
 await btn(move,'Move to Trash').press('Enter');await move.waitFor({state:'detached'});await tile.waitFor({state:'detached'})
 const desktop=page.locator('#desktop .finder-desktop[role="region"]'),trashButton=await wait(btn(desktop,'Trash'))
 // Deliberately hold the old deferred window-header focus frame. A slow
 // browser can commit the new window while that frame remains pending;
 // focusing the actual Delete control and pressing Enter must remain valid.
 // All unrelated animation frames and real keyboard events stay untouched.
 await page.evaluate(()=>{
  const raf=window.requestAnimationFrame,held=[]
  window.requestAnimationFrame=function(callback){if(String(callback).includes('.window.active:not([hidden])>header')){held.push(callback);return raf.call(window,()=>{})}return raf.call(window,callback)}
  window.__releaseTrashHeaderFocusFrame=()=>{window.requestAnimationFrame=raf;delete window.__releaseTrashHeaderFocusFrame;for(const callback of held)callback(performance.now());return held.length}
 })
 await trashButton.focus();await page.keyboard.press('Enter')
 const trash=await wait(page.getByRole('region',{name:'Trash',exact:true})),opener=await wait(btn(trash,'Permanently delete Trash focus QA')),closeTrash=btn(trash,'Close window')
 const initialHeaderFocus=await trash.evaluate(el=>document.activeElement===el.querySelector(':scope > header'))
 await opener.focus()
 const delayedFrames=await page.evaluate(()=>window.__releaseTrashHeaderFocusFrame())
 assert.ok(await opener.evaluate(el=>document.activeElement===el),'Deferred system-window header focus must not steal the newly focused Trash Delete control')
 assert.equal(initialHeaderFocus,true,'System window must initially focus its keyboard header with the open commit')
 console.log('TRASH_HEADER_FOCUS_FRAME_SCENARIO '+JSON.stringify({delayedFrames,initialHeaderFocus,retained:true}))
 const openConfirm=async()=>{
  await opener.focus();await page.keyboard.press('Enter')
  return wait(page.getByRole('dialog',{name:'Permanently delete?',exact:true}))
 }
 let confirm=await openConfirm()
 await btn(confirm,'Cancel').press('Enter');await confirm.waitFor({state:'detached'})
 assert.ok(await opener.evaluate(el=>document.activeElement===el),'Cancel must restore originating Trash control')
 confirm=await openConfirm();await page.keyboard.press('Escape');await confirm.waitFor({state:'detached'})
 assert.ok(await opener.evaluate(el=>document.activeElement===el),'Escape must restore originating Trash control')
 confirm=await openConfirm()
 // A native dialog becomes hidden before its asynchronous close event.
 // Hold only this successful delete's event, leaving all trusted keyboard
 // input, actual IndexedDB purge and browser implicit focus untouched.
 await page.evaluate(()=>{
  const listener=event=>{
   const el=event.target
   if(!(el instanceof HTMLDialogElement)||el.getAttribute('aria-label')!=='Permanently delete?')return
   document.removeEventListener('close',listener,true);event.stopImmediatePropagation()
   window.__releaseTrashDeleteClose=()=>{delete window.__releaseTrashDeleteClose;el.dispatchEvent(new Event('close'))}
  }
  document.addEventListener('close',listener,true)
 })
 await btn(confirm,'Delete permanently').press('Enter')
 await confirm.waitFor({state:'detached'});await opener.waitFor({state:'detached'})
 await page.waitForFunction(()=>typeof window.__releaseTrashDeleteClose==='function')
 assert.ok(await trash.isVisible(),'successful nested delete must not close Trash')
 assert.ok(await closeTrash.evaluate(el=>document.activeElement===el),'successful permanent delete must focus surviving Trash close control before deferred native close event')
 await page.evaluate(()=>window.__releaseTrashDeleteClose())
 await page.locator('dialog[aria-label="Permanently delete?"]').waitFor({state:'detached'})
 assert.ok(await closeTrash.evaluate(el=>document.activeElement===el),'deferred native close must preserve surviving Trash close control')
 const durable=await page.evaluate(async id=>{
  const pointer=JSON.parse(localStorage.getItem('study.desktop.active-library.v1')||'null')
  const db=await new Promise((resolve,reject)=>{const r=indexedDB.open(pointer?.active.name||'study-desktop');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);r.onupgradeneeded=()=>{r.transaction.abort();reject(Error('Unexpected DB creation'))}})
  try{return await new Promise((resolve,reject)=>{const r=db.transaction('entries','readonly').objectStore('entries').get(id);r.onsuccess=()=>resolve(r.result??null);r.onerror=()=>reject(r.error)})}finally{db.close()}
 },id)
 assert.equal(durable,null,'only explicitly confirmed synthetic folder is removed')
 await page.keyboard.press('Enter');await trash.waitFor({state:'detached'})
 assert.ok(await trashButton.evaluate(el=>document.activeElement===el),'closing Trash returns exact desktop opener')
 console.log('NATIVE_TRASH_FOCUS_VERIFIED '+JSON.stringify({viewport:page.viewportSize(),cancel:true,escape:true,successTarget:'Trash close',durableSyntheticDeletion:true,parentFocus:true}))
}

let browser,context
try{
 browser=await chromium.launch({headless:true})
 for(const mode of (process.env.STUDY_FINDER_MODES?.split('|')??['desktop','phone','phone-small','desktop-site-touch'])){
  const phone=mode.startsWith('phone'),touch=mode!=='desktop'
  context=await browser.newContext({viewport:phone?{width:mode==='phone-small'?320:390,height:844}:touch?{width:980,height:844}:{width:1280,height:800},isMobile:touch,hasTouch:touch,deviceScaleFactor:touch?2:1,reducedMotion:'reduce',serviceWorkers:'allow'})
  const page=await context.newPage(),errors=[],unexpectedRequests=[];page.setDefaultTimeout(30000)
  page.on('pageerror',e=>errors.push(e.message))
  page.on('request',r=>{const u=new URL(r.url());if(/^https?:$/.test(u.protocol)&&(u.origin!==origin||!u.pathname.startsWith(prefix)))unexpectedRequests.push(r.url())})
  const response=await page.goto(url,{waitUntil:'domcontentloaded'});assert.equal(response?.status(),200)
  await wait(page.locator('#desktop .finder-desktop[role="region"]'))
  await createFolder(page,page,'Finder keyboard QA')
  const tile=await wait(btn(page,'Finder keyboard QA — Folder'));await tile.focus();assert.ok(await tile.evaluate(el=>document.activeElement===el),'New Folder tile must retain keyboard focus after dialog cleanup');await page.keyboard.press('Enter')
  await page.waitForFunction(()=>document.querySelector('.window.active:not([hidden])')?.getAttribute('aria-label')==='Finder keyboard QA')
  const win=page.locator('.window.active:not([hidden])'),key=await win.getAttribute('data-win'),scope=page.locator('[data-win='+JSON.stringify(key)+']')
  await createFolder(page,scope,'Finder QA Alpha');await createFolder(page,scope,'Finder QA Beta')
  assert.equal(await page.locator('[data-win]').count(),1,'opening folder fixtures must not open other windows')
  if(mode==='desktop'||mode==='phone'){
   await keyboardFinderItems(page,scope,phone)
   assert.equal(await scope.getAttribute('data-win'),key);assert.equal(await page.locator('[data-win]').count(),1)
   console.log('FINDER_KEYBOARD_VERIFIED '+JSON.stringify({viewport:page.viewportSize(),phone,trustedKeyboard:true,recordsUnchanged:true,focusEscapes:true}))
  }
  if(touch)await nativeCompactToolbar(page,scope)
  await nativeGridActionHitTest(page,scope,touch,phone)
  await nativeListActionHitTest(page,scope,touch)
  if(mode==='desktop'||mode==='phone')await nativeTrashFocus(page,scope)
  assert.deepEqual(errors,[]);assert.deepEqual(unexpectedRequests,[])
  await context.close();context=undefined
 }
}finally{
 await context?.close();await browser?.close()
 await new Promise(ok=>{server.close(ok);server.closeAllConnections?.()})
}
