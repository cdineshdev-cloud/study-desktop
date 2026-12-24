import {openNewFiles,openDesktopActions} from '../desktop-actions-helper.mjs'
import {legacyCommitted,saveLegacyDraft} from './manual-legacy-save.mjs'
import {seedLegacyNote} from './legacy-note-fixture.mjs'
import {selectAllRichText} from './native-editor-selection.mjs'
/** Actual browser-engine responsive/keyboard smoke with synthetic data and isolated
 * browser contexts. Viewport/touch/safe-area emulation is not physical-device QA.
 * Intentional inner scrollers (Finder grid, editor toolbar, Dock) are allowed;
 * key controls must still be reachable, in viewport, and actionable. */
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile,stat,mkdir} from 'node:fs/promises'
import {resolve,join,extname} from 'node:path'
import {createRequire} from 'node:module'
const require=createRequire(import.meta.url)
const playwright=require(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const engine=process.env.STUDY_RESPONSIVE_ENGINE||'chromium'
assert.ok(['chromium','firefox','webkit'].includes(engine),'Unsupported responsive engine')
const widths=[320,360,375,390,414,430,600,768,820,1024,1280,1440,1920,2560]
const requested=(process.env.STUDY_RESPONSIVE_WIDTHS||widths.join(',')).split(',').map(Number)
assert.ok(requested.length&&requested.every(x=>widths.includes(x)),'Only requested viewport widths are supported')
const dist=resolve(process.argv[2]||'dist'),prefix='/study-desktop/'
const mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.wasm':'application/wasm','.woff2':'font/woff2'}
await stat(join(dist,'index.html'))
const server=createServer(async(req,res)=>{
 try{
  const u=new URL(req.url,'http://localhost'),leaf=decodeURIComponent(u.pathname.slice(prefix.length))||'index.html'
  if(req.method!=='GET'||!u.pathname.startsWith(prefix)||leaf.includes('/')||leaf.includes('\\')||leaf==='.'||leaf==='..'){res.writeHead(404);return res.end('not found')}
  const data=await readFile(join(dist,leaf))
  res.writeHead(200,{'Content-Type':mime[extname(leaf)]||'application/octet-stream','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'})
  res.end(data)
 }catch{if(!res.headersSent)res.writeHead(404);res.end('not found')}
})
await new Promise((resolve,reject)=>server.listen(0,'127.0.0.1',resolve).once('error',reject))
const url='http://127.0.0.1:'+server.address().port+prefix,origin=new URL(url).origin
const btn=(scope,name)=>scope.getByRole('button',{name,exact:true})
const active=page=>page.locator('.window.active:not([hidden])')
const diag=(label,info)=>console.log('AUDIT '+JSON.stringify({label,...info}))
async function wait(locator){await locator.waitFor({state:'visible',timeout:30000});return locator}
async function reach(locator,label=String(locator)){
 await wait(locator);await locator.scrollIntoViewIfNeeded()
 const info=await locator.evaluate(el=>{
  const r=el.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2,hit=document.elementFromPoint(x,y)
  const styles=getComputedStyle(el),name=el.getAttribute('aria-label')||el.textContent?.trim()||el.getAttribute('title')||''
  return {rect:{left:r.left,top:r.top,right:r.right,bottom:r.bottom,width:r.width,height:r.height},viewport:{width:innerWidth,height:innerHeight},hit:!!hit&&(hit===el||el.contains(hit)),hitName:hit?.getAttribute('aria-label')||hit?.tagName,name,disabled:el.matches(':disabled'),visible:styles.visibility==='visible'}
 })
 const r=info.rect,v=info.viewport
 assert.ok(r.width>0&&r.height>0&&r.left>=-1&&r.top>=-1&&r.right<=v.width+1&&r.bottom<=v.height+1,label+' outside viewport '+JSON.stringify(info))
 assert.ok(info.hit,label+' center blocked/clipped '+JSON.stringify(info))
 assert.ok(info.visible,label+' invisible')
 return info
}
async function click(scope,name){const l=btn(scope,name);await reach(l,name);await l.click()}
async function layout(page,phase){
 const result=await page.evaluate(()=>{
  const rect=el=>{if(!el)return null;const r=el.getBoundingClientRect();return {left:r.left,top:r.top,right:r.right,bottom:r.bottom,width:r.width,height:r.height}}
  const a=document.querySelector('.window.active:not([hidden])'),dialog=document.querySelector('dialog[open]'),dock=document.querySelector('#dock-shell:has(#dock:not([hidden]))')
  const visible=el=>!!el&&el.getClientRects().length>0&&getComputedStyle(el).visibility!=='hidden'
  return {viewport:{width:innerWidth,height:innerHeight},root:document.documentElement.scrollWidth,body:document.body.scrollWidth,active:rect(a),dialog:rect(dialog),dock:visible(dock)?rect(dock):null,focus:document.activeElement?.getAttribute('aria-label')||document.activeElement?.tagName}
 })
 const v=result.viewport
 assert.ok(result.root<=v.width+1&&result.body<=v.width+1,phase+' horizontal viewport overflow '+JSON.stringify(result))
 for(const key of ['active','dialog','dock']){const r=result[key];if(r)assert.ok(r.left>=-1&&r.top>=-1&&r.right<=v.width+1&&r.bottom<=v.height+1,phase+' '+key+' clipped '+JSON.stringify(result))}
 diag(phase,result)
}
async function named(page,name){await page.waitForFunction(n=>document.querySelector('.window.active:not([hidden])')?.getAttribute('aria-label')===n,name);return active(page)}
async function create(page,kind,name,root=false){
 if(kind==='Note'){
  const owner=root?'':await active(page).getAttribute('data-entry-id'),parentName=root?'':await active(page).getAttribute('aria-label')
  // Native legacy fixture seeding reloads the document. Preserve the
  // synthetic safe-area overrides so the existing inset assertions remain real.
  const safe=await page.evaluate(()=>Object.fromEntries(['top','right','bottom','left'].map(side=>[side,document.documentElement.style.getPropertyValue('--safe-'+side)])))
  await seedLegacyNote(page,name,owner||'')
  await page.evaluate(values=>{for(const [side,value] of Object.entries(values))if(value)document.documentElement.style.setProperty('--safe-'+side,value)},safe)
  if(!root){await btn(page,parentName+' — Folder').press('Enter');await named(page,parentName)}
  await btn(root?page:active(page),name+' — Note').press('Enter');await named(page,name);return
 }
 if(kind==='Flashcard File')kind='Terms File (.terms)'
 if(root)await openDesktopActions(page);else{const launch=btn(active(page),'Create item');await reach(launch,'create control');await launch.click()}
 const item=page.getByRole('menuitem',{name:await openNewFiles(page,'New '+kind),exact:true})
 await reach(item,'New '+kind);await item.click()
 const dialog=page.locator('dialog[open]')
 await wait(dialog);await layout(page,'create-'+kind+'-dialog')
 await dialog.locator('input[name=name]').fill(name)
 await click(dialog,'Create');await dialog.waitFor({state:'hidden'})
}
async function openTile(scope,name,touch){const l=btn(scope,name);await reach(l,name);if(touch)await l.tap();else await l.dblclick()}
async function switchWindow(page,name,phone){
 const dock=page.locator('#dock')
 if(!await dock.isVisible())await click(page.locator('#dock-shell'),'Show open windows')
 await layout(page,'dock-open')
 const control=btn(dock,'Show '+name);await reach(control,'Dock '+name);await control.click()
 return named(page,name)
}
async function keyboardMenu(page,scope){
 const launch=btn(scope,'Create item')
 await launch.focus();await launch.press('Enter')
 const menu=await wait(page.getByRole('menu',{name:'File actions'}))
 await page.waitForFunction(()=>!!document.activeElement?.closest('[role=menu]'))
 const before=await page.evaluate(()=>document.activeElement?.textContent)
 await page.keyboard.press('ArrowDown');assert.notEqual(await page.evaluate(()=>document.activeElement?.textContent),before,'menu arrow navigation')
 assert.ok(await page.evaluate(()=>{const el=document.activeElement,s=getComputedStyle(el);return el.matches(':focus-visible')&&(s.outlineStyle!=='none'&&parseFloat(s.outlineWidth)>0||s.boxShadow!=='none')}),'keyboard focus indicator missing')
 await page.keyboard.press('Escape');await menu.waitFor({state:'hidden'});await page.waitForFunction(()=>document.activeElement?.getAttribute('aria-label')==='Create item')
 // Enter menu with keyboard, open native modal, verify keyboard entry/focus
 // stays within dialog and Escape restores focus to originating control.
 await launch.press('Enter');await menu.waitFor({state:'visible'});await page.getByRole('menuitem',{name:'New File',exact:true}).press('Enter');await page.getByRole('menu',{name:'New File',exact:true}).getByRole('menuitem',{name:'Notes .notes',exact:true}).press('Enter')
 const dialog=await wait(page.locator('dialog[open]'));await layout(page,'keyboard-modal')
 await page.waitForFunction(()=>!!document.activeElement?.closest('dialog[open]'))
 await page.keyboard.press('Tab');assert.ok(await page.evaluate(()=>!!document.activeElement?.closest('dialog[open]')),'Tab escaped modal')
 await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'})
 await page.waitForFunction(()=>document.activeElement?.getAttribute('aria-label')==='Create item')
}
const results=[]
let browser
try{
 browser=await playwright[engine].launch({headless:true})
 for(const width of requested){
  const touch=width<=820,phone=width<=650,height=width===320?568:width<=430?844:width<=820?1000:width<1440?800:width<1920?900:1080
  // Firefox supports hasTouch but rejects isMobile:true (Playwright #16622).
  // Do not spoof pointer media or user agents to manufacture mobile coverage.
  const mobileEmulation=engine!=='firefox'&&touch
  const context=await browser.newContext({viewport:{width,height},...(engine==='firefox'?{}:{isMobile:touch}),hasTouch:touch,deviceScaleFactor:touch?2:1,reducedMotion:'reduce',serviceWorkers:'allow'})
  const page=await context.newPage();page.setDefaultTimeout(30000)
  const errors=[],unexpectedRequests=[],stages=[];let phase='launch',capabilities=null,tileInput=null
  page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{const u=new URL(r.url());if(/^https?:$/.test(u.protocol)&&(u.origin!==origin||!u.pathname.startsWith(prefix)))unexpectedRequests.push(r.url())})
  try{
   const response=await page.goto(url,{waitUntil:'domcontentloaded'});assert.equal(response?.status(),200)
   await wait(page.locator('#desktop .finder-desktop[role="region"]'))
   assert.equal(await page.evaluate(()=>innerWidth),width,'actual CSS viewport width')
   assert.ok(await page.evaluate(()=>matchMedia('(prefers-reduced-motion: reduce)').matches))
   capabilities=await page.evaluate(()=>({coarse:matchMedia('(pointer: coarse)').matches,hover:matchMedia('(hover: hover)').matches,maxTouchPoints:navigator.maxTouchPoints,devicePixelRatio}))
   // Preserve the Chromium/WebKit touch path. Firefox's engine may expose tap
   // events without coarse-pointer media; at tablet widths that implies the
   // application's intentionally different fine-pointer double-click contract.
   tileInput=touch&&(engine!=='firefox'||phone||capabilities.coarse)?'tap':'double-click'
   diag('native-input-capabilities',{engine,width,mobileEmulation,touchConfigured:touch,tileInput,...capabilities})
   // Headless engines normally report zero env(safe-area-*) values. Exercise
   // CSS safe-area handling separately via synthetic custom property overrides.
   const inset=phone?{top:20,right:8,bottom:24,left:8}:null
   if(inset)await page.evaluate(i=>{for(const [side,value] of Object.entries(i))document.documentElement.style.setProperty('--safe-'+side,value+'px')},inset)
   phase='desktop/Finder';await layout(page,'desktop')
   const folder='தமிழ் QA Folder '+width,note='தமிழ் note '+width,deck='QA deck '+width,question='தமிழ் question '+width,answer='தமிழ் answer '+width
   await create(page,'Folder',folder,true);await openTile(page,folder+' — Folder',tileInput==='tap');let fw=await named(page,folder)
   await layout(page,'finder');await reach(btn(fw,'Create item'),'Finder New')
   await reach(btn(fw,'Search folder'),'Finder search toggle');assert.equal(await fw.getByRole('textbox',{name:'Search this folder'}).count(),0);await btn(fw,'Search folder').click();const folderSearch=fw.getByRole('textbox',{name:'Search this folder'});await reach(folderSearch,'Finder search');await folderSearch.press('Escape');await folderSearch.waitFor({state:'detached'})
   phase='keyboard focus and modal';await keyboardMenu(page,fw)
   stages.push('desktop, Finder, keyboard menu and modal focus return')
   phase='editor/formatting';await create(page,'Note',note);let nw=await named(page,note)
   const editor=await wait(nw.locator('.editor.tiptap[contenteditable=true]'));const text='தமிழ் Café '+('LongUnbrokenStudyToken'.repeat(7))
   const beforeLegacy=await legacyCommitted(nw);await editor.fill(text);diag('editor-after-native-selection',{engine,width,...await selectAllRichText(editor,text)});await click(nw,'Bold');await editor.locator('strong').waitFor();assert.equal((await editor.locator('strong').innerText()).trim(),text)
   await editor.blur();await saveLegacyDraft(nw,beforeLegacy)
   await layout(page,'rich-editor');await reach(btn(nw,'More formatting'),'More formatting')
   await click(nw,'More formatting');await reach(btn(nw,'Find and replace'),'Find and replace reachable in toolbar')
   await click(nw,'More formatting')
   if(inset){const top=await nw.locator('header').boundingBox();assert.ok(top&&top.y>=inset.top-1,'synthetic top inset not respected')}
   stages.push('rich Tamil editor, long token and reachable compact toolbar')
   phase='Dock / mobile switcher';fw=await switchWindow(page,folder,phone)
   assert.ok(await page.locator('[data-win]').count()>=2,'multitasking windows unexpectedly closed')
   nw=await switchWindow(page,note,phone);assert.equal((await nw.locator('.editor.tiptap strong').innerText()).trim(),text)
   if(phone){
    await click(page.locator('#dock-shell'),'Show open windows');const dock=page.locator('#dock');const r=await dock.boundingBox()
    assert.ok(r&&r.y+r.height<=height-inset.bottom+1,'synthetic bottom inset/Dock clipped')
    await page.keyboard.press('Escape');await dock.waitFor({state:'hidden'})
    assert.equal(await page.locator('.corner-gesture,.corner-switcher,.window-switch-button').count(),0,'old corner/header controls should not exist');await page.locator('#dock-trigger').waitFor({state:'visible'});const handle=await page.locator('#dock-trigger').boundingBox();assert.ok(handle&&handle.height>=44&&handle.width>=44,'mobile Dock handle touch target')
    await click(page,'Show open windows');await layout(page,'mobile-dock-switcher')
    const fan=page.locator('#dock');await reach(btn(fan,'Show '+folder),'Dock folder switch')
    await click(fan,'Show '+folder);fw=await named(page,folder)
   }else fw=await switchWindow(page,folder,false)
   stages.push('Dock and mobile switcher preserve windows and content')
   phase='flashcard create, flip and reduced motion';await create(page,'Flashcard File',deck);let dw=await named(page,deck+'.terms')
   await click(dw,'Add term');const card=page.getByRole('dialog',{name:'Add term'});await card.getByRole('textbox',{name:'Text',exact:true}).fill(question);await card.getByRole('textbox',{name:'Meaning',exact:true}).fill(answer);await card.getByRole('textbox',{name:'Memory Trick',exact:true}).fill('தமிழ் memory');await click(card,'Save');await card.waitFor({state:'hidden'})
   await dw.getByRole('switch',{name:'Flashcard mode'}).check()
   const paper=dw.locator('.term-paper');await dw.locator('.term-paper[data-side=question]').waitFor()
   assert.ok(!(await paper.innerText()).includes(answer),'answer visible before flip')
   await click(dw,'Tap here to flip '+question);await dw.locator('.term-paper[data-side=answer]').waitFor()
   assert.ok((await paper.innerText()).includes('தமிழ் memory'));assert.ok(!(await paper.innerText()).includes(answer))
   await click(dw,'Show all details for '+question);const details=page.locator('dialog[open]');assert.ok((await details.innerText()).includes(answer));await click(details,'Close dialog')
   assert.equal(await paper.evaluate(el=>getComputedStyle(el).animationName),'none','reduced motion not respected')
   await layout(page,'flashcard-answer');const flip=btn(dw,'Flip to text for '+question);await reach(flip,'flip back');await flip.focus();await flip.press('Space')
   await dw.locator('.term-paper[data-side=question]').waitFor();assert.ok(!(await paper.innerText()).includes(answer))
   await layout(page,'flashcard-question')
   stages.push('reduced-motion flip with pointer and keyboard, answer not exposed early')
   assert.equal(errors.length,0,JSON.stringify(errors));assert.equal(unexpectedRequests.length,0,JSON.stringify(unexpectedRequests))
   const result={engine,width,height,touch,phone,mobileEmulation,capabilities,tileInput,status:'PASS',syntheticSafeArea:inset,stages};results.push(result);console.log('RESPONSIVE_RESULT '+JSON.stringify(result))
  }catch(e){
   const result={engine,width,height,touch,phone,mobileEmulation,capabilities,tileInput,status:'FAIL',phase,error:String(e?.stack||e),stages,errors,unexpectedRequests}
   results.push(result);console.log('RESPONSIVE_RESULT '+JSON.stringify(result))
   if(process.env.STUDY_RESPONSIVE_SCREENSHOTS){const out=resolve(process.env.STUDY_RESPONSIVE_SCREENSHOTS);await mkdir(out,{recursive:true});await page.screenshot({path:join(out,'synthetic-'+engine+'-'+width+'-failure.png')}).catch(()=>{})}
  }finally{await context.close()}
 }
}finally{
 await browser?.close();await new Promise(resolve=>{server.close(resolve);server.closeAllConnections?.()})
 console.log('RESPONSIVE_MATRIX '+JSON.stringify({engine,results,disclaimer:'Actual headless browser; emulated viewports, configured touch, reduced motion and synthetic insets. Firefox isMobile is unsupported; reported media capabilities and actual tile input distinguish its coverage. No physical device, full WCAG audit, native install or swipe/long-press coverage claim.'},null,2))
 if(results.length!==requested.length||results.some(r=>r.status!=='PASS'))process.exitCode=1
}
