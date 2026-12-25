import {chooseVisualFormat} from './visual-export-sheet-helper.mjs'
import {portableFixture,activateVerifiedFixture} from './portable-fixture-helper.mjs'
import {collectionSearch} from '../collection-search-helper.mjs'
import {openDesktopActions,openSettingsTile,closeSettingsWindow} from '../desktop-actions-helper.mjs'
/** Synthetic actual Chromium full collection visual export gate. No user data. */
import assert from 'node:assert/strict'
import {proveSemanticCollectionPdf} from './semantic-collection-pdf-proof.mjs'
import {createServer} from 'node:http'
import {readFile,stat,writeFile,mkdir} from 'node:fs/promises'
import {resolve,join,extname} from 'node:path'
import {createRequire} from 'node:module'
import {vercelFixtureHeaders,assertVercelFrameHeaders} from './vercel-header-fixture.mjs'
const require=createRequire(import.meta.url),{chromium}=require(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const dist=resolve(process.argv[2]||'dist'),prefix='/study-desktop/'
const mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.wasm':'application/wasm','.woff2':'font/woff2','.ttf':'font/ttf'}
await stat(join(dist,'index.html'));const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://localhost'),leaf=decodeURIComponent(u.pathname.slice(prefix.length))||'index.html';if(req.method!=='GET'||!u.pathname.startsWith(prefix)||leaf.includes('/')||leaf.includes('\\')||leaf==='.'||leaf==='..'){res.writeHead(404);return res.end('not found')}const data=await readFile(join(dist,leaf));res.writeHead(200,{'Content-Type':mime[extname(leaf)]||'application/octet-stream','Cache-Control':'no-cache',...vercelFixtureHeaders(leaf)});res.end(data)}catch{if(!res.headersSent)res.writeHead(404);res.end('not found')}})
await new Promise((ok,bad)=>server.listen(0,'127.0.0.1',ok).once('error',bad));const url='http://127.0.0.1:'+server.address().port+prefix
let browser,context
const btn=(scope,name)=>scope.getByRole('button',{name,exact:true})

async function prepare(page,touch){
 await page.goto(url);await page.locator('#files').waitFor()
 const raster=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=32;c.height=32;const g=c.getContext('2d');g.fillStyle='#f02040';g.fillRect(0,0,32,32);return c.toDataURL('image/png').split(',')[1]})
 const ts=1700000000000,row=(id,parentId,type,name,fields={})=>({id,parentId,type,name,updated:ts,order:ts,...fields})
 const image='<figure data-asset="red" data-media="image" data-width="30" data-caption="QA linked raster"></figure>'
 const fixture={version:2,entries:[
 row('terms','','deck','QA Terms'),row('term-a','terms','card','Alpha term',{answer:'Exact Alpha meaning',trick:'Exact Alpha memory',html:'<p>Alpha extra</p>'}),row('term-b','terms','card','Beta term',{answer:'Exact Beta meaning தமிழ்',trick:'Exact Beta memory தமிழ்',html:'<p><strong>Beta extra தமிழ்</strong></p>'+image}),
 row('concepts','','concepts','QA Concepts'),row('concepts-long','','concepts','QA Long Concepts'),row('concept-long','concepts-long','concept','Long concept',{label:'Long topic',trick:'Long memory',html:Array.from({length:85},(_,i)=>'<p>Long content தமிழ் '+i+'</p>').join('')}),row('concept-a','concepts','concept','Alpha concept',{label:'',trick:'Alpha concept memory',html:'<p>Alpha concept extra</p>'}),row('concept-b','concepts','concept','Beta concept',{label:'Networking தமிழ்',answer:'Beta concept explanation தமிழ்',trick:'Beta concept memory தமிழ்',html:'<p><em>Beta concept extra தமிழ்</em></p><table><tbody><tr><td>QA table</td></tr></tbody></table><pre><code>QA code</code></pre><p><a href="https://example.invalid/qa" rel="noopener noreferrer" target="_blank">QA link</a></p>'+image})],
 prefs:{id:'prefs',theme:'Light',wall:'Lake',custom:'',size:74,gap:12,opacity:94,reduce:true,view:'grid',sort:'Manual',migrated:true},progress:[],positions:[],history:[],assets:[{id:'red',name:'qa-red.png',mime:'image/png',data:raster}]}
 await openDesktopActions(page);await openSettingsTile(page,'Backup & Restore')
 const backup=page.getByRole('dialog',{name:'Backups & storage'});await backup.waitFor();const pick=page.waitForEvent('filechooser');await btn(backup,'Import Study Desktop backup').click();await (await pick).setFiles(await portableFixture(fixture,'card-menu.json'))
 await activateVerifiedFixture(page);await btn(page,'QA Terms.terms — Terms File').waitFor()
 await page.evaluate(()=>{window.__cardExports=[];new MutationObserver(records=>{for(const r of records)for(const n of r.addedNodes)if(n instanceof HTMLIFrameElement&&n.title==='Local note export')n.addEventListener('study-export-ready',()=>{const a=n.contentDocument?.querySelector('article');if(!a)return;const collect=()=>{const d=n.contentDocument,w=n.contentWindow;if(!d?.documentElement||!w)return;const style=e=>{const cs=w.getComputedStyle(e);return {bg:cs.backgroundColor,ink:cs.color,border:cs.borderInlineStartColor}},memory=a.querySelector('.concept-export-memory');window.__cardExports.push({text:a.textContent,classes:a.className,headings:[...a.querySelectorAll('h1,h3')].map(x=>x.textContent),memory:[...a.querySelectorAll('.concept-export-memory')].map(x=>x.textContent),topic:[...a.querySelectorAll('.concept-export-topic')].map(x=>x.textContent),meta:a.querySelectorAll('.meta').length,italic:a.querySelector('em')?.textContent,table:a.querySelector('td')?.textContent,code:a.querySelector('code')?.textContent,link:a.querySelector('a')?.getAttribute('href'),images:[...a.querySelectorAll('img')].map(i=>({src:i.getAttribute('src'),width:i.naturalWidth})),paper:style(a),hook:memory?style(memory):null,csp:d.querySelector('meta[http-equiv="Content-Security-Policy"]').content,html:d.documentElement.outerHTML})};setTimeout(collect,0);n.contentWindow.print=()=>{collect();n.contentWindow.dispatchEvent(new Event('afterprint'))}},true)}).observe(document.body,{childList:true})})
}
const active=(page,id)=>page.locator('.window.active:not([hidden])[data-entry-id="'+id+'"]')
const menu=(page,name)=>page.getByRole('menu',{name:'Actions for '+name,exact:true})
const item=(m,name)=>m.getByRole('menuitem',{name,exact:true})
const contrast=(a,b)=>{const lum=s=>s.match(/\d+/g).slice(0,3).map(Number).map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((sum,v,i)=>sum+v*[.2126,.7152,.0722][i],0);const x=lum(a),y=lum(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05)}
function verify(c,single){
 assert.ok(c.classes.includes('concept-export')&&c.classes.includes('note-export-themed'));assert.equal(c.meta,0)
 for(const token of ['Beta concept memory தமிழ்','Beta concept explanation தமிழ்','Beta concept extra தமிழ்','Networking தமிழ்','QA table','QA code','QA link'])assert.ok(c.text.includes(token),token)
 assert.ok(!/Memory Trick:|Topic:|Updated:|Explanation:|Full file|saved entries|No topic/.test(c.text));assert.equal(c.topic.length,1);assert.deepEqual(c.topic,['Networking தமிழ்'])
 assert.equal(c.italic,'Beta concept extra தமிழ்');assert.equal(c.table,'QA table');assert.equal(c.code,'QA code');assert.equal(c.link,'https://example.invalid/qa');assert.ok(c.images.some(i=>i.src.startsWith('data:image/png')&&i.width===32));assert.match(c.csp,/default-src 'none'/)
 assert.ok(contrast(c.paper.ink,c.paper.bg)>=4.5);assert.ok(contrast(c.hook.ink,c.hook.bg)>=4.5);assert.notEqual(c.hook.border,c.hook.bg)
 if(single){assert.deepEqual(c.memory,['Beta concept memory தமிழ்']);assert.ok(!c.text.includes('Alpha concept'));assert.deepEqual(c.headings,['Beta concept'])}else{assert.equal(c.memory.length,2);assert.ok(c.text.includes('Alpha concept memory'));assert.ok(c.headings.includes('Alpha concept')&&c.headings.includes('Beta concept'))}
}
async function snapshot(page){return page.evaluate(async()=>{
 const raw=localStorage.getItem('study.desktop.active-library.v1'),db=await new Promise((ok,bad)=>{const r=indexedDB.open(raw?JSON.parse(raw).active.name:'study-desktop');r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error);r.onupgradeneeded=()=>{r.transaction.abort();bad(Error('Expected existing disposable DB'))}})
 try{const read=store=>new Promise((ok,bad)=>{const r=db.transaction(store,'readonly').objectStore(store).getAll();r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error)}),rows=await read('entries'),assets=await read('assets');return {raw,rows:rows.sort((a,b)=>a.id.localeCompare(b.id)),assets:await Promise.all(assets.map(async({blob,...rest})=>({...rest,sha:Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer()))).map(n=>n.toString(16).padStart(2,'0')).join('')})))}}finally{db.close()}
})}
try{
 browser=await chromium.launch({headless:true});context=await browser.newContext({viewport:{width:1280,height:800},acceptDownloads:true});const page=await context.newPage();page.setDefaultTimeout(45000);await prepare(page,false);const savedBefore=await snapshot(page)
 const errors=[],offOrigin=[];page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(/^https?:/.test(r.url())&&!r.url().startsWith(url))offOrigin.push(r.url())})
 const results=[];const screenshotDir=process.env.STUDY_CONCEPT_EXPORT_EVIDENCE;if(screenshotDir)await mkdir(screenshotDir,{recursive:true})
 const themeCases=process.env.STUDY_CONCEPT_THEMES?.split('|')??['Light','Dark','Focus','Retro','Sketch','Notebook','Index Cards','System','Glassmorphism Light','Glassmorphism Dark','Bubble Glass','Sepia'];assert.ok(themeCases.length>0)
 for(const theme of themeCases){
  await openDesktopActions(page);await openSettingsTile(page,'Themes');const d=page.getByRole('dialog',{name:'Themes'}),radio=d.getByRole('radio',{name:theme+' theme',exact:true})
  assert.equal(await radio.count(),1,'Missing current theme '+theme)
  await radio.check();await btn(d,'Apply').click();await d.waitFor({state:'hidden'});await closeSettingsWindow(page)
  await btn(page,'QA Concepts.concept — Concept File').dblclick();const win=active(page,'concepts');await win.waitFor();await page.evaluate(()=>window.__cardExports=[])
  const exportButton=win.getByRole('button',{name:/^Export( collection)?$/});await exportButton.click();await chooseVisualFormat(page.getByRole('dialog',{name:'Export collection'}),'print');await page.waitForFunction(()=>window.__cardExports.some(c=>c.images?.some(i=>i.width===32)))
  const full=await page.evaluate(()=>window.__cardExports.find(c=>c.images?.some(i=>i.width===32)));verify(full,false)
  const concept=win.locator('[data-card-id="concept-b"]');assert.ok((await concept.innerText()).includes('Memory trick'),'live card labels must remain');await page.evaluate(()=>window.__cardExports=[])
  await concept.click({button:'right'});let m=menu(page,'Beta concept');await m.waitFor();await item(m,'Print selectable PDF').click();await page.waitForFunction(()=>window.__cardExports.some(c=>c.images?.some(i=>i.width===32)))
  const selected=await page.evaluate(()=>window.__cardExports.find(c=>c.images?.some(i=>i.width===32)));verify(selected,true)
  const captures=[]
  for(const single of [false,true]){
   await page.evaluate(()=>window.__cardExports=[]);const downloadPromise=page.waitForEvent('download');if(single){await concept.click({button:'right'});m=menu(page,'Beta concept');await m.waitFor();await item(m,'Save as PNG').click()}else{await exportButton.click();await chooseVisualFormat(page.getByRole('dialog',{name:'Export collection'}),'png')}
   const download=await downloadPromise,bytes=await readFile(await download.path());assert.equal(bytes.subarray(0,8).toString('hex'),'89504e470d0a1a0a')
   const expected=single?selected:full;const pixels=await page.evaluate(async({base64,paper,ink})=>{const b=await createImageBitmap(new Blob([Uint8Array.from(atob(base64),v=>v.charCodeAt(0))],{type:'image/png'}));const c=new OffscreenCanvas(b.width,b.height),ctx=c.getContext('2d');ctx.drawImage(b,0,0);const d=ctx.getImageData(0,0,c.width,c.height).data,expected=paper.match(/\d+/g).slice(0,3).map(Number),fg=ink.match(/\d+/g).slice(0,3).map(Number);let back=0,text=0,red=0;for(let i=0;i<d.length;i+=4){const delta=x=>Math.max(...x.map((v,j)=>Math.abs(v-d[i+j])));if(delta(expected)<10)back++;if(delta(fg)<32)text++;if(d[i]>210&&d[i+1]<80&&d[i+2]<100)red++}return {width:b.width,height:b.height,back,text,red}},{base64:bytes.toString('base64'),paper:expected.paper.bg,ink:expected.paper.ink});assert.ok(pixels.back>1000&&pixels.text>100&&pixels.red>1000);captures.push({single,bytes:bytes.length,pixels});if(screenshotDir)await writeFile(join(screenshotDir,theme.replaceAll(' ','-')+'-'+(single?'selected':'full')+'.png'),bytes)
  }
  for(const single of [false,true]){
   const dl=page.waitForEvent('download');if(single){await concept.click({button:'right'});m=menu(page,'Beta concept');await m.waitFor();await item(m,'Save as PDF').click()}else{await exportButton.click();await chooseVisualFormat(page.getByRole('dialog',{name:'Export collection'}),'pdf')}
   const file=await dl,bytes=await readFile(await file.path()),expected=single?selected:full
   const required=['Beta concept','Networking தமிழ்','Beta concept memory தமிழ்','Beta concept explanation தமிழ்','Beta concept extra தமிழ்','QA table','QA code','QA link','QA linked raster'];if(!single)required.push('Alpha concept','Alpha concept memory','Alpha concept extra')
   const forbidden=['Memory Trick:','Topic:','Updated:','Explanation:','Full file','saved entries','No topic'];if(single)forbidden.push('Alpha concept')
   const actual=await proveSemanticCollectionPdf(await file.path(),{required,forbidden,uri:'https://example.invalid/qa',imageWidthRatio:[.22,.30],ink:expected.paper.ink,paper:expected.paper.bg,hook:expected.hook.bg,keepTogether:[['Beta concept','Networking தமிழ்','Beta concept memory தமிழ்'],...(single?[]:[['Alpha concept','Alpha concept memory','Alpha concept extra']])],ordered:[...(single?[]:['Alpha concept','Alpha concept memory','Alpha concept extra']),'Beta concept','Networking தமிழ்','Beta concept memory தமிழ்','Beta concept explanation தமிழ்','Beta concept extra தமிழ்','QA table','QA code','QA link']});captures.push({single,...actual});if(screenshotDir)await writeFile(join(screenshotDir,theme.replaceAll(' ','-')+'-'+(single?'selected':'full')+'.pdf'),bytes)
  }
  results.push({theme,paper:full.paper,hook:full.hook,contrast:contrast(full.paper.ink,full.paper.bg),captures});await win.locator('header button[aria-label="Close window"]:visible').click();await win.waitFor({state:'hidden'})
 }
 await btn(page,'QA Long Concepts.concept — Concept File').dblclick();const long=active(page,'concepts-long');await long.waitFor();await page.evaluate(()=>window.__cardExports=[])
 for(const single of [false,true]){const dl=page.waitForEvent('download');if(single){await long.locator('[data-card-id="concept-long"]').click({button:'right'});const m=menu(page,'Long concept');await m.waitFor();await item(m,'Save as PDF').click()}else{await long.getByRole('button',{name:/^Export( collection)?$/}).click();await chooseVisualFormat(page.getByRole('dialog',{name:'Export collection'}),'pdf')}const d=await dl,bytes=await readFile(await d.path()),required=['Long concept','Long topic','Long memory',...Array.from({length:85},(_,i)=>'Long content தமிழ் '+i)],actual=await proveSemanticCollectionPdf(await d.path(),{required,forbidden:['QA Long Concepts','Full file','saved entries'],image:false,minimumPages:2,exactSequence:{pattern:/Long content தமிழ் (\d+)\b/g,expected:Array.from({length:85},(_,i)=>String(i))}});console.log('CONCEPT_LONG_PDF '+JSON.stringify({single,...actual}));if(screenshotDir)await writeFile(join(screenshotDir,'long-'+(single?'selected':'full')+'.pdf'),bytes)}
 assert.deepEqual(await snapshot(page),savedBefore);assert.deepEqual(errors,[]);assert.deepEqual(offOrigin,[]);assert.equal(results.length,themeCases.length);if(!process.env.STUDY_CONCEPT_THEMES)assert.equal(results.length,12);console.log('CONCEPT_CLEAN_EXPORT_PASS '+JSON.stringify(results))
}finally{await context?.close();await browser?.close();server.closeAllConnections?.();await new Promise(ok=>server.close(ok))}
