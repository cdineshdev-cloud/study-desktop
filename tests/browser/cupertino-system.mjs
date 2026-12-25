import {openNewFiles,openDesktopActions,openSettingsTile,closeSettingsWindow} from '../desktop-actions-helper.mjs'
/** Actual Cupertino-inspired field/chrome/opacity gate. Synthetic data only. */
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile,stat,mkdir} from 'node:fs/promises'
import {resolve,join,extname} from 'node:path'
import {createRequire} from 'node:module'
const require=createRequire(import.meta.url),{chromium}=require(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const dist=resolve(process.argv[2]||'dist'),prefix='/study-desktop/',mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.wasm':'application/wasm','.woff2':'font/woff2'}
await stat(join(dist,'index.html'));const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://localhost'),leaf=decodeURIComponent(u.pathname.slice(prefix.length))||'index.html';if(req.method!=='GET'||!u.pathname.startsWith(prefix)||leaf.includes('/')||leaf.includes('\\')||leaf==='.'||leaf==='..'){res.writeHead(404);return res.end('not found')}const data=await readFile(join(dist,leaf));res.writeHead(200,{'Content-Type':mime[extname(leaf)]||'application/octet-stream','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'});res.end(data)}catch{if(!res.headersSent)res.writeHead(404);res.end('not found')}})
await new Promise((ok,bad)=>server.listen(0,'127.0.0.1',ok).once('error',bad));const url='http://127.0.0.1:'+server.address().port+prefix
let browser,context
const btn=(scope,name)=>scope.getByRole('button',{name,exact:true}),active=p=>p.locator('.window.active:not([hidden])')
async function action(page,name){await openDesktopActions(page);await page.getByRole('menuitem',{name:await openNewFiles(page,name),exact:true}).click()}
async function create(page,kind,name){await action(page,'New '+kind);const d=page.locator('dialog[open]');await d.locator('input[name=name]').fill(name);await btn(d,'Create').click();await d.waitFor({state:'hidden'})}
async function theme(page,value){await openDesktopActions(page);await openSettingsTile(page,'Themes');const d=page.locator('dialog[open]');await d.locator('input[name=theme][value='+JSON.stringify(value)+']').check();await btn(d,'Apply').click();await d.waitFor({state:'hidden'});await closeSettingsWindow(page);await page.waitForFunction(v=>document.documentElement.dataset.theme===v,value)}
function luminance(rgb){return rgb.map(n=>n/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((s,v,i)=>s+v*[.2126,.7152,.0722][i],0)}
const contrast=(a,b)=>{const x=luminance(a),y=luminance(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05)}
async function probe(locator){return locator.evaluate(el=>{
 const css=getComputedStyle(el),r=el.getBoundingClientRect(),c=document.createElement('canvas').getContext('2d',{willReadFrequently:true})
 const rgba=value=>{c.clearRect(0,0,1,1);c.fillStyle=value;c.fillRect(0,0,1,1);return [...c.getImageData(0,0,1,1).data]}
 return {color:rgba(css.color),background:rgba(css.backgroundColor),border:rgba(css.borderTopColor),font:css.fontFamily,outline:css.outlineStyle,outlineWidth:css.outlineWidth,backdrop:css.backdropFilter||'none',width:r.width,height:r.height,rect:{x:r.x,y:r.y,width:r.width,height:r.height},minHeight:css.minHeight,minWidth:css.minWidth,padding:css.padding,boxSizing:css.boxSizing,viewport:{width:innerWidth,height:innerHeight,coarse:matchMedia('(pointer:coarse)').matches}}
})}
const rgb=v=>v.slice(0,3)
async function destructiveMenuContrast(page,name){
 const tile=btn(page,'தமிழ் QA — Folder'),menu=page.getByRole('menu',{name:'File actions',exact:true})
 await tile.press('Shift+F10');await menu.waitFor()
 await page.keyboard.press('End')
 const danger=menu.getByRole('menuitem',{name:'Move to Trash',exact:true})
 await danger.waitFor()
 assert.ok(await danger.evaluate(e=>document.activeElement===e&&e.matches(':focus-visible')),'Keyboard navigation should visibly focus Move to Trash')
 const focused=await probe(danger),ratio=contrast(rgb(focused.color),rgb(focused.background))
 assert.ok(focused.background[3]===255&&ratio>=4.5,JSON.stringify({name,focused,ratio}))
 await page.keyboard.press('Escape');await menu.waitFor({state:'hidden'})
 return ratio
}


async function pressedFormatContrast(page,name){
 await btn(page,'Formatting QA.notes — Notes File').tap()
 const win=active(page);await win.waitFor()
 await btn(win,'New note').click()
 await win.getByRole('textbox',{name:'Note title',exact:true}).fill('Formatting '+name)
 const editor=win.locator('.editor.tiptap[contenteditable=true]'),bold=btn(win,'Bold')
 await editor.waitFor();await editor.fill('தமிழ் formatting');await editor.press('Control+a')
 assert.equal(await bold.getAttribute('aria-pressed'),'false')
 const offShadow=await bold.evaluate(el=>getComputedStyle(el).boxShadow)
 await bold.click();await editor.locator('strong').waitFor()
 assert.equal(await bold.getAttribute('aria-pressed'),'true')
 const pressed=await bold.evaluate(el=>{
  const css=getComputedStyle(el),shadow=css.boxShadow,chrome=getComputedStyle(el.closest('.editor-tools'))
  const ctx=document.createElement('canvas').getContext('2d',{willReadFrequently:true})
  const rgba=value=>{ctx.clearRect(0,0,1,1);ctx.fillStyle=value;ctx.fillRect(0,0,1,1);return [...ctx.getImageData(0,0,1,1).data]}
  const ring=shadow.match(/rgba?[(][^)]*[)]/)?.[0]
  return {shadow,ring:ring?rgba(ring):null,background:rgba(css.backgroundColor),chrome:rgba(chrome.backgroundColor)}
 })
 assert.ok(pressed.shadow!==offShadow&&pressed.shadow.includes('inset')&&pressed.shadow.includes('2px')&&pressed.ring?.[3]===255,JSON.stringify({name,offShadow,pressed}))
 const activeRatio=contrast(rgb(pressed.ring),rgb(pressed.background)),chromeRatio=contrast(rgb(pressed.ring),rgb(pressed.chrome))
 assert.ok(pressed.background[3]===255&&pressed.chrome[3]===255&&activeRatio>=3&&chromeRatio>=3,JSON.stringify({name,pressed,activeRatio,chromeRatio}))
 await btn(win,'Save note').click();await win.locator('.notes-reading').waitFor()
 assert.equal((await win.locator('.notes-reading strong').textContent()).trim(),'தமிழ் formatting')
 await win.locator('header button[aria-label="Close window"]:visible').click();await win.waitFor({state:'hidden'})
 return {activeRatio,chromeRatio}
}


try{
 browser=await chromium.launch({headless:true});context=await browser.newContext({viewport:{width:320,height:780},isMobile:true,hasTouch:true,deviceScaleFactor:1,reducedMotion:'reduce'});const page=await context.newPage();page.setDefaultTimeout(45000);await page.goto(url)
 await create(page,'Folder','தமிழ் QA')
 await create(page,'Notes File (.notes)','Formatting QA')
 const initialNotes=active(page);await initialNotes.waitFor()
 await initialNotes.locator('header button[aria-label="Close window"]:visible').click();await initialNotes.waitFor({state:'hidden'})
 await create(page,'Terms File (.terms)','Theme QA')
 const initialTerms=active(page);await initialTerms.waitFor()
 await initialTerms.locator('header button[aria-label="Close window"]:visible').click();await initialTerms.waitFor({state:'hidden'})
 await page.emulateMedia({colorScheme:'dark',reducedMotion:'reduce'});await theme(page,'System');await page.waitForFunction(()=>document.documentElement.classList.contains('dark'))
 const systemDarkDangerRatio=await destructiveMenuContrast(page,'System (dark)')
 const systemDarkFormatRatio=await pressedFormatContrast(page,'System (dark)')
 await page.emulateMedia({colorScheme:'light',reducedMotion:'reduce'})
 await page.waitForFunction(()=>!document.documentElement.classList.contains('dark'))
 const systemLightFormatRatio=await pressedFormatContrast(page,'System (light)')
 const results=[]
 for(const [name,width] of [['Dark',320],['Focus',390],['Light',320],['Retro',390],['Sketch',320],['Notebook',390],['Index Cards',320],['Sepia',390]]){
  await page.setViewportSize({width,height:780});await theme(page,name)
  await action(page,'New Folder');const dialog=page.locator('dialog[open]'),input=dialog.locator('input[name=name]')
  // Field fill and keyboard focus must keep a genuine visible boundary.
  await input.fill('தமிழ் படிப்பு');await btn(dialog,'Create').focus()
  const field=await probe(input),primary=await probe(btn(dialog,'Create')),surface=await probe(dialog)
  const fieldRatio=contrast(rgb(field.border),rgb(field.background)),buttonRatio=contrast(rgb(primary.color),rgb(primary.background))
  assert.ok(fieldRatio>=3&&buttonRatio>=4.5,JSON.stringify({name,width,field,primary,fieldRatio,buttonRatio}))
  assert.ok(surface.background[3]===255&&surface.backdrop==='none',JSON.stringify({name,width,surface}));const cancel=await probe(btn(dialog,'Cancel'))
  assert.ok(primary.height>=44&&primary.width>=44&&cancel.height>=44&&cancel.width>=44,'Native modal actions below 44px touch target '+JSON.stringify({name,width,primary,cancel,fontSize:await dialog.evaluate(el=>getComputedStyle(el).fontSize)}))
  assert.match(field.font,/Noto Sans Tamil/);assert.equal(await input.inputValue(),'தமிழ் படிப்பு')
  await btn(dialog,'Close dialog').click();await dialog.waitFor({state:'hidden'})
  await btn(page,'தமிழ் QA — Folder').tap();const win=active(page);await win.waitFor()
  const header=win.locator(':scope>header'),before=await win.boundingBox()
  const search=win.locator('.finder-search');await search.waitFor();const trigger=btn(win,'Search folder');assert.equal(await win.getByRole('textbox',{name:'Search this folder'}).count(),0);const collapsed=await probe(trigger);assert.ok(collapsed.width>=44&&collapsed.height>=44);await trigger.tap();const inputSearch=win.getByRole('textbox',{name:'Search this folder'});await inputSearch.waitFor();assert.ok(await inputSearch.evaluate(el=>document.activeElement===el));const wrapped=await probe(search)
  assert.ok(contrast(rgb(wrapped.border),rgb(wrapped.background))>=3,JSON.stringify({name,wrapped}))
  // The genuine current path sits below content; the top chrome is
  // one title and one command row at ordinary widths (two at 320px).
  const history=await probe(win.locator('.finder-breadcrumb')),toolbar=await probe(win.locator('.finder-toolbar')),grid=await probe(win.locator('.finder-grid')),pathBar=await probe(win.locator('.finder-path-bar')),title=await probe(header),semanticHeading=await probe(win.locator('.finder-toolbar h2')),newControl=btn(win,'Create item'),newButton=await probe(newControl)
  const chromeHeight=grid.rect.y-before.y
  assert.ok(title.height<=50&&history.height<=50&&chromeHeight<=151,JSON.stringify({name,width,chromeHeight,title,history,toolbar,wrapped,grid}))
  assert.ok(Math.abs(toolbar.rect.y+toolbar.height/2-history.rect.y-history.height/2)<=4&&toolbar.rect.x>=history.rect.x+history.width-1,'History and file commands share a row')
  if(width>=390)assert.ok(Math.abs(toolbar.rect.y+toolbar.height/2-wrapped.rect.y-wrapped.height/2)<=3&&toolbar.rect.x+toolbar.width<=wrapped.rect.x+1,'Search fits in the compact command row')
  else assert.ok(wrapped.rect.y>=toolbar.rect.y+toolbar.height-1,'Narrow phone search stacks without overlapping touch controls')
  assert.ok(semanticHeading.width<=1&&semanticHeading.height<=1&&!(await newControl.innerText()).trim()&&await newControl.locator('svg').count()===1,'No duplicate large heading; New is the single plus icon')
  assert.ok(pathBar.rect.y>=grid.rect.y+grid.height-1,'Genuine path bar should be below the file content')
  const path=win.getByRole('navigation',{name:'Folder path'})
  assert.equal(await path.locator('[aria-current=page]').innerText(),'தமிழ் QA')
  assert.ok(await btn(path,'Desktop').isVisible()&&await btn(path,'Desktop').isEnabled())
  assert.equal(await win.locator('.finder-breadcrumb').getByText('தமிழ் QA',{exact:true}).count(),0)
  for(const control of [newControl,btn(win,'Switch to list view'),btn(win,'Folder actions'),btn(path,'Desktop'),win.getByRole('textbox',{name:'Search this folder'})]){
   const box=await probe(control),hit=await control.evaluate(e=>{const r=e.getBoundingClientRect(),h=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return !!h&&(h===e||e.contains(h))})
   assert.ok(box.width>=44&&box.height>=44&&hit,JSON.stringify({name,width,box,hit}))
  }
  const chrome=await probe(win.locator('.finder-window'))
  assert.ok(contrast(rgb(newButton.color),rgb(chrome.background))>=4.5,JSON.stringify({name,chrome,newButton}))
  if(name==='Dark'||name==='Light')assert.ok(Math.max(...rgb(grid.background))-Math.min(...rgb(grid.background))<=3,'Finder file canvas should use neutral gray/white tones')
  if(process.env.STUDY_CUPERTINO_SCREENSHOTS){const out=resolve(process.env.STUDY_CUPERTINO_SCREENSHOTS);await mkdir(out,{recursive:true});await page.screenshot({path:join(out,'finder-'+name.toLowerCase().replaceAll(' ','-')+'-'+width+'.png')})}
  await page.emulateMedia({contrast:'more',reducedMotion:'reduce'})
  const panel=await probe(win.locator(':scope>.panel'));assert.equal(panel.background[3],255)
  await btn(page,'Show open windows').click();const dock=page.locator('#dock');await dock.waitFor();const tray=await probe(dock)
  assert.equal(tray.background[3],255);assert.equal(tray.backdrop,'none');const actionRow=await probe(page.locator('#dock-shell>.dock-shell-actions')),home=await probe(btn(page.locator('#dock-shell'),'Show desktop'));assert.equal(actionRow.background[3],255);assert.equal(actionRow.backdrop,'none');assert.ok(home.width>=44&&home.height>=44,'Separate Show Desktop touch target');assert.deepEqual(await win.boundingBox(),before,'Dock or accessibility theme altered window geometry')
  await btn(page.locator('#dock-shell'),'Hide open windows').click();await page.emulateMedia({contrast:'no-preference',reducedMotion:'reduce'})
  await win.locator('header button[aria-label="Close window"]:visible').click();await win.waitFor({state:'hidden'})
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1))
  const destructiveRatio=await destructiveMenuContrast(page,name)
  // Real Terms view: the switch thumb and required-field marker must
  // remain distinguishable in every chosen material, especially Dark/Focus.
  await btn(page,'Theme QA.terms — Terms File').tap()
  const termsWindow=active(page);await termsWindow.waitFor()
  const mode=termsWindow.getByRole('switch',{name:'Flashcard mode'});await mode.waitFor()
  async function switchColors(){
   return mode.evaluate(el=>{
    const css=getComputedStyle(el),thumb=getComputedStyle(el,'::before'),c=document.createElement('canvas').getContext('2d',{willReadFrequently:true})
    const rgba=value=>{c.clearRect(0,0,1,1);c.fillStyle=value;c.fillRect(0,0,1,1);return [...c.getImageData(0,0,1,1).data].slice(0,3)}
    return {track:rgba(css.backgroundColor),border:rgba(css.borderTopColor),thumb:rgba(thumb.backgroundColor)}
   })
  }
  await mode.uncheck();const off=await switchColors()
  await mode.check();const on=await switchColors()
  const switchOnRatio=contrast(on.track,on.thumb),switchOffRatio=contrast(off.track,off.thumb),switchBorderRatio=contrast(off.track,off.border)
  assert.ok(switchOnRatio>=3&&switchOffRatio>=3&&switchBorderRatio>=3,JSON.stringify({name,on,off,switchOnRatio,switchOffRatio,switchBorderRatio}))
  await btn(termsWindow,'Add term').click()
  const termDialog=page.getByRole('dialog',{name:'Add term'});await termDialog.waitFor()
  const markers=termDialog.locator('.term-input-label>span[aria-hidden=true]')
  assert.equal(await markers.count(),2)
  const markerA=await probe(markers.nth(0)),markerB=await probe(markers.nth(1)),base=await probe(termDialog),memory=await probe(termDialog.locator('.term-required'))
  const requiredTextRatio=contrast(rgb(markerA.color),rgb(base.background)),requiredMemoryRatio=contrast(rgb(markerB.color),rgb(memory.background))
  assert.ok(requiredTextRatio>=4.5&&requiredMemoryRatio>=4.5,JSON.stringify({name,markerA,markerB,base,memory,requiredTextRatio,requiredMemoryRatio}))
  if(process.env.STUDY_CUPERTINO_SCREENSHOTS&&['Dark','Focus','Retro'].includes(name)){
   await page.screenshot({path:join(resolve(process.env.STUDY_CUPERTINO_SCREENSHOTS),'terms-required-'+name.toLowerCase()+'-'+width+'.png')})
  }
  await btn(termDialog,'Cancel').click();await termDialog.waitFor({state:'hidden'})
  await termsWindow.locator('header button[aria-label="Close window"]:visible').click();await termsWindow.waitFor({state:'hidden'})
  const formatRatio=await pressedFormatContrast(page,name)
  results.push({name,width,formatRatio,systemLightFormatRatio,systemDarkFormatRatio,fieldRatio,buttonRatio,switchOnRatio,switchOffRatio,switchBorderRatio,requiredTextRatio,requiredMemoryRatio,destructiveRatio,systemDarkDangerRatio,finderChromeHeight:chromeHeight,compactFinder:true,opaqueContrast:true,tamil:true})
 }
 // Index Cards has original paper details and retained manual Terms workflow.
 // Explicitly select it rather than relying on the preceding theme-loop order.
 await theme(page,'Index Cards');await page.waitForFunction(()=>document.documentElement.dataset.theme==='Index Cards')
 await create(page,'Terms File (.terms)','Index QA');const terms=active(page);await terms.waitFor()
 await btn(terms,'Add term').click();const term=page.getByRole('dialog',{name:'Add term'})
 await term.getByRole('textbox',{name:'Text',exact:true}).fill('தமிழ் வினா');await term.getByRole('textbox',{name:'Memory Trick',exact:true}).fill('தமிழ் நினைவு')
 await term.locator('.editor.tiptap').waitFor();await btn(term,'Save').click();await term.waitFor({state:'hidden'})
 await terms.getByRole('switch',{name:'Flashcard mode'}).check()
 const front=terms.locator('.term-paper[data-side=question]');await front.waitFor();assert.ok((await front.innerText()).includes('தமிழ் வினா'))
 const fg=await probe(front);assert.deepEqual(rgb(fg.background),[255,243,198]);assert.ok(contrast(rgb(fg.color),rgb(fg.background))>=4.5)
 assert.match(await front.evaluate(el=>getComputedStyle(el).backgroundImage),/repeating-linear-gradient/)
 const checkFlip=async(locator,side)=>{
  await locator.scrollIntoViewIfNeeded()
  const control=await probe(locator),hit=await locator.evaluate(el=>{
   const r=el.getBoundingClientRect(),point=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2),footer=el.closest('.term-flash-footer')?.getBoundingClientRect()
   return {ok:!!point&&(point===el||el.contains(point)),target:point&&{tag:point.tagName,id:point.id,className:String(point.className),aria:point.getAttribute('aria-label')},footer:footer&&{x:footer.x,y:footer.y,width:footer.width,height:footer.height}}
  })
  assert.ok(control.height>=44&&control.width>=44&&hit.ok,'Flip '+side+' must have a real reachable 44px touch target '+JSON.stringify({control,hit}))
 }
 const flip=btn(terms,'Tap here to flip தமிழ் வினா');await checkFlip(flip,'front');await flip.tap()
 const back=terms.locator('.term-paper[data-side=answer]');await back.waitFor();assert.ok((await back.innerText()).includes('தமிழ் நினைவு'))
 const bg=await probe(back);assert.deepEqual(rgb(bg.background),[228,239,252]);assert.ok(contrast(rgb(bg.color),rgb(bg.background))>=4.5)
 const reverse=btn(terms,'Flip to text for தமிழ் வினா');await checkFlip(reverse,'back');await reverse.tap();await terms.locator('header button[aria-label="Close window"]:visible').click();await terms.waitFor({state:'hidden'})
 await page.waitForFunction(()=>document.documentElement.dataset.studyOffline==='ready'&&navigator.serviceWorker.controller)
 await context.setOffline(true);const cold=await page.reload({waitUntil:'domcontentloaded'});assert.equal(cold?.fromServiceWorker(),true)
 await page.waitForFunction(()=>document.documentElement.dataset.theme==='Index Cards')
 // Flashcard mode is the existing per-window view toggle, not a stored
 // preference for newly created Terms files. It resets on a cold mount.
 // Prove the durable card first, then choose its flashcard view offline.
 await page.evaluate(()=>{window.__coldTermsTrace=[];for(const type of ['pointerdown','pointerup','click'])document.addEventListener(type,e=>{if(window.__coldTermsTrace.length<30)window.__coldTermsTrace.push({type,trusted:e.isTrusted,pointerType:e.pointerType,pointerId:e.pointerId,detail:e.detail,x:e.clientX,y:e.clientY,touch:e.sourceCapabilities?.firesTouchEvents,target:e.target?.closest('button')?.getAttribute('aria-label')??e.target?.tagName})},true)})
 await btn(page,'Index QA.terms — Terms File').tap()
 const coldTerms=page.locator('.window.active:not([hidden])[aria-label="Index QA.terms"]');await coldTerms.waitFor()
 await coldTerms.getByRole('heading',{name:'தமிழ் வினா',exact:true}).waitFor()
 const trace=await page.evaluate(()=>({events:window.__coldTermsTrace,dialogs:[...document.querySelectorAll('dialog[open]')].map(d=>d.getAttribute('aria-label'))}));console.log('COLD_TERMS_TAP_TRACE '+JSON.stringify(trace));assert.deepEqual(trace.dialogs,[],'Opening a file must not activate a control inside it')
 const coldMode=coldTerms.getByRole('switch',{name:'Flashcard mode'});await coldMode.waitFor();if(!await coldMode.isChecked())await coldMode.check();assert.equal(await page.locator('dialog[open]').count(),0)
 const coldFront=coldTerms.locator('.term-paper[data-side=question]');await coldFront.waitFor()
 assert.equal((await coldFront.locator('h3').innerText()).trim(),'தமிழ் வினா');const coldFg=await probe(coldFront);assert.deepEqual(rgb(coldFg.background),[255,243,198]);assert.ok(contrast(rgb(coldFg.color),rgb(coldFg.background))>=4.5)
 const coldFlip=btn(coldTerms,'Tap here to flip தமிழ் வினா');await checkFlip(coldFlip,'cold front');await coldFlip.tap()
 const coldBack=coldTerms.locator('.term-paper[data-side=answer]');await coldBack.waitFor()
 assert.equal((await coldBack.locator('.term-trick-only').innerText()).trim(),'தமிழ் நினைவு');const coldBg=await probe(coldBack);assert.deepEqual(rgb(coldBg.background),[228,239,252]);assert.ok(contrast(rgb(coldBg.color),rgb(coldBg.background))>=4.5)
 console.log('CUPERTINO_SYSTEM_VERIFIED '+JSON.stringify({results,indexCardsOffline:true}))


}finally{await context?.close();await browser?.close();server.closeAllConnections?.();await new Promise(ok=>server.close(ok))}
