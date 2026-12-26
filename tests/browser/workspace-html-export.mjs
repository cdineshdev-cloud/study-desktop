import {chooseNotesExport} from './notes-export-sheet-helper.mjs'
/** Real offline Study Desktop HTML download, safe standalone opening, deep
 * hierarchy/linked content/committed snapshot and cancellation. Synthetic only. */
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile,stat,mkdtemp,rm,mkdir} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {resolve,join,extname} from 'node:path'
import {pathToFileURL} from 'node:url'
import {createRequire} from 'node:module'
import {createHash} from 'node:crypto'
import {openDesktopActions,openSettingsTile} from '../desktop-actions-helper.mjs'
import {vercelFixtureHeaders} from './vercel-header-fixture.mjs'
const require=createRequire(import.meta.url),{chromium}=require(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const dist=resolve(process.argv[2]||'dist'),prefix='/study-desktop/',mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.wasm':'application/wasm','.woff2':'font/woff2','.ttf':'font/ttf'}
await stat(join(dist,'index.html'))
const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://localhost'),leaf=decodeURIComponent(u.pathname.slice(prefix.length))||'index.html';if(req.method!=='GET'||!u.pathname.startsWith(prefix)||leaf.includes('/')||leaf.includes('\\')||leaf==='.'||leaf==='..'){res.writeHead(404);return res.end('not found')}const data=await readFile(join(dist,leaf));res.writeHead(200,{'Content-Type':mime[extname(leaf)]||'application/octet-stream','Cache-Control':'no-cache',...vercelFixtureHeaders(leaf)});res.end(data)}catch{if(!res.headersSent)res.writeHead(404);res.end('not found')}})
await new Promise((ok,bad)=>server.listen(0,'127.0.0.1',ok).once('error',bad))
const url='http://127.0.0.1:'+server.address().port+prefix,out=process.env.STUDY_AUDIT_OUTPUT?resolve(process.env.STUDY_AUDIT_OUTPUT):await mkdtemp(join(tmpdir(),'study-html-'))
await mkdir(out,{recursive:true})
const btn=(scope,name)=>scope.getByRole('button',{name,exact:true}),ts=1700000000000,selectedTheme=process.env.STUDY_HTML_THEME||'Dark'
const themePapers={Dark:'#192131','Glassmorphism Dark':'#20364d',Retro:'#fff3de',Sepia:'#fff5e2'}
const row=(id,parentId,type,name,fields={})=>({id,parentId,type,name,order:0,updated:ts,...fields})
const deep=Array.from({length:130},(_,i)=>row('deep-'+i,i?'deep-'+(i-1):'','folder','Deep-'+String(i).padStart(3,'0')))
const rows=[...deep,
 row('deep-notes','deep-129','notes','Deep collection'),row('deep-item','deep-notes','note','Deep authored note',{html:'<p>Deep terminal content exact</p>'}),
 row('empty-folder','','folder','Empty folder marker'),row('empty-file','empty-folder','notes','Empty collection marker'),
 row('notes','','notes','Scope Notes'),row('note','notes','note','தமிழ் Study',{label:'Optional networking topic',html:'<h2>தமிழ் heading</h2><p>தமிழ்மொழி வாழ்க <strong>Bold wording</strong> <em>italic phrase</em> <a href="https://example.invalid/reference">Reference link</a> <a href="mailto:study@example.invalid">Email link</a> <a href="javascript:alert(999)">Unsafe URL label</a></p><ul><li>Outer list<ol><li>Nested ordered item</li></ol></li></ul><pre><code>function greet(name) {\n    return name;\n}</code></pre><table><tbody><tr><th>Column</th><td>Table marker exact</td></tr></tbody></table><figure data-asset="red" data-media="image" data-caption="Authored image" data-width="45"></figure><figure data-flowchart="flow"></figure><p>End authored note before sticky</p><script>globalThis.evilExportExecuted=true</script>'}),
 row('note-other','notes','note','Other note',{html:'<p>Other saved note content</p>'}),
 row('terms','','deck','Terms fixture'),row('term','terms','card','Tamil Vocabulary',{answer:'Definition meaning exact',trick:'Required memory trick exact',html:'<p><strong>Tamil Meaning:</strong> தமிழ் பொருள்</p><p>Synonyms exact / Antonyms exact / Examples exact</p>'}),
 row('concepts','','concepts','Concept fixture'),row('concept','concepts','concept','Concept marker',{label:'Concept topic exact',trick:'Concept memory exact',answer:'Concept explanation exact',html:'<h2>Key Formula</h2><p>F = m × a தமிழ்</p><p>Concept extra exact</p>'}),
 row('flows','','flowcharts','Flow fixture'),row('flow','flows','flowchart','Flow marker',{answer:'flowchart LR\n A[தமிழ்] --> B[Completion]',label:'Flow topic exact',trick:'Flow trick exact'}),
 row('sticky-file','','stickies','Sticky fixture'),row('sticky','sticky-file','note','Sticky title',{label:'Study Desktop Sticky Note v1',color:'mint',trick:'study-note-link:v1:note',html:'<p>Linked sticky exact</p>'}),
 row('legacy','','note','Legacy standalone',{html:'<p>Legacy direct content</p>'}),
 row('trash-folder','','folder','TRASH_FOLDER_SECRET',{trash:ts}),row('trash-child','trash-folder','note','TRASH_CHILD_SECRET',{html:'<p>TRASH_SECRET_BODY</p>'}),
 row('trashed-item','notes','note','TRASH_ITEM_SECRET',{trash:ts,html:'<p>TRASH_ITEM_BODY</p>'})]
const groups={version:1,groups:[{id:'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',name:'Deep Alias group',parentId:'deep-129',shortcuts:['file:deep-notes','file:notes','system:Settings','file:trashed-item']}]}
let browser,context
const norm=s=>s.normalize('NFC').replace(/\s+/g,' ').trim()
try{
 browser=await chromium.launch({headless:true,...(process.env.STUDY_CHROMIUM?{executablePath:process.env.STUDY_CHROMIUM,args:['--no-sandbox']}:{})})
 context=await browser.newContext({viewport:{width:1280,height:900},acceptDownloads:true})
 const page=await context.newPage();page.setDefaultTimeout(45000);await page.goto(url)
 await page.locator('#desktop .finder-desktop[role="region"]').waitFor();await page.waitForFunction(()=>document.documentElement.dataset.studyOffline==='ready'&&!!navigator.serviceWorker.controller,undefined,{timeout:120000})
 await page.evaluate(async({rows,groups,selectedTheme})=>{
  const db=await new Promise((ok,bad)=>{const r=indexedDB.open('study-desktop');r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error);r.onupgradeneeded=()=>{r.transaction.abort();bad(Error('Fixture database absent'))}})
  const canvas=document.createElement('canvas');canvas.width=40;canvas.height=30;const c=canvas.getContext('2d');c.fillStyle='#ee3344';c.fillRect(0,0,40,30);const blob=await new Promise(ok=>canvas.toBlob(ok,'image/png'))
  try{await new Promise((ok,bad)=>{const tx=db.transaction(['entries','assets','preferences'],'readwrite'),prefs=tx.objectStore('preferences'),read=prefs.get('prefs');read.onsuccess=()=>prefs.put({...read.result,theme:selectedTheme});for(const row of rows)tx.objectStore('entries').put(row);tx.objectStore('assets').put({id:'red',name:'fixture.png',blob});tx.oncomplete=ok;tx.onerror=()=>bad(tx.error);tx.onabort=()=>bad(tx.error)})}finally{db.close()}
  localStorage.setItem('study.desktop.app-groups.v1:study-desktop',JSON.stringify(groups))
 },{rows,groups,selectedTheme})
 const storage=()=>page.evaluate(async()=>{
  const db=await new Promise((ok,bad)=>{const r=indexedDB.open('study-desktop');r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error)})
  try{const get=(table)=>new Promise((ok,bad)=>{const r=db.transaction(table).objectStore(table).getAll();r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error)}),entries=await get('entries'),assets=await get('assets');return {entries,preferences:await get('preferences'),assets:await Promise.all(assets.map(async a=>({id:a.id,name:a.name,hash:Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await a.blob.arrayBuffer())))}))),groups:localStorage.getItem('study.desktop.app-groups.v1:study-desktop')}}finally{db.close()}
 })
 const before=await storage()
 await context.setOffline(true);assert.ok((await page.reload()).fromServiceWorker());await page.waitForFunction(t=>document.documentElement.dataset.theme===t,selectedTheme)
 const offOrigin=[];page.on('request',r=>{if(/^https?:/.test(r.url())&&!r.url().startsWith(url))offOrigin.push(r.url())})
 await openDesktopActions(page);await openSettingsTile(page,'Export study content')
 const dialog=page.getByRole('dialog',{name:'Export study content'});await dialog.waitFor();await dialog.getByRole('combobox',{name:'Export format'}).selectOption('html')
 // Cancellation never emits a partial download.
 let downloads=0;page.on('download',()=>downloads++)
 await btn(dialog,'Save export').click();await btn(dialog,'Cancel export').click();await dialog.getByText('HTML export cancelled.',{exact:true}).waitFor();assert.equal(downloads,0)
 // A saved revision event during asynchronous generation invalidates the snapshot.
 await btn(dialog,'Save export').click();await dialog.getByText(/Preparing \d+ of \d+ saved items/).waitFor();await page.evaluate(()=>window.dispatchEvent(new CustomEvent('study-change',{detail:{kind:'entries',parents:[],ids:['note'],structure:false}})))
 await dialog.getByText(/changed during HTML export|Workspace changed during HTML export/).waitFor({timeout:15000}).catch(async e=>{console.error('REVISION STATUS',await dialog.innerText(), 'downloads',downloads);throw e});assert.equal(downloads,0)
 async function save(event,path){const d=await event;assert.ok(d.suggestedFilename().endsWith('.html'));await d.saveAs(path);return (await stat(path)).size}
 const workspacePath=join(out,'workspace.html'),event=page.waitForEvent('download',{timeout:120000});await btn(dialog,'Save export').click();const workspaceBytes=await save(event,workspacePath)
 // Open the exact downloaded document independently, offline, using file://.
 async function openArtifact(path,markers,{exclude=[],requireImages=0}={}){
  const html=await context.newPage(),requests=[],errors=[];html.on('request',r=>{if(/^https?:/.test(r.url()))requests.push(r.url())});html.on('pageerror',e=>errors.push(e.message));await html.goto(pathToFileURL(path).href)
  await html.waitForFunction(()=>document.documentElement.dataset.readerReady==='true');const scope=await html.locator('html').getAttribute('data-scope-mode');assert.equal(await html.locator('.reader-tabs').count(),scope?0:1);assert.equal(await html.locator('#reader-search').count(),scope?0:1);assert.equal(await html.locator('#reader-file').count(),scope?0:1);
  const savedTheme=await html.evaluate(()=>({name:document.querySelector('#reader-theme button[aria-pressed=true]')?.title||document.querySelector('#reader-theme button[aria-pressed=true]')?.textContent,palette:getComputedStyle(document.documentElement).getPropertyValue('--paper').trim(),mode:document.documentElement.dataset.theme}))
  assert.equal(savedTheme.mode,'saved');assert.ok(savedTheme.name?.includes(selectedTheme),'Saved selected theme label')
  if(themePapers[selectedTheme])assert.equal(savedTheme.palette,themePapers[selectedTheme])
  await html.locator('#reader-theme button[data-reader-theme=light]').click();assert.equal(await html.locator('html').getAttribute('data-theme'),'light')
  await html.locator('#reader-theme button[data-reader-theme=saved]').click();assert.equal(await html.locator('html').getAttribute('data-theme'),'saved');assert.equal(await html.evaluate(()=>getComputedStyle(document.documentElement).getPropertyValue('--paper').trim()),savedTheme.palette)
  // Lazy images in hidden tabs do not start decoding until their real view
  // becomes visible. Activate each owning type and scroll to the image.
  for(let i=0;i<await html.locator('img').count();i++){const img=html.locator('img').nth(i),kind=await img.evaluate(el=>el.closest('.read-card')?.getAttribute('data-kind'));if(kind&&await html.locator('#tab-'+kind).count())await html.locator('#tab-'+kind).click();await img.scrollIntoViewIfNeeded();await img.evaluate(el=>Promise.race([el.decode(),new Promise((_,reject)=>setTimeout(()=>reject(Error('Image decode timeout')),10000))]))}
  const proof=await html.evaluate(async()=>{await document.fonts.ready;const images=[];for(const image of document.images)images.push({src:image.src.slice(0,45),width:image.naturalWidth,height:image.naturalHeight})
   return {text:document.body.textContent,images,links:[...document.querySelectorAll('a[href]')].map(a=>a.getAttribute('href')),remote:[...document.querySelectorAll('[src]')].map(x=>x.getAttribute('src')).filter(x=>!x.startsWith('data:')),evil:globalThis.evilExportExecuted===true,contentEditable:document.querySelectorAll('[contenteditable="true"]').length,heading:[...document.querySelectorAll('h1,h2,h3')].map(h=>h.textContent),table:!!document.querySelector('table'),nested:!!document.querySelector('ul ol'),code:[...document.querySelectorAll('pre code')].map(x=>x.textContent)} })
  for(const marker of markers)assert.ok(norm(proof.text).includes(marker),marker)
  for(const marker of exclude)assert.ok(!proof.text.includes(marker),'Excluded '+marker)
  assert.ok(proof.images.length>=requireImages&&proof.images.every(i=>i.src.startsWith('data:image/')&&i.width>0&&i.height>0))
  assert.deepEqual(proof.remote,[]);assert.deepEqual(requests,[]);assert.deepEqual(errors,[]);assert.equal(proof.evil,false);assert.equal(proof.contentEditable,0);assert.ok(!proof.links.some(x=>/^javascript:/i.test(x)))
  if(markers.includes('Concept memory exact')){
   await html.locator('#tab-concepts').click()
   const card=html.locator('.read-card[data-kind=concepts]:visible'),pair=card.locator('.concept-export-panels'),formula=pair.locator('.concept-export-formula'),explanation=pair.locator('.concept-export-explanation')
   assert.equal(await pair.count(),1);assert.equal(await formula.innerText(),'Key Formula\n\nF = m × a தமிழ்');assert.equal(await explanation.locator('.concept-export-label').innerText(),'Explanation');assert.equal(await explanation.locator('.concept-export-value').innerText(),'Concept explanation exact');assert.equal(await card.locator('.concept-export-memory .concept-export-label').innerText(),'Memory Trick')
   for(const width of [1280,820,390,320]){await html.setViewportSize({width,height:900});const geometry=await pair.evaluate(e=>{const p=e.getBoundingClientRect(),r=[...e.children].map(x=>x.getBoundingClientRect());return {pair:p.width,first:r[0].width,second:r[1].width,sideBySide:Math.abs(r[0].y-r[1].y)<1,overflow:document.documentElement.scrollWidth>innerWidth}});assert.equal(geometry.sideBySide,width>=680&&geometry.pair>430);assert.equal(geometry.overflow,false);assert.ok(geometry.first>80&&geometry.second>80);await card.screenshot({path:join(out,'concept-reader-'+width+'.png')});console.log('HTML_CONCEPT_PANELS '+JSON.stringify({width,...geometry}))}
   await html.setViewportSize({width:1280,height:900})
  }
  await html.close();return proof
 }
 const rawWorkspace=await readFile(workspacePath,'utf8'),storedPng=rawWorkspace.match(/src="data:image\/png;base64,([A-Za-z0-9+/=]+)"/)?.[1]
 assert.ok(storedPng);assert.equal(createHash('sha256').update(Buffer.from(storedPng,'base64')).digest('hex'),Buffer.from(before.assets[0].hash).toString('hex'),'HTML embeds the exact committed raster bytes, not a recompressed preview')
 const workspace=await openArtifact(workspacePath,['Deep-000','Deep-129','Deep collection.notes','Deep terminal content exact','Empty folder marker','Empty collection marker.notes','Deep Alias group','தமிழ் heading','தமிழ்மொழி வாழ்க','Bold wording','italic phrase','Optional networking topic','Nested ordered item','Table marker exact','Authored image','End authored note before sticky','Linked sticky exact','Definition meaning exact','Required memory trick exact','தமிழ் பொருள்','Synonyms exact','Concept memory exact','Concept explanation exact','Concept topic exact','Key Formula','F = m × a தமிழ்','Concept extra exact','Flow trick exact','flowchart LR','Legacy direct content'],{exclude:['TRASH_FOLDER_SECRET','TRASH_CHILD_SECRET','TRASH_SECRET_BODY','TRASH_ITEM_SECRET','TRASH_ITEM_BODY'],requireImages:3})
 assert.ok(workspace.table&&workspace.nested&&workspace.code.some(c=>c.includes('    return name;'))&&workspace.code.some(c=>c.includes('flowchart LR')))
 assert.ok(workspace.links.includes('https://example.invalid/reference'));assert.ok(workspace.links.includes('mailto:study@example.invalid'))
 assert.ok(workspace.text.indexOf('End authored note before sticky')<workspace.text.indexOf('Linked sticky exact'))
 // Close HTML dialog and Settings via actual window controls.
 await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'})
 const settings=page.locator('.window[data-system-window="Settings"]');await btn(settings,'Close window').click()
 await btn(page,'Scope Notes.notes — Notes File').dblclick()
 const win=page.locator('.window.active:not([hidden])[data-entry-id="notes"]');await btn(win,'Open note தமிழ் Study').click()
 const collectionPath=join(out,'notes-collection.html'),collectionDownload=page.waitForEvent('download',{timeout:120000})
 await chooseNotesExport(page,win,'book','html');const collectionBytes=await save(collectionDownload,collectionPath)
 const collection=await openArtifact(collectionPath,['தமிழ் Study','Other saved note content','Linked sticky exact'],{exclude:['Deep terminal content exact','Definition meaning exact','flowchart LR'],requireImages:2})
 assert.ok(collection.table&&collection.nested)
 await btn(win,'Open note தமிழ் Study').click()
 const itemPath=join(out,'note.html'),itemDownload=page.waitForEvent('download',{timeout:120000});await chooseNotesExport(page,win,'note','html');const itemBytes=await save(itemDownload,itemPath)
 await openArtifact(itemPath,['தமிழ் Study','Linked sticky exact','Reference link'],{exclude:['Other saved note content','Concept marker','flowchart LR'],requireImages:2})
 assert.deepEqual(await storage(),before);assert.deepEqual(offOrigin,[])
 console.log('WORKSPACE_HTML_NATIVE_PASS '+JSON.stringify({workspaceBytes,collectionBytes,itemBytes,selectedTheme,deepFolders:130,recordCount:rows.length,allSavedTypes:true,localImages:workspace.images.length,offline:true,cancelledNoPartial:true,revisionGuardNoPartial:true,committedUnchanged:true}))
}finally{await context?.close();await browser?.close();server.closeAllConnections?.();await new Promise(ok=>server.close(ok));if(!process.env.STUDY_AUDIT_OUTPUT)await rm(out,{recursive:true,force:true})}
