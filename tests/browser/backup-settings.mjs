/** Native Chromium: compact actual backup UI, honest storage and progress,
 * exact .dc export/import and retained library action on disposable data. */
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile,stat,mkdir} from 'node:fs/promises'
import {resolve,join,extname} from 'node:path'
import {createRequire} from 'node:module'
import {openDesktopActions,openSettingsTile,closeSettingsWindow} from '../desktop-actions-helper.mjs'
const require=createRequire(import.meta.url),{chromium}=require(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const dist=resolve(process.argv[2]||'dist'),prefix='/study-desktop/',mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.wasm':'application/wasm','.woff2':'font/woff2'}
await stat(join(dist,'index.html'));const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://localhost'),leaf=decodeURIComponent(u.pathname.slice(prefix.length))||'index.html';if(req.method!=='GET'||!u.pathname.startsWith(prefix)||leaf.includes('/')||leaf.includes('\\')||leaf==='.'||leaf==='..'){res.writeHead(404);return res.end('not found')}const data=await readFile(join(dist,leaf));res.writeHead(200,{'Content-Type':mime[extname(leaf)]||'application/octet-stream','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'});res.end(data)}catch{if(!res.headersSent)res.writeHead(404);res.end('not found')}})
await new Promise((ok,bad)=>server.listen(0,'127.0.0.1',ok).once('error',bad));const url='http://127.0.0.1:'+server.address().port+prefix
const btn=(scope,name)=>scope.getByRole('button',{name,exact:true}),baseline=process.env.STUDY_BACKUP_BASELINE==='1'
const screenshot=async(page,label)=>{const dir=process.env.STUDY_BACKUP_SCREENSHOTS;if(dir){await mkdir(dir,{recursive:true});await page.screenshot({path:resolve(dir,label+'.png')})}}
const ready=page=>page.locator('#desktop .finder-desktop[role="region"]').waitFor()
async function openBackup(page){
 await openDesktopActions(page);await openSettingsTile(page,'Backup & Restore')
 const dialog=page.getByRole('dialog',{name:'Backups & storage',exact:true});await btn(dialog,'Export Study Desktop backup').waitFor()
 return dialog
}
async function closeBackup(page,dialog){await btn(dialog,'Close dialog').click();await dialog.waitFor({state:'hidden'});await closeSettingsWindow(page)}
async function createFolder(page,name){await openDesktopActions(page);await page.getByRole('menuitem',{name:'New Folder',exact:true}).click();const d=page.locator('dialog[open]');await d.locator('input[name=name]').fill(name);await btn(d,'Create').click();await d.waitFor({state:'hidden'});await page.locator('#desktop').getByRole('button',{name:name+' — Folder',exact:true}).waitFor()}
async function readActive(page){return page.evaluate(async()=>{
 const raw=localStorage.getItem('study.desktop.active-library.v1'),name=raw?JSON.parse(raw).active.name:'study-desktop'
 const db=await new Promise((ok,bad)=>{const request=indexedDB.open(name);request.onsuccess=()=>ok(request.result);request.onerror=()=>bad(request.error);request.onupgradeneeded=()=>{request.transaction.abort();bad(Error('Expected existing library'))}})
 try{const rows=await new Promise((ok,bad)=>{const r=db.transaction('entries','readonly').objectStore('entries').getAll();r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error)});return {name,raw,entries:rows.map(x=>({id:x.id,name:x.name,parentId:x.parentId,type:x.type})).sort((a,b)=>a.id.localeCompare(b.id))}}
 finally{db.close()}
})}
const reloadBy=async(page,action)=>{const nav=page.waitForEvent('framenavigated',{predicate:f=>f===page.mainFrame()});await action();await nav;await ready(page)}
const browser=await chromium.launch({headless:true})
try{
 for(const [width,height,touch] of [[1280,800,false],[390,844,true],[320,780,true]]){
  const context=await browser.newContext({viewport:{width,height},isMobile:touch,hasTouch:touch,deviceScaleFactor:1,acceptDownloads:true,reducedMotion:'reduce'})
  await context.addInitScript(()=>Object.defineProperty(window,'showSaveFilePicker',{value:undefined,configurable:true}))
  const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message))
  await page.goto(url);await ready(page)
  await page.waitForFunction(()=>document.documentElement.dataset.studyOffline==='ready',undefined,{timeout:120000})
  let dialog=await openBackup(page)
  if(baseline){await screenshot(page,'before-'+width);await context.close();continue}
  const meter=dialog.getByRole('progressbar',{name:'Estimated site storage usage'});await meter.waitFor()
  await screenshot(page,'after-'+width)
  assert.equal(await btn(dialog,'Export Study Desktop backup').innerText(),'Export .dc');assert.equal(await btn(dialog,'Import Study Desktop backup').innerText(),'Import .dc');assert.doesNotMatch(await dialog.innerText(),/Import older backup|JSON|Parquet/i);assert.equal(await btn(dialog,'Import older backup').count(),0)
  assert.ok(await dialog.getByText('.dc includes saved study files, the selected theme and wallpaper, and custom images. Device display controls and window geometry stay local.',{exact:true}).isVisible());assert.ok(await dialog.getByText('Verify before replacing. Restore the archive’s theme and wallpaper; keep this device’s controls.',{exact:true}).isVisible())
  const geometry=await dialog.evaluate(d=>{
   const r=d.getBoundingClientRect(),cards=[...d.querySelectorAll('.backup-settings-card')].map(el=>({w:el.clientWidth,scroll:el.scrollWidth,heading:el.querySelector('h3')?.textContent})),p=d.querySelector('progress[aria-label="Estimated site storage usage"]')
   return {width:r.width,x:r.x,right:r.right,viewport:innerWidth,scrollWidth:d.scrollWidth,clientWidth:d.clientWidth,meter:{value:p.value,max:p.max},cards,icons:d.querySelectorAll('.backup-setting-icon').length}
  })
  const estimate=await page.evaluate(()=>navigator.storage.estimate())
  assert.ok(geometry.x>=0&&geometry.right<=width+1&&geometry.scrollWidth<=geometry.clientWidth+1&&geometry.cards.every(c=>c.scroll<=c.w+1)&&geometry.icons>=7,JSON.stringify(geometry))
  assert.equal(geometry.meter.max,estimate.quota);assert.ok(geometry.meter.value>=0&&geometry.meter.value<=estimate.quota&&Math.abs(geometry.meter.value-estimate.usage)<1024*1024,JSON.stringify({estimate,geometry}))
  for(const name of ['Export Study Desktop backup','Import Study Desktop backup']){const control=btn(dialog,name);await control.scrollIntoViewIfNeeded();const r=await control.boundingBox();assert.ok(r&&r.height>=(touch?44:34)&&r.width>=44);const hit=await control.evaluate(el=>{const r=el.getBoundingClientRect();return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))});assert.ok(hit,name+' not reachable')}
  console.log('BACKUP_SETTINGS_GEOMETRY '+JSON.stringify({width,height,touch,geometry,estimate}))
  await closeBackup(page,dialog)
  if(width===320){assert.deepEqual(errors,[]);await context.close();continue}
  await createFolder(page,'Synthetic saved Tamil தமிழ்')
  const before=await readActive(page);dialog=await openBackup(page)
  // Real progress observable via mutation observer (an archive can finish
  // too fast for a polling screenshot). No synthetic percent is injected.
  await page.evaluate(()=>{window.__backupProgress=[];const root=document.querySelector('dialog[open]');const collect=()=>{const box=root.querySelector('.backup-operation-status');if(!box)return;const p=box.querySelector('progress');if(p)window.__backupProgress.push({phase:box.textContent,determinate:p.hasAttribute('value'),value:p.value,max:p.max})};new MutationObserver(collect).observe(root,{subtree:true,attributes:true,childList:true,characterData:true});collect()})
  const dl=page.waitForEvent('download',{timeout:120000});await btn(dialog,'Export Study Desktop backup').click();const file=await dl;assert.match(file.suggestedFilename(),/\.dc$/);const bytes=await readFile(await file.path());assert.equal(bytes.subarray(0,8).toString(),'SDESK01\n')
  await page.waitForFunction(()=>!document.querySelector('dialog[open] button[aria-label="Export Study Desktop backup"]')?.disabled)
  const samples=await page.evaluate(()=>window.__backupProgress)
  assert.ok(samples.length&&samples.every(s=>!s.determinate||s.value>=0&&s.value<=s.max),JSON.stringify(samples))
  await screenshot(page,'export-complete-'+width);await closeBackup(page,dialog)
  await createFolder(page,'Synthetic retained only')
  const prior=await readActive(page);assert.notDeepEqual(prior.entries,before.entries)
  dialog=await openBackup(page);const chooser=page.waitForEvent('filechooser');await btn(dialog,'Import Study Desktop backup').click();await(await chooser).setFiles({name:'synthetic.dc',mimeType:'application/octet-stream',buffer:bytes})
  await dialog.getByText('Backup verified.',{exact:true}).waitFor();assert.deepEqual(await readActive(page),prior);assert.ok(await dialog.getByText('Opening this verified library switches your workspace and restores its theme and wallpaper, keeping this device’s controls. The previous library remains stored and can be reopened below.',{exact:true}).isVisible())
  const confirmation=dialog.getByRole('textbox',{name:'Confirm verified backup replacement'});await confirmation.fill('REPLACE');await screenshot(page,'verified-import-'+width)
  await reloadBy(page,()=>btn(dialog,'Replace with verified backup').click())
  const restored=await readActive(page);assert.deepEqual(restored.entries,before.entries);assert.notEqual(restored.name,prior.name)
  dialog=await openBackup(page);const row=dialog.locator('[data-library-key='+JSON.stringify(prior.name)+']');await row.waitFor();assert.ok(await row.getByRole('button',{name:/^Open /}).isEnabled())
  const remove=row.getByRole('button',{name:/^Delete /});await remove.waitFor();await screenshot(page,'retained-library-'+width)
  await remove.click();let confirm=page.getByRole('dialog',{name:'Delete retained library permanently?',exact:true});await confirm.waitFor();await btn(confirm,'Cancel').click();await confirm.waitFor({state:'hidden'});assert.deepEqual(await readActive(page),restored);assert.ok((await page.evaluate(()=>indexedDB.databases())).some(x=>x.name===prior.name))
  // Explicit permanent action affects only the disposable retained fixture.
  // At desktop width hold a real inactive database connection open.
  // Native deleteDatabase must stay pending; the confirmation cannot imply
  // cancellation/success while the browser is waiting for that connection.
  if(width===1280)await page.evaluate(async name=>{window.__retainedHold=await new Promise((ok,bad)=>{const r=indexedDB.open(name);r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error);r.onupgradeneeded=()=>{r.transaction.abort();bad(Error('Expected retained DB'))}});window.__retainedHold.onversionchange=()=>{}},prior.name)
  await remove.click();confirm=page.getByRole('dialog',{name:'Delete retained library permanently?',exact:true});await confirm.waitFor();await btn(confirm,'Delete library').click()
  if(width===1280){
   await confirm.getByText(/Deletion is waiting for another open browser tab/).waitFor()
   assert.equal(await btn(confirm,'Cancel').isEnabled(),false);assert.equal(await btn(confirm,'Close dialog').isEnabled(),false)
   assert.deepEqual(await readActive(page),restored)
   await screenshot(page,'delete-waiting-'+width)
   await page.evaluate(()=>{window.__retainedHold.close();delete window.__retainedHold})
  }
  await confirm.waitFor({state:'hidden'});await row.waitFor({state:'detached'})
  assert.deepEqual(await readActive(page),restored);assert.ok(!(await page.evaluate(()=>indexedDB.databases())).some(x=>x.name===prior.name));assert.deepEqual(errors,[])
  console.log('BACKUP_SETTINGS_WORKFLOW '+JSON.stringify({width,archiveBytes:bytes.length,progressSamples:samples.length,verifiedImport:true,retainedCancel:true,retainedDelete:true,blockedDeletionVerified:width===1280,exactActivePointerAndRecords:true}))
  await context.close()
 }
 if(!baseline)console.log('BACKUP_SETTINGS_NATIVE_PASS')
}finally{await browser.close();await new Promise(resolve=>{server.close(()=>resolve());server.closeAllConnections?.()})}
