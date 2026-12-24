import {openDesktopActions,openSettingsTile} from '../desktop-actions-helper.mjs'
/** Focused actual Chromium collection touch layout; synthetic local-only fixture.
 * This does not repeat the full responsive matrix, persistence or backup suite.
 * Actual main 84b01c modern collection types only; no legacy behavior changes or future queue.
 * Coarse pointer/viewport emulation is not physical-device/native certification. */
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile,stat,mkdir} from 'node:fs/promises'
import {resolve,join,extname} from 'node:path'
import {tmpdir} from 'node:os'
import {createRequire} from 'node:module'
const require=createRequire(import.meta.url),{chromium}=require(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const dist=resolve(process.argv[2]||'dist'),prefix='/study-desktop/'
const mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.wasm':'application/wasm','.woff2':'font/woff2'}
await stat(join(dist,'index.html'))
const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://localhost'),leaf=decodeURIComponent(u.pathname.slice(prefix.length))||'index.html';if(req.method!=='GET'||!u.pathname.startsWith(prefix)||leaf.includes('/')||leaf.includes('\\')||leaf==='.'||leaf==='..'){res.writeHead(404);return res.end('not found')}const bytes=await readFile(join(dist,leaf));res.writeHead(200,{'Content-Type':mime[extname(leaf)]||'application/octet-stream','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'});res.end(bytes)}catch{if(!res.headersSent)res.writeHead(404);res.end('not found')}})
await new Promise((ok,bad)=>server.listen(0,'127.0.0.1',ok).once('error',bad));const url='http://127.0.0.1:'+server.address().port+prefix,origin=new URL(url).origin
const ts=1700000000000,row=(id,parentId,type,name,fields={})=>({id,parentId,type,name,updated:ts,order:ts,...fields})
const fixture={version:2,entries:[row('notes','','notes','தமிழ் Notes'),row('note','notes','note','QA note',{html:'<p>தமிழ் original</p>'})],prefs:{id:'prefs',theme:'Light',wall:'Lake',custom:'',size:74,gap:12,opacity:94,reduce:true,view:'grid',sort:'Manual',migrated:true},progress:[],positions:[],history:[],assets:[]}
const btn=(scope,name)=>scope.getByRole('button',{name,exact:true})
let browser,context,page;const errors=[]
try{
 browser=await chromium.launch({headless:true,...(process.env.STUDY_CHROMIUM?{executablePath:process.env.STUDY_CHROMIUM,args:['--no-sandbox']}:{})})
 context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:1,reducedMotion:'reduce',serviceWorkers:'allow'})
 page=await context.newPage();page.setDefaultTimeout(30000);page.on('pageerror',e=>errors.push(e.message))
 await page.goto(url);await page.locator('#files').waitFor()
 await openDesktopActions(page);await openSettingsTile(page,'Backup & Restore')
 const backup=page.getByRole('dialog',{name:'Backups & storage'}),chooser=page.waitForEvent('filechooser')
 await backup.locator('summary').filter({hasText:'Import older backup'}).click();await btn(backup,'Import older backup').click()
 await (await chooser).setFiles({name:'fixture.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(fixture))})
 const replacement=page.getByRole('dialog',{name:'Replace this desktop?'});await btn(replacement,'Replace').click()
 const tile=btn(page,'தமிழ் Notes.notes — Notes File');await tile.waitFor();await tile.tap()
 const win=page.locator('.window.active:not([hidden])[data-entry-id="notes"]');await btn(win,'Open note QA note').click()
 const dlg=page.getByRole('dialog',{name:'Add linked sticky'}),open=async()=>{await btn(win,'Add sticky (linked to this note)').click();await dlg.waitFor();await dlg.getByRole('textbox',{name:'Sticky text'}).waitFor()}
 const read=()=>page.evaluate(()=>new Promise((resolve,reject)=>{const r=indexedDB.open('study-desktop');r.onerror=()=>reject(r.error);r.onsuccess=()=>{const db=r.result,tx=db.transaction('entries','readonly'),q=tx.objectStore('entries').getAll();q.onsuccess=()=>{db.close();resolve(q.result)};q.onerror=()=>reject(q.error)}}))
 await open();assert.equal(await dlg.locator('select').count(),0);assert.equal(await dlg.locator('[role=toolbar]').count(),0)
 const close=await btn(dlg,'Close dialog').boundingBox();assert.ok(close.width>=43.9&&close.height>=43.9,JSON.stringify(close))
 await dlg.getByRole('textbox',{name:'Sticky text'}).fill('தமிழ் Cancel draft');await btn(dlg,'Cancel').click();await dlg.waitFor({state:'hidden'});assert.deepEqual((await read()).map(x=>x.id).sort(),['note','notes'])
 await open();assert.equal(await dlg.getByRole('textbox',{name:'Linked sticky title'}).inputValue(),'')
 await dlg.getByRole('textbox',{name:'Sticky text'}).fill('தமிழ் first sticky')
 await btn(dlg,'Save sticky').click();await dlg.waitFor({state:'hidden'})
 const rows=await read(),companion=rows.find(x=>x.type==='stickies'),child=rows.find(x=>x.trick==='study-note-link:v1:note')
 assert.equal(rows.length,4);assert.equal(companion.name,'தமிழ் Notes.sticky');assert.equal(child.parentId,companion.id);assert.match(child.html,/தமிழ் first sticky/);assert.ok(['yellow','pink','mint','blue','lavender'].includes(child.color))
 await open();await dlg.getByRole('textbox',{name:'Sticky text'}).fill('Second sticky');await btn(dlg,'Save sticky').click();await dlg.waitFor({state:'hidden'})
 const again=await read();assert.equal(again.length,5);assert.equal(again.filter(x=>x.type==='stickies').length,1);assert.equal(again.filter(x=>x.parentId===companion.id).length,2)
 assert.equal(await win.locator('.notes-linked-paper').count(),2);assert.deepEqual(errors,[])
 console.log(JSON.stringify({nativeChromium:true,viewport:'390x844 touch emulation',close,companion:companion.name,childCount:2,passed:true}))
}finally{await context?.close();await browser?.close();server.close()}
