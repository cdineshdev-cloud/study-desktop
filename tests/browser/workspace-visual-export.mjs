/**
 * Strict native integration gate, pending candidate build and execution
 * of aggregate workspace PDF/PNG. Synthetic records only, no production.
 * Place this file in the candidate tests/browser directory, or run directly
 * with STUDY_EXPORT_CHECKOUT pointing at the candidate path.
 *
 * Expected UI contract (override labels only to match final approved names):
 * single workspace content Export tile/dialog; format combobox PDF/PNG/HTML;
 * Save export; Cancel export during busy. No Print or fourth format.
 *
 * Example after implementation and full build:
 * STUDY_EXPORT_CHECKOUT=/path/to/candidate STUDY_PLAYWRIGHT_MODULE=/path/to/playwright \
 * STUDY_CHROMIUM=/tmp/chromium STUDY_WORKSPACE_EXPORT_OUTPUT=/tmp/workspace-visual-proof \
 * node study-workspace-visual-export-proposal.mjs /path/to/candidate/dist
 */
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {mkdir,mkdtemp,readFile,rm,stat,writeFile} from 'node:fs/promises'
import {resolve,join,extname,dirname} from 'node:path'
import {tmpdir} from 'node:os'
import {pathToFileURL,fileURLToPath} from 'node:url'
import {createRequire} from 'node:module'
import {createHash} from 'node:crypto'
import {execFileSync} from 'node:child_process'
const checkout=resolve(process.env.STUDY_EXPORT_CHECKOUT||resolve(dirname(fileURLToPath(import.meta.url)),'../..'))
const dist=resolve(process.argv[2]||join(checkout,'dist')),prefix='/study-desktop/'
const fromTest=rel=>import(pathToFileURL(join(checkout,'tests',rel)).href)
const {openDesktopActions,openSettingsTile}=await fromTest('desktop-actions-helper.mjs')
const {vercelFixtureHeaders,assertVercelFrameHeaders}=await fromTest('browser/vercel-header-fixture.mjs')
const {verifyPngDensity}=await fromTest('browser/png-density-proof.mjs')
const {proveSemanticCollectionPdf,normalizePdfText}=await fromTest('browser/semantic-collection-pdf-proof.mjs')
const req=createRequire(join(checkout,'package.json')),{chromium}=req(process.env.STUDY_PLAYWRIGHT_MODULE||join(checkout,'qa/browser/node_modules/playwright'))
const tileName=process.env.STUDY_WORKSPACE_EXPORT_TILE||'Export study content',dialogName=process.env.STUDY_WORKSPACE_EXPORT_DIALOG||'Export study content',saveName=process.env.STUDY_WORKSPACE_EXPORT_SAVE||'Save export',cancelName=process.env.STUDY_WORKSPACE_EXPORT_CANCEL||'Cancel export'
const out=process.env.STUDY_WORKSPACE_EXPORT_OUTPUT?resolve(process.env.STUDY_WORKSPACE_EXPORT_OUTPUT):await mkdtemp(join(tmpdir(),'study-workspace-visual-proposed-'))
await mkdir(out,{recursive:true});await stat(join(dist,'index.html'))
const sha=b=>createHash('sha256').update(b).digest('hex'),norm=normalizePdfText
const mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.wasm':'application/wasm','.woff2':'font/woff2','.ttf':'font/ttf','.bin':'application/octet-stream'}
const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://localhost'),leaf=decodeURIComponent(u.pathname.slice(prefix.length))||'index.html';if(req.method!=='GET'||!u.pathname.startsWith(prefix)||leaf.includes('/')||leaf.includes('\\')||leaf==='.'||leaf==='..')throw Error('404');const data=await readFile(join(dist,leaf));res.writeHead(200,{'Content-Type':mime[extname(leaf)]||'application/octet-stream','Cache-Control':'no-cache',...vercelFixtureHeaders(leaf)});res.end(data)}catch{if(!res.headersSent)res.writeHead(404);res.end('not found')}})
await new Promise((ok,bad)=>server.listen(0,'127.0.0.1',ok).once('error',bad));const url='http://127.0.0.1:'+server.address().port+prefix
const ts=1700000000000,row=(id,parentId,type,name,order=0,fields={})=>({id,parentId,type,name,updated:ts+order,order,...fields})
const noteTitle='Networking note 00',noteBody='தமிழ்மொழி வாழ்க',noteEnd='END OF AUTHORED NOTE EXACT',stickyBody='LINKED STICKY CONTENT EXACT',rootName='Cyber Security',folder='Foundation of Cyber Security',moduleName='Module 1',fileName='Networking.notes'
const records=[
 row('cyber','','folder',rootName,0),row('foundation','cyber','folder',folder),row('module','foundation','folder',moduleName),
 row('notes','module','notes','Networking',0),...Array.from({length:5},(_,i)=>row('note-'+i,'notes','note','Networking note '+String(i).padStart(2,'0'),i,{label:'Networking topic',html:i===0?'<h2>Tamil and linked media</h2><p>'+noteBody+' <strong>Bold wording</strong> <em>italic phrase</em> <a href="https://example.invalid/reference">Reference link</a> <a href="javascript:alert(999)">Unsafe URL label</a></p><ul><li>Outer item<ol><li>Nested item exact</li></ol></li></ul><pre><code>function greet(name) {\n    return name;\n}</code></pre><table><tbody><tr><th>Column</th><td>Table marker exact</td></tr></tbody></table><figure data-asset="red" data-media="image" data-caption="Historical raster exact" data-width="45"></figure><figure data-flowchart="flow"></figure><p>'+noteEnd+'</p>':'<p>Unique note body '+i+'</p>'})),
 row('terms','module','deck','Terms sequence',1),...Array.from({length:35},(_,i)=>row('term-'+i,'terms','card','TERMSEQ '+String(i).padStart(2,'0'),i,{answer:'Meaning '+i,trick:'Memory trick '+i,html:'<h3>Examples</h3>'+Array.from({length:4},(_,j)=>'<p>தமிழ் study body '+i+'/'+j+' '+('Repeated study content with enough words to exercise page breaking. '.repeat(2))+'</p>').join('')+(i===34?'<table><tbody><tr><th>Term table header</th><th>தமிழ் தலைப்பு</th></tr><tr><td>TERM-TABLE-CELL-001</td><td>தமிழ் வரி ஒன்று</td></tr></tbody></table><figure data-asset="red" data-media="image" data-caption="Last row raster exact"></figure>':'')})),
 row('concepts','module','concepts','Concept fixture',2),row('concept','concepts','concept','Concept title exact',0,{label:'Concept topic exact',trick:'Concept memory exact',answer:'Concept explanation exact',html:'<h2>Key Formula</h2><p>F = m × a தமிழ்</p><p>Concept Extra exact</p><table><tbody><tr><th>Concept table header</th><th>தமிழ் தலைப்பு</th></tr><tr><td>CONCEPT-TABLE-CELL-001</td><td>தமிழ் வரி இரண்டு</td></tr></tbody></table>'}),
 row('flows','module','flowcharts','Flow fixture',3),row('flow','flows','flowchart','Flow preview exact',0,{answer:'flowchart LR\n A[தமிழ்] --> B[Completion]',label:'Flow topic exact',trick:'Flow trick exact'}),
 row('stickies','module','stickies','Sticky fixture',4),row('sticky','stickies','note','Sticky title exact',0,{label:'Study Desktop Sticky Note v1',color:'mint',trick:'study-note-link:v1:note-0',html:'<p>'+stickyBody+'</p>'}),
 row('empty','module','notes','Empty notes fixture',5),row('trash-folder','module','folder','TRASH_FOLDER_SECRET',6,{trash:ts}),row('trash-note','trash-folder','note','TRASH_CHILD_SECRET',0,{html:'<p>TRASH_SECRET_BODY</p>'}),
 row('trashed-item','notes','note','TRASH_ITEM_SECRET',6,{trash:ts,html:'<p>TRASH_ITEM_BODY</p>'})
]
const groups={version:1,groups:[{id:'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',name:'Alias marker only',parentId:'module',shortcuts:['file:notes','system:Settings']}]}
const expectedTerms=Array.from({length:35},(_,i)=>String(i).padStart(2,'0')),required=[rootName,folder,moduleName,fileName,'5 Notes',noteTitle,noteBody,noteEnd,stickyBody,'TERMSEQ 00','TERMSEQ 34','Meaning 34','Memory trick 34','Concept title exact','Concept memory exact','F = m × a தமிழ்','Flow preview exact','Mermaid source','Completion','Table marker exact','Term table header','TERM-TABLE-CELL-001','Concept table header','CONCEPT-TABLE-CELL-001','தமிழ் வரி ஒன்று','தமிழ் வரி இரண்டு','Nested item exact','Historical raster exact','Last row raster exact','Empty notes fixture']
const forbidden=['TRASH_FOLDER_SECRET','TRASH_CHILD_SECRET','TRASH_SECRET_BODY','TRASH_ITEM_SECRET','TRASH_ITEM_BODY','javascript:alert(999)']
const btn=(scope,name)=>scope.getByRole('button',{name,exact:true})
let browser,context
try{
 browser=await chromium.launch({headless:true,...(process.env.STUDY_CHROMIUM?{executablePath:process.env.STUDY_CHROMIUM,args:['--no-sandbox','--disable-dev-shm-usage']}:{})})
 const width=Number(process.env.STUDY_WIDTH||320)
 context=await browser.newContext({viewport:{width,height:width<600?844:900},hasTouch:width<600,isMobile:width<600,acceptDownloads:true})
 const page=await context.newPage();page.setDefaultTimeout(45000)
 const errors=[],offOrigin=[],consoleErrors=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')consoleErrors.push(m.text())});page.on('request',r=>{if(/^https?:/.test(r.url())&&!r.url().startsWith(url))offOrigin.push(r.url())})
 const response=await page.goto(url);assert.ok(response?.ok());assertVercelFrameHeaders(response.headers());await page.locator('#desktop .finder-desktop[role=region]').waitFor();await page.waitForFunction(()=>document.documentElement.dataset.studyOffline==='ready'&&!!navigator.serviceWorker.controller,undefined,{timeout:120000})
 // Actual test workspace database only, with deterministic canonical raster;
 // reuse exact fixture pattern from workspace-html-export.mjs.
 await page.evaluate(async({records,groups})=>{
 const db=await new Promise((ok,bad)=>{const r=indexedDB.open('study-desktop');r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error);r.onupgradeneeded=()=>{r.transaction.abort();bad(Error('Fixture DB absent'))}})
 const canvas=document.createElement('canvas');canvas.width=32;canvas.height=32;const g=canvas.getContext('2d');g.fillStyle='#f02040';g.fillRect(0,0,32,32);const blob=await new Promise(ok=>canvas.toBlob(ok,'image/png'))
 try{await new Promise((ok,bad)=>{const tx=db.transaction(['entries','assets','preferences'],'readwrite'),prefs=tx.objectStore('preferences'),r=prefs.get('prefs');r.onsuccess=()=>prefs.put({...r.result,theme:'Light'});records.forEach(x=>tx.objectStore('entries').put(x));tx.objectStore('assets').put({id:'red',name:'fixture.png',blob});tx.oncomplete=ok;tx.onerror=()=>bad(tx.error);tx.onabort=()=>bad(tx.error)})}finally{db.close()}
 localStorage.setItem('study.desktop.app-groups.v1:study-desktop',JSON.stringify(groups))
 },{records,groups})
 const snapshot=()=>page.evaluate(async()=>{
 const db=await new Promise((ok,bad)=>{const r=indexedDB.open('study-desktop');r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error)})
 try{const get=name=>new Promise((ok,bad)=>{const r=db.transaction(name).objectStore(name).getAll();r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error)});return {entries:await get('entries'),preferences:await get('preferences'),assets:await Promise.all((await get('assets')).map(async a=>({id:a.id,name:a.name,hash:Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await a.blob.arrayBuffer())))}))),groups:localStorage.getItem('study.desktop.app-groups.v1:study-desktop')}}finally{db.close()}
 })
 const before=await snapshot();await context.setOffline(true);assert.ok((await page.reload()).fromServiceWorker());await page.waitForFunction(()=>document.documentElement.dataset.theme==='Light')
 await openDesktopActions(page);await openSettingsTile(page,tileName)
 const dialog=page.getByRole('dialog',{name:dialogName,exact:true});await dialog.waitFor()
 // No disconnected fourth choice / redundant Print.
 const choose=dialog.getByRole('combobox',{name:'Export format',exact:true})
 assert.deepEqual(await choose.locator('option').evaluateAll(nodes=>nodes.map(x=>x.value)),['pdf','png','html'])
 assert.equal(await btn(dialog,'Print').count(),0);assert.equal(await btn(dialog,'Print selectable PDF').count(),0)
 await choose.selectOption('pdf');let downloads=0;page.on('download',()=>downloads++)
 // Cancel and concurrent saved revision must fail closed. If dialog closes
 // on Start, locate global existing operation progress cancel; do not silently
 // skip if absent. This contract expects accessible busy Cancel control.
 await btn(dialog,saveName).click();await btn(page,cancelName).click();await page.getByText(/export cancelled/i).waitFor();assert.equal(downloads,0)
 await choose.selectOption('pdf');await btn(dialog,saveName).click();await dialog.getByText(/Preparing .*\d+ of \d+|Preparing .*items/i).waitFor();await page.evaluate(()=>window.dispatchEvent(new CustomEvent('study-change',{detail:{kind:'entries',parents:[],ids:['note-0'],structure:false}})));await page.getByText(/changed during (.*)?export|retry using the latest saved/i).waitFor();assert.equal(downloads,0)
 // Native staging captures only complete isolated visual export frames. Used
 // as a correspondence check to ZIP members, not a substitute for file proof.
 await page.evaluate(()=>{window.__workspaceVisualCaptures=[];new MutationObserver(recs=>{for(const rec of recs)for(const node of rec.addedNodes)if(node instanceof HTMLIFrameElement&&node.title==='Local note export')node.addEventListener('study-export-ready',()=>{const a=node.contentDocument?.querySelector('article');if(a){window.__workspaceVisualCaptures.push({text:a.textContent,height:a.getBoundingClientRect().height,images:[...a.querySelectorAll('img')].map(i=>({width:i.naturalWidth,height:i.naturalHeight,actualData:i.src.startsWith('data:')})),terms:[...a.querySelectorAll('.term-export-card .term-export-head h3')].map(x=>x.textContent)});node.contentWindow.print=()=>{throw Error('Workspace PDF must be direct, not a print dialog')}}})}).observe(document.body,{childList:true})})
 const PDFPath=join(out,'workspace.pdf'),pdfEvent=page.waitForEvent('download',{timeout:180000});await choose.selectOption('pdf');await btn(dialog,saveName).click();const pdf=await pdfEvent;assert.ok(pdf.suggestedFilename().endsWith('.pdf'));assert.equal(await pdf.failure(),null);await pdf.saveAs(PDFPath)
 const proof=await proveSemanticCollectionPdf(PDFPath,{required,forbidden,uri:'https://example.invalid/reference',minimumPages:2,image:true,exactSequence:{pattern:/TERMSEQ (\d\d)\b/g,expected:expectedTerms}})
 const extracted=norm(execFileSync('pdftotext',['-enc','UTF-8',PDFPath,'-'],{encoding:'utf8'}))
 const pathPattern=/Cyber Security\s*[›→]\s*Foundation of Cyber Security\s*[›→]\s*Module 1\s*[›→]\s*Networking\.notes/g
 assert.equal([...extracted.matchAll(pathPattern)].length,1,'Full notes path must occur once, not before every saved note')
 assert.ok(extracted.indexOf(noteEnd)<extracted.indexOf(stickyBody),'Linked Sticky must follow its note body')
 assert.equal(downloads,1)
 await page.evaluate(()=>window.__workspaceVisualCaptures=[])
 await choose.selectOption('png');const zipEvent=page.waitForEvent('download',{timeout:180000});await btn(dialog,saveName).click();const zip=await zipEvent;assert.ok(zip.suggestedFilename().endsWith('.zip'),'Large mixed workspace needs real PNG ZIP');assert.equal(await zip.failure(),null);const zipPath=join(out,'workspace-PNG-sheets.zip');await zip.saveAs(zipPath)
 // Read exact STORE UTF-8 ZIP member bytes via central/local header check
 // (same responsible contract as full-collection-export.mjs).
 const data=await readFile(zipPath),e=data.length-22;assert.equal(data.readUInt32LE(e),0x06054b50);const total=data.readUInt16LE(e+10);assert.ok(total>=2&&total<=150);let central=data.readUInt32LE(e+16),previous=-1;const members=[],unique=new Set()
 const pixelProof=[]
 for(let i=0;i<total;i++){
  assert.equal(data.readUInt32LE(central),0x02014b50);assert.equal(data.readUInt16LE(central+10),0,'PNG ZIP STORE expected')
  const n=data.readUInt16LE(central+28),local=data.readUInt32LE(central+42),nameBytes=data.subarray(central+46,central+46+n),name=new TextDecoder('utf-8',{fatal:true}).decode(nameBytes)
  assert.ok(local>previous&&name.endsWith('.png')&&n<=240&&!unique.has(name));unique.add(name);previous=local;assert.equal(data.readUInt32LE(local),0x04034b50);assert.ok(data.readUInt16LE(local+6)&0x800);assert.equal(data.readUInt16LE(local+26),n);assert.deepEqual(data.subarray(local+30,local+30+n),nameBytes);assert.equal(data.readUInt32LE(local+14),data.readUInt32LE(central+16))
  const len=data.readUInt32LE(local+18),image=data.subarray(local+30+n,local+30+n+len);assert.equal(image.length,len);assert.equal(image.subarray(0,8).toString('hex'),'89504e470d0a1a0a');const scale=verifyPngDensity(image);central+=46+n
  const pixels=await page.evaluate(async(base64)=>{const img=await createImageBitmap(new Blob([Uint8Array.from(atob(base64),x=>x.charCodeAt(0))],{type:'image/png'}));try{const c=new OffscreenCanvas(img.width,Math.min(512,img.height)),g=c.getContext('2d');let dark=0,red=0;for(let y=0;y<img.height;y+=c.height){const h=Math.min(c.height,img.height-y);g.clearRect(0,0,c.width,c.height);g.drawImage(img,0,y,img.width,h,0,0,img.width,h);const d=g.getImageData(0,0,c.width,h).data;for(let i=0;i<d.length;i+=4){if(d[i]<80&&d[i+1]<80&&d[i+2]<80)dark++;if(d[i]>200&&d[i+1]<80&&d[i+2]<110)red++}}return {dark,red,width:img.width,height:img.height}}finally{img.close()}},image.toString('base64'))
  assert.ok(pixels.dark>50,'Blank PNG member '+name);members.push({name,bytes:image.length,sha:sha(image),scale,...pixels});pixelProof.push(pixels)
 }
 assert.equal(central,e);assert.ok(pixelProof.some(p=>p.red>1000),'Authored raster pixels missing from actual PNG ZIP');assert.equal(downloads,2)
 // The visual pipeline may perform measurement frames before final sheets.
 // Match final sheet frames by actual rendered height and the capture order,
 // then require exact ordered semantic marker coverage; do not treat probe
 // frames or a download event alone as completeness.
 const captures=await page.evaluate(()=>window.__workspaceVisualCaptures),sheetCaptures=[]
 let index=captures.length-1
 for(let i=members.length-1;i>=0;i--){
  const member=members[i];while(index>=0&&Math.abs(captures[index].height-member.height/member.scale)>4)index--
  assert.ok(index>=0,'No paired measured visual frame for downloaded sheet '+member.name);sheetCaptures.unshift(captures[index--])
 }
 const joined=norm(sheetCaptures.map(c=>c.text).join(' '));const exactTitles=sheetCaptures.flatMap(c=>c.terms).map(t=>norm(t));assert.deepEqual(exactTitles,expectedTerms.map(n=>'TERMSEQ '+n),'Every term title occurs once in final staged sheet order');await writeFile(join(out,'paired-frame-proof.json'),JSON.stringify({members,sheetCaptures},null,2)+'\n')
 for(const marker of [noteTitle,noteBody,noteEnd,stickyBody,'Concept title exact','Flow preview exact','Last row raster exact','TERM-TABLE-CELL-001','CONCEPT-TABLE-CELL-001','தமிழ் வரி ஒன்று','தமிழ் வரி இரண்டு'])assert.ok(joined.includes(marker),'PNG ZIP staged sheet missing '+marker)
 assert.equal([...joined.matchAll(pathPattern)].length,1,'No repeated path per note or ZIP sheet')
 assert.ok(sheetCaptures.flatMap(c=>c.images).every(x=>x.actualData&&x.width>0&&x.height>0),'Missing self-contained staged image')
 for(const marker of forbidden)assert.ok(!joined.includes(marker))
 assert.deepEqual(await snapshot(),before);assert.deepEqual(errors,[]);assert.deepEqual(offOrigin,[])
 // Keep console errors strict; unexpected environment/service-worker warnings
 // must be investigated, not silently ignored.
 assert.deepEqual(consoleErrors,[])
 await dialog.screenshot({path:join(out,'workspace-three-format-picker.png')})
 const result={verified:true,synthetic:true,offline:true,width,pdf:{...proof,sha:sha(await readFile(PDFPath))},zip:{bytes:data.length,sha:sha(data),members},orderedTerms:35,linkedSticky:true,pathOnce:true,unchanged:true,cancelledNoPartial:true,revisionGuardNoPartial:true,pageErrors:errors.length,consoleErrors:consoleErrors.length,offOrigin:offOrigin.length}
 await writeFile(join(out,'proof.json'),JSON.stringify(result,null,2)+'\n')
 console.log('WORKSPACE_VISUAL_EXPORT_NATIVE_PASS '+JSON.stringify(result))
}finally{
 await context?.close();await browser?.close();server.closeAllConnections?.();await new Promise(ok=>server.close(ok));if(!process.env.STUDY_WORKSPACE_EXPORT_OUTPUT)await rm(out,{recursive:true,force:true})
}
