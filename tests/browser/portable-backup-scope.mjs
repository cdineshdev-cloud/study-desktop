/** Actual native Chromium offline .dc UI, scoped preferences and exact media.
 * Disposable origin and synthetic IndexedDB only. */
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile,stat} from 'node:fs/promises'
import {resolve,join,extname} from 'node:path'
import {createRequire} from 'node:module'
import {openDesktopActions,openSettingsTile,closeSettingsWindow} from '../desktop-actions-helper.mjs'
const {chromium}=createRequire(import.meta.url)(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const dist=resolve(process.argv[2]||'dist'),prefix='/study-desktop/',mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.png':'image/png','.svg':'image/svg+xml','.wasm':'application/wasm','.woff2':'font/woff2','.webp':'image/webp'}
await stat(join(dist,'index.html'))
const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://localhost'),leaf=decodeURIComponent(u.pathname.slice(prefix.length))||'index.html';if(req.method!=='GET'||!u.pathname.startsWith(prefix)||leaf.includes('/')||leaf.includes('\\')||leaf==='.'||leaf==='..'){res.writeHead(404);return res.end()}const data=await readFile(join(dist,leaf));res.writeHead(200,{'Content-Type':mime[extname(leaf)]||'application/octet-stream','Cache-Control':'no-cache'});res.end(data)}catch{if(!res.headersSent)res.writeHead(404);res.end()}})
await new Promise((ok,bad)=>server.listen(0,'127.0.0.1',ok).once('error',bad));const url='http://127.0.0.1:'+server.address().port+prefix
const btn=(s,n)=>s.getByRole('button',{name:n,exact:true})
const canonical={size:74,gap:12,opacity:94,reduce:false,view:'grid',sort:'Manual'},sourceControls={size:99,gap:28,opacity:85,reduce:true,view:'list',sort:'Name'},targetControls={size:52,gap:8,opacity:97,reduce:false,view:'grid',sort:'Kind'}
const sourceAppearance={theme:process.env.STUDY_SCOPE_THEME||'Retro',wall:'Blue Glass',custom:'custom-wall'}
const sourcePositions=[{id:'desktop',x:9,y:11,w:333,h:444,max:false},{id:'note',x:20,y:30,w:350,h:450,max:false,snap:'right'}]
let browser,context;const errors=[],offOrigin=[]
try{
 browser=await chromium.launch({headless:true,...(process.env.STUDY_CHROMIUM?{executablePath:process.env.STUDY_CHROMIUM,args:['--no-sandbox']}:{})})
 context=await browser.newContext({viewport:{width:1366,height:900},acceptDownloads:true});const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(/^https?:/.test(r.url())&&!r.url().startsWith(url))offOrigin.push(r.url())})
 const ready=()=>page.locator('#desktop .finder-desktop[role="region"]').waitFor()
 await page.goto(url);await ready();await page.waitForFunction(()=>document.documentElement.dataset.studyOffline==='ready'&&!!navigator.serviceWorker.controller,undefined,{timeout:120000})
 const source=await page.evaluate(async({appearance,controls,positions})=>{
  const db=await new Promise((ok,bad)=>{const r=indexedDB.open('study-desktop');r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error);r.onupgradeneeded=()=>{r.transaction.abort();bad(Error('Unexpected DB creation'))}})
  const c=document.createElement('canvas');c.width=c.height=32;const g=c.getContext('2d');g.fillStyle='#f02040';g.fillRect(0,0,32,32);const blob=await new Promise(ok=>c.toBlob(ok,'image/png'))
  const rows=[{id:'folder',type:'folder',parentId:'',name:'தமிழ் folder',order:5,slot:7,updated:42},{id:'note',type:'note',parentId:'folder',name:'Exact note',order:2,updated:42,label:'Networking தமிழ்',html:'<p><strong>தமிழ்மொழி வாழ்க</strong></p><p><a href="https://dc-podcast-streaming-app-hygu.vercel.app/?view=downloads#saved=qa-episode_1,qa-episode_2" target="_blank" rel="noopener noreferrer">Pod saved list</a></p><figure data-asset="study-image" data-media="image"></figure>'}]
  const prefs={id:'prefs',...appearance,...controls,migrated:true,unbackedAppGroups:'synthetic-only'}
  try{await new Promise((ok,bad)=>{const tx=db.transaction(['entries','assets','positions','preferences'],'readwrite');for(const row of rows)tx.objectStore('entries').put(row);for(const position of positions)tx.objectStore('positions').put(position);for(const id of ['custom-wall','study-image'])tx.objectStore('assets').put({id,name:id+'.png',blob});tx.objectStore('preferences').put(prefs);tx.oncomplete=ok;tx.onabort=()=>bad(tx.error)});return {rows,asset:btoa(String.fromCharCode(...new Uint8Array(await blob.arrayBuffer()))),prefs}}finally{db.close()}
 },{appearance:sourceAppearance,controls:sourceControls,positions:sourcePositions})
 await context.setOffline(true);assert.ok((await page.reload())?.fromServiceWorker());await ready()
 await page.evaluate(()=>Object.defineProperty(window,'showSaveFilePicker',{value:undefined,configurable:true}))
 const snapshot=async name=>page.evaluate(async name=>{const db=await new Promise((ok,bad)=>{const r=indexedDB.open(name);r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error);r.onupgradeneeded=()=>{r.transaction.abort();bad(Error('Unexpected DB creation'))}});try{const read=(table,key)=>new Promise((ok,bad)=>{const s=db.transaction(table,'readonly').objectStore(table),r=key?s.get(key):s.getAll();r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error)}),[prefs,entries,positions,assets]=await Promise.all([read('preferences','prefs'),read('entries'),read('positions'),read('assets')]);return {prefs,entries,positions,assets:await Promise.all(assets.map(async a=>({id:a.id,name:a.name,mime:a.blob.type,bytes:btoa(String.fromCharCode(...new Uint8Array(await a.blob.arrayBuffer())))})))}}finally{db.close()}},name)
 const activeName=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('study.desktop.active-library.v1')||'null')?.active.name||'study-desktop')
 const openBackup=async()=>{await openDesktopActions(page);await openSettingsTile(page,'Backup & Restore');const dlg=page.locator('dialog[open]').last();await btn(dlg,'Export Study Desktop backup').waitFor();return dlg}
 const before=await snapshot('study-desktop'),dlg=await openBackup(),download=page.waitForEvent('download',{timeout:60000});await btn(dlg,'Export Study Desktop backup').click()
 const file=await download,archive=await readFile(await file.path());assert.equal(archive.subarray(0,8).toString(),'SDESK01\n');await page.waitForFunction(()=>!document.querySelector('dialog[open] button[aria-label="Export Study Desktop backup"]')?.disabled)
 await btn(dlg,'Close dialog').click();await dlg.waitFor({state:'hidden'});await closeSettingsWindow(page)
 assert.deepEqual(await snapshot('study-desktop'),before)
 await page.evaluate(async controls=>{const db=await new Promise((ok,bad)=>{const r=indexedDB.open('study-desktop');r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error)});try{await new Promise((ok,bad)=>{const tx=db.transaction('preferences','readwrite'),s=tx.objectStore('preferences'),r=s.get('prefs');r.onsuccess=()=>s.put({...r.result,...controls,theme:'Dark',wall:'Midnight'});tx.oncomplete=ok;tx.onabort=()=>bad(tx.error)})}finally{db.close()}},targetControls)
 await page.reload();await ready();const destination=await snapshot('study-desktop')
 const restore=await openBackup(),pick=page.waitForEvent('filechooser');await btn(restore,'Import Study Desktop backup').click();await (await pick).setFiles({name:'scope.dc',mimeType:'application/octet-stream',buffer:archive})
 await restore.getByText('Backup verified.',{exact:false}).waitFor({timeout:60000});assert.equal(await activeName(),'study-desktop');assert.deepEqual(await snapshot('study-desktop'),destination)
 const stagedName=await page.evaluate(async()=>{const names=(await indexedDB.databases()).filter(d=>d.name?.startsWith('study-desktop-library-'));if(names.length!==1)throw Error('Expected one verified stage');return names[0].name})
 const staged=await snapshot(stagedName);assert.deepEqual(staged.prefs,{id:'prefs',...sourceAppearance,...canonical,migrated:true});assert.deepEqual(staged.positions,[]);assert.deepEqual(staged.entries,destination.entries);assert.deepEqual(staged.assets,destination.assets)
 await restore.getByRole('textbox',{name:'Confirm verified backup replacement'}).fill('REPLACE');const nav=page.waitForEvent('framenavigated',{predicate:f=>f===page.mainFrame()});await btn(restore,'Replace with verified backup').click();await nav;await ready();assert.equal(await activeName(),stagedName)
 const restored=await snapshot(stagedName);assert.deepEqual(restored.prefs,{id:'prefs',...sourceAppearance,...targetControls,migrated:true});assert.deepEqual(restored.positions,[]);assert.deepEqual(restored.entries,destination.entries);assert.ok(restored.entries.find(e=>e.id==='note').html.includes('https://dc-podcast-streaming-app-hygu.vercel.app/?view=downloads#saved=qa-episode_1,qa-episode_2'));assert.deepEqual(restored.assets,destination.assets);assert.ok(restored.assets.every(a=>a.bytes===source.asset))
 assert.deepEqual(await snapshot('study-desktop'),destination);assert.deepEqual(destination.positions,sourcePositions);assert.ok(await page.evaluate(theme=>document.documentElement.dataset.theme===theme&&document.body.style.backgroundImage.includes('blue-glass.svg'),sourceAppearance.theme))
 assert.deepEqual(errors,[]);assert.deepEqual(offOrigin,[]);console.log('PORTABLE_SCOPE_NATIVE_PASS '+JSON.stringify({archiveBytes:archive.length,offline:true,sourceAppearance,canonicalExportControls:canonical,destinationControlsKept:targetControls,oldWindowGeometryNotArchived:true,oldDatabaseUnchanged:true,customAndStudyBytesExact:true,podPortableUrlExact:true}))
}finally{await context?.close();await browser?.close();server.closeAllConnections?.();await new Promise(ok=>server.close(ok))}
