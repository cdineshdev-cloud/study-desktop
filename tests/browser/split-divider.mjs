/** Actual trusted pointer/keyboard split divider gate on disposable synthetic data. */
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile,stat} from 'node:fs/promises'
import {resolve,join,extname} from 'node:path'
import {createRequire} from 'node:module'
import {vercelFixtureHeaders,assertVercelFrameHeaders} from './vercel-header-fixture.mjs'
const require=createRequire(import.meta.url),{chromium}=require(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const dist=resolve(process.argv[2]||'dist'),prefix='/study-desktop/'
const mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.wasm':'application/wasm','.woff2':'font/woff2'}
await stat(join(dist,'index.html'));const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://localhost'),leaf=decodeURIComponent(u.pathname.slice(prefix.length))||'index.html';if(req.method!=='GET'||!u.pathname.startsWith(prefix)||leaf.includes('/')||leaf.includes('\\')||leaf==='.'||leaf==='..'){res.writeHead(404);return res.end('not found')}const data=await readFile(join(dist,leaf));res.writeHead(200,{'Content-Type':mime[extname(leaf)]||'application/octet-stream','Cache-Control':'no-cache',...vercelFixtureHeaders(leaf)});res.end(data)}catch{if(!res.headersSent)res.writeHead(404);res.end('not found')}})
await new Promise((ok,bad)=>server.listen(0,'127.0.0.1',ok).once('error',bad));const url='http://127.0.0.1:'+server.address().port+prefix
let browser,context
const btn=(scope,name)=>scope.getByRole('button',{name,exact:true})
try{
 browser=await chromium.launch({headless:true});context=await browser.newContext({viewport:{width:1366,height:900}});const page=await context.newPage();page.setDefaultTimeout(30000)
 const errors=[];page.on('pageerror',e=>errors.push(e.message))
 const response=await page.goto(url);assert.ok(response?.ok());assertVercelFrameHeaders(response.headers());await page.locator('#desktop .finder-desktop[role="region"]').waitFor();await page.waitForFunction(()=>document.documentElement.dataset.studyOffline==='ready'&&!!navigator.serviceWorker.controller,undefined,{timeout:120000});console.log('split fixture preparing')
 const ts=1700000000000,row=(id,parentId,type,name,fields={})=>({id,parentId,type,name,updated:ts,order:ts,...fields})
 const fixture={version:2,entries:[row('left-folder','','folder','Split left'),row('left-child','left-folder','folder','Retained folder'),row('right-notes','','notes','Split right'),row('right-saved','right-notes','note','Retained saved note',{html:'<p>Saved தமிழ் text</p>'})],prefs:{id:'prefs',theme:'Light',wall:'Lake',custom:'',size:74,gap:12,opacity:94,reduce:true,view:'grid',sort:'Manual',migrated:true},progress:[],positions:[],history:[],assets:[]}
 // Fresh disposable browser origin only: seed synthetic records in the
 // existing schema; no restore/deployment flow is involved in testing geometry.
 await page.evaluate(async rows=>{
  const pointer=JSON.parse(localStorage.getItem('study.desktop.active-library.v1')||'null')
  const db=await new Promise((resolve,reject)=>{const r=indexedDB.open(pointer?.active.name||'study-desktop');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);r.onupgradeneeded=()=>{r.transaction.abort();reject(Error('Unexpected DB creation'))}})
  try{await new Promise((resolve,reject)=>{const tx=db.transaction('entries','readwrite');for(const row of rows)tx.objectStore('entries').put(row);tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);tx.onerror=()=>reject(tx.error)})}finally{db.close()}
 },fixture.entries)
 await page.reload();await page.locator('#desktop .finder-desktop[role="region"]').waitFor();console.log('split fixture seeded')
 const workspace=page.locator('#desktop'),left=page.locator('.window[data-entry-id="left-folder"]'),right=page.locator('.window[data-entry-id="right-notes"]'),divider=page.getByRole('separator',{name:'Resize split panes'})
 const bounds=async loc=>{const r=await loc.boundingBox();assert.ok(r);return r}
 const snap=async(loc,edge)=>{const h=await bounds(loc.locator(':scope>header'));const x=h.x+h.width*.55,y=h.y+h.height/2;await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(edge==='left'?2:page.viewportSize().width-2,350,{steps:10});await page.mouse.up();await loc.locator(':scope.snapped-'+edge).waitFor()}
 const expectBoundary=async(expected)=>{await page.waitForFunction(({expected})=>{const l=document.querySelector('.window[data-entry-id="left-folder"]').getBoundingClientRect(),r=document.querySelector('.window[data-entry-id="right-notes"]').getBoundingClientRect();return l.x===0&&l.right===expected&&r.x===expected&&r.right===innerWidth&&l.width>=320&&r.width>=320},{expected});assert.equal(Number(await divider.getAttribute('aria-valuenow')),expected)}
 const dragBoundary=async(to)=>{const d=await bounds(divider),x=d.x+d.width/2,y=Math.min(350,d.y+d.height/2);await page.mouse.move(x,y);assert.equal(await divider.evaluate(x=>getComputedStyle(x).cursor),'col-resize');assert.ok(await divider.evaluate((el,{x,y})=>document.elementFromPoint(x,y)===el,{x,y}),'divider must receive actual pointer');await page.mouse.down();await page.mouse.move(to,y,{steps:9});await page.mouse.up()}
 async function persisted(){return page.evaluate(async()=>{
  const pointer=JSON.parse(localStorage.getItem('study.desktop.active-library.v1')||'null')
  const db=await new Promise((resolve,reject)=>{const r=indexedDB.open(pointer?.active.name||'study-desktop');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);r.onupgradeneeded=()=>{r.transaction.abort();reject(Error('Unexpected DB creation'))}})
  try{return await Promise.all(['left-folder','right-notes'].map(id=>new Promise((resolve,reject)=>{const r=db.transaction('positions','readonly').objectStore('positions').get(id);r.onsuccess=()=>resolve(r.result??null);r.onerror=()=>reject(r.error)})))}finally{db.close()}
 })}
 await btn(workspace,'Split right.notes — Notes File').dblclick();await right.waitFor()
 await btn(right,'New note').click();await right.getByRole('textbox',{name:'Note title',exact:true}).fill('UNSAVED split draft')
 const editor=right.locator('.editor.tiptap');await editor.waitFor();await editor.evaluate(el=>el.editor.commands.setContent('<p>Keep my unsaved தமிழ் draft through split resize</p>',{emitUpdate:true}))
 await snap(right,'right');console.log('right pane snapped')
 await btn(workspace,'Split left — Folder').dblclick();await left.waitFor();await snap(left,'left');await divider.waitFor();await expectBoundary(683);console.log('both panes snapped')
 const before=await persisted();assert.ok(before.every(x=>x?.snap),'saved original snap geometry');assert.equal(await btn(left,'Retained folder — Folder').count(),1)
 await dragBoundary(930);await expectBoundary(930)
 await divider.press('ArrowLeft');await expectBoundary(914);await divider.press('Shift+ArrowRight');await expectBoundary(915)
 await divider.press('Home');await expectBoundary(320);await divider.press('End');await expectBoundary(1046);await divider.press('ArrowLeft');await expectBoundary(1030)
 const d=await bounds(divider),x=d.x+d.width/2;await page.mouse.move(x,350);await page.mouse.down();await page.mouse.move(700,350,{steps:8});await expectBoundary(700);await page.keyboard.press('Escape');await page.mouse.up();await expectBoundary(1030)
 assert.deepEqual(await persisted(),before,'joint resize must not overwrite persisted original floating geometry')
 await btn(left,'Minimize window').click();await left.waitFor({state:'hidden'});await divider.waitFor({state:'hidden'});await btn(page.locator('#dock'),'Show Split left').click();await divider.waitFor();await expectBoundary(1030)
 await page.setViewportSize({width:1024,height:768});await expectBoundary(704);await dragBoundary(512);await expectBoundary(512);await divider.press('ArrowRight');await expectBoundary(528)
 const ratio=528/1024;await page.setViewportSize({width:390,height:844})
 // The CSS media query hides the separator from the accessibility tree
 // immediately. A role locator's "detached" state can therefore resolve
 // prior to the React resize commit. Use the actual DOM node selector.
 await page.locator('.split-window-divider').waitFor({state:'detached'});assert.equal(await page.locator('.window:not([hidden])').count(),1);assert.equal(await page.locator('.window').count(),2,'mobile switch must retain both panes')
 const mobile=await bounds(page.locator('.window:not([hidden])'));assert.equal(mobile.width,390);assert.equal(mobile.height,844)
 await page.setViewportSize({width:1366,height:900});await divider.waitFor();await expectBoundary(Math.round(1366*ratio))
 assert.equal(await right.getByRole('textbox',{name:'Note title',exact:true}).inputValue(),'UNSAVED split draft');assert.match(await editor.innerText(),/Keep my unsaved தமிழ் draft/)
 assert.equal(await btn(left,'Retained folder — Folder').count(),1);assert.deepEqual(await persisted(),before)
 // Unsnap a pane using the established titlebar gesture; its original size
 // is preserved and the remaining snap returns to the standard half.
 const h=await bounds(left.locator(':scope>header'));await page.mouse.move(h.x+h.width*.6,h.y+h.height/2);await page.mouse.down();await page.mouse.move(685,250,{steps:8});await page.mouse.up();await divider.waitFor({state:'hidden'});assert.equal((await bounds(left)).width,before[0].w);assert.equal((await bounds(right)).x,683)
 await snap(left,'left');await divider.waitFor();await expectBoundary(683)
 assert.match(await editor.innerText(),/Keep my unsaved தமிழ் draft/);assert.deepEqual(errors,[])
 console.log('SPLIT_DIVIDER_NATIVE_VERIFIED '+JSON.stringify({desktop:1366,smaller:1024,mobile:390,mouse:true,keyboard:true,cancel:true,exactEdges:true,savedFloatingGeometryUnchanged:true,unsavedTamilDraft:true,retainedFolder:true,minimizeRestore:true,unsnapDefault:true}))
}finally{await context?.close();await browser?.close();server.closeAllConnections?.();await new Promise(ok=>server.close(ok))}
