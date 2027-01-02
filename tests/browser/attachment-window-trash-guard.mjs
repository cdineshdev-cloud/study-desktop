/** Actual native clean-edit → asynchronous image conversion → Finder Trash.
 * All synthetic data; worker timing is controlled without altering its bytes. */
import {portableFixture,activateVerifiedFixture} from './portable-fixture-helper.mjs'
import {openDesktopActions,openSettingsTile} from '../desktop-actions-helper.mjs'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile,stat} from 'node:fs/promises'
import {resolve,join,extname} from 'node:path'
import {createRequire} from 'node:module'
const require=createRequire(import.meta.url),{chromium}=require(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const dist=resolve(process.argv[2]||'dist'),prefix='/study-desktop/',mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.wasm':'application/wasm','.woff2':'font/woff2','.ttf':'font/ttf'}
await stat(join(dist,'index.html'))
const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://localhost'),leaf=decodeURIComponent(u.pathname.slice(prefix.length))||'index.html';if(req.method!=='GET'||!u.pathname.startsWith(prefix)||leaf.includes('/')||leaf.includes('\\')||leaf==='.'||leaf==='..'){res.writeHead(404);return res.end('not found')}const data=await readFile(join(dist,leaf));res.writeHead(200,{'Content-Type':mime[extname(leaf)]||'application/octet-stream','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'});res.end(data)}catch{if(!res.headersSent)res.writeHead(404);res.end('not found')}})
await new Promise((ok,bad)=>server.listen(0,'127.0.0.1',ok).once('error',bad))
const url='http://127.0.0.1:'+server.address().port+prefix,btn=(s,name)=>s.getByRole('button',{name,exact:true}),stamp=1700000000000,row=(id,parentId,type,name,fields={})=>({id,parentId,type,name,updated:stamp,order:stamp,...fields})
const fixture={version:2,entries:[row('notes','','notes','Attachment Notes'),row('note','notes','note','Existing note',{html:'<p>Existing note தமிழ்</p>'}),row('concepts','','concepts','Attachment Concepts'),row('concept','concepts','concept','Existing concept',{trick:'Finite memory trick',html:'<p>Existing concept தமிழ்</p>'}),row('stickies','','stickies','Attachment Stickies'),row('sticky','stickies','note','Existing sticky',{label:'Study Desktop Sticky Note v1',color:'yellow',html:'<p>Existing sticky தமிழ்</p>'})],prefs:{id:'prefs',theme:'Light',wall:'Lake',custom:'',size:74,gap:12,opacity:94,reduce:true,view:'grid',sort:'Manual',migrated:true},progress:[],positions:[],history:[],assets:[]}
let browser,context
try{
 browser=await chromium.launch({headless:true})
 context=await browser.newContext({viewport:{width:1280,height:800},acceptDownloads:true,reducedMotion:'reduce'})
 await context.addInitScript(()=>{const Native=window.Worker;window.Worker=class extends Native{constructor(url,opts){super(url,opts);this.optimizer=opts?.name==='study-image-optimizer'}postMessage(...args){if(this.optimizer&&window.__holdImage){window.__holdImage=false;window.__releaseImage=()=>{window.__releaseImage=null;super.postMessage(...args)};return}return super.postMessage(...args)}}})
 const page=await context.newPage();page.setDefaultTimeout(30000);const errors=[];page.on('pageerror',e=>errors.push(e.message))
 await page.goto(url);await page.locator('#desktop .finder-desktop').waitFor();await page.waitForFunction(()=>document.documentElement.dataset.studyOffline==='ready'&&!!navigator.serviceWorker.controller,undefined,{timeout:120000});await context.setOffline(true)
 await openDesktopActions(page);await openSettingsTile(page,'Backup & Restore');const backup=page.getByRole('dialog',{name:'Backups & storage'}),chooser=page.waitForEvent('filechooser');await btn(backup,'Import Study Desktop backup').click();await (await chooser).setFiles(await portableFixture(fixture,'attachment-guard.dc'));await activateVerifiedFixture(page)
 const stored=()=>page.evaluate(async()=>{const pointer=JSON.parse(localStorage.getItem('study.desktop.active-library.v1')||'null'),db=await new Promise((ok,bad)=>{const r=indexedDB.open(pointer?.active.name||'study-desktop');r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error);r.onupgradeneeded=()=>{r.transaction.abort();bad(Error('Unexpected database creation'))}});try{const [rows,assets]=await Promise.all(['entries','assets'].map(n=>new Promise((ok,bad)=>{const r=db.transaction(n,'readonly').objectStore(n).getAll();r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error)})));return [rows,await Promise.all(assets.map(async a=>{const bitmap=await createImageBitmap(a.blob);try{const canvas=new OffscreenCanvas(1,1),ctx=canvas.getContext('2d');ctx.drawImage(bitmap,0,0,1,1);return {id:a.id,name:a.name,size:a.blob.size,type:a.blob.type,sha:Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await a.blob.arrayBuffer())),b=>b.toString(16).padStart(2,'0')).join(''),width:bitmap.width,height:bitmap.height,rgba:[...ctx.getImageData(0,0,1,1).data]}}finally{bitmap.close()}}))]}finally{db.close()}})
 // New binary additions are deliberately unavailable in Concept. Verify
 // that the previous race-producing paste is rejected before any worker is
 // queued, with the clean saved record and asset set intact.
 if(!process.env.STUDY_ATTACHMENT_CASE||process.env.STUDY_ATTACHMENT_CASE==='concepts'){
  const tile=btn(page,'Attachment Concepts.concept — Concept File');await tile.dblclick();const win=page.locator('.window[data-entry-id="concepts"]');await btn(win,'Edit Existing concept').click()
  const rich=win.locator('.editor.tiptap[contenteditable=true]').first();await rich.waitFor();const before=await stored();const existing=await rich.evaluate(el=>el.editor.getHTML())
  assert.equal(await btn(win,'Insert image').count(),0)
  await page.evaluate(()=>{window.__holdImage=true;window.__releaseImage=null})
  await rich.evaluate(async el=>{const canvas=document.createElement('canvas');canvas.width=32;canvas.height=32;const blob=await new Promise(ok=>canvas.toBlob(ok,'image/png'));const dt=new DataTransfer();dt.items.add(new File([blob],'synthetic.png',{type:'image/png'}));el.focus();el.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:dt}))})
  await page.waitForFunction(()=>document.getElementById('toast')?.textContent.includes('Images are not available in this text editor.'))
  assert.deepEqual(await page.evaluate(()=>({held:window.__holdImage,queued:typeof window.__releaseImage==='function'})),{held:true,queued:false})
  assert.equal(await win.locator('[data-attachment-busy]').count(),0);assert.equal(await rich.evaluate(el=>el.editor.getHTML()),existing);assert.deepEqual(await stored(),before)
  await page.evaluate(()=>{window.__holdImage=false});await btn(win,'Cancel concept edit').click();await btn(win.locator(':scope > header'),'Close window').click();await win.waitFor({state:'detached'})
  console.log('ATTACHMENT_CONCEPT_NEW_IMAGE_REFUSED_NATIVE')
 }
 for(const c of [{owner:'notes',child:'note',tile:'Attachment Notes.notes — Notes File',dock:'Attachment Notes.notes',open:'Edit note',save:'Save note',colour:'#f02040'},{owner:'stickies',child:'sticky',tile:'Attachment Stickies.sticky — Sticky File',dock:'Attachment Stickies.sticky',open:'Edit sticky: Existing sticky',save:'Save sticky',colour:'#20d040'}].filter(c=>!process.env.STUDY_ATTACHMENT_CASE||process.env.STUDY_ATTACHMENT_CASE===c.owner)){
  const tile=btn(page,c.tile);await tile.dblclick();const win=page.locator('.window[data-entry-id='+JSON.stringify(c.owner)+']')
  if(c.owner==='notes')await btn(win,'Open note Existing note').click();await btn(win,c.open).click();const rich=win.locator('.editor.tiptap[contenteditable=true]').first();await rich.waitFor();await page.waitForFunction(({owner,save})=>[...document.querySelectorAll('[data-entry-id='+JSON.stringify(owner)+'] button')].some(b=>(b.getAttribute('aria-label')===save||b.textContent.trim()===save)&&!b.disabled),{owner:c.owner,save:c.save})
  const before=await stored();await page.evaluate(()=>{window.__holdImage=true})
  // The browser runs the real paste path and actual image optimization.
  // The only timing hook holds the exact worker input until after Trash.
  await rich.evaluate(async(el,colour)=>{const canvas=document.createElement('canvas');canvas.width=canvas.height=32;const g=canvas.getContext('2d');g.fillStyle=colour;g.fillRect(0,0,32,32);const blob=await new Promise(ok=>canvas.toBlob(ok,'image/png'));const dt=new DataTransfer();dt.items.add(new File([blob],'synthetic.png',{type:'image/png'}));el.focus();el.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:dt}))},c.colour)
  await page.waitForFunction(()=>typeof window.__releaseImage==='function',undefined,{timeout:10000})
  const busyMarker=win.locator(c.owner==='notes'?'.attachment-status':'[data-attachment-busy]');await busyMarker.waitFor();assert.equal(await busyMarker.count(),1);assert.ok(await (c.owner==='notes'?btn(win,c.save):win.locator('form button[type=submit]')).isDisabled(),'Actual manual Save must remain disabled during attachment preparation')
  assert.deepEqual(await stored(),before,'No image or content committed before explicit Save')
  await btn(page.locator('#dock-shell'),'Show desktop').click();await win.waitFor({state:'hidden'})
  await tile.click({button:'right'});const menu=page.getByRole('menu',{name:'File actions'});await menu.getByRole('menuitem',{name:'Move to Trash',exact:true}).click()
  const confirm=page.getByRole('dialog',{name:'Move to Trash?',exact:true});await btn(confirm,'Move to Trash').click()
  await page.waitForFunction(()=>{const d=document.querySelector('dialog[aria-label="Move to Trash?"]');return !d||!!d.querySelector('[role=alert]')?.textContent?.trim()})
  const after=await stored(),owner=after[0].find(x=>x.id===c.owner)
  if(owner.trash)console.log('ATTACHMENT_RACE_BASELINE_LOST_OWNER',c.owner,JSON.stringify({trash:owner.trash,openWindows:await page.locator('[data-entry-id='+JSON.stringify(c.owner)+']').count(),assets:after[1].length}))
  assert.equal(owner.trash,undefined,'Trash must refuse while clean editor image processing is active')
  assert.deepEqual(after,before);assert.match(await confirm.getByRole('alert').innerText(),/unsaved|attachment/i)
  await btn(confirm,'Cancel').click();await confirm.waitFor({state:'hidden'})
  await btn(page.locator('#dock'),'Show '+c.dock).click();await win.waitFor({state:'visible'})
  await page.evaluate(()=>window.__releaseImage());await busyMarker.waitFor({state:'detached'});await rich.locator('figure.embed img').waitFor()
  assert.deepEqual(await stored(),before,'The converted image remains staged, not automatically committed')
  await btn(win,c.save).click();await rich.waitFor({state:'detached'});await btn(win,c.open).waitFor()
  const committed=await stored(),child=committed[0].find(x=>x.id===c.child),assetId=/data-asset="([^"]+)"/.exec(child.html)?.[1],asset=committed[1].find(x=>x.id===assetId)
  assert.ok(assetId&&child.html.includes('தமிழ்'));assert.ok(asset?.size>0);assert.equal(asset.type,'image/webp');assert.deepEqual([asset.width,asset.height],[32,32]);assert.deepEqual(asset.rgba,c.colour==='#f02040'?[240,32,64,255]:[32,208,64,255]);assert.equal(committed[1].length,before[1].length+1)
  assert.deepEqual(committed[0].find(x=>x.id===c.owner),before[0].find(x=>x.id===c.owner))
  console.log('ATTACHMENT_TRASH_REFUSAL_SAVE_NATIVE',c.owner,assetId,asset.size)
  await btn(win.locator(':scope > header'),'Close window').click();await win.waitFor({state:'detached'})
  // A failed image sniff never dirties an existing record. The provisional
  // ownership marker must be released immediately, even if the clean editor
  // stays open. Verify a deliberate Trash/Restore works afterward and does
  // not alter authored data or the already saved image bytes.
  await tile.dblclick();if(c.owner==='notes')await btn(win,'Open note Existing note').click();await btn(win,c.open).click();await rich.waitFor()
  await rich.evaluate(el=>{const dt=new DataTransfer();dt.items.add(new File(['not an image'],'invalid.png',{type:'image/png'}));el.focus();el.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:dt}))})
  await page.waitForFunction(()=>document.getElementById('toast')?.textContent.includes('Choose a supported raster image'))
  await busyMarker.waitFor({state:'detached'});assert.deepEqual(await stored(),committed)
  await btn(page.locator('#dock-shell'),'Show desktop').click();await win.waitFor({state:'hidden'})
  await tile.click({button:'right'});await page.getByRole('menu',{name:'File actions'}).getByRole('menuitem',{name:'Move to Trash',exact:true}).click()
  const cleanConfirm=page.getByRole('dialog',{name:'Move to Trash?',exact:true});await btn(cleanConfirm,'Move to Trash').click();await cleanConfirm.waitFor({state:'detached'});assert.ok((await stored())[0].find(x=>x.id===c.owner).trash,'No stale pending marker after rejected attachment')
  await btn(page.locator('#desktop'),'Trash').click();const trash=page.getByRole('region',{name:'Trash'}),restore=btn(trash,'Restore '+(c.owner==='notes'?'Attachment Notes':'Attachment Stickies'));await restore.click();await restore.waitFor({state:'hidden'})
  const restored=await stored();const strip=x=>{const {trash,...rest}=x;return rest}
  assert.deepEqual(restored[0].map(strip),committed[0].map(strip));assert.deepEqual(restored[1],committed[1]);await btn(trash,'Close window').click();console.log('ATTACHMENT_FAILED_QUEUE_RELEASE_NATIVE',c.owner)
 }
 assert.deepEqual(errors,[]);console.log('ATTACHMENT_WINDOW_TRASH_GUARD_NATIVE_PASS')
}finally{await context?.close();await browser?.close();server.closeAllConnections?.();await new Promise(ok=>server.close(ok))}
