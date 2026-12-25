/** Native committed Terms exports: arbitrary explicit rich headings/custom
 * strong labels are separate boxes, while ordinary unlabelled prose remains
 * grouped. Full-file exports never depend on the visible page/filter. */
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile,stat,mkdir,mkdtemp,rm} from 'node:fs/promises'
import {resolve,join,extname} from 'node:path'
import {tmpdir} from 'node:os'
import {pathToFileURL} from 'node:url'
import {createRequire} from 'node:module'
import {chooseVisualFormat} from './visual-export-sheet-helper.mjs'
import {collectionSearch} from '../collection-search-helper.mjs'
import {proveSemanticCollectionPdf} from './semantic-collection-pdf-proof.mjs'
import {verifyPngDensity} from './png-density-proof.mjs'
const require=createRequire(import.meta.url),{chromium}=require(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const dist=resolve(process.argv[2]||'dist'),prefix='/study-desktop/',mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.wasm':'application/wasm','.woff2':'font/woff2','.ttf':'font/ttf','.bin':'application/octet-stream'}
await stat(join(dist,'index.html'));const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://localhost'),leaf=decodeURIComponent(u.pathname.slice(prefix.length))||'index.html';if(req.method!=='GET'||!u.pathname.startsWith(prefix)||leaf.includes('/')||leaf.includes('\\')||leaf==='.'||leaf==='..')throw Error();const data=await readFile(join(dist,leaf));res.writeHead(200,{'Content-Type':mime[extname(leaf)]||'application/octet-stream','Cache-Control':'no-cache'});res.end(data)}catch{res.writeHead(404);res.end()}})
await new Promise((ok,bad)=>server.listen(0,'127.0.0.1',ok).once('error',bad));const url='http://127.0.0.1:'+server.address().port+prefix
const keep=process.env.STUDY_ARBITRARY_EXTRA_ARTIFACTS,output=keep?resolve(keep):await mkdtemp(join(tmpdir(),'study-extra-boxes-'));await mkdir(output,{recursive:true})
const btn=(s,n)=>s.getByRole('button',{name:n,exact:true}),ts=1700000000000,row=(id,parentId,type,name,fields={})=>({id,parentId,type,name,updated:ts,order:ts,...fields})
const customHtml='<p>Definition-free opening prose</p><p>Normal prose: this colon is part of a sentence.</p><p><strong>Tamil Meaning:</strong> தமிழ் பொருள்</p><p><strong>Tamil Explanation:</strong> தமிழ் விளக்கம் முழுமையாக</p><p><strong>Formula:</strong> F = m × a</p><p><strong>SI Unit:</strong> N</p><h2>Why it matters</h2><p>Reason first தமிழ்</p><p>Reason second <a href="https://example.invalid/reference">reference</a></p><p><strong>Custom use:</strong> Use first example</p><p><strong>Emphasis only</strong> continues within the same authored group.</p><p>Another use detail.</p><h4>பயிற்சி குறிப்பு</h4><p>தமிழ் பயிற்சி first</p><p>Second exercise still belongs here.</p><p><strong>Own criterion</strong>: Exact criterion.</p><p>Criterion context unlabelled.</p>'
// Leading unlabelled text remains one ordinary Extra group.
const filler=Array.from({length:31},(_,i)=>row('r-'+i,'terms','card','Filler '+String(i).padStart(2,'0'),{updated:ts+i,answer:'Filler meaning '+i,trick:'Filler memory '+i,html:'<h3>Independent heading '+i+'</h3>'+Array.from({length:12},(_,j)=>'<p>Filler paragraph '+i+' / '+j+' தமிழ்</p>').join('')}))
const rows=[row('terms','','deck','Arbitrary groups practice'),row('main','terms','card','Exact custom term',{updated:ts+100,answer:'Actual primary meaning',trick:'Actual memory hook',html:customHtml}),...filler]
async function snapshot(page){return page.evaluate(async()=>{const pointer=JSON.parse(localStorage.getItem('study.desktop.active-library.v1')||'null'),db=await new Promise((ok,bad)=>{const r=indexedDB.open(pointer?.active.name||'study-desktop');r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error)});try{return await new Promise((ok,bad)=>{const r=db.transaction('entries','readonly').objectStore('entries').getAll();r.onsuccess=()=>ok(r.result.sort((a,b)=>a.id.localeCompare(b.id)));r.onerror=()=>bad(r.error)})}finally{db.close()}})}
const texts=['Why it matters','Reason first தமிழ்','Reason second reference','Custom use: Use first example','Emphasis only continues within the same authored group.','Another use detail.','பயிற்சி குறிப்பு','தமிழ் பயிற்சி first','Second exercise still belongs here.','Own criterion: Exact criterion.','Criterion context unlabelled.']
function checkGroups(groups){
 const find=s=>groups.filter(g=>g.text.startsWith(s))
 const a=find('Why it matters');assert.equal(a.length,1);assert.ok(a[0].text.includes('Reason first தமிழ்')&&a[0].text.includes('Reason second reference'));assert.equal(a[0].children,3);assert.ok(a[0].link==='https://example.invalid/reference')
 const b=find('Custom use:');assert.equal(b.length,1);assert.ok(b[0].text.includes('Emphasis only continues within the same authored group.')&&b[0].text.includes('Another use detail.'));assert.equal(b[0].children,3)
 const c=find('பயிற்சி குறிப்பு');assert.equal(c.length,1);assert.ok(c[0].text.includes('தமிழ் பயிற்சி first')&&c[0].text.includes('Second exercise still belongs here.'));assert.equal(c[0].children,3)
 const d=find('Own criterion:');assert.equal(d.length,1);assert.ok(d[0].text.includes('Criterion context unlabelled.'));assert.equal(d[0].children,2)
 for(const g of [a[0],b[0],c[0],d[0]])assert.ok(parseFloat(g.radius)>=8&&parseFloat(g.border)>=1&&g.bg!=='rgba(0, 0, 0, 0)',JSON.stringify(g))
 // Plain prose is not split at an unmarked colon and all blocks appear once.
 assert.ok(groups.some(g=>g.text.includes('Definition-free opening prose')&&g.text.includes('Normal prose: this colon is part of a sentence.')))
}
const browser=await chromium.launch({headless:true});let context
try{
 context=await browser.newContext({viewport:{width:1280,height:800},acceptDownloads:true,reducedMotion:'reduce'});const page=await context.newPage(),errors=[],external=[]
 page.setDefaultTimeout(120000);page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(/^https?:/.test(r.url())&&!r.url().startsWith(url))external.push(r.url())})
 await page.goto(url);await page.locator('#desktop .finder-desktop').waitFor();await page.waitForFunction(()=>document.documentElement.dataset.studyOffline==='ready'&&!!navigator.serviceWorker.controller)
 await page.evaluate(async rows=>{const db=await new Promise((ok,bad)=>{const r=indexedDB.open('study-desktop');r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error)});try{await new Promise((ok,bad)=>{const tx=db.transaction(['entries','preferences'],'readwrite'),pref=tx.objectStore('preferences'),r=pref.get('prefs');r.onsuccess=()=>pref.put({...r.result,theme:'Dark'});rows.forEach(row=>tx.objectStore('entries').put(row));tx.oncomplete=ok;tx.onerror=()=>bad(tx.error)})}finally{db.close()}},rows)
 const before=await snapshot(page);await context.setOffline(true);assert.ok((await page.reload()).fromServiceWorker());await btn(page,'Arbitrary groups practice.terms — Terms File').dblclick();const win=page.locator('.window.active:not([hidden])[data-entry-id=terms]'),main=win.locator('[data-card-id=main]');await main.waitFor()
 // Live grouping deliberately retains its established behavior; export-only
 // custom grouping must not change read-mode/source data.
 const live=await main.locator('.term-extra-details .term-study-group').count();assert.equal(live,2,'Live grouping untouched')
 await (await collectionSearch(win,'Search terms')).fill('Exact custom term');await win.getByRole('switch',{name:'Flashcard mode'}).check();await btn(win,'Tap here to flip Exact custom term').click()
 await page.evaluate(()=>{window.__caps=[];new MutationObserver(records=>{for(const r of records)for(const n of r.addedNodes)if(n instanceof HTMLIFrameElement&&n.title==='Local note export')n.addEventListener('study-export-ready',()=>{const d=n.contentDocument,a=d.querySelector('article.term-export');if(!a)return;const cards=[...a.querySelectorAll(':scope>.term-export-card')];const row=cards.find(c=>c.querySelector('.term-export-head h3')?.textContent==='Exact custom term');const style=e=>{const cs=d.defaultView.getComputedStyle(e);return {text:e.querySelector('.term-study-group')?.textContent??e.textContent,children:e.querySelector('.term-study-group')?.children.length??0,link:e.querySelector('a')?.getAttribute('href'),radius:cs.borderRadius,border:cs.borderWidth,bg:cs.backgroundColor}};window.__caps.push({height:a.getBoundingClientRect().height,names:cards.map(c=>c.querySelector('.term-export-head h3')?.textContent),text:a.textContent,groups:row?[...row.querySelectorAll(':scope>.term-export-extra-block')].map(style):[]})})}).observe(document.body,{childList:true})})
 const exportButton=btn(win,'Export');const paths={}
 for(const format of ['pdf','png','html']){
  await page.evaluate(()=>window.__caps=[]);const event=page.waitForEvent('download',{timeout:180000});await exportButton.click();const sheet=page.getByRole('dialog',{name:'Export collection'});assert.equal(await sheet.getByRole('combobox',{name:'Export scope'}).count(),0);assert.deepEqual(await sheet.getByRole('combobox',{name:'Export format'}).locator('option').allTextContents(),['PDF','PNG','HTML']);await chooseVisualFormat(sheet,format);const download=await event
  assert.equal(await download.failure(),null);const path=await download.path(),bytes=await readFile(path);if(output){const name='all.'+(format==='png'&&download.suggestedFilename().endsWith('.zip')?'zip':format);paths[format]=join(output,name);await download.saveAs(paths[format])}else paths[format]=path
  if(format==='pdf'){
   assert.ok(download.suggestedFilename().endsWith('.pdf'))
   const cap=await page.evaluate(()=>window.__caps.find(c=>c.names.length===32));assert.ok(cap);checkGroups(cap.groups)
   const actual=await proveSemanticCollectionPdf(path,{required:['Exact custom term','தமிழ் பொருள்','தமிழ் விளக்கம் முழுமையாக','Actual primary meaning','Actual memory hook','F = m × a','Definition-free opening prose','Normal prose: this colon is part of a sentence.',...texts,...filler.map(r=>r.name)],uri:'https://example.invalid/reference',image:false,minimumPages:2,ordered:['Exact custom term','Tamil Meaning','Actual primary meaning','Actual memory hook','Why it matters','Reason first தமிழ்','Reason second reference','Custom use: Use first example','Emphasis only continues within the same authored group.','பயிற்சி குறிப்பு','Own criterion: Exact criterion.',...filler.map(r=>r.name).reverse()],exactSequence:{pattern:/Filler paragraph (\d+ \/ \d+) தமிழ்/g,expected:Array.from({length:31},(_,i)=>Array.from({length:12},(_,j)=>(30-i)+' / '+j)).flat()}})
   console.log('CUSTOM_TERMS_PDF '+JSON.stringify({rows:32,...actual}))
  }else if(format==='png'){
   const caps=await page.evaluate(()=>window.__caps),complete=caps.find(c=>c.names.length===32);assert.ok(complete);checkGroups(complete.groups)
   if(download.suggestedFilename().endsWith('.zip')){let offset=0,count=0;const names=[];while(bytes.readUInt32LE(offset)===0x04034b50){const size=bytes.readUInt32LE(offset+18),n=bytes.readUInt16LE(offset+26),extra=bytes.readUInt16LE(offset+28),start=offset+30+n+extra,png=bytes.subarray(start,start+size);assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a');verifyPngDensity(png);assert.ok(png.readUInt32BE(20)<=12000);names.push(bytes.subarray(offset+30,offset+30+n).toString('utf8'));count++;offset=start+size}assert.ok(count>=2);assert.equal(new Set(names).size,count);const actual=caps.filter(c=>c.height<=12000);assert.equal(new Set(actual.flatMap(c=>c.names.filter(Boolean))).size,32);console.log('CUSTOM_TERMS_PNG '+JSON.stringify({sheets:count,bytes:bytes.length,rows:32}))}
   else {assert.equal(bytes.subarray(0,8).toString('hex'),'89504e470d0a1a0a');verifyPngDensity(bytes);console.log('CUSTOM_TERMS_PNG '+JSON.stringify({sheets:1,bytes:bytes.length,rows:32}))}
  }else{
   assert.ok(download.suggestedFilename().endsWith('.html'));const reader=await context.newPage(),requests=[];reader.on('request',r=>{if(/^https?:/.test(r.url()))requests.push(r.url())});await reader.goto(pathToFileURL(paths.html).href);await reader.waitForFunction(()=>document.documentElement.dataset.readerReady==='true')
   assert.equal(await reader.locator('.read-card[data-kind=terms]').count(),32);const card=reader.locator('.read-card[data-kind=terms]').filter({has:reader.getByRole('heading',{name:'Exact custom term',exact:true})});assert.equal(await card.count(),1)
   const groups=await card.locator('.term-export-card>.term-export-extra-block').evaluateAll(nodes=>nodes.map(e=>{const cs=getComputedStyle(e),g=e.querySelector('.term-study-group');return {text:g?.textContent??e.textContent,children:g?.children.length??0,link:e.querySelector('a')?.getAttribute('href'),radius:cs.borderRadius,border:cs.borderWidth,bg:cs.backgroundColor}}));checkGroups(groups)
   for(const width of [1280,390]){await reader.setViewportSize({width,height:844});assert.equal(await reader.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);if(output)await card.screenshot({path:join(output,'custom-html-'+width+'.png')})}
   assert.deepEqual(requests,[]);await reader.close();console.log('CUSTOM_TERMS_HTML '+JSON.stringify({rows:32,bytes:bytes.length,customGroups:4,offline:true}))
  }
 }
 assert.deepEqual(await snapshot(page),before);assert.deepEqual(errors,[]);assert.deepEqual(external,[]);console.log('CUSTOM_TERMS_EXPORT_PASS')
}finally{await context?.close();await browser.close();server.closeAllConnections?.();await new Promise(ok=>server.close(ok));if(!keep)await rm(output,{recursive:true,force:true})}
