import {openNewFiles,openDesktopActions,openSettingsTile,closeSettingsWindow} from '../desktop-actions-helper.mjs'
/** Actual Chromium geometry for compact original mobile icons and Search-only workspace. */
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile,stat,mkdir} from 'node:fs/promises'
import {resolve,join,extname} from 'node:path'
import {createRequire} from 'node:module'
import {verifyMobileDesktopIconDrag} from '../desktop-icon-drag.browser.mjs'
const require=createRequire(import.meta.url),{chromium}=require(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const dist=resolve(process.argv[2]||'dist'),prefix='/study-desktop/',mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.wasm':'application/wasm','.woff2':'font/woff2'}
await stat(join(dist,'index.html'));const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://localhost'),leaf=decodeURIComponent(u.pathname.slice(prefix.length))||'index.html';if(req.method!=='GET'||!u.pathname.startsWith(prefix)||leaf.includes('/')||leaf.includes('\\')||leaf==='.'||leaf==='..'){res.writeHead(404);return res.end('not found')}const data=await readFile(join(dist,leaf));res.writeHead(200,{'Content-Type':mime[extname(leaf)]||'application/octet-stream','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'});res.end(data)}catch{if(!res.headersSent)res.writeHead(404);res.end('not found')}})
await new Promise((ok,bad)=>server.listen(0,'127.0.0.1',ok).once('error',bad));const url='http://127.0.0.1:'+server.address().port+prefix
let browser,context
const btn=(scope,name)=>scope.getByRole('button',{name,exact:true})
const active=p=>p.locator('.window.active:not([hidden])')
const menu=(page,text)=>page.getByRole('menuitem',{name:text,exact:true})
async function create(page,type,name,withinFinder=false){
 if(withinFinder)await btn(active(page),'Create item').click()
 else{await openDesktopActions(page)}
 await menu(page,await openNewFiles(page,'New '+type)).click()
 const d=page.locator('dialog[open]');await d.locator('input[name=name]').fill(name);await d.getByRole('button',{name:'Create',exact:true}).click();await d.waitFor({state:'hidden'})
 if(type!=='Folder'){const close=active(page).locator('button[aria-label="Close window"]:visible');await close.waitFor();await close.click();await active(page).waitFor({state:withinFinder?'visible':'hidden'})}
}
async function rects(scope){return scope.locator('.file-tile').evaluateAll(els=>els.map(el=>{const rect=el.getBoundingClientRect(),art=el.querySelector('.fileicon'),r=art.getBoundingClientRect(),label=el.querySelector('.file-name');return{label:el.getAttribute('aria-label'),kind:art.dataset.iconKind,x:rect.x,y:rect.y,w:rect.width,h:rect.height,iw:r.width,ih:r.height,rx:r.x,font:parseFloat(getComputedStyle(label).fontSize),ariaHidden:art.getAttribute('aria-hidden'),radius:parseFloat(getComputedStyle(art).borderRadius)}}))}
function validate(tiles,width,insets=0){assert.ok(tiles.length>=6);const x=new Set(tiles.map(t=>Math.round(t.x)));assert.equal(x.size,insets?3:4,JSON.stringify({width,tiles}));for(const t of tiles){assert.ok(t.w>=44&&t.h>=44&&t.iw>=44&&t.iw<=59&&Math.abs(t.iw-t.ih)<=1,JSON.stringify(t));assert.ok(t.font>=10&&t.font<=12&&t.radius>=9&&t.ariaHidden==='true');assert.ok(t.rx>=0&&t.rx+t.iw<=width+1);assert.ok(t.rx>=t.x&&t.rx+t.iw<=t.x+t.w+1)}}
// The native text range for each known extension must be one fully visible
// line, even when its title is ellipsized or the whole suffix wraps below.
async function checkFileNames(scope,home=false){
 const reports=await scope.locator('.file-name-with-extension').evaluateAll(labels=>labels.map(label=>{
  const stem=label.querySelector('.file-name-stem'),suffix=label.querySelector('.file-name-suffix'),tile=label.closest('.file-tile')
  const r=label.getBoundingClientRect(),t=tile.getBoundingClientRect(),range=document.createRange();range.selectNodeContents(suffix)
  const lines=[...range.getClientRects()].map(b=>({x:b.x,y:b.y,w:b.width,h:b.height,right:b.right,bottom:b.bottom})),sr=stem?.getBoundingClientRect(),xr=suffix.getBoundingClientRect()
  return {full:label.textContent,tip:tile.title,aria:tile.getAttribute('aria-label'),suffix:suffix.textContent,lines,within:lines.every(b=>b.x>=r.x-1&&b.right<=r.right+1&&b.y>=r.y-1&&b.bottom<=r.bottom+1&&b.bottom<=t.bottom+1),oneLine:!sr||Math.abs((sr.top+sr.height/2)-(xr.top+xr.height/2))<=3,ellipsis:stem?getComputedStyle(stem).textOverflow:'',clipped:stem?stem.scrollWidth>stem.clientWidth||stem.scrollHeight>stem.clientHeight:false}
 }))
 assert.ok(reports.length>=5,JSON.stringify(reports))
 for(const item of reports){assert.equal(item.tip,item.full);assert.ok(item.aria.startsWith(item.full+' — '));assert.ok(/^\.(terms|notes|concept|flowchart|sticky)$/i.test(item.suffix));assert.equal(item.lines.length,1,JSON.stringify(item));assert.ok(item.within&&item.ellipsis==='ellipsis'&&(!home||item.oneLine),JSON.stringify(item))}
 return reports
}
// A newly created file is selected. Its normal center tap must reach the
// file, not its sibling context-action button; the action is independently
// usable at 44px when intentionally keyboard focused.
async function selectedHit(tile){
 const nested=await tile.evaluate(el=>!!el.closest('.finder-window'))
 await tile.waitFor();assert.equal(await tile.getAttribute('aria-pressed'),'true','fixture must be selected')
 const action=tile.locator('xpath=../button[contains(@class,"file-actions")]')
 const center=el=>{const r=el.getBoundingClientRect(),hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return {ok:!!hit&&(el===hit||el.contains(hit)),x:r.x,y:r.y,w:r.width,h:r.height,hit:hit?.getAttribute('aria-label')}}
 assert.equal(await action.evaluate(el=>getComputedStyle(el).pointerEvents),nested?'auto':'none','nested rail is independent; Home overlay remains focus-only')
 assert.ok((await tile.evaluate(center)).ok,'selected tile center hit belongs to file')
 await action.focus()
 assert.equal(await action.evaluate(el=>getComputedStyle(el).pointerEvents),'auto');const focused=await action.evaluate(center);assert.ok(focused.ok&&focused.w>=44&&focused.h>=44,JSON.stringify(focused))
 await tile.focus();assert.equal(await action.evaluate(el=>getComputedStyle(el).pointerEvents),nested?'auto':'none');assert.ok((await tile.evaluate(center)).ok,'file tap restored after action keyboard focus')
}
async function holdFile(page,tile,selectMode=false){
 const rect=await tile.boundingBox();assert.ok(rect)
 const cdp=await page.context().newCDPSession(page)
 try{const x=rect.x+rect.width/2,y=rect.y+rect.height/2;await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});await page.waitForTimeout(560);await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})
 let popup=page.getByRole('menu',{name:'File actions'});await popup.waitFor({state:'visible'});await popup.getByRole('menuitem',{name:'Rename',exact:true}).waitFor();if(selectMode)await popup.getByRole('menuitem',{name:'Select',exact:true}).tap();else await page.keyboard.press('Escape');await popup.waitFor({state:'hidden'})
 }finally{await cdp.detach()}
}
async function screenshot(page,name){const path=process.env.STUDY_MOBILE_ICON_SCREENSHOTS;if(path){await mkdir(resolve(path),{recursive:true});await page.screenshot({path:join(resolve(path),name+'.png')})}}
try{
 browser=await chromium.launch({headless:true});context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:1,reducedMotion:'reduce'});const page=await context.newPage();page.setDefaultTimeout(45000);await page.goto(url)
 const desktop=page.locator('#desktop .finder-desktop[role="region"]');await desktop.waitFor()
 assert.equal(await page.locator('.desktop-actions').isVisible(),false);assert.equal(await page.locator('.desktop-actions button').count(),0);assert.equal(await page.getByRole('button',{name:'Spotlight search',exact:true}).count(),0);await page.locator('.desktop-creation-hint').waitFor();assert.match(await page.locator('.desktop-creation-hint').innerText(),/Touch and hold/);assert.doesNotMatch(await page.locator('.desktop-creation-hint').innerText(),/right-click|keyboard|Shift\+F10/i)
 assert.equal(await page.getByRole('main').count(),1);assert.equal(await page.getByRole('heading',{name:'Study Desktop',level:1,exact:true}).count(),1)
 // Existing long-press menu must still create from a visually empty Home.
 const grid=page.locator('#files');const point=await grid.evaluate(el=>{const r=el.getBoundingClientRect(),x=r.left+20,y=Math.min(r.bottom-20,r.top+120),hit=document.elementFromPoint(x,y);return{x,y,ok:!!hit&&el.contains(hit)&&!hit.closest('[data-file-id]')}});assert.ok(point.ok,JSON.stringify(point))
 const cdp=await page.context().newCDPSession(page);try{await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:point.x,y:point.y}]});await menu(page,'New Folder').waitFor();await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})}finally{await cdp.detach()}
 const grouped=page.getByRole('menu',{name:'File actions'});await grouped.getByRole('group',{name:'Files'}).getByRole('menuitem',{name:'New Folder'}).waitFor();for(const label of ['Settings','Sort by','Arrange by'])assert.equal(await grouped.getByRole('group',{name:'Settings'}).getByRole('menuitem',{name:label,exact:true}).count(),1);for(const name of ['Themes','Wallpapers','Display & Offline','Shortcuts','Backup & Restore','Info'])assert.equal(await grouped.getByRole('group',{name:'Settings'}).getByRole('menuitem',{name,exact:true}).count(),0);assert.equal(await grouped.getByRole('menuitem',{name:'Trash',exact:true}).count(),0)
 const kinds=['Terms .terms','Notes .notes','Concept .concept','Flowchart .flowchart','Sticky .sticky','Tracker .tracker']
 for(const n of kinds)assert.equal(await grouped.getByRole('menuitem',{name:n,exact:true}).count(),0)
 const newFiles=grouped.getByRole('menuitem',{name:'New File',exact:true});assert.equal(await newFiles.getAttribute('aria-haspopup'),'menu');await newFiles.tap()
 const submenu=page.getByRole('menu',{name:'New File',exact:true});await submenu.waitFor();assert.deepEqual(await submenu.getByRole('menuitem').allTextContents(),['Back',...kinds])
 for(const item of await submenu.getByRole('menuitem').all()){const box=await item.boundingBox();assert.ok(box&&box.height>=44)}
 await submenu.getByRole('menuitem',{name:'Back',exact:true}).tap();await grouped.waitFor()
 console.log('NEW_FILES_MOBILE desktop long press submenu/back verified')
 await openSettingsTile(page,'Shortcuts');const shortcuts=page.getByRole('region',{name:'Shortcuts',exact:true});await shortcuts.waitFor();assert.ok((await shortcuts.innerText()).includes('Switch windows'));await shortcuts.getByRole('button',{name:'Close window'}).tap();await shortcuts.waitFor({state:'hidden'});await closeSettingsWindow(page)
 const trash=desktop.getByRole('button',{name:'Trash',exact:true});await trash.waitFor();assert.ok(await trash.evaluate(el=>{const r=el.getBoundingClientRect(),hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return r.width>=44&&r.height>=44&&!el.closest('[data-file-id]')&&el.contains(hit)}));await trash.tap();const trashDialog=page.getByRole('region',{name:'Trash',exact:true});await trashDialog.waitFor();await trashDialog.getByRole('button',{name:'Close window'}).tap();await trashDialog.waitFor({state:'hidden'})
 await openDesktopActions(page);await menu(page,'Search all').waitFor();await menu(page,'Search all').tap()
 await page.getByRole('dialog',{name:'Spotlight'}).waitFor();await page.keyboard.press('Escape');await page.getByRole('dialog',{name:'Spotlight'}).waitFor({state:'hidden'})
 const hold=await page.context().newCDPSession(page);try{await hold.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:point.x,y:point.y}]});await menu(page,'New Folder').waitFor();await hold.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})}finally{await hold.detach()}
 await menu(page,'New Folder').waitFor();await menu(page,'New Folder').tap()
 let d=page.locator('dialog[open]');await d.locator('input[name=name]').fill('Folder');await d.getByRole('button',{name:'Create',exact:true}).click();await d.waitFor({state:'hidden'})
 await openDesktopActions(page);await menu(page,'New Folder').waitFor();await page.keyboard.press('Escape');await desktop.focus();assert.equal(await page.locator('.desktop-creation-hint').count(),0)
 const folderId=await btn(page,'Folder — Folder').evaluate(el=>el.closest('[data-file-id]').getAttribute('data-file-id'));await verifyMobileDesktopIconDrag(page,folderId)
 await page.setViewportSize({width:320,height:844});await page.waitForFunction(()=>innerWidth===320)
 await create(page,'Folder','Tap fixture');const selected=btn(page,'Tap fixture — Folder');await selectedHit(selected);await selected.tap()
 await page.waitForFunction(()=>document.querySelector('.window.active:not([hidden])')?.getAttribute('aria-label')==='Tap fixture')
 // Long press an empty folder background: creation submenu must appear,
 // and a choice launches the actual existing creation dialog in that folder.
 const folderGrid=active(page).locator('.finder-grid')
 const p2=await folderGrid.evaluate(el=>{const r=el.getBoundingClientRect();for(const dy of [16,32,48,64]){const x=r.left+16,y=r.top+dy,hit=document.elementFromPoint(x,y);if(el.contains(hit)&&!hit.closest('button,[data-file-id]'))return{x,y}}return null})
 assert.ok(p2,'empty folder background hit target')
 const folderHold=await page.context().newCDPSession(page)
 try{await folderHold.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[p2]});await page.getByRole('menuitem',{name:'New File',exact:true}).waitFor();await folderHold.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})}finally{await folderHold.detach()}
 const folderMenu=page.getByRole('menu',{name:'File actions',exact:true});assert.deepEqual(await folderMenu.getByRole('group').evaluateAll(groups=>groups.map(g=>g.getAttribute('aria-label'))),['Files','Selection','Search','Settings']);assert.deepEqual(await folderMenu.getByRole('group',{name:'Selection'}).getByRole('menuitem').allTextContents(),['Select multiple','Show favourites']);assert.deepEqual(await folderMenu.getByRole('group',{name:'Search'}).getByRole('menuitem').allTextContents(),['Search all']);assert.deepEqual(await folderMenu.getByRole('group',{name:'Settings'}).getByRole('menuitem').allTextContents(),['Arrange by','Sort by','Settings','Trash','Properties'])
 await page.getByRole('menuitem',{name:'New File',exact:true}).tap();await submenu.waitFor()
 await submenu.getByRole('menuitem',{name:'Notes .notes',exact:true}).tap()
 const creation=page.getByRole('dialog',{name:'New Notes File',exact:true});await creation.waitFor();await creation.getByRole('button',{name:'Close dialog',exact:true}).tap();await creation.waitFor({state:'hidden'})
 console.log('NEW_FILES_MOBILE folder long press and cancellation verified')
 await active(page).locator('header button[aria-label="Close window"]:visible').click();await active(page).waitFor({state:'hidden'})
 await holdFile(page,selected)
 
 const fixtures=[['Terms File (.terms)','Terms'],['Notes File (.notes)','Notes'],['Concept File (.concept)','Ideas'],['Flowchart File (.flowchart)','Flows'],['Sticky File (.sticky)','Stickies']]
 for(const [type,name] of fixtures)await create(page,type,name)
 for(const width of [320,360,390,430]){await page.setViewportSize({width,height:844});await page.waitForFunction(w=>innerWidth===w,width);const tiles=await rects(grid);validate(tiles,width);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);await checkFileNames(grid,true);await screenshot(page,'home-'+width)}
 await page.setViewportSize({width:390,height:844});await btn(page,'Folder — Folder').tap()
 const finder=active(page);await finder.waitFor();await create(page,'Folder','Nested',true)
 const selectedNested=btn(finder,'Nested — Folder');await selectedHit(selectedNested);await selectedNested.tap()
 await page.waitForFunction(()=>document.querySelector('.window.active:not([hidden])')?.getAttribute('aria-label')==='Nested')
 await finder.locator('.finder-breadcrumb button[aria-label="Back"]:visible').click();await page.waitForFunction(()=>document.querySelector('.window.active:not([hidden])')?.getAttribute('aria-label')==='Folder')
 
 for(const [type,name] of fixtures)await create(page,type,name,true)
 const longName='தமிழ் Networking and very long recovery filename'
 await create(page,'Flowchart File (.flowchart)',longName,true)
 const nested=finder.locator('.finder-grid');validate(await rects(nested),390);await screenshot(page,'finder-390');await checkFileNames(nested)
 const folderArt=btn(finder,'Nested — Folder').locator('.fileicon'),termsArt=btn(finder,'Terms.terms — Terms File').locator('.fileicon')
 assert.equal(await folderArt.locator('[data-folder-flap]').count(),1);assert.equal(await folderArt.locator('[data-folder-front]').count(),1)
 assert.deepEqual(await termsArt.locator('[data-terms-letter]').evaluateAll(els=>els.map(e=>e.getAttribute('data-terms-letter'))),['A','a'])
 assert.equal((await btn(finder,'Create item').innerText()).trim(),'')
 const pathBar=finder.getByRole('navigation',{name:'Folder path'});assert.equal(await pathBar.locator('[aria-current=page]').innerText(),'Folder');assert.ok(await btn(pathBar,'Desktop').isVisible())

 // A newly created/selected nested file must expose actions without touching
 // the hidden overlapping icon button, even when only ONE file is selected.
 // Exercise real touch selection, the separate visible action target and
 // cancel the destructive dialog against an isolated synthetic duplicate.
 for(const width of [320,390]){
  await page.setViewportSize({width,height:844});await page.waitForFunction(w=>innerWidth===w,width)
  const names=await checkFileNames(nested);assert.ok(names.find(x=>x.full===longName+'.flowchart')?.clipped,'Long name stem ellipsizes while suffix stays intact')
  const terms=btn(finder,'Terms.terms — Terms File')
  const existing=btn(finder,'Clear selection');if(await existing.isVisible())await existing.tap()
  await holdFile(page,terms);assert.equal(await terms.getAttribute('aria-pressed'),'true')
  const actions=btn(finder,'Selected item actions')
  assert.ok(await actions.isVisible());assert.equal((await actions.innerText()).trim(),'Actions')
  const hit=await actions.evaluate(el=>{const r=el.getBoundingClientRect(),hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return {w:r.width,h:r.height,within:!!hit&&el.contains(hit)}})
  assert.ok(hit.w>=44&&hit.h>=44&&hit.within,JSON.stringify(hit))
  await screenshot(page,'finder-'+width+'-selected')
  await actions.tap()
  if(width===320){
   await menu(page,'Add to favourites').tap();const fav=terms.locator('.fileicon > svg.fav');await fav.waitFor({state:'visible'});
   const badge=await fav.evaluate(el=>{const r=el.getBoundingClientRect(),a=el.parentElement.getBoundingClientRect(),css=getComputedStyle(el);return {w:r.width,h:r.height,artWidth:a.width,artHeight:a.height,bg:css.backgroundImage,p:css.padding}});
   assert.ok(badge.w<=13&&badge.h<=13&&badge.w<badge.artWidth/3&&badge.h<badge.artHeight/3,JSON.stringify(badge));assert.equal(badge.bg,'none');assert.equal(badge.p,'0px');await screenshot(page,'finder-320-favourite');await actions.tap();await menu(page,'Remove from favourites').tap();await fav.waitFor({state:'detached'});await actions.tap()
  }
  await screenshot(page,'finder-'+width+'-actions')
  for(const label of ['Rename','Copy','Cut','Duplicate','Move to…','Move to Trash'])await menu(page,label).waitFor({state:'visible'})
  await menu(page,'Copy').tap()
  await btn(finder,'Folder actions').tap();assert.ok(await menu(page,'Paste').isEnabled());await page.keyboard.press('Escape')
  await actions.tap();await menu(page,'Rename').tap()
  const rename=page.getByRole('form',{name:'Rename Terms File',exact:true});await rename.waitFor();assert.equal(await page.locator('dialog[open]').count(),0);assert.equal(await rename.locator('input[name=name]').inputValue(),'Terms');assert.equal(await rename.locator('input[name=name]').evaluate(el=>document.activeElement===el),true)
  await btn(rename,'Cancel').tap();await rename.waitFor({state:'detached'})
  assert.equal(await page.locator('.app-context-menu').count(),0,'ordinary native touch Cancel must not open fallback context')
  assert.ok(await terms.isVisible(),'Cancel must retain exact original file')
  if(width===320){
   // Exercise the other real submit control through the same rapid menu /
   // native touch flow, then return the synthetic fixture to its original name.
   const originalId=await terms.evaluate(el=>el.closest('[data-file-id]').dataset.fileId)
   for(const name of ['Terms renamed','Terms']){
    await actions.tap();await menu(page,'Rename').tap();await rename.waitFor()
    await rename.locator('input[name=name]').fill(name);await btn(rename,'Rename').tap();await rename.waitFor({state:'detached'})
    const renamed=btn(finder,name+'.terms — Terms File');await renamed.waitFor();assert.equal(await renamed.evaluate(el=>el.closest('[data-file-id]').dataset.fileId),originalId)
    assert.equal(await page.locator('.app-context-menu').count(),0,'ordinary native touch Rename must not open fallback context')
   }
  }
  await actions.tap();await menu(page,'Move to Trash').tap()
  const trash=page.getByRole('dialog',{name:'Move to Trash?',exact:true});await trash.waitFor();await btn(trash,'Cancel').tap();await trash.waitFor({state:'detached'})
  assert.ok(await terms.isVisible())
  if(width===390){
   const count=await nested.locator('.file-tile').count(),sourceId=await terms.evaluate(el=>el.closest('[data-file-id]').dataset.fileId)
   await actions.tap();await menu(page,'Duplicate').tap()
   await page.waitForFunction(({count,sourceId})=>{const grid=document.querySelector('.window.active .finder-grid'),selected=grid?.querySelector('.file-tile[aria-pressed=true]');return grid?.querySelectorAll('.file-tile').length===count+1&&selected?.closest('[data-file-id]')?.dataset.fileId!==sourceId},{count,sourceId})
   await actions.tap();await menu(page,'Move to Trash').tap();await trash.waitFor()
   await btn(trash,'Cancel').tap();await trash.waitFor({state:'detached'});assert.equal(await nested.locator('.file-tile').count(),count+1);assert.ok(await terms.isVisible())
  }
  await btn(finder,'Clear selection').tap();assert.equal(await actions.count(),0)
 }
 // Real mobile long press -> Select: every visible tile is an accessible checkbox.
 await page.setViewportSize({width:390,height:844});await holdFile(page,btn(finder,'Terms.terms — Terms File'),true)
 const checked= finder.getByRole('checkbox',{name:'Terms.terms — Terms File',exact:true});await checked.waitFor();assert.equal(await checked.getAttribute('aria-checked'),'true')
 const allCheckboxes=finder.getByRole('checkbox');assert.equal(await allCheckboxes.count(),await nested.locator('.file-tile').count());assert.equal(await nested.locator('.finder-check').count(),await allCheckboxes.count())
 const otherName=await allCheckboxes.filter({hasNot:page.locator('.finder-check.checked')}).first().getAttribute('aria-label');const other=finder.getByRole('checkbox',{name:otherName,exact:true});await other.waitFor();const otherBox=await other.boundingBox();assert.ok(otherBox&&otherBox.width>=44&&otherBox.height>=44);await other.tap();assert.equal(await other.getAttribute('aria-checked'),'true');assert.equal(await checked.getAttribute('aria-checked'),'true')
 await btn(finder,'Selected item actions').tap();await menu(page,'Copy').waitFor();await menu(page,'Move to Trash').waitFor();await page.keyboard.press('Escape');await btn(finder,'Clear selection').tap();await checked.waitFor({state:'hidden'});assert.ok(await btn(finder,'Terms.terms — Terms File').isVisible());console.log('ITEM_SELECT_MOBILE visible checkboxes and bulk actions verified')
 // Browser chrome/short landscape cannot reduce the content row to zero.
 await page.setViewportSize({width:390,height:220});await page.waitForFunction(()=>innerHeight===220)
 const shortGrid=await nested.boundingBox();assert.ok(shortGrid.height>=88,'short Finder must retain a scrollable file region')
 await page.setViewportSize({width:390,height:844});await page.waitForFunction(()=>innerHeight===844)
 // A real rename and subsequent open must retain the same record ID and
 // display the full new filename in the actual title-bar tooltip.
 const longTile=btn(finder,longName+'.flowchart — Flowchart File'),previousId=await longTile.evaluate(e=>e.closest('[data-file-id]').dataset.fileId)
 await holdFile(page,longTile);await btn(finder,'Selected item actions').tap();await menu(page,'Rename').tap()
 const longRename=page.getByRole('form',{name:'Rename Flowchart File'});await longRename.waitFor()
 assert.equal(await longRename.locator('input[name=name]').inputValue(),longName);assert.match(await longRename.innerText(),/File extension: \.flowchart/)
 const renamedName='தமிழ் Revised long recovery filename';await longRename.locator('input[name=name]').fill(renamedName+'.flowchart');await btn(longRename,'Rename').tap();await longRename.waitFor({state:'hidden'})
 const renamed=btn(finder,renamedName+'.flowchart — Flowchart File');await renamed.waitFor();assert.equal(await renamed.evaluate(e=>e.closest('[data-file-id]').dataset.fileId),previousId);assert.equal(await renamed.getAttribute('title'),renamedName+'.flowchart')
 await renamed.tap();const open=active(page);await page.waitForFunction(name=>document.querySelector('.window.active:not([hidden])')?.getAttribute('aria-label')===name,renamedName+'.flowchart')
 await open.locator('header button[aria-label="Close window"]:visible').tap();await page.waitForFunction(()=>document.querySelector('.window.active:not([hidden])')?.getAttribute('aria-label')==='Folder')
 assert.ok(await btn(finder,'Create item').isVisible());assert.equal(await finder.getByRole('textbox',{name:'Search this folder'}).count(),0);await btn(finder,'Search folder').tap();assert.ok(await finder.getByRole('textbox',{name:'Search this folder'}).isVisible());assert.ok(await finder.getByRole('textbox',{name:'Search this folder'}).evaluate(el=>document.activeElement===el));await btn(finder,'Close search').tap();assert.equal(await finder.getByRole('textbox',{name:'Search this folder'}).count(),0);console.log('MOBILE_ICONS_VERIFIED '+JSON.stringify({widths:[320,360,390,430],squareIcons:true,touchTargets:true,selectedFileTap:true,focusedAction44:true,longPressFileActions:true,searchOnly:true,focusNew:true,longPressNew:true,finder:true}))
}finally{await context?.close();await browser?.close();server.closeAllConnections?.();await new Promise(ok=>server.close(ok))}
