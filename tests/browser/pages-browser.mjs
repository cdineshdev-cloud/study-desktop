import {openNewFiles,openDesktopActions} from '../desktop-actions-helper.mjs'
import {legacyCommitted,saveLegacyDraft} from './manual-legacy-save.mjs'
import {seedLegacyNote} from './legacy-note-fixture.mjs'
/** Chromium browser E2E against /study-desktop/ using disposable on-disk profiles. */
import assert from 'node:assert/strict'
import {verifyFlashcardMotion} from './flashcard-motion.mjs'
import {runSdeskGate} from './sdesk-browser.mjs'
import {runWheelGate} from './wheel-gate.mjs'
import {createServer} from 'node:http'
import {readFile,stat,mkdtemp,rm} from 'node:fs/promises'
import {tmpdir,cpus,totalmem} from 'node:os'
import {resolve,join,extname} from 'node:path'
import {createRequire} from 'node:module'
const require=createRequire(import.meta.url)
const {chromium}=require(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const dist=resolve(process.argv[2]||'dist')
const prefix='/study-desktop/'
const mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.wasm':'application/wasm','.woff2':'font/woff2','.ttf':'font/ttf'}
await stat(join(dist,'index.html'))
const errors=[],requests=[]
const server=createServer(async(req,res)=>{
 try{
  const u=new URL(req.url,'http://localhost')
  requests.push(u.pathname)
  if(req.method!=='GET'||!u.pathname.startsWith(prefix)){res.writeHead(404);res.end('not found');return}
  const leaf=decodeURIComponent(u.pathname.slice(prefix.length))||'index.html'
  if(leaf.includes('/')||leaf.includes('\\')||leaf==='.'||leaf==='..'){res.writeHead(404);res.end('not found');return}
  const data=await readFile(join(dist,leaf))
  res.writeHead(200,{'Content-Type':mime[extname(leaf)]||'application/octet-stream','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'})
  res.end(data)
 }catch(e){res.writeHead(e.code==='ENOENT'?404:500);res.end('not found')}
})
await new Promise((resolve,reject)=>server.listen(0,'127.0.0.1',resolve).once('error',reject))
const url='http://127.0.0.1:'+server.address().port+prefix, origin=new URL(url).origin
const root=await mkdtemp(join(tmpdir(),'study-pages-browser-'))
const contexts=new Set()
const visible=(scope,selector)=>scope.locator(selector+':visible')
const active=p=>p.locator('.window.active:not([hidden])')
const btn=(scope,name)=>scope.getByRole('button',{name,exact:true})
const wait=async l=>{await l.waitFor({state:'visible',timeout:30000});return l}
async function click(scope,name){const control=await wait(btn(scope,name));await control.click()}
async function tapOrClick(locator,phone){await wait(locator);if(phone)await locator.tap();else await locator.click()}
async function openTile(scope,name,phone){
 const tile=await wait(btn(scope,name))
 if(phone)await tile.tap();else await tile.dblclick()
}
async function activeNamed(page,name){const win=active(page);await win.waitFor({state:'visible'});await page.waitForFunction(n=>document.querySelector('.window.active:not([hidden])')?.getAttribute('aria-label')===n,name);const key=await win.getAttribute('data-win');return page.locator('[data-win='+JSON.stringify(key)+']')}
async function create(page,kind,name,root=false){
 if(kind==='Note'){
  const owner=root?'':await active(page).getAttribute('data-entry-id'),parentName=root?'':await active(page).getAttribute('aria-label')
  await seedLegacyNote(page,name,owner||'')
  if(!root){await btn(page,parentName+' — Folder').press('Enter');await activeNamed(page,parentName)}
  await btn(root?page:active(page),name+' — Note').press('Enter');await activeNamed(page,name);return
 }
 if(kind==='Flashcard File')kind='Terms File (.terms)'
 if(root)await openDesktopActions(page);else await click(active(page),'Create item')
 await page.getByRole('menuitem',{name:await openNewFiles(page,'New '+kind),exact:true}).click()
 const dlg=page.locator('dialog[open]')
 await dlg.locator('input[name=name]').fill(name)
 await click(dlg,'Create')
 await dlg.waitFor({state:'hidden'})
}
async function save(page,win,before){await saveLegacyDraft(win,before)}
async function writeNote(page,win,text){const editor=await wait(win.locator('.editor.tiptap[contenteditable=true]'));const before=await legacyCommitted(win);await editor.fill(text);await editor.press('End');await editor.blur();await save(page,win,before);assert.equal((await editor.innerText()).trim(),text)}
async function closeWindow(win){const key=await win.getAttribute('data-win');const page=win.page();await visible(win,'button[aria-label="Close window"]').click();await page.locator('[data-win='+JSON.stringify(key)+']').waitFor({state:'detached'})}
async function noOverflow(page){assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Root horizontal overflow')}
function watch(page,label){
 page.on('pageerror',e=>errors.push(label+': '+e.message))
 page.on('request',r=>{const u=new URL(r.url());if(u.protocol==='http:'||u.protocol==='https:'){if(u.origin!==origin||!u.pathname.startsWith(prefix))errors.push(label+': wrong request path '+r.url())}})
 page.on('response',r=>{if(r.status()>=400)errors.push(label+': HTTP '+r.status()+' '+r.url())})
}
async function launch(profile,phone){
 const context=await chromium.launchPersistentContext(profile,{headless:true,viewport:phone?{width:390,height:844}:{width:1280,height:800},isMobile:phone,hasTouch:phone,deviceScaleFactor:phone?2:1,serviceWorkers:'allow',acceptDownloads:true})
 contexts.add(context)
 const page=context.pages()[0]||await context.newPage();page.setDefaultTimeout(30000);watch(page,phone?'mobile':'desktop')
 return {context,page}
}
async function shutdown(c){await c.close();contexts.delete(c)}
async function offlineReady(page){
 await page.waitForFunction(()=>document.documentElement.dataset.studyOffline==='ready'&&!!navigator.serviceWorker.controller,undefined,{timeout:120000})
 const state=await page.evaluate(async()=>{
  const root=new URL('./',location.href).href,registration=await navigator.serviceWorker.ready
  const channel=new MessageChannel()
  const status=await new Promise((resolve,reject)=>{const t=setTimeout(()=>reject(Error('Worker status timeout')),10000);channel.port1.onmessage=e=>{clearTimeout(t);channel.port1.close();resolve(e.data)};navigator.serviceWorker.controller.postMessage({type:'study-shell-status'},[channel.port2])})
  const current=await caches.open(status.version),cached=await current.keys()
  const manifest=await fetch(new URL('manifest.webmanifest',root)).then(r=>r.json())
  return {scope:registration.scope,worker:navigator.serviceWorker.controller.scriptURL,status,count:cached.length,paths:cached.map(x=>new URL(x.url).pathname),manifest:{scope:new URL(manifest.scope,root).href,start:new URL(manifest.start_url,root).href,icons:manifest.icons.map(x=>new URL(x.src,root).href)}}
 })
 assert.equal(state.scope,url);assert.equal(state.worker,url+'sw.js');assert.equal(state.status.ready,true)
 assert.equal(state.status.expected,state.status.cached);assert.equal(state.count,state.status.expected)
 assert.ok(state.paths.every(p=>p.startsWith(prefix)));for(const f of ['index.html','app.js','style.css','manifest.webmanifest','app-icon-192.png','app-icon-512.png','lake.svg','flow-worker.js','backup-worker.js'])assert.ok(state.paths.includes(prefix+f),'Missing cached '+f)
 assert.equal(state.manifest.scope,url);assert.equal(state.manifest.start,url);assert.ok(state.manifest.icons.every(i=>i.startsWith(url)))
 console.log('PASS complete offline shell and scope', state.count, 'verified cached assets')
}
const fixtures=[]
const ms=start=>Math.round((performance.now()-start)*100)/100
console.log('BROWSER_ENV '+JSON.stringify({platform:process.platform,arch:process.arch,node:process.version,cpu:cpus()[0]?.model,logicalCPUs:cpus().length,ramBytes:totalmem(),runner:process.env.RUNNER_OS||'local',disclaimer:'Chromium desktop-hosted device emulation, not physical phone'}))
try{
 for(const phone of [false,true]){
  const label=phone?'mobile':'desktop',profile=join(root,label),folder='QA தமிழ் Folder '+label,note='QA தமிழ் Note '+label,deck='QA Deck '+label+'.terms',noteText='தமிழ் குறிப்புகள் · offline '+label,question='தமிழ் கேள்வி '+label,answer='தமிழ் பதில் '+label
  const launchStart=performance.now(),{context,page}=await launch(profile,phone),browserLaunchMs=ms(launchStart),navigationStart=performance.now()
  const response=await page.goto(url,{waitUntil:'domcontentloaded'});assert.equal(response.status(),200)
  const navigationMs=ms(navigationStart)
  await wait(page.locator('#desktop .finder-desktop[role="region"]'));const firstUIVisibleMs=ms(navigationStart);await noOverflow(page)
  await offlineReady(page)
  console.log('NAV_SAMPLE '+JSON.stringify({mode:'online-first-open',label,browserLaunchMs,navigationMs,firstUIVisibleMs,offlineReadyMs:ms(navigationStart),viewport:page.viewportSize(),userAgent:await page.evaluate(()=>navigator.userAgent)}))
  await create(page,'Folder',folder,true)
  await openTile(page,folder+' — Folder',phone)
  await activeNamed(page,folder)
  await create(page,'Note',note)
  const nw=await activeNamed(page,note);await writeNote(page,nw,noteText)
  // keep the note open, minimize it, then verify independent deck/editor windows.
  await visible(nw,'button[aria-label="Minimize window"]').click()
  if(phone){await page.waitForFunction(()=>!document.querySelector('.window.active:not([hidden])'));await click(page.locator('#dock'),'Show '+folder)}
  await activeNamed(page,folder);await create(page,'Flashcard File',deck)
  let dw=await activeNamed(page,deck);await click(dw,'Add term')
  const term=page.getByRole('dialog',{name:'Add term'});await term.getByRole('textbox',{name:'Text',exact:true}).fill(question);await term.getByRole('textbox',{name:'Meaning',exact:true}).fill(answer);await term.getByRole('textbox',{name:'Memory Trick',exact:true}).fill('Memory தமிழ்')
  await click(term,'Save');await term.waitFor({state:'hidden'});dw=await activeNamed(page,deck)
  await dw.getByRole('switch',{name:'Flashcard mode'}).check()
  const face=dw.locator('.term-paper')
  await face.getByRole('heading',{name:question,exact:true}).waitFor();assert.equal(await face.getAttribute('data-side'),'question');assert.ok(!(await face.innerText()).includes(answer))
  await tapOrClick(btn(dw,'Tap here to flip '+question),phone);await dw.locator('.term-paper[data-side=answer]').waitFor({state:'visible'});assert.ok((await face.innerText()).includes('Memory தமிழ்'));assert.ok(!(await face.innerText()).includes(answer))
  await click(dw,'Show all details for '+question);const details=page.locator('dialog[open]');assert.ok((await details.innerText()).includes(answer));await click(details,'Close dialog')
  await tapOrClick(btn(dw,'Flip to text for '+question),phone);await dw.locator('.term-paper[data-side=question]').waitFor({state:'visible'})
  if(!phone){const flip=btn(dw,'Tap here to flip '+question);await flip.focus();await flip.press('Space');await dw.locator('.term-paper[data-side=answer]').waitFor({state:'visible'});await btn(dw,'Flip to text for '+question).press('Enter');await dw.locator('.term-paper[data-side=question]').waitFor({state:'visible'})}
  await page.waitForFunction(()=>document.querySelector('.term-paper')?.getAnimations().length===0)
  await verifyFlashcardMotion(page,dw,question,answer,phone)
  assert.ok(await page.locator('[data-win]').count()>=3,'Folder, minimized note, and deck should coexist')
  if(phone)await click(page.locator('#dock-shell'),'Show open windows')
  await click(page.locator('#dock'),'Show '+note)
  let restored=await activeNamed(page,note);assert.equal((await restored.locator('.editor.tiptap').innerText()).trim(),noteText)
  await noOverflow(page)
  // Dock right click + keyboard focus returns without changing the active window.
  if(!phone){
   const icon=btn(page.locator('#dock'),'Show '+note)
   await icon.hover();await page.locator('.dock-tooltip').waitFor({state:'visible'});assert.equal(await page.locator('.dock-tooltip').innerText(),note)
   await page.mouse.move(2,2)
   const other=btn(page.locator('#dock'),'Show '+deck);await other.focus()
   await page.waitForFunction(name=>[...document.querySelectorAll('.dock-tooltip')].some(t=>t.textContent===name),deck)
   assert.equal(await restored.getAttribute('aria-label'),note)
   await icon.click({button:'right'})
   const menu=page.getByRole('menu',{name:'Window actions for '+note});await menu.waitFor({state:'visible'});await menu.getByRole('menuitem',{name:'Minimize window',exact:true}).waitFor();await page.keyboard.press('Escape');await menu.waitFor({state:'hidden'});assert.equal(await icon.evaluate(el=>el===document.activeElement),true)
   await page.locator('.dock-tooltip').waitFor({state:'visible'});assert.equal(await page.locator('.dock-tooltip').innerText(),note)
   await icon.press('Shift+F10');await menu.waitFor({state:'visible'});await menu.getByRole('menuitem',{name:'Minimize window',exact:true}).click();await click(page.locator('#dock'),'Show '+note);restored=await activeNamed(page,note)
   console.log('PASS real Chromium Dock context menu, keyboard and minimize/restore')
  }
  // Actual desktop mouse resize: west edge and northeast corner, then close/reopen.
  if(!phone){
   const drag=async(edge,dx,dy)=>{const handle=restored.locator('[data-resize-edge="'+edge+'"]');const hit=await handle.boundingBox();assert.ok(hit,'resize handle '+edge);const x=hit.x+hit.width/2,y=hit.y+hit.height/2;await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x+dx,y+dy,{steps:8});await page.mouse.up()}
   const closeEnough=(a,b)=>assert.ok(Math.abs(a-b)<=1.1,`${a} differs from ${b}`)
   const initial=await restored.boundingBox();await drag('w',-40,0);let r=await restored.boundingBox();closeEnough(r.x,initial.x-40);closeEnough(r.x+r.width,initial.x+initial.width)
   const west=r;await drag('ne',25,-25);r=await restored.boundingBox();closeEnough(r.width,west.width+25);closeEnough(r.y,west.y-25);closeEnough(r.y+r.height,west.y+west.height)
   const saved=r;await closeWindow(restored);await click(page.locator('#dock'),'Show '+folder);await openTile(await activeNamed(page,folder),note+' — Note',false);restored=await activeNamed(page,note)
   const reopened=await restored.boundingBox();for(const k of ['x','y','width','height'])closeEnough(reopened[k],saved[k]);console.log('PASS real Chromium west-edge and northeast-corner resize, close/reopen saved rectangle')
   const titleDrag=async(tx,ty,target)=>{const bar=await restored.locator('header').boundingBox();await page.mouse.move(bar.x+bar.width/2,bar.y+Math.min(20,bar.height/2));await page.mouse.down();await page.mouse.move(tx,ty,{steps:10});await page.locator('.window-snap-preview[data-snap-target="'+target+'"]').waitFor({state:'visible'});assert.equal(await page.locator('.window-snap-preview').evaluate(el=>getComputedStyle(el).pointerEvents),'none');await page.mouse.up()}
   await titleDrag(2,350,'left');await restored.locator('xpath=self::*[contains(@class,"snapped-left")]').waitFor();let tile=await restored.boundingBox();closeEnough(tile.x,0);closeEnough(tile.width,640);closeEnough(tile.height,800)
   await titleDrag(1278,350,'right');await restored.locator('xpath=self::*[contains(@class,"snapped-right")]').waitFor();tile=await restored.boundingBox();closeEnough(tile.x,640);closeEnough(tile.width,640)
   // Same-edge resnap must also clear temporary imperative floating dimensions even
   // when React's complete style object is unchanged before and after the gesture.
   await titleDrag(1278,420,'right');await restored.locator('xpath=self::*[contains(@class,"snapped-right")]').waitFor();tile=await restored.boundingBox();closeEnough(tile.x,640);closeEnough(tile.width,640);closeEnough(tile.y,0);closeEnough(tile.height,800)
   await titleDrag(2,380,'left');await restored.locator('xpath=self::*[contains(@class,"snapped-left")]').waitFor();tile=await restored.boundingBox();closeEnough(tile.x,0);closeEnough(tile.width,640);closeEnough(tile.height,800)
   await titleDrag(640,2,'max');await page.waitForFunction(()=>document.querySelector('.window.active')?.classList.contains('maximized'));await restored.locator('header strong').dblclick();await page.waitForFunction(()=>!document.querySelector('.window.active')?.classList.contains('maximized'));const floated=await restored.boundingBox();closeEnough(floated.width,saved.width);closeEnough(floated.height,saved.height)
   console.log('PASS real Chromium left/right/top snap previews and titlebar double-click floating restore')
   await click(restored,'Maximize / restore window');await page.waitForFunction(()=>document.querySelector('.window.active')?.classList.contains('maximized'));assert.equal(await restored.locator('[data-resize-edge]').count(),0);const before=await restored.boundingBox();await click(page.locator('#dock-shell'),'Show open windows');assert.deepEqual(await restored.boundingBox(),before);await page.keyboard.press('Escape')
  }else assert.equal(await restored.locator('[data-resize-edge]').count(),0)
  console.log('PASS real Chromium '+label+' folder, note, card, flip, save and multiple windows')
  await context.setOffline(true) // Backup and restore must also work with verified cached workers while disconnected.
  await runSdeskGate({page,phone,label,folder,note,deck,question,answer,noteText,create,activeNamed,active,btn,click,wait,closeWindow,writeNote})
  fixtures.push({profile,phone,label,folder,note,noteText,deck,question,answer})
  await shutdown(context)
 }
 // Independent synthetic wheel/touch regression profiles; never write the verified backup libraries.
 for(const phone of [false,true]){
  const {context,page}=await launch(join(root,phone?'wheel-mobile':'wheel-desktop'),phone)
  await runWheelGate({page,url,phone,openTile,activeNamed,click,closeWindow})
  await shutdown(context)
 }
 // Shut down HTTP origin entirely, so a successful cold boot cannot accidentally use the server or a network fallback.
 await new Promise(resolve=>server.close(resolve))
 for(const f of fixtures){
  const launchStart=performance.now(),{context,page}=await launch(f.profile,f.phone),browserLaunchMs=ms(launchStart)
  await context.setOffline(true);const navigationStart=performance.now()
  const r=await page.goto(url,{waitUntil:'domcontentloaded'});assert.equal(r.status(),200);assert.equal(r.fromServiceWorker(),true)
  const navigationMs=ms(navigationStart)
  await wait(page.locator('#desktop .finder-desktop[role="region"]'))
  console.log('NAV_SAMPLE '+JSON.stringify({mode:'offline-cold-reopen-server-stopped',label:f.label,browserLaunchMs,navigationMs,firstUIVisibleMs:ms(navigationStart),viewport:page.viewportSize()}))
  await openTile(page,f.folder+' — Folder',f.phone)
  const fw=await activeNamed(page,f.folder)
  await openTile(fw,f.note+' — Note',f.phone)
  const note=await activeNamed(page,f.note);const editor=await wait(note.locator('.editor.tiptap'))
  assert.equal((await editor.innerText()).trim(),f.noteText)
  await writeNote(page,note,f.noteText+' · offline edit')
  await closeWindow(note)
  await activeNamed(page,f.folder)
  await openTile(active(page),f.deck+' — Terms File',f.phone)
  const deck=await activeNamed(page,f.deck)
  await deck.getByRole('switch',{name:'Flashcard mode'}).check()
  await deck.locator('.term-paper[data-side=question]').getByRole('heading',{name:f.question,exact:true}).waitFor()
  await tapOrClick(btn(deck,'Tap here to flip '+f.question),f.phone)
  await wait(deck.locator('.term-paper[data-side=answer]'));assert.ok((await deck.locator('.term-paper[data-side=answer]').innerText()).includes('Memory தமிழ்'));assert.ok(!(await deck.locator('.term-paper[data-side=answer]').innerText()).includes(f.answer))
  await click(deck,'Show all details for '+f.question);const details=page.locator('dialog[open]');assert.ok((await details.innerText()).includes(f.answer));await click(details,'Close dialog')
  await noOverflow(page);console.log('PASS cold offline restart with server stopped, persisted data and offline save '+f.label)
  await shutdown(context)
  // A second process-restart proves the newly saved offline edit persisted.
  const second=await launch(f.profile,f.phone);await second.context.setOffline(true);await second.page.goto(url,{waitUntil:'domcontentloaded'})
  await openTile(second.page,f.folder+' — Folder',f.phone)
  await openTile(await activeNamed(second.page,f.folder),f.note+' — Note',f.phone)
  const note2=await activeNamed(second.page,f.note);const editor2=await wait(note2.locator('.editor.tiptap'))
  assert.equal((await editor2.innerText()).trim(),f.noteText+' · offline edit')
  await shutdown(second.context)
  console.log('PASS offline edit persisted through second Chromium process restart '+f.label)
 }
 assert.deepEqual(errors,[],'Browser errors or wrong asset paths')
 assert.ok(requests.includes(prefix+'sw.js'))
 console.log('PASS both viewports, scoped assets, persistent profiles, genuine server-unavailable cold offline reopen')
}finally{
 for(const c of contexts)await c.close().catch(()=>{})
 if(server.listening)await new Promise(resolve=>server.close(resolve))
 await rm(root,{recursive:true,force:true})
 if(errors.length)console.error('Browser diagnostics:',errors)
}
