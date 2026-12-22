/** Chromium browser E2E against /study-desktop/ using disposable on-disk profiles. */
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile,stat,mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {resolve,join,extname} from 'node:path'
import {createRequire} from 'node:module'
const require=createRequire(import.meta.url)
const {chromium}=require(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const dist=resolve(process.argv[2]||'dist')
const prefix='/study-desktop/'
const mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.wasm':'application/wasm','.woff2':'font/woff2'}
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
async function click(scope,name){await (await wait(btn(scope,name))).click()}
async function tapOrClick(locator,phone){await wait(locator);if(phone)await locator.tap();else await locator.click()}
async function openTile(scope,name,phone){
 const tile=await wait(btn(scope,name))
 if(phone)await tile.tap();else await tile.dblclick()
}
async function activeNamed(page,name){const win=active(page);await win.waitFor({state:'visible'});await page.waitForFunction(n=>document.querySelector('.window.active:not([hidden])')?.getAttribute('aria-label')===n,name);const key=await win.getAttribute('data-win');return page.locator('[data-win='+JSON.stringify(key)+']')}
async function create(page,kind,name,root=false){
 await click(root?page:active(page),root?'Create or manage desktop':'Create item')
 await page.getByRole('menuitem',{name:'New '+kind,exact:true}).click()
 const dlg=page.locator('dialog[open]')
 await dlg.locator('input[name=name]').fill(name)
 await click(dlg,'Create')
 await dlg.waitFor({state:'hidden'})
}
async function save(page,win){await win.getByText('Saved locally', {exact:false}).waitFor({state:'visible',timeout:30000})}
async function writeNote(page,win,text){const editor=await wait(win.locator('.editor.tiptap[contenteditable=true]'));await editor.fill(text);await editor.press('End');await editor.blur();await save(page,win);assert.equal((await editor.innerText()).trim(),text)}
async function closeWindow(win){const key=await win.getAttribute('data-win');const page=win.page();await visible(win,'button[aria-label="Close window"]').click();await page.locator('[data-win='+JSON.stringify(key)+']').waitFor({state:'detached'})}
async function noOverflow(page){assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Root horizontal overflow')}
function watch(page,label){
 page.on('pageerror',e=>errors.push(label+': '+e.message))
 page.on('request',r=>{const u=new URL(r.url());if(u.protocol==='http:'||u.protocol==='https:'){if(u.origin!==origin||!u.pathname.startsWith(prefix))errors.push(label+': wrong request path '+r.url())}})
 page.on('response',r=>{if(r.status()>=400)errors.push(label+': HTTP '+r.status()+' '+r.url())})
}
async function launch(profile,phone){
 const context=await chromium.launchPersistentContext(profile,{headless:true,viewport:phone?{width:390,height:844}:{width:1280,height:800},isMobile:phone,hasTouch:phone,deviceScaleFactor:phone?2:1,serviceWorkers:'allow'})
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
 assert.ok(state.paths.every(p=>p.startsWith(prefix)));for(const f of ['index.html','app.js','style.css','manifest.webmanifest','app-icon-192.png','app-icon-512.png','lake.svg','flow-worker.js'])assert.ok(state.paths.includes(prefix+f),'Missing cached '+f)
 assert.equal(state.manifest.scope,url);assert.equal(state.manifest.start,url);assert.ok(state.manifest.icons.every(i=>i.startsWith(url)))
 console.log('PASS complete offline shell and scope', state.count, 'verified cached assets')
}
const fixtures=[]
try{
 for(const phone of [false,true]){
  const label=phone?'mobile':'desktop',profile=join(root,label),folder='QA தமிழ் Folder '+label,note='QA தமிழ் Note '+label,deck='QA Deck '+label,noteText='தமிழ் குறிப்புகள் · offline '+label,question='தமிழ் கேள்வி '+label,answer='தமிழ் பதில் '+label
  const {context,page}=await launch(profile,phone)
  const response=await page.goto(url,{waitUntil:'domcontentloaded'});assert.equal(response.status(),200)
  await wait(btn(page,'Create or manage desktop'));await noOverflow(page)
  await offlineReady(page)
  await create(page,'Folder',folder,true)
  await openTile(page,folder+' — Folder',phone)
  await activeNamed(page,folder)
  await create(page,'Note',note)
  const nw=await activeNamed(page,note);await writeNote(page,nw,noteText)
  // keep the note open, minimize it, then verify independent deck/editor windows.
  await visible(nw,'button[aria-label="Minimize window"]').click()
  if(phone){await page.waitForFunction(()=>!document.querySelector('.window.active:not([hidden])'));await click(page.locator('#dock'),'Show '+folder)}
  await activeNamed(page,folder);await create(page,'Flashcard File',deck)
  let dw=await activeNamed(page,deck);await click(dw,'Add flashcard')
  const editor=active(page)
  await editor.getByRole('textbox',{name:'Card title',exact:true}).fill(question)
  await editor.getByRole('textbox',{name:'Meaning / Answer',exact:true}).fill(answer)
  await editor.getByRole('textbox',{name:'Memory Trick',exact:true}).fill('Memory தமிழ்')
  await editor.getByRole('textbox',{name:'Memory Trick',exact:true}).blur()
  await save(page,editor)
  await closeWindow(editor);dw=await activeNamed(page,deck)
  await dw.getByRole('tab',{name:'Flashcards',exact:true}).click()
  await dw.locator('.deck-review[aria-busy=false]').waitFor({state:'visible'})
  const face=dw.locator('.deck-face .deck-paper')
  await face.getByRole('heading',{name:question,exact:true}).waitFor()
  assert.equal(await face.getAttribute('data-side'),'question');assert.ok(!(await face.innerText()).includes(answer))
  await tapOrClick(btn(dw,'Tap here to flip'),phone)
  await dw.locator('.deck-paper[data-side=answer]').waitFor({state:'visible'});assert.ok((await face.innerText()).includes(answer))
  await tapOrClick(btn(dw,'Flip to question'),phone);await dw.locator('.deck-paper[data-side=question]').waitFor({state:'visible'})
  if(!phone){const panel=dw.locator('.deck-review');await panel.focus();await page.keyboard.press('Space');await dw.locator('.deck-paper[data-side=answer]').waitFor({state:'visible'});await page.keyboard.press('Enter');await dw.locator('.deck-paper[data-side=question]').waitFor({state:'visible'})}
  assert.ok(await page.locator('[data-win]').count()>=3,'Folder, minimized note, and deck should coexist')
  if(phone)await click(dw.locator('header'),'Show open windows')
  await click(page.locator('#dock'),'Show '+note)
  const restored=await activeNamed(page,note);assert.equal((await restored.locator('.editor.tiptap').innerText()).trim(),noteText)
  await noOverflow(page)
  // Verify maximize/Dock geometry on desktop.
  if(!phone){await click(restored,'Maximize / restore window');await page.waitForFunction(()=>document.querySelector('.window.active')?.classList.contains('maximized'));const before=await restored.boundingBox();await click(page.locator('#dock-shell'),'Show open windows');assert.deepEqual(await restored.boundingBox(),before);await page.keyboard.press('Escape')}
  console.log('PASS real Chromium '+label+' folder, note, card, flip, save and multiple windows')
  fixtures.push({profile,phone,label,folder,note,noteText,deck,question,answer})
  await shutdown(context)
 }
 // Shut down HTTP origin entirely, so a successful cold boot cannot accidentally use the server or a network fallback.
 await new Promise(resolve=>server.close(resolve))
 for(const f of fixtures){
  const {context,page}=await launch(f.profile,f.phone)
  await context.setOffline(true)
  const r=await page.goto(url,{waitUntil:'domcontentloaded'});assert.equal(r.status(),200);assert.equal(r.fromServiceWorker(),true)
  await wait(btn(page,'Create or manage desktop'))
  await openTile(page,f.folder+' — Folder',f.phone)
  const fw=await activeNamed(page,f.folder)
  await openTile(fw,f.note+' — Note',f.phone)
  const note=await activeNamed(page,f.note);const editor=await wait(note.locator('.editor.tiptap'))
  assert.equal((await editor.innerText()).trim(),f.noteText)
  await writeNote(page,note,f.noteText+' · offline edit')
  await closeWindow(note)
  await activeNamed(page,f.folder)
  await openTile(active(page),f.deck+' — Flashcard File',f.phone)
  const deck=await activeNamed(page,f.deck)
  await deck.getByRole('tab',{name:'Flashcards',exact:true}).click()
  await deck.locator('.deck-review[aria-busy=false]').waitFor({state:'visible'})
  await deck.locator('.deck-paper[data-side=question]').getByRole('heading',{name:f.question,exact:true}).waitFor()
  await tapOrClick(btn(deck,'Tap here to flip'),f.phone)
  await wait(deck.locator('.deck-paper[data-side=answer]'));assert.ok((await deck.locator('.deck-paper[data-side=answer]').innerText()).includes(f.answer))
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
