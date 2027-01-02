import {openNewFiles,openDesktopActions} from '../desktop-actions-helper.mjs'
/** Actual desktop Chromium visual geometry & interaction gate. Optional PNGs
 * are synthetic UI screenshots, never user content. No proprietary artwork. */
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile,stat,mkdir} from 'node:fs/promises'
import {resolve,join,extname} from 'node:path'
import {createRequire} from 'node:module'
const require=createRequire(import.meta.url),{chromium}=require(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const dist=resolve(process.argv[2]||'dist'),prefix='/study-desktop/'
const mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.wasm':'application/wasm','.woff2':'font/woff2'}
await stat(join(dist,'index.html'));const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://localhost'),leaf=decodeURIComponent(u.pathname.slice(prefix.length))||'index.html';if(req.method!=='GET'||!u.pathname.startsWith(prefix)||leaf.includes('/')||leaf.includes('\\')||leaf==='.'||leaf==='..'){res.writeHead(404);return res.end('not found')}const data=await readFile(join(dist,leaf));res.writeHead(200,{'Content-Type':mime[extname(leaf)]||'application/octet-stream','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'});res.end(data)}catch{if(!res.headersSent)res.writeHead(404);res.end('not found')}})
await new Promise((ok,bad)=>server.listen(0,'127.0.0.1',ok).once('error',bad));const url='http://127.0.0.1:'+server.address().port+prefix
const errors=[];let browser,context
const btn=(scope,name)=>scope.getByRole('button',{name,exact:true}),active=p=>p.locator('.window.active:not([hidden])')
async function activeNamed(page,name){await page.waitForFunction(n=>document.querySelector('.window.active:not([hidden])')?.getAttribute('aria-label')===n,name);const key=await active(page).getAttribute('data-win');return page.locator('[data-win='+JSON.stringify(key)+']')}
async function create(page,scope,type,name){if(scope===page)await openDesktopActions(page);else await btn(scope,'Create item').click();await page.getByRole('menuitem',{name:await openNewFiles(page,'New '+type),exact:true}).click();const d=page.locator('dialog[open]');await d.locator('input[name=name]').fill(name);if(type==='Folder')assert.equal(await d.locator('[name=label]').count(),0);await d.getByRole('button',{name:'Create',exact:true}).click();await d.waitFor({state:'hidden'})}
async function closeWindow(win){await win.locator('button[aria-label="Close window"]:visible').click();await win.waitFor({state:'detached'})}
async function screenshot(page,name,locator){if(!process.env.STUDY_DESKTOP_POLISH_SCREENSHOTS)return;const dir=resolve(process.env.STUDY_DESKTOP_POLISH_SCREENSHOTS);await mkdir(dir,{recursive:true});const file=join(dir,name+'.png');if(locator)await locator.screenshot({path:file});else await page.screenshot({path:file});console.log('DESKTOP_SCREENSHOT '+file)}
const bounds=async l=>{const r=await l.boundingBox();assert.ok(r,'missing '+l);return r}
async function reachable(locator){await locator.scrollIntoViewIfNeeded();assert.ok(await locator.evaluate(el=>{const r=el.getBoundingClientRect(),hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return r.width>=24&&r.height>=24&&!!hit&&(hit===el||el.contains(hit))}),'unreachable control '+locator)}
async function systemShortcuts(page,touch=false){
 const workspace=page.locator('#desktop .finder-desktop[role="region"]'),settings=btn(workspace,'Settings'),trash=btn(workspace,'Trash')
 const shortcutsIcon=btn(workspace,'Shortcuts'),documentationIcon=btn(workspace,'Flowchart Documentation'),favouritesIcon=btn(workspace,'Favourites')
 for(const icon of [settings,trash,shortcutsIcon,documentationIcon,favouritesIcon])await reachable(icon)
 const iconRects=await Promise.all([trash,settings,shortcutsIcon,documentationIcon,favouritesIcon].map(bounds));assert.ok(iconRects.every(r=>r.width>=44&&r.height>=44));for(let i=0;i<iconRects.length;i++)for(let j=i+1;j<iconRects.length;j++){const a=iconRects[i],b=iconRects[j];assert.ok(a.x+a.width<=b.x||b.x+b.width<=a.x||a.y+a.height<=b.y||b.y+b.height<=a.y,'System shortcuts overlap: '+JSON.stringify({a,b}))}
 const a=await bounds(settings),b=await bounds(trash),viewport=page.viewportSize()
 assert.ok(a.width>=44&&a.height>=44&&b.width>=44&&b.height>=44,JSON.stringify({a,b}))
 assert.ok(a.x>=b.x+b.width&&a.y>=0&&a.x+a.width<=viewport.width&&a.y+a.height<=viewport.height,JSON.stringify({a,b,viewport}))
 assert.equal(await settings.evaluate(el=>!!el.closest('[data-file-id]')),false)
 const settingsWindow=page.getByRole('region',{name:'Settings',exact:true})
 if(touch)await settings.tap();else{await settings.focus();await settings.press('Enter')}
 await settingsWindow.waitFor();assert.equal(await settingsWindow.evaluate(el=>!!el.closest('dialog')),false)
 assert.deepEqual((await settingsWindow.locator('.system-settings-tile').allTextContents()).map(s=>s.trim()),['Themes','Wallpapers','Backup & Restore','Info','Shortcuts','Display & Offline','Export study content'])
 await screenshot(page,'desktop-settings-'+viewport.width)
 await settingsWindow.getByRole('button',{name:'Shortcuts',exact:true}).click()
 const shortcuts=page.getByRole('region',{name:'Shortcuts',exact:true});await shortcuts.waitFor();assert.ok((await shortcuts.innerText()).includes('Switch windows'))
 await btn(shortcuts,'Close window').click();await shortcuts.waitFor({state:'hidden'})
 for(const [label,field] of [['Themes','theme'],['Wallpapers','wall'],['Display & Offline','size']]){
  await settingsWindow.getByRole('button',{name:label,exact:true}).click()
  const panel=page.getByRole('dialog',{name:label,exact:true});await panel.waitFor();assert.ok(await panel.locator('input[name='+field+']').count()>0)
  for(const other of ['theme','wall','size'].filter(k=>k!==field))assert.equal(await panel.locator('input[name='+other+']').count(),0)
  await btn(panel,'Close dialog').click();await panel.waitFor({state:'hidden'})
 }
 await btn(settingsWindow,'Close window').click();await settingsWindow.waitFor({state:'detached'})
 await page.waitForFunction(()=>document.activeElement?.getAttribute('aria-label')==='Settings')
 for(const [icon,label] of [[shortcutsIcon,'Shortcuts'],[documentationIcon,'Flowchart Documentation'],[favouritesIcon,'Favourites']]){if(touch)await icon.tap();else{await icon.focus();await icon.press('Enter')}const system=page.getByRole('region',{name:label,exact:true});await system.waitFor();assert.equal(await system.evaluate(el=>!!el.closest('dialog')),false);await btn(system,'Close window').click();await system.waitFor({state:'detached'})}
 assert.equal(await workspace.locator('.file-tile').count(),0)
 console.log('DESKTOP_SYSTEM_SHORTCUTS '+JSON.stringify({viewport,a,b,touch,settingsActions:true}))
}
// A real minimized window leaves the Dock on the desktop. The fixed
// system shortcuts must remain reachable for both Dock states without
// altering desktop scroll geometry or moving when the Dock is collapsed.
async function verifyMobileShortcutDock(page){
 const workspace=page.locator('#desktop .finder-desktop[role="region"]'),row=workspace.locator('.desktop-system-shortcuts'),shell=page.locator('#dock-shell.mobile-dock'),dock=shell.locator('#dock')
 const layout=()=>page.evaluate(()=>{const row=document.querySelector('.desktop-system-shortcuts'),desktop=document.getElementById('desktop'),grid=document.getElementById('files'),dock=document.getElementById('dock-shell');const box=el=>{if(!el)return null;const r=el.getBoundingClientRect();return{x:r.x,y:r.y,w:r.width,h:r.height,bottom:r.bottom}};return{row:box(row),desk:box(desktop),grid:box(grid),dock:box(dock),scroll:[desktop.scrollHeight,desktop.clientHeight,desktop.scrollTop,grid.scrollHeight,grid.clientHeight,grid.scrollTop]}})
 await create(page,page,'Folder','Dock reservation QA')
 const initial=await layout();assert.equal(initial.dock,null)
 await btn(workspace,'Dock reservation QA — Folder').tap();const win=await activeNamed(page,'Dock reservation QA')
 await btn(win,'Minimize window').tap();await win.waitFor({state:'hidden'});await dock.waitFor({state:'visible'})
 const withDock=await layout();assert.deepEqual([withDock.desk,withDock.grid,withDock.scroll],[initial.desk,initial.grid,initial.scroll],'new retained window alters workspace geometry or scroll')
 for(const [width,height] of [[390,844],[320,640],[844,390]]){
  await page.setViewportSize({width,height});await page.waitForFunction(({width,height})=>innerWidth===width&&innerHeight===height,{width,height});await dock.waitFor({state:'visible'})
  const expanded=await layout();assert.ok(expanded.row.bottom<=expanded.dock.y-4,'system shortcuts collide with expanded Dock '+JSON.stringify({width,height,expanded}))
  assert.equal(await row.locator('button').count(),6)
  for(const icon of await row.locator('button').all())await reachable(icon)
  await btn(shell,'Hide open windows').tap();await dock.waitFor({state:'hidden'})
  const collapsed=await layout();assert.ok(collapsed.row.bottom<=collapsed.dock.y-4,'system shortcuts collide with collapsed handle')
  assert.deepEqual(collapsed.row,expanded.row,'system shortcuts jump when Dock collapses')
  assert.deepEqual([collapsed.desk,collapsed.grid,collapsed.scroll],[expanded.desk,expanded.grid,expanded.scroll],'Dock collapse alters workspace geometry or scroll')
  await btn(shell,'Show open windows').tap();await dock.waitFor({state:'visible'});const reopened=await layout()
  assert.deepEqual([reopened.row,reopened.desk,reopened.grid,reopened.scroll],[expanded.row,expanded.desk,expanded.grid,expanded.scroll],'Dock reveal alters shortcut or workspace geometry')
  console.log('MOBILE_SYSTEM_SHORTCUT_DOCK '+JSON.stringify({width,height,expanded,collapsed}))
 }
 await page.setViewportSize({width:390,height:844});await page.waitForFunction(()=>innerWidth===390);await btn(row,'Shortcuts').tap();const shortcuts=page.getByRole('region',{name:'Shortcuts',exact:true});await shortcuts.waitFor()
 assert.equal(await win.count(),1,'opening a system shortcut must retain the minimized window')
 await btn(shortcuts,'Close window').tap();await shortcuts.waitFor({state:'detached'})
 if(!await dock.isVisible())await btn(shell,'Show open windows').tap();await btn(dock,'Show Dock reservation QA').tap();await win.waitFor({state:'visible'});await closeWindow(win)
}
// Finder's real status count must sit near the collapsed gesture dash,
// leave the full touch target disjoint, and clear the expanded Dock.
// Test real folder/controls, not synthetic CSS, and keep the window/title
// and first visible file origin stable when the overlay expands/collapses.
async function verifyMobileFinderFooter(page){
 const workspace=page.locator('#desktop .finder-desktop[role="region"]')
 await create(page,page,'Folder','Finder footer QA')
 await btn(workspace,'Finder footer QA — Folder').tap();const win=await activeNamed(page,'Finder footer QA');await win.locator('.finder-window>footer').getByText('0 items',{exact:true}).waitFor()
 await create(page,win,'Folder','One');await create(page,win,'Folder','Two')
 if(await btn(win,'Clear selection').isVisible())await btn(win,'Clear selection').tap()
 const finder=win.locator('.finder-window'),footer=finder.locator(':scope > footer'),path=finder.locator('.finder-path-bar'),shell=page.locator('#dock-shell.mobile-dock'),dock=shell.locator('#dock'),handle=btn(shell,'Show open windows')
 const snapshot=()=>win.evaluate(el=>{const b=n=>{if(!n)return null;const r=n.getBoundingClientRect();return{x:r.x,y:r.y,w:r.width,h:r.height,bottom:r.bottom,right:r.right}};const f=el.querySelector('.finder-window'),footer=f.querySelector(':scope>footer'),range=document.createRange();range.selectNodeContents(footer);const text=range.getBoundingClientRect(),shell=document.querySelector('#dock-shell');return{win:b(el),header:b(el.querySelector('header')),grid:b(f.querySelector('.scroll')),first:b(f.querySelector('.file-tile')),path:b(f.querySelector('.finder-path-bar')),footer:b(footer),text:{x:text.x,y:text.y,bottom:text.bottom,right:text.right},leftInset:text.x-footer.getBoundingClientRect().x,align:getComputedStyle(footer).justifyContent,pill:b(document.querySelector('.island-pill')),shell:b(shell),handle:b(shell.querySelector('#dock-trigger')),dash:b(shell.querySelector('.dock-handle-dash')),padding:parseFloat(getComputedStyle(f).paddingBottom)}})
 const safe=(r,v,label)=>assert.ok(r.x>=v.left-1&&r.y>=v.top-1&&r.right<=v.w-v.right+1&&r.bottom<=v.h-v.bottom+1,label+' clips safe viewport '+JSON.stringify({r,v}))
 const origin=r=>[r.x,r.y,r.w]
 for(const v of [{w:390,h:844,left:0,right:0,top:0,bottom:0},{w:320,h:640,left:0,right:0,top:0,bottom:0},{w:568,h:320,left:110,right:8,top:12,bottom:22},{w:844,h:390,left:56,right:8,top:8,bottom:15}]){
  await page.setViewportSize({width:v.w,height:v.h});await page.waitForFunction(({w,h})=>innerWidth===w&&innerHeight===h,v)
  await page.evaluate(v=>{for(const side of ['left','right','top','bottom'])document.documentElement.style.setProperty('--safe-'+side,v[side]+'px')},v)
  await handle.waitFor({state:'visible'})
  const search=btn(finder,'Search folder'),textInput=finder.getByRole('textbox',{name:'Search this folder'})
  await search.scrollIntoViewIfNeeded();assert.equal(await textInput.count(),0,'idle Finder search must remain icon-only')
  const chrome=await finder.locator('.finder-history-bar button,.finder-toolbar button,.finder-search-collapsed button').evaluateAll(items=>items.map(el=>{const r=el.getBoundingClientRect(),g=el.querySelector('svg').getBoundingClientRect();return{label:el.getAttribute('aria-label'),x:r.x,right:r.right,w:r.width,h:r.height,glyph:[g.width,g.height]}}))
  assert.equal(chrome.length,6);for(const b of chrome){assert.ok(b.w>=44&&b.h>=44&&b.glyph.every(n=>n>=15&&n<=16.5), 'glyph/target geometry '+JSON.stringify(b));assert.ok(b.x>=v.left-1&&b.right<=v.w-v.right+1,'mobile toolbar horizontal overflow')}
  await reachable(search);await search.tap();await textInput.waitFor();assert.ok(await textInput.evaluate(el=>document.activeElement===el),'search expansion lost focus');await reachable(textInput)
  await btn(finder,'Close search').tap();await textInput.waitFor({state:'detached'});assert.ok(await search.evaluate(el=>document.activeElement===el),'search collapse lost focus')
  await footer.scrollIntoViewIfNeeded();if(v.h<=330)await finder.evaluate(el=>el.scrollTop=el.scrollHeight)
  const collapsed=await snapshot();assert.match(await footer.innerText(),/^2 items/);assert.equal(collapsed.padding,56);assert.ok(collapsed.footer.h<=22,'Compact status row '+JSON.stringify(collapsed));assert.ok(collapsed.leftInset>=11&&collapsed.leftInset<=13&&['flex-start','flow-start','start'].includes(collapsed.align),'Mobile count must be left-aligned '+JSON.stringify(collapsed));if(v.h>=331)assert.ok(collapsed.pill.bottom<=collapsed.path.y-1,'Island covers path')
  safe(collapsed.footer,v,'Finder count');safe(collapsed.path,v,'Finder path');safe(collapsed.handle,v,'collapsed gesture area');assert.ok(collapsed.handle.w>=44&&collapsed.handle.h>=44,'44px gesture area lost')
  assert.equal(collapsed.dash.w,40);assert.equal(collapsed.dash.h,4)
  assert.ok(collapsed.footer.bottom<=collapsed.handle.y+1&&collapsed.path.bottom<=collapsed.footer.y+1,'path/footer overlaps gesture target '+JSON.stringify(collapsed))
  const gap=collapsed.dash.y-collapsed.footer.bottom,textGap=collapsed.dash.y-collapsed.text.bottom
  assert.ok(gap>=0&&gap<=14&&textGap>=0&&textGap<=22,'wasted gap above dash '+JSON.stringify({v,gap,textGap,collapsed}))
  await reachable(handle);await handle.tap();await dock.waitFor({state:'visible'});await footer.scrollIntoViewIfNeeded();if(v.h<=330)await finder.evaluate(el=>el.scrollTop=el.scrollHeight)
  const expanded=await snapshot();assert.equal(expanded.padding,56);assert.ok(expanded.footer.bottom<=expanded.shell.y-2&&expanded.path.bottom<=expanded.footer.y+1,'Finder footer/path covered by expanded Dock '+JSON.stringify(expanded))
  if(v.h>=331)assert.ok(expanded.pill.bottom<=expanded.path.y-1,'Island covers path when Dock open');safe(expanded.footer,v,'expanded Finder count');safe(expanded.path,v,'expanded Finder path');safe(expanded.shell,v,'expanded Dock')
  assert.deepEqual(expanded.win,collapsed.win,'Dock reveal resized Finder window');assert.deepEqual(expanded.header,collapsed.header,'Dock reveal shifted titlebar');assert.deepEqual(expanded.path,collapsed.path,'Dock reveal shifted path');assert.deepEqual(expanded.footer,collapsed.footer,'Dock reveal shifted footer');assert.deepEqual(expanded.grid,collapsed.grid,'Dock reveal shifted/resized Finder grid')
  if(v.h>480){assert.deepEqual(origin(expanded.grid),origin(collapsed.grid),'Dock reveal shifted file grid origin');assert.deepEqual(expanded.first,collapsed.first,'Dock reveal shifted first file')}
  await btn(shell,'Hide open windows').tap();await handle.waitFor({state:'visible'});await footer.scrollIntoViewIfNeeded();if(v.h<=330)await finder.evaluate(el=>el.scrollTop=el.scrollHeight)
  const restored=await snapshot();assert.equal(restored.padding,56);assert.ok(restored.footer.bottom<=restored.handle.y+1&&restored.path.bottom<=restored.footer.y+1)
  assert.deepEqual(restored.win,collapsed.win,'Dock collapse resized Finder window');assert.equal(await win.count(),1,'gesture unexpectedly closed Finder')
  assert.deepEqual(restored.footer,collapsed.footer,'Dock collapse shifted footer');assert.deepEqual(restored.path,collapsed.path,'Dock collapse shifted path');assert.deepEqual(restored.grid,collapsed.grid,'Dock collapse shifted/resized Finder grid')
  console.log('MOBILE_FINDER_FOOTER '+JSON.stringify({viewport:v,gap,textGap,collapsed,expanded,restored}))
 }
 await page.evaluate(()=>{for(const side of ['left','right','top','bottom'])document.documentElement.style.removeProperty('--safe-'+side)})
 await page.setViewportSize({width:390,height:844});await closeWindow(win)
}
// A maximized desktop Finder can have a collapsed trigger or expanded
// Dock centered over its footer: verify the real text box is left-aligned,
// visible and disjoint from that overlay without moving either window.
async function desktopStatusClear(win){
 const footer=win.locator('.finder-window>footer')
 const state=await footer.evaluate(el=>{const box=r=>({x:r.x,y:r.y,w:r.width,h:r.height,right:r.right,bottom:r.bottom});const r=el.getBoundingClientRect(),range=document.createRange();range.selectNodeContents(el);const t=range.getBoundingClientRect(),shell=document.getElementById('dock-shell').getBoundingClientRect(),hit=document.elementFromPoint(t.x+t.width/2,t.y+t.height/2);return{footer:box(r),text:box(t),dock:box(shell),leftInset:t.x-r.x,align:getComputedStyle(el).justifyContent,hit:el.contains(hit)}})
 const t=state.text,d=state.dock;assert.ok(['flex-start','flow-start','start'].includes(state.align),'status alignment '+JSON.stringify(state));assert.ok(state.leftInset>=11&&state.leftInset<=13,'Desktop count not left-aligned '+JSON.stringify(state));assert.ok(state.hit&&(t.right<=d.x||d.right<=t.x||t.bottom<=d.y||d.bottom<=t.y),'Dock covers the actual count text '+JSON.stringify(state))
 console.log('DESKTOP_STATUS_CLEAR '+JSON.stringify(state));return state.text
}
// The utility remains separate from the open-window navigation semantically,
// but the rendered capsule is one horizontal surface in every desktop mode.
async function unifiedDock(page,count){
 const shell=page.locator('#dock-shell'),dock=shell.locator('#dock:not([hidden])')
 await dock.waitFor()
 const shape=await shell.evaluate(el=>{
  const rect=node=>{const r=node.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width,height:r.height,cy:r.top+r.height/2}}
  const nav=el.querySelector('#dock'),group=el.querySelector('.dock-shell-actions'),home=group?.querySelector('.dock-desktop'),style=getComputedStyle(el)
  return {outer:rect(el),nav:rect(nav),home:home?rect(home):null,group:group?rect(group):null,width:innerWidth,height:innerHeight,direction:style.flexDirection,radius:parseFloat(style.borderTopLeftRadius),border:style.borderTopWidth,navBorder:getComputedStyle(nav).borderTopWidth,groupBorder:group?getComputedStyle(group).borderTopWidth:null,divider:group?getComputedStyle(group).borderRightWidth:null,icons:[...nav.querySelectorAll('.dock-window')].map(node=>({...rect(node),dot:getComputedStyle(node,'::after').content})),trigger:el.querySelectorAll('#dock-trigger').length}
 })
 assert.equal(shape.direction,'row',JSON.stringify(shape));assert.equal(shape.trigger,0,'no redundant expanded handle');assert.ok(shape.radius>=14&&shape.border==='1px'&&shape.navBorder==='0px'&&shape.groupBorder==='0px'&&shape.divider==='1px',JSON.stringify(shape))
 assert.ok(shape.home&&shape.group&&shape.group.right<=shape.nav.left+1&&Math.abs(shape.home.cy-shape.icons[0].cy)<=3,JSON.stringify(shape))
 assert.equal(shape.icons.length,count);assert.equal(await dock.locator('.dock-desktop').count(),0)
 for(let i=0;i<shape.icons.length;i++){const icon=shape.icons[i];assert.ok(icon.width>=44&&icon.height>=44&&icon.dot!=='none');assert.ok(Math.abs(icon.cy-shape.icons[0].cy)<=1);if(i)assert.ok(icon.left>=shape.icons[i-1].right-1)}
 assert.ok(shape.outer.left>=0&&shape.outer.right<=shape.width+1&&shape.outer.bottom<=shape.height+1&&shape.outer.height<=64,JSON.stringify(shape))
 console.log('UNIFIED_HORIZONTAL_DOCK '+JSON.stringify(shape))
 return shape
}

try{
 browser=await chromium.launch({headless:true});context=await browser.newContext({viewport:{width:1280,height:800},reducedMotion:'reduce',serviceWorkers:'allow'});const page=await context.newPage();page.setDefaultTimeout(30000);page.on('pageerror',e=>errors.push(e.message));assert.equal((await page.goto(url,{waitUntil:'domcontentloaded'}))?.status(),200);await page.locator('#desktop .finder-desktop[role="region"]').waitFor();assert.ok(await page.evaluate(()=>matchMedia('(pointer:fine)').matches))
 assert.equal(await page.locator('.desktop-actions').isVisible(),false,'No permanent desktop strip');assert.equal(await page.locator('.desktop-actions button').count(),0);assert.equal(await page.getByRole('button',{name:'Spotlight search',exact:true}).count(),0);assert.equal(await page.getByRole('main').count(),1);assert.equal(await page.getByRole('heading',{name:'Study Desktop',level:1,exact:true}).count(),1);await openDesktopActions(page);await page.getByRole('menuitem',{name:'New Folder',exact:true}).waitFor();await page.getByRole('menuitem',{name:'Search all',exact:true}).click();await page.getByRole('dialog',{name:'Spotlight'}).waitFor();await page.keyboard.press('Escape');await page.getByRole('dialog',{name:'Spotlight'}).waitFor({state:'hidden'});const desktop=page.locator('#desktop .finder-desktop[role="region"]');await desktop.focus();await desktop.press('Control+k');await page.getByRole('dialog',{name:'Spotlight'}).waitFor();await page.keyboard.press('Escape');await page.getByRole('dialog',{name:'Spotlight'}).waitFor({state:'hidden'});await page.locator('#desktop .finder-desktop[role="region"]').focus();assert.equal(await page.locator('#dock:visible').count(),0)
 await openDesktopActions(page);const categorized=page.getByRole('menu',{name:'File actions'});await categorized.getByRole('group',{name:'Files'}).getByRole('menuitem',{name:'New Folder'}).waitFor();for(const label of ['Settings','Sort by','Arrange by'])assert.equal(await categorized.getByRole('group',{name:'Settings'}).getByRole('menuitem',{name:label,exact:true}).count(),1);assert.equal(await categorized.getByRole('group',{name:'Settings'}).getByRole('menuitem',{name:'Backup & Restore',exact:true}).count(),0);await page.keyboard.press('Escape');await categorized.waitFor({state:'hidden'});const trash=btn(desktop,'Trash');await reachable(trash);assert.equal(await trash.evaluate(el=>!!el.closest('[data-file-id]')),false);await trash.click();const trashDialog=page.getByRole('region',{name:'Trash',exact:true});await trashDialog.waitFor();await btn(trashDialog,'Close window').click();await trashDialog.waitFor({state:'hidden'})
 // A real right-click offers just New Folder and the accessible New File submenu.
 await page.locator('#files').click({button:'right',position:{x:18,y:100}})
 const creationRoot=page.getByRole('menu',{name:'File actions',exact:true}),newFiles=creationRoot.getByRole('menuitem',{name:'New File',exact:true})
 await creationRoot.waitFor();await creationRoot.getByRole('menuitem',{name:'New Folder',exact:true}).waitFor()
 const kinds=['Terms .terms','Notes .notes','Concept .concept','Flowchart .flowchart','Sticky .sticky']
 for(const n of kinds)assert.equal(await creationRoot.getByRole('menuitem',{name:n,exact:true}).count(),0)
 assert.equal(await newFiles.getAttribute('aria-haspopup'),'menu');await newFiles.focus();await page.keyboard.press('ArrowRight')
 const submenu=page.getByRole('menu',{name:'New File',exact:true});await submenu.waitFor();assert.deepEqual(await submenu.getByRole('menuitem').allTextContents(),kinds);assert.ok(await creationRoot.isVisible());const parentBox=await bounds(creationRoot),childBox=await bounds(submenu);assert.ok(childBox.x>=parentBox.x+parentBox.width||childBox.x+childBox.width<=parentBox.x,'side submenu must not overlap parent');assert.equal(await creationRoot.evaluate(el=>el.scrollHeight>el.clientHeight+1),false)
 await page.waitForFunction(n=>document.activeElement?.textContent===n,kinds[0]);await page.keyboard.press('Escape');await creationRoot.waitFor()
 await page.waitForFunction(()=>document.activeElement?.textContent==='New File');await page.keyboard.press('Enter');await submenu.waitFor()
 await page.keyboard.press('ArrowLeft');await submenu.waitFor({state:'hidden'});await creationRoot.waitFor();await page.keyboard.press('Escape');await creationRoot.waitFor({state:'hidden'})
 console.log('NEW_FILES_DESKTOP right-click keyboard submenu/back verified')
 await systemShortcuts(page)
 await create(page,page,'Folder','Learning workspace');await screenshot(page,'01-desktop');await openDesktopActions(page);await page.getByRole('menuitem',{name:'Search all',exact:true}).click();const spotlight=page.getByRole('dialog',{name:'Spotlight'});await spotlight.waitFor();const spotlightInput=spotlight.getByRole('searchbox',{name:'Search Study Desktop',exact:true});await spotlightInput.fill('Learning workspace');const result=spotlight.getByRole('button',{name:'Open Learning workspace',exact:true});await result.waitFor();await spotlightInput.press('Control+k');assert.equal(await page.getByRole('dialog',{name:'Spotlight'}).count(),1);assert.equal(await spotlightInput.inputValue(),'Learning workspace');await result.click();const fromSpotlight=await activeNamed(page,'Learning workspace');await closeWindow(fromSpotlight);await btn(page,'Learning workspace — Folder').dblclick();const finder=await activeNamed(page,'Learning workspace')
 await create(page,finder,'Folder','Chapter 01')
 const types=[['Notes File (.notes)','Notes','note','.notes','Notes File'],['Terms File (.terms)','Revision cards','deck','.terms','Terms File'],['Concept File (.concept)','Idea map','concept','.concept','Concept File'],['Flowchart File (.flowchart)','Network flow','flowchart','.flowchart','Flowchart File']]
 for(const [type,name,,extension] of types){await create(page,finder,type,name);await closeWindow(await activeNamed(page,name+extension));await activeNamed(page,'Learning workspace')}
 await create(page,finder,'Sticky File (.sticky)','Reminder');await closeWindow(await activeNamed(page,'Reminder.sticky'));await activeNamed(page,'Learning workspace')
 // This existing geometry bound describes idle Finder chrome. PR22's
 // deliberate selected-file action row must not count as idle toolbar height.
 const clear=btn(finder,'Clear selection');if(await clear.isVisible())await clear.click()
 const header=await bounds(finder.locator('header')),path=await bounds(finder.locator('.finder-breadcrumb')),toolbar=await bounds(finder.locator('.finder-toolbar')),search=await bounds(finder.locator('.finder-search')),grid=await bounds(finder.locator('.finder-grid')),windowRect=await bounds(finder)
 assert.ok(header.height<=38,JSON.stringify(header));assert.ok(Math.abs(path.y+path.height/2-(toolbar.y+toolbar.height/2))<=4);assert.ok(Math.abs(search.y+search.height/2-(toolbar.y+toolbar.height/2))<=4,'toolbar controls should share a single wide row');assert.ok(toolbar.x>=path.x+path.width-1&&search.x>=toolbar.x+toolbar.width-2,'toolbar overlap');assert.ok(grid.y-windowRect.y<=85,'Finder chrome consumes too much height');await reachable(btn(finder,'Create item'));await reachable(btn(finder,'Search folder'));assert.equal(await finder.getByRole('textbox',{name:'Search this folder'}).count(),0);await btn(finder,'Search folder').click();const expanded=finders=>finders.getByRole('textbox',{name:'Search this folder'});await reachable(expanded(finder));assert.ok(await expanded(finder).evaluate(el=>document.activeElement===el));await expanded(finder).press('Escape');await expanded(finder).waitFor({state:'detached'});assert.equal((await btn(finder,'Create item').innerText()).trim(),'','New icon only');const pathBar=finder.getByRole('navigation',{name:'Folder path'}),pb=await bounds(pathBar);assert.ok(pb.y>=grid.y+grid.height-1);assert.equal(await pathBar.locator('[aria-current=page]').innerText(),'Learning workspace');await reachable(btn(pathBar,'Desktop'));await screenshot(page,'01b-finder-idle-1280')
 for(const [label,kind] of [['Chapter 01 — Folder','folder'],...types.map(([type,name,kind,ext,accessible])=>[name+ext+' — '+accessible,kind]),['Reminder.sticky — Sticky File','sticky']]){const b=btn(finder,label),art=b.locator('.fileicon');await b.waitFor();const r=await bounds(art);assert.ok(r.width>=45&&r.width<=56,JSON.stringify({label,r}));assert.equal(await art.getAttribute('data-icon-kind'),kind);assert.equal(await art.getAttribute('aria-hidden'),'true');assert.equal(await art.locator('svg').getAttribute('viewBox'),'0 0 96 82');if(kind==='folder'){assert.equal(await art.locator('[data-folder-flap]').count(),1);assert.equal(await art.locator('[data-folder-front]').count(),1)}if(kind==='deck'){assert.equal(await art.locator('[data-terms-front]').count(),1);assert.deepEqual(await art.locator('[data-terms-letter]').evaluateAll(els=>els.map(e=>e.getAttribute('data-terms-letter'))),['A','a'])}}
 // Open and minimize each file only to populate the compact Dock. No changes to
 // study mode or Deck layout; the Finder stays the active foreground window.
 for(const [type,name,,ext,accessible] of types){await btn(finder,name+ext+' — '+accessible).dblclick();const w=await activeNamed(page,name+ext);await w.locator('button[aria-label="Minimize window"]:visible').click();await activeNamed(page,'Learning workspace')}
 // SD213 supersedes visible compact labels: icon-only slots retain full
 // accessible names, state, tooltip and window actions (checked below).
 const dock=page.locator('#dock');const d=await bounds(dock);assert.ok(d.height<=60,JSON.stringify(d));const slots=await dock.locator('.dock-items>button').evaluateAll(els=>els.map(el=>{const r=el.getBoundingClientRect(),icon=el.querySelector('.fileicon,.dock-system-icon'),a=icon.getBoundingClientRect(),label=el.querySelector('.dock-label'),l=label.getBoundingClientRect(),style=getComputedStyle(label),dot=getComputedStyle(el,'::after'),hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return {name:el.getAttribute('aria-label'),description:el.getAttribute('aria-description'),current:el.getAttribute('aria-current'),hasPopup:el.getAttribute('aria-haspopup'),w:r.width,h:r.height,iw:a.width,ih:a.height,label:style.display,labelText:label.textContent,labelW:l.width,labelH:l.height,iconWithin:a.left>=r.left&&a.right<=r.right&&a.top>=r.top&&a.bottom<=r.bottom,hit:!!hit&&el.contains(hit),dotW:dot.width,dotH:dot.height,dotX:parseFloat(dot.left),min:el.classList.contains('min'),border:dot.borderTopWidth}}));assert.equal(slots.length,5);assert.ok(slots.every(s=>s.name!=='Show desktop'));const expectedNames=['Show Learning workspace',...types.map(([,name,,extension])=>'Show '+name+extension)];assert.deepEqual(slots.map(s=>s.name).sort(),expectedNames.slice().sort());assert.equal(slots.filter(s=>s.current==='true').length,1);assert.equal(slots.filter(s=>s.min).length,4);for(const s of slots){assert.equal(s.w,44,JSON.stringify(s));assert.ok(s.h>=44&&s.h<=45,JSON.stringify(s));assert.equal(s.iw,32);assert.equal(s.ih,32);assert.equal(s.label,'none');assert.equal(s.labelText,s.name.slice(5));assert.equal(s.labelW,0);assert.equal(s.labelH,0);assert.ok(s.iconWithin&&s.hit,JSON.stringify(s));assert.equal(s.hasPopup,'menu');assert.equal(s.description,s.min?'Minimized window':'Active window');assert.equal(s.current,s.min?null:'true');assert.equal(s.dotW,'4px');assert.equal(s.dotH,'4px');assert.ok(Math.abs(s.dotX+2-s.w/2)<=1,JSON.stringify(s));if(s.min)assert.equal(s.border,'1px');assert.equal(await btn(dock,s.name).count(),1,'exact accessible Dock action for '+s.name)}
 const home=btn(page.locator('#dock-shell'),'Show desktop');const homeBox=await bounds(home);assert.ok(homeBox.width>=44&&homeBox.height>=44);await reachable(home);await unifiedDock(page,5);await screenshot(page,'dock-horizontal-1280',page.locator('#dock-shell'));await home.focus();await page.keyboard.press('Enter');await page.waitForFunction(()=>!document.querySelector('.window.active:not([hidden])'));assert.equal(await page.locator('section[data-win]').count(),5);await page.waitForFunction(()=>document.activeElement?.classList.contains('dock-window'));assert.equal(await home.count(),0);await btn(dock,'Show Learning workspace').click();await activeNamed(page,'Learning workspace')

 // Reopening a window moves the Dock under the stationary mouse. The
 // most recently hovered slot correctly wins until the pointer leaves.
 // Exercise real keyboard focus independently of that hover, rather than
 // calling focus() on an already-focused button (which emits no new event).
 const focused=btn(dock,'Show Learning workspace');await page.mouse.move(20,300);assert.equal(await page.locator('#dock-shell :hover').count(),0,'Pointer must be outside Dock for keyboard-only tooltip check');await focused.focus();await page.keyboard.press('Tab');const nextDock=btn(dock,'Show Notes.notes');assert.ok(await nextDock.evaluate(el=>document.activeElement===el),'Trusted Tab reaches the next Dock window');await page.waitForFunction(()=>{const tips=document.querySelectorAll('.dock-tooltip');return tips.length===1&&tips[0].textContent==='Notes.notes'});assert.ok(await page.locator('.dock-tooltip').isVisible());await page.keyboard.press('Shift+Tab');assert.ok(await focused.evaluate(el=>document.activeElement===el),'Trusted Shift+Tab restores the actual first Dock focus');await page.waitForFunction(()=>{const tips=document.querySelectorAll('.dock-tooltip');return tips.length===1&&tips[0].textContent==='Learning workspace'});assert.ok(await page.locator('.dock-tooltip').isVisible());await btn(dock,'Show Revision cards.terms').hover();await page.waitForFunction(()=>{const tips=document.querySelectorAll('.dock-tooltip');return tips.length===1&&tips[0].textContent==='Revision cards.terms'});assert.equal(await page.locator('.dock-tooltip').innerText(),'Revision cards.terms');assert.ok(await focused.evaluate(el=>el===document.activeElement),'hover must not move keyboard focus');await btn(finder,'Create item').hover();await page.waitForFunction(()=>{const tips=document.querySelectorAll('.dock-tooltip');return tips.length===1&&tips[0].textContent==='Learning workspace'});await screenshot(page,'02-finder-and-dock');await screenshot(page,'03-dock-closeup',dock)
 const minimizedDockButton=btn(dock,'Show Revision cards.terms');await minimizedDockButton.click({button:'right'});const windowActions=page.getByRole('menu',{name:'Window actions for Revision cards.terms',exact:true});await windowActions.waitFor();assert.equal(await windowActions.getByRole('menuitem',{name:'Restore window',exact:true}).count(),1);assert.equal(await windowActions.getByRole('menuitem',{name:'Close window',exact:true}).count(),1);await page.keyboard.press('Escape');await windowActions.waitFor({state:'hidden'});assert.equal(await minimizedDockButton.getAttribute('aria-expanded'),'false');assert.equal(await page.locator('section[data-win]').count(),5,'window context dismissal must not change retained windows')
 // Narrow resized Finder keeps one compact, non-overlapping command row.
 const east=await bounds(finder.locator('[data-resize-edge=e]'));await page.mouse.move(east.x+east.width/2,east.y+east.height/2);await page.mouse.down();await page.mouse.move(east.x+east.width/2-440,east.y+east.height/2,{steps:8});await page.mouse.up();const narrow=await bounds(finder);assert.ok(narrow.width<620&&narrow.width>=320);const np=await bounds(finder.locator('.finder-breadcrumb')),nt=await bounds(finder.locator('.finder-toolbar')),ns=await bounds(finder.locator('.finder-search'));assert.ok(Math.abs(nt.y+nt.height/2-np.y-np.height/2)<=4&&Math.abs(ns.y+ns.height/2-nt.y-nt.height/2)<=4&&nt.x>=np.x+np.width-1&&ns.x>=nt.x+nt.width-2);await reachable(btn(finder,'Create item'));await reachable(btn(finder,'Search folder'));await btn(finder,'Search folder').click();await reachable(expanded(finder));const opened=await bounds(finder.locator('.finder-search'));assert.ok(opened.x+opened.width<=narrow.x+narrow.width+1);await expanded(finder).press('Escape');await expanded(finder).waitFor({state:'detached'});await screenshot(page,'04-narrow-finder')
 await btn(finder,'Maximize / restore window').click();const before=await bounds(finder);const collapsedStatus=await desktopStatusClear(finder);await btn(page.locator('#dock-shell'),'Show open windows').click();assert.deepEqual(await bounds(finder),before,'Dock must overlay, never resize maximized window');assert.deepEqual(await desktopStatusClear(finder),collapsedStatus,'Desktop count moves when Dock expands');assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));assert.equal(errors.length,0,JSON.stringify(errors));console.log('DESKTOP_POLISH_VERIFIED '+JSON.stringify({header,toolbar,search,gridStart:grid.y-windowRect.y,dock:d,slots,narrow,originalArtwork:true,noWindowShift:true}))
 // Android Chromium's Desktop site mode exposes a wide CSS viewport and coarse
 // touch input simultaneously. It must not inherit a vertical mobile-style
 // arrangement or keep a duplicate reveal button below the open-window Dock.
 await context.close();context=await browser.newContext({viewport:{width:980,height:1900},hasTouch:true,isMobile:false,reducedMotion:'reduce'})
 const touchPage=await context.newPage();touchPage.setDefaultTimeout(30000);touchPage.on('pageerror',e=>errors.push(e.message))
 await touchPage.goto(url);await touchPage.locator('#desktop .finder-desktop[role="region"]').waitFor()
 assert.ok(await touchPage.evaluate(()=>matchMedia('(pointer:coarse)').matches&&innerWidth===980&&innerHeight===1900))
 await systemShortcuts(touchPage,true)
 await create(touchPage,touchPage,'Folder','Touch One');await create(touchPage,touchPage,'Folder','Touch Two')
 await btn(touchPage,'Touch One — Folder').tap();const touchOne=await activeNamed(touchPage,'Touch One')
 assert.equal(await touchPage.locator('#dock-shell.mobile-dock').count(),0)
 // Favorite is a small corner mark, never a second document-sized SVG.
 await create(touchPage,touchOne,'Terms File (.terms)','Touch vocabulary');await closeWindow(await activeNamed(touchPage,'Touch vocabulary.terms'));await activeNamed(touchPage,'Touch One')
 const vocabulary=btn(touchOne,'Touch vocabulary.terms — Terms File');await vocabulary.click({button:'right'})
 await touchPage.getByRole('menuitem',{name:'Add to favourites',exact:true}).click()
 const badge=vocabulary.locator('.fileicon>.fav');await badge.waitFor()
 const mark=await badge.evaluate(el=>{const r=el.getBoundingClientRect(),s=getComputedStyle(el);return {w:r.width,h:r.height,bg:s.backgroundColor,padding:parseFloat(s.paddingTop)}})
 assert.ok(mark.w<=13&&mark.h<=13&&mark.padding===0&&mark.bg==='rgba(0, 0, 0, 0)',JSON.stringify(mark))
 await btn(touchPage.locator('#dock-shell'),'Show desktop').tap();await touchOne.waitFor({state:'hidden'})
 await btn(touchPage,'Touch Two — Folder').tap();const touchTwo=await activeNamed(touchPage,'Touch Two')
 await unifiedDock(touchPage,2);await screenshot(touchPage,'dock-desktop-touch-980',touchPage.locator('#dock-shell'))
 await btn(touchTwo,'Maximize / restore window').tap();const touchMax=await bounds(touchTwo),reveal=btn(touchPage.locator('#dock-shell'),'Show open windows')
 assert.equal(await touchPage.locator('#dock').isVisible(),false);const touchStatus=await desktopStatusClear(touchTwo);await reveal.tap()
 await unifiedDock(touchPage,2);assert.deepEqual(await bounds(touchTwo),touchMax);assert.deepEqual(await desktopStatusClear(touchTwo),touchStatus,'Desktop-site touch count moved when Dock expanded')
 await screenshot(touchPage,'dock-desktop-touch-980-maximized')
 await btn(touchPage.locator('#dock'),'Show Touch One').tap();await activeNamed(touchPage,'Touch One')
 await unifiedDock(touchPage,2);assert.equal(await touchPage.locator('section[data-win]').count(),2)
 assert.equal(errors.length,0,JSON.stringify(errors))
 await context.close();context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true,reducedMotion:'reduce'})
 const phone=await context.newPage();phone.on('pageerror',e=>errors.push(e.message));await phone.goto(url)
 await phone.locator('#desktop .finder-desktop[role="region"]').waitFor();await systemShortcuts(phone,true);await verifyMobileShortcutDock(phone);await verifyMobileFinderFooter(phone)
 // Installed-app emulation: same browser engine and CSS safe-area geometry,
 // not a claim of physical Android or iOS installation.
 await context.close();context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true,reducedMotion:'reduce'})
 await context.addInitScript(()=>Object.defineProperty(navigator,'standalone',{value:true}))
 const installed=await context.newPage();installed.on('pageerror',e=>errors.push(e.message));await installed.goto(url)
 await installed.locator('#desktop .finder-desktop[role="region"]').waitFor();assert.equal(await installed.evaluate(()=>navigator.standalone),true);await verifyMobileFinderFooter(installed)
 assert.equal(errors.length,0,JSON.stringify(errors))
 
}finally{await context?.close();await browser?.close();await new Promise(ok=>server.close(ok))}
