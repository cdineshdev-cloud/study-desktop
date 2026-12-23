import {openDesktopActions} from '../desktop-actions-helper.mjs'
/** Synthetic actual Chromium full collection visual export gate. No user data. */
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile,stat} from 'node:fs/promises'
import {resolve,join,extname} from 'node:path'
import {createRequire} from 'node:module'
import {vercelFixtureHeaders,assertVercelFrameHeaders} from './vercel-header-fixture.mjs'
const require=createRequire(import.meta.url),{chromium}=require(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const dist=resolve(process.argv[2]||'dist'),prefix='/study-desktop/'
const mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.wasm':'application/wasm','.woff2':'font/woff2'}
await stat(join(dist,'index.html'));const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://localhost'),leaf=decodeURIComponent(u.pathname.slice(prefix.length))||'index.html';if(req.method!=='GET'||!u.pathname.startsWith(prefix)||leaf.includes('/')||leaf.includes('\\')||leaf==='.'||leaf==='..'){res.writeHead(404);return res.end('not found')}const data=await readFile(join(dist,leaf));res.writeHead(200,{'Content-Type':mime[extname(leaf)]||'application/octet-stream','Cache-Control':'no-cache',...vercelFixtureHeaders(leaf)});res.end(data)}catch{if(!res.headersSent)res.writeHead(404);res.end('not found')}})
await new Promise((ok,bad)=>server.listen(0,'127.0.0.1',ok).once('error',bad));const url='http://127.0.0.1:'+server.address().port+prefix
let browser,context
const btn=(scope,name)=>scope.getByRole('button',{name,exact:true})
try{
 browser=await chromium.launch({headless:true});context=await browser.newContext({viewport:{width:1280,height:800},acceptDownloads:true});const page=await context.newPage();page.setDefaultTimeout(45000)
 const offOrigin=[],errors=[];page.on('request',r=>{if(/^https?:/.test(r.url())&&!r.url().startsWith(url))offOrigin.push(r.url())});page.on('pageerror',e=>errors.push(e.message))
 const response=await page.goto(url);assert.ok(response?.ok());assertVercelFrameHeaders(response.headers());await page.locator('#desktop .finder-desktop[role="region"]').waitFor()
 await page.waitForFunction(()=>document.documentElement.dataset.studyOffline==='ready'&&!!navigator.serviceWorker.controller,undefined,{timeout:120000})
 await context.setOffline(true)
 const offline=await page.reload();assert.ok(offline?.ok()&&offline.fromServiceWorker());assertVercelFrameHeaders(offline.headers());await page.locator('#desktop .finder-desktop[role="region"]').waitFor()
 const red=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=32;c.height=32;const g=c.getContext('2d');g.fillStyle='#f02040';g.fillRect(0,0,32,32);return c.toDataURL('image/png').split(',')[1]})
 const ts=1700000000000,row=(id,parentId,type,name,fields={})=>({id,parentId,type,name,updated:ts,order:ts,...fields})
 const fixture={version:2,entries:[
 row('terms','','deck','Full Terms'),...Array.from({length:35},(_,i)=>row('term-'+i,'terms','card','Word '+i,{updated:ts+i,answer:'Meaning '+i,trick:'Memory '+i,html:'<p>Extra '+i+' தமிழ்</p>'+(i===0?'<figure data-asset="red" data-media="image" data-caption="Last term raster"></figure>':'')})),
 row('notes','','notes','Full Notes'),row('note-a','notes','note','Note Alpha',{html:'<p>Alpha தமிழ்</p>'}),row('note-b','notes','note','Note Beta',{html:'<p>Beta content</p>'}),
 row('stickies','','stickies','Full Stickies'),row('sticky-a','stickies','note','Linked Sticky',{label:'Study Desktop Sticky Note v1',trick:'study-note-link:v1:note-b',color:'yellow',html:'<p>Linked sticky Tamil reminder</p>'}),row('sticky-b','stickies','note','Standalone Sticky',{label:'Study Desktop Sticky Note v1',color:'blue',html:'<p>Standalone content</p>'}),
 row('concepts','','concepts','Full Concepts'),row('concept-a','concepts','concept','Concept Alpha',{label:'Topic',trick:'Concept Hook',html:'<p>Concept Extra</p>'}),
 row('flows','','flowcharts','Full Flows'),row('flow-a','flows','flowchart','Flow Alpha',{answer:'flowchart LR\n A[தமிழ்] --> B[Completion]'})],
 prefs:{id:'prefs',theme:'Light',wall:'Lake',custom:'',size:74,gap:12,opacity:94,reduce:true,view:'grid',sort:'Manual',migrated:true},progress:[],positions:[],history:[],assets:[{id:'red',name:'legacy-red.png',mime:'image/png',data:red}]}
 // Current legacy JSON format uses the exact existing exported asset shape.
 // Seed on a fresh disposable origin through the actual restore UI.
 await openDesktopActions(page);await page.getByRole('menuitem',{name:'Backup & Restore',exact:true}).click()
 const backup=page.getByRole('dialog',{name:'Backups & storage'}),chooser=page.waitForEvent('filechooser');await btn(backup,'Import JSON backup').click();await (await chooser).setFiles({name:'full-export.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(fixture))})
 const replace=page.getByRole('dialog',{name:'Replace this desktop?'});await replace.waitFor();await btn(replace,'Replace').click();await btn(page,'Full Terms.terms — Terms File').waitFor()
 await page.evaluate(()=>{window.__printCapture=null;new MutationObserver(records=>{for(const record of records)for(const node of record.addedNodes)if(node instanceof HTMLIFrameElement&&node.title==='Local note export'){node.addEventListener('load',()=>{node.contentWindow.print=()=>{const doc=node.contentDocument;window.__printCapture={text:doc.body.textContent,rows:doc.querySelectorAll('.collection-export-row').length,images:[...doc.images].map(i=>({src:i.src,naturalWidth:i.naturalWidth})),articleHeight:doc.querySelector('article')?.getBoundingClientRect().height,csp:doc.querySelector('meta[http-equiv="Content-Security-Policy"]').content};node.contentWindow.dispatchEvent(new Event('afterprint'))}},true)}}).observe(document.body,{childList:true})})
 const cases=[['terms','Full Terms.terms — Terms File',35,['Word 0','Word 34','Meaning 0','Memory 34','Extra 0']],['notes','Full Notes.notes — Notes File',2,['Note Alpha','Note Beta','Linked sticky Tamil reminder']],['stickies','Full Stickies.sticky — Sticky File',2,['Linked Sticky','Standalone Sticky','Note Beta']],['concepts','Full Concepts.concept — Concept File',1,['Concept Alpha','Concept Hook','Concept Extra']],['flows','Full Flows.flowchart — Flowchart File',1,['Flow Alpha','Completion']]]
 for(const [id,label,count,texts] of cases){
  const tile=btn(page,label);await tile.dblclick();const win=page.locator('.window.active:not([hidden])[data-entry-id='+JSON.stringify(id)+']');await win.waitFor()
  if(id==='terms'){await win.getByRole('searchbox',{name:'Search terms'}).fill('Word 34');await win.getByRole('switch',{name:'Flashcard mode'}).check();await btn(win,'Tap here to flip Word 34').click()}
  await page.evaluate(()=>window.__printCapture=null)
  await btn(win,'Export collection').click();await btn(page.getByRole('dialog',{name:'Export collection'}),'Export PDF').click()
  await page.waitForFunction(()=>!!window.__printCapture);const printed=await page.evaluate(()=>window.__printCapture)
  assert.equal(printed.rows,count,id+' PDF preparation row count');for(const txt of texts)assert.ok(printed.text.includes(txt),id+' missing '+txt)
  assert.match(printed.csp,/default-src 'none'/)
  if(id==='terms'){assert.equal(printed.images.length,1);assert.equal(printed.images[0].naturalWidth,32)}
  if(id==='flows')assert.ok(printed.images.some(x=>x.naturalWidth>0),'Missing rendered diagram')
  const dl=page.waitForEvent('download');await btn(win,'Export collection').click();await btn(page.getByRole('dialog',{name:'Export collection'}),'Export PNG').click()
  const download=await dl,bytes=await readFile(await download.path());assert.ok(download.suggestedFilename().endsWith('.png'));assert.equal(bytes.subarray(0,8).toString('hex'),'89504e470d0a1a0a');assert.equal(bytes.readUInt32BE(16),800);assert.ok(bytes.readUInt32BE(20)>=printed.articleHeight-2,id+' PNG height cropped')
  const pixels=await page.evaluate(async base64=>{const img=await createImageBitmap(new Blob([Uint8Array.from(atob(base64),x=>x.charCodeAt(0))],{type:'image/png'}));const c=new OffscreenCanvas(img.width,img.height),ctx=c.getContext('2d');ctx.drawImage(img,0,0);const data=ctx.getImageData(0,0,img.width,img.height).data;let dark=0,lastRed=0;for(let i=0;i<data.length;i+=4){if(data[i]<80&&data[i+1]<80&&data[i+2]<80)dark++;if(i/(4*img.width)>img.height/2&&data[i]>200&&data[i+1]<80&&data[i+2]<110)lastRed++}img.close();return {dark,lastRed}},bytes.toString('base64'))
  assert.ok(pixels.dark>50,id+' blank PNG');if(id==='terms')assert.ok(pixels.lastRed>1000,'last row raster missing from full PNG')
  console.log('COLLECTION_EXPORT_VERIFIED '+JSON.stringify({id,rows:count,pngBytes:bytes.length,pixels,offline:true,printPrepared:true}))
  await win.locator('header button[aria-label="Close window"]:visible').click();await win.waitFor({state:'hidden'})
 }
 assert.deepEqual(offOrigin,[]);assert.deepEqual(errors,[]);console.log('FULL_COLLECTION_EXPORTS_VERIFIED')
}finally{await context?.close();await browser?.close();server.closeAllConnections?.();await new Promise(ok=>server.close(ok))}
