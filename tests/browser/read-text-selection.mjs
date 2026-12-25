/** Native committed learning selection/copy. Actual Chromium desktop and
 * emulated coarse touch; never generate a selection through script. */
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile,stat} from 'node:fs/promises'
import {resolve,join,extname} from 'node:path'
import {createRequire} from 'node:module'
import {portableFixture,activateVerifiedFixture} from './portable-fixture-helper.mjs'
import {openDesktopActions,openSettingsTile} from '../desktop-actions-helper.mjs'
const require=createRequire(import.meta.url),{chromium}=require(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const dist=resolve(process.argv[2]||'dist'),prefix='/study-desktop/',mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.wasm':'application/wasm','.woff2':'font/woff2','.ttf':'font/ttf'}
await stat(join(dist,'index.html'));const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://localhost'),leaf=decodeURIComponent(u.pathname.slice(prefix.length))||'index.html';if(req.method!=='GET'||!u.pathname.startsWith(prefix)||leaf.includes('/')||leaf.includes('\\')||leaf==='.'||leaf==='..')throw Error();const data=await readFile(join(dist,leaf));res.writeHead(200,{'Content-Type':mime[extname(leaf)]||'application/octet-stream','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'});res.end(data)}catch{res.writeHead(404);res.end()}})
await new Promise((ok,bad)=>server.listen(0,'127.0.0.1',ok).once('error',bad));const url='http://127.0.0.1:'+server.address().port+prefix,origin=new URL(url).origin,btn=(s,n)=>s.getByRole('button',{name:n,exact:true})
const ts=1700000000000,row=(id,parent,type,name,x={})=>({id,parentId:parent,type,name,updated:ts,order:ts,...x})
const fixture=await portableFixture({version:2,entries:[
 row('notes','','notes','Read Notes'),row('note','notes','note','Read Note',{html:'<p>NotebookMarker தமிழ் saved notes phrase.</p>'}),
 row('terms','','deck','Read Terms'),row('term','terms','card','Read Term',{answer:'MeaningMarker தமிழ் saved meaning.',trick:'MemoryMarker தமிழ் saved memory.',html:'<p>ExtraMarker saved term extra.</p>'}),
 row('preview-term','terms','card','NotebookMarker',{answer:'Existing saved term preview',trick:'No popup during selection'}),row('concepts','','concepts','Read Concepts'),row('concept','concepts','concept','Read Concept',{trick:'ConceptMarker தமிழ் concept memory.',answer:'ExplainMarker saved concept explanation.',html:'<p>BodyMarker Tamil details.</p>'}),
 row('stickies','','stickies','Read Stickies'),row('sticky','stickies','note','Read Sticky',{label:'Study Desktop Sticky Note v1',color:'mint',html:'<p>StickyMarker தமிழ் saved sticky text.</p>'}),
 row('flows','','flowcharts','Read Flows'),row('flow','flows','flowchart','Read Flow',{answer:'flowchart LR\n FlowMarker --> B'}),row('folder','','folder','Copy destination')
],prefs:{id:'prefs',theme:'Light',wall:'Lake',custom:'',size:74,gap:12,opacity:94,reduce:false,view:'grid',sort:'Manual',migrated:true},progress:[],positions:[],history:[],assets:[]},'read-text.dc')
const active=(page,id)=>page.locator('.window.active:not([hidden])[data-entry-id="'+id+'"]')
async function snapshot(page){return page.evaluate(async()=>{const raw=localStorage.getItem('study.desktop.active-library.v1'),db=await new Promise((ok,bad)=>{const r=indexedDB.open(raw?JSON.parse(raw).active.name:'study-desktop');r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error)});try{return await new Promise((ok,bad)=>{const r=db.transaction('entries','readonly').objectStore('entries').getAll();r.onsuccess=()=>ok(r.result.sort((a,b)=>a.id.localeCompare(b.id)));r.onerror=()=>bad(r.error)})}finally{db.close()}})}
async function point(loc,needle){await loc.scrollIntoViewIfNeeded();return loc.evaluate((el,needle)=>{const w=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);let n;while(n=w.nextNode()){const at=n.textContent.indexOf(needle);if(at<0)continue;const r=document.createRange();r.setStart(n,at);r.setEnd(n,at+needle.length);const b=r.getBoundingClientRect();return {left:b.left,right:b.right,top:b.top,bottom:b.bottom,x:(b.left+b.right)/2,y:(b.top+b.bottom)/2,select:getComputedStyle(n.parentElement).userSelect}}throw Error('Missing marker '+needle)},needle)}
const testMenu='.collection-card-context-menu[role=menu]'
async function open(page,id,label,touch){const tile=btn(page,label);if(touch)await tile.tap();else await tile.dblclick();const w=active(page,id);await w.waitFor();const max=btn(w,'Maximize / restore window');if(!touch&&await max.isVisible())await max.click();return w}
async function close(w){await btn(w,'Close window').click();await w.waitFor({state:'hidden'})}
// A stored clipboard must never cover Flowchart card actions in the
// phone layout. Real center hits for both controls and the 44px edge handle,
// across phone widths/short landscape, before an ordinary trusted Open.
async function flowClipboardGeometry(page,win,touch){
 const preview=win.getByRole('button',{name:/^(?:Hide preview|Preview) Read Flow$/}),openFlow=btn(win,'Open Read Flow');await openFlow.waitFor()
 const geometry=()=>openFlow.evaluate(el=>{const row=el.parentElement,buttons=[...row.querySelectorAll('button')],trigger=document.querySelector('.clipboard-trigger'),box=node=>{const r=node.getBoundingClientRect(),hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return {name:node.getAttribute('aria-label'),x:r.x,y:r.y,w:r.width,h:r.height,right:r.right,hit:!!hit&&node.contains(hit),hitName:hit?.closest('button')?.getAttribute('aria-label')}};return{viewport:[innerWidth,innerHeight],row:getComputedStyle(row).justifyContent,rowLeft:row.getBoundingClientRect().left,actions:buttons.map(box),clipboard:{...box(trigger),count:Number(trigger.querySelector('span').textContent)},overflow:document.documentElement.scrollWidth>innerWidth+1}})
 if(!touch){const g=await geometry();assert.equal(g.row,'space-between','Desktop Flowchart action layout stays unchanged');return}
 for(const [width,height] of [[390,844],[320,780],[430,932],[568,320],[390,844]]){
  await page.setViewportSize({width,height});await page.waitForFunction(([w,h])=>innerWidth===w&&innerHeight===h,[width,height]);await openFlow.scrollIntoViewIfNeeded();await preview.scrollIntoViewIfNeeded()
  await page.waitForFunction(()=>{const card=document.querySelector('.window.active:not([hidden])[data-entry-id="flows"] .collection-flow-card'),row=card?.querySelector(':scope>.row'),handle=document.querySelector('.clipboard-trigger');if(!row||!handle)return false;return [...row.querySelectorAll('button'),handle].every(el=>{const r=el.getBoundingClientRect(),hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return !!hit&&el.contains(hit)})},undefined,{timeout:8000}).catch(()=>{})
  const g=await geometry();console.log('FLOW_CLIPBOARD_ACTION_GEOMETRY '+JSON.stringify(g));assert.ok(['flex-start','flow-start','start'].includes(g.row),JSON.stringify(g));assert.equal(g.overflow,false);assert.equal(g.actions.length,2);assert.match(g.actions[0].name,/^(?:Hide preview|Preview) Read Flow$/);assert.equal(g.actions[1].name,'Open Read Flow');assert.ok(g.actions.every(a=>a.hit&&a.w>=43.9&&a.h>=43.9&&a.right<=width+1),JSON.stringify(g));assert.ok(Math.abs(g.actions[0].x-g.rowLeft)<=1&&Math.abs(g.actions[1].x-g.actions[0].right-8)<=1,JSON.stringify(g));assert.ok(Math.abs(g.actions[0].y-g.actions[1].y)<=1,'Actions must remain on one row');assert.ok(g.clipboard.hit&&g.clipboard.w>=43.9&&g.clipboard.h>=43.9&&g.clipboard.count>=10,JSON.stringify(g))
 }
}
async function nativeSelect(page,loc,word,{touch,cdp,drag=false}){
 await page.waitForTimeout(250);const p=await point(loc,word);assert.equal(p.select,'text');await page.waitForFunction(p=>{const hit=document.elementFromPoint(p.x,p.y);return !!hit&&getComputedStyle(hit).userSelect==='text'},p);const start=await page.evaluate(()=>window.__nativeContexts.length),previous=await page.evaluate(()=>navigator.clipboard.readText())
 if(touch){
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:p.x,y:p.y}]});await new Promise(r=>setTimeout(r,800));await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})
  // CDP's Linux touch emulation can provide native selection handles. If
  // unsupported, report that separately; do not inject a selection.
  await new Promise(r=>setTimeout(r,240))
 }else if(drag){await page.mouse.move(p.left+1,p.y);await page.mouse.down();await page.mouse.move(p.right-1,p.y,{steps:10});await page.mouse.up()}
 else await page.mouse.dblclick(p.x,p.y)
 const selected=await page.evaluate(()=>window.getSelection()?.toString())
 assert.equal(await page.locator(testMenu).count(),0,'read text opened card menu');assert.equal(await page.locator('.saved-term-preview').count(),0,'Term hover/tap preview obstructed selection')
 const fallback=page.getByRole('menu',{name:'Selected text',exact:true})
 if(touch){const observed=await page.evaluate(start=>window.__nativeContexts.slice(start),start);assert.ok(observed.every(e=>!e.prevented),'native touch context was prevented');const usedFallback=await fallback.isVisible();assert.ok(selected.includes(word),JSON.stringify({word,selected,usedFallback,observed,p,diagnostics:await page.evaluate(()=>window.__readPointerEvents.slice(-12))}));assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),previous,'Long hold must not automatically copy')
  if(usedFallback){assert.deepEqual(await fallback.getByRole('menuitem').allTextContents(),['Copy','Copy text block']);await fallback.getByRole('menuitem',{name:'Copy',exact:true}).tap();await fallback.waitFor({state:'hidden'});await page.waitForFunction(word=>navigator.clipboard.readText().then(t=>t===word),word);console.log('READ_TOUCH_COPY '+JSON.stringify({word,selected,contexts:observed,fallback:true}));return true}
  console.log('READ_TOUCH_COPY '+JSON.stringify({word,selected,contexts:observed,fallback:false}))
 }else assert.equal(await page.locator('.app-context-menu').count(),0,'read text opened fallback menu')
 assert.ok(selected.includes(word),JSON.stringify({word,selected,drag,touch}))
 if(!touch){await page.mouse.click(p.x,p.y,{button:'right'});await page.waitForFunction(count=>window.__nativeContexts.length>count,start);assert.equal((await page.evaluate(()=>window.__nativeContexts.at(-1))).prevented,false);assert.equal(await page.locator(testMenu).count(),0);assert.equal(await page.locator('.app-context-menu').count(),0)}
 await page.keyboard.press('Control+c');assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),selected)
 console.log('READ_NATIVE_COPY '+JSON.stringify({word,selected,touch,drag}));return true
}
const browser=await chromium.launch({headless:true})
try{
 for(const touch of [false,true]){
  const context=await browser.newContext({viewport:touch?{width:390,height:844}:{width:1280,height:800},hasTouch:touch,isMobile:touch,deviceScaleFactor:1,reducedMotion:'reduce'});await context.grantPermissions(['clipboard-read','clipboard-write'],{origin});const page=await context.newPage();page.setDefaultTimeout(25000);const errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(url);await page.locator('#files').waitFor()
  await openDesktopActions(page);await openSettingsTile(page,'Backup & Restore');const d=page.getByRole('dialog',{name:'Backups & storage'}),pick=page.waitForEvent('filechooser');await btn(d,'Import Study Desktop backup').click();await(await pick).setFiles(fixture);await activateVerifiedFixture(page);await page.locator('#files').waitFor()
  await page.evaluate(()=>{window.__nativeContexts=[];window.__readPointerEvents=[];for(const type of ['pointerdown','pointerup','pointercancel','scroll'])document.addEventListener(type,e=>window.__readPointerEvents.push({type,x:e.clientX,y:e.clientY,tag:e.target?.tagName,cls:String(e.target?.className),time:performance.now()}),true);document.addEventListener('contextmenu',e=>setTimeout(()=>window.__nativeContexts.push({prevented:e.defaultPrevented,trusted:e.isTrusted}),0),true)})
  const before=await snapshot(page),tile=btn(page,'Read Terms.terms — Terms File')
  if(!touch){await tile.click();await tile.press('Control+c')}else{await tile.click({button:'right'});const finder=page.getByRole('menu',{name:'File actions'});await finder.waitFor();await finder.getByRole('menuitem',{name:'Copy',exact:true}).click();await finder.waitFor({state:'hidden'})}
  const trigger=btn(page,'Study Clipboard');await trigger.click();const tray=page.getByRole('complementary',{name:'Temporary clipboard'});await tray.waitFor();assert.match(await tray.innerText(),/Copied 1 file/);await btn(tray,'Close clipboard').click()
  const cdp=touch?await context.newCDPSession(page):undefined;let count=0
  const check=async(loc,word,drag=false)=>{if(await nativeSelect(page,loc,word,{touch,cdp,drag}))count++}
  let w=await open(page,'notes','Read Notes.notes — Notes File',touch);await btn(w,'Open note Read Note').click();await check(w.locator('.notes-reader-body .rich p'),'NotebookMarker',true);assert.ok(await btn(w,'Edit note').isVisible());await close(w)
  w=await open(page,'terms','Read Terms.terms — Terms File',touch);const card=w.locator('[data-card-id=term]');await check(card.locator('.term-study-group p').first(),'MeaningMarker');await check(card.locator('.term-memory p'),'MemoryMarker',true)
  await card.click({button:'right',position:{x:2,y:2}});await page.getByRole('menu',{name:'Actions for Read Term'}).waitFor();await page.keyboard.press('Escape');await page.locator(testMenu).waitFor({state:'hidden'})
  await w.getByRole('switch',{name:'Flashcard mode'}).check();await btn(w,'Tap here to flip Read Term').click();await card.locator('.term-paper[data-side=answer]').waitFor();await check(card.locator('.term-trick-only'),'MemoryMarker');await close(w)
  w=await open(page,'concepts','Read Concepts.concept — Concept File',touch);const concept=w.locator('[data-card-id=concept]');await check(concept.locator(':scope>h3'),'Concept',true);assert.equal(await btn(w,'Save').isVisible(),false,'Selecting saved title must not open editor');await check(concept.locator('.collection-memory p'),'ConceptMarker');await check(concept.locator('.collection-prewrap'),'ExplainMarker',true);await btn(concept,'Edit Read Concept').click();await btn(w,'Save').waitFor();await btn(w,'Cancel concept edit').click();await concept.waitFor();await w.getByRole('switch',{name:'Flashcard mode'}).check();await concept.locator('.collection-turn-face[data-side=question]').waitFor();await check(concept.locator('.collection-turn-face h3'),'Concept');await close(w)
  w=await open(page,'stickies','Read Stickies.sticky — Sticky File',touch);const sticky=w.locator('[data-sticky-id=sticky]');await check(sticky.locator('.sticky-collection-hit p'),'StickyMarker');assert.ok(await btn(sticky,'Edit sticky: Read Sticky').isVisible());await sticky.click({button:'right',position:{x:2,y:(await sticky.boundingBox()).height-3}});await page.getByRole('menu',{name:'Actions for Read Sticky'}).waitFor();await page.keyboard.press('Escape');await close(w)
  w=await open(page,'flows','Read Flows.flowchart — Flowchart File',touch);await flowClipboardGeometry(page,w,touch);await btn(w,'Open Read Flow').click();const diagram=w.locator('.flowchart-diagram');await diagram.waitFor();await diagram.evaluate(img=>img.decode());await w.locator('summary').filter({hasText:'Original Mermaid code'}).click();await check(w.locator('.collection-code'),'FlowMarker');await close(w)
  assert.deepEqual(await snapshot(page),before);await trigger.click();await tray.waitFor();assert.match(await tray.innerText(),/Copied 1 file/);await btn(tray,'Close clipboard').click()
  assert.equal(count,10);if(!touch){const w=await open(page,'terms','Read Terms.terms — Terms File',touch);await btn(w,'Add term').click();const term=page.getByRole('dialog',{name:'Add term'}),field=term.getByRole('textbox',{name:'Text',exact:true});await field.focus();await page.keyboard.press('Control+v');assert.equal(await field.inputValue(),'FlowMarker');await btn(term,'Cancel').click();await btn(term,'Discard').click();await term.waitFor({state:'hidden'});assert.deepEqual(await snapshot(page),before)}
  await cdp?.detach();assert.deepEqual(errors,[]);console.log('READ_SELECTION_PASS '+JSON.stringify({touch,copiedReadSurfaces:count,readTargetCount:10,recordIntegrity:true,fileCopyRetained:true}));await context.close()
 }
}finally{await browser.close();server.closeAllConnections?.();await new Promise(ok=>server.close(ok))}
