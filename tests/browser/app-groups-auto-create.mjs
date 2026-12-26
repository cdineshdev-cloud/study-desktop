/** Trusted touch dwell creates a local App Group only on a second collection
 * icon. No synthetic context/drag events, network providers or real data. */
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile,stat} from 'node:fs/promises'
import {resolve,join,extname} from 'node:path'
import {createRequire} from 'node:module'
import {openDesktopActions} from '../desktop-actions-helper.mjs'
const require=createRequire(import.meta.url),{chromium}=require(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright'),dist=resolve(process.argv[2]||'dist'),prefix='/study-desktop/'
const mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.wasm':'application/wasm','.woff2':'font/woff2','.ttf':'font/ttf'}
await stat(join(dist,'index.html'));const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://localhost'),leaf=decodeURIComponent(u.pathname.slice(prefix.length))||'index.html';if(req.method!=='GET'||!u.pathname.startsWith(prefix)||leaf.includes('/')||leaf.includes('\\')||leaf==='.'||leaf==='..')throw Error();const data=await readFile(join(dist,leaf));res.writeHead(200,{'Content-Type':mime[extname(leaf)]||'application/octet-stream','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'});res.end(data)}catch{res.writeHead(404);res.end('not found')}})
await new Promise((ok,bad)=>server.listen(0,'127.0.0.1',ok).once('error',bad));const url='http://127.0.0.1:'+server.address().port+prefix
const btn=(scope,name)=>scope.getByRole('button',{name,exact:true}),tile=(page,id)=>page.locator('[data-file-id='+JSON.stringify(id)+'] .file-tile'),item=(page,id)=>page.locator('[data-file-id='+JSON.stringify(id)+']'),group=(page,name)=>btn(page,'Open App Group '+name),groupTiles=page=>page.locator('#desktop .app-group-tile')
const snapshot=page=>page.evaluate(async()=>{const db=await new Promise((ok,bad)=>{const r=indexedDB.open('study-desktop');r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error)});try{return await new Promise((ok,bad)=>{const q=db.transaction('entries').objectStore('entries').getAll();q.onsuccess=()=>ok(q.result);q.onerror=()=>bad(q.error)})}finally{db.close()}})
const center=async(locator)=>{await locator.waitFor();const r=await locator.boundingBox();assert.ok(r&&r.width>0&&r.height>0);return {x:r.x+r.width/2,y:r.y+r.height/2}}
async function init(page){
 await page.goto(url);await page.locator('#files').waitFor();await page.waitForFunction(()=>document.documentElement.dataset.studyOffline==='ready'&&!!navigator.serviceWorker.controller,undefined,{timeout:120000})
 await page.evaluate(async()=>{const n=1700000000000,row=(id,type,name,slot)=>({id,parentId:'',type,name,updated:n,order:slot,slot}),rows=[row('auto-a','deck','Auto terms',0),row('auto-b','notes','Auto notes',1),row('auto-c','concepts','Auto concepts',2),row('dest','folder','Destination',3)];const db=await new Promise((ok,bad)=>{const r=indexedDB.open('study-desktop');r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error)});try{await new Promise((ok,bad)=>{const tx=db.transaction('entries','readwrite');rows.forEach(x=>tx.objectStore('entries').put(x));tx.oncomplete=ok;tx.onerror=()=>bad(tx.error)})}finally{db.close()}})
 await page.reload();await tile(page,'auto-a').waitFor();await page.context().setOffline(true)
}
async function emptyGroup(page){
 await openDesktopActions(page);await page.getByRole('menuitem',{name:'Create App Group',exact:true}).click()
 const dialog=page.getByRole('dialog',{name:'Create App Group',exact:true});await dialog.getByRole('textbox',{name:'App Group name'}).fill('App Group');await btn(dialog,'Create App Group').click();await dialog.waitFor({state:'hidden'});await group(page,'App Group').waitFor()
}
async function touchDrag(page,sourceId,targetId,{dwell=false,cancel=false,leave=false}={}){
 const from=await center(tile(page,sourceId)),to=await center(tile(page,targetId)),cdp=await page.context().newCDPSession(page)
 const move=async(a,b)=>{for(let i=1;i<=8;i++){await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:a.x+(b.x-a.x)*i/8,y:a.y+(b.y-a.y)*i/8}]});await page.waitForTimeout(20)}}
 try{
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[from]});await page.waitForTimeout(410);await move(from,to)
  if(dwell){const armed=item(page,targetId).locator(':scope[data-auto-group-ready="true"]');await armed.waitFor({timeout:3000});assert.match(await item(page,targetId).getAttribute('class'),/finder-drop-target/)}
  if(leave){await move(to,from);assert.equal(await page.locator('[data-auto-group-ready=true]').count(),0)}
  if(cancel)await cdp.send('Input.dispatchTouchEvent',{type:'touchCancel',touchPoints:[]});else await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})
 }finally{await cdp.detach()}
}
const errors=[]
let browser,context
try{
 browser=await chromium.launch({headless:true})
 context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,reducedMotion:'reduce',serviceWorkers:'allow'})
 let page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));await init(page);await emptyGroup(page)
 const beforeQuick=await snapshot(page);await touchDrag(page,'auto-a','auto-b')
 // Let the regular IndexedDB placement finish, then prove the short hover
 // swapped the occupied slot rather than creating a group.
 await page.waitForFunction(async old=>{const db=await new Promise((ok,bad)=>{const r=indexedDB.open('study-desktop');r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error)});try{const row=await new Promise(ok=>{const r=db.transaction('entries').objectStore('entries').get('auto-a');r.onsuccess=()=>ok(r.result)});return row.slot!==old}finally{db.close()}},beforeQuick.find(r=>r.id==='auto-a').slot,{timeout:3000})
 assert.equal(await groupTiles(page).count(),1);await tile(page,'auto-a').waitFor();await tile(page,'auto-b').waitFor()
 const afterQuick=await snapshot(page)
 await touchDrag(page,'auto-a','auto-b',{dwell:true,cancel:true});await page.waitForTimeout(200);assert.deepEqual(await snapshot(page),afterQuick);assert.equal(await groupTiles(page).count(),1);assert.equal(await page.locator('[data-auto-group-ready=true]').count(),0)
 await touchDrag(page,'auto-a','auto-b',{dwell:true,leave:true});await page.waitForTimeout(200);assert.deepEqual(await snapshot(page),afterQuick);assert.equal(await groupTiles(page).count(),1)
 await touchDrag(page,'auto-a','auto-b',{dwell:true});await group(page,'App Group 2').waitFor();await tile(page,'auto-a').waitFor({state:'detached'});await tile(page,'auto-b').waitFor({state:'detached'});assert.deepEqual(await snapshot(page),afterQuick);assert.equal(await page.locator('.window.active:not([hidden])').count(),0)
 await group(page,'App Group 2').tap();const popup=page.getByRole('dialog',{name:'App Groups'});await btn(popup,'Open Auto terms.terms').waitFor();await btn(popup,'Open Auto notes.notes').waitFor();await btn(popup,'Rename / edit shortcuts').tap();for(const name of ['Auto terms.terms','Auto notes.notes'])await popup.getByRole('checkbox',{name,exact:true}).uncheck();await btn(popup,'Save App Group').tap();await btn(popup,'Close dialog').tap();await popup.waitFor({state:'hidden'});await tile(page,'auto-a').waitFor();await tile(page,'auto-b').waitFor();assert.deepEqual(await snapshot(page),afterQuick)
 // A folder target retains its normal move behavior even with a long dwell.
 const from=await center(tile(page,'auto-c')),to=await center(tile(page,'dest')),cdp=await context.newCDPSession(page)
 try{await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[from]});await page.waitForTimeout(410);for(let i=1;i<=8;i++){await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:from.x+(to.x-from.x)*i/8,y:from.y+(to.y-from.y)*i/8}]});await page.waitForTimeout(20)}await page.waitForTimeout(650);assert.equal(await page.locator('[data-auto-group-ready=true]').count(),0);await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})}finally{await cdp.detach()}
 await tile(page,'auto-c').waitFor({state:'detached'});assert.equal((await snapshot(page)).find(x=>x.id==='auto-c').parentId,'dest');assert.equal(await groupTiles(page).count(),2)
 console.log('AUTO_GROUP_NATIVE_TOUCH '+JSON.stringify({quickPlacement:true,canceledDwell:true,leftDwell:true,deliberateDwell:true,uniqueName:true,exactRows:true,moveOut:true,folderMoveUnaffected:true,offline:true}))
 await context.close();context=await browser.newContext({viewport:{width:1280,height:800},reducedMotion:'reduce',serviceWorkers:'allow'});page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));await init(page);await emptyGroup(page)
 const fromMouse=await center(tile(page,'auto-a')),toMouse=await center(tile(page,'auto-b'))
 await page.mouse.move(fromMouse.x,fromMouse.y);await page.mouse.down();await page.mouse.move(toMouse.x,toMouse.y,{steps:10});await page.waitForTimeout(700);assert.equal(await page.locator('[data-auto-group-ready=true]').count(),0);await page.mouse.up();await page.waitForTimeout(200)
 assert.equal(await groupTiles(page).count(),1);await tile(page,'auto-a').waitFor();await tile(page,'auto-b').waitFor();assert.deepEqual(errors,[])
 console.log('AUTO_GROUP_NATIVE_MOUSE '+JSON.stringify({dwellDidNotCreateGroup:true,ordinaryIconsPresent:true,offline:true}))
}finally{await context?.close();await browser?.close();server.closeAllConnections?.();await new Promise(ok=>server.close(ok))}
