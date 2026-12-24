import {openNewFiles,openDesktopActions} from '../desktop-actions-helper.mjs'
/** Native synthetic favourites removal and confirmed atomic Trash actions. */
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

try{
 browser=await chromium.launch({headless:true})
 for(const [width,height,touch] of [[1280,900,false],[320,700,true],[390,844,true]]){
  context=await browser.newContext({viewport:{width,height},hasTouch:touch,isMobile:touch,reducedMotion:'reduce'})
  const page=await context.newPage();page.setDefaultTimeout(20000);page.on('pageerror',e=>errors.push(e.message));await page.goto(url)
  const desktop=page.locator('#desktop .finder-desktop')
  await desktop.waitFor()
  for(const name of ['Keep this file','Delete Alpha','Delete Beta'])await create(page,page,'Folder',name)
  const real=btn(desktop,'Keep this file — Folder'),id=await real.evaluate(x=>x.closest('[data-file-id]').dataset.fileId)
  const act=async(tile,name)=>{await tile.focus();await tile.press('Shift+F10');await page.getByRole('menuitem',{name,exact:true}).click()}
  await act(real,'Add to favourites');await real.locator('.fav').waitFor()
  const launch=async name=>{const target=btn(desktop,name);if(touch)await target.tap();else await target.press('Enter');return activeNamed(page,name)}
  const fav=await launch('Favourites'),remove=btn(fav,'Remove from Favourites: Keep this file')
  const trigger=async x=>{if(touch){const box=await x.boundingBox();assert.ok(box.width>=44&&box.height>=44,JSON.stringify({width,box}));await x.tap()}else await x.press('Enter')}
  await trigger(remove);await remove.waitFor({state:'detached'})
  await closeWindow(fav);await real.waitFor()
  assert.equal(await real.evaluate(x=>x.closest('[data-file-id]').dataset.fileId),id);assert.equal(await real.locator('.fav').count(),0)
  for(const name of ['Delete Alpha','Delete Beta']){
   const tile=btn(desktop,name+' — Folder');await act(tile,'Move to Trash')
   const dialog=page.locator('dialog[open]')
   await dialog.waitFor();await dialog.getByRole('button',{name:'Move to Trash',exact:true}).click();await dialog.waitFor({state:'detached'})
   await tile.waitFor({state:'detached'})
  }
  const trash=await launch('Trash');assert.equal(await trash.locator('.trash-row').count(),2)
  const empty=btn(trash,'Empty Trash');await trigger(empty)
  const confirm=page.getByRole('dialog',{name:'Empty Trash?',exact:true});await confirm.waitFor()
  assert.match(await confirm.innerText(),/Permanently delete 2 items/);await trigger(btn(confirm,'Cancel'));await confirm.waitFor({state:'detached'})
  assert.equal(await trash.locator('.trash-row').count(),2);await trigger(empty);await confirm.waitFor()
  await trigger(confirm.getByRole('button',{name:'Empty Trash',exact:true}));await confirm.waitFor({state:'detached'})
  await trash.getByText('No items in Trash.',{exact:true}).waitFor();assert.ok(await empty.isDisabled())
  await closeWindow(trash);await real.waitFor();assert.equal(await desktop.locator('.file-tile').count(),1)
  await page.reload();await real.waitFor();assert.equal(await real.locator('.fav').count(),0);assert.equal(await desktop.locator('.file-tile').count(),1)
  const reopened=await launch('Trash');await reopened.getByText('No items in Trash.',{exact:true}).waitFor();assert.ok(await btn(reopened,'Empty Trash').isDisabled())
  assert.equal(errors.length,0,JSON.stringify(errors));console.log('PASS native exact favourite removal retains original, confirmed bulk Trash/cancel/reload at '+width+'px')
  await context.close();context=undefined
 }
}finally{await context?.close();await browser?.close();await new Promise(ok=>server.close(ok))}
