/** Genuine Notes collection book download, reopened file:// with no network;
 * synthetic records only. Product 44px goal, not a blanket WCAG judgement.
 * Default logs actual baseline; set STUDY_TOC_TOUCH_STRICT=1 only after fix. */
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile,stat,mkdir,writeFile} from 'node:fs/promises'
import {resolve,join,extname} from 'node:path'
import {pathToFileURL} from 'node:url'
import {createRequire} from 'node:module'
import {chooseNotesExport} from './notes-export-sheet-helper.mjs'
const require=createRequire(import.meta.url),{chromium}=require(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const dist=resolve(process.argv[2]||'dist'),prefix='/study-desktop/',out=resolve(process.env.STUDY_TOC_TOUCH_ARTIFACTS||'/tmp/study-book-toc-touch'),mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.wasm':'application/wasm','.woff2':'font/woff2','.ttf':'font/ttf','.bin':'application/octet-stream'}
await stat(join(dist,'index.html'));await mkdir(out,{recursive:true})
const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://localhost'),leaf=decodeURIComponent(u.pathname.slice(prefix.length))||'index.html';if(req.method!=='GET'||!u.pathname.startsWith(prefix)||leaf.includes('/')||leaf.includes('\\')||leaf==='.'||leaf==='..')throw Error();const bytes=await readFile(join(dist,leaf));res.writeHead(200,{'Content-Type':mime[extname(leaf)]||'application/octet-stream','Cache-Control':'no-cache'});res.end(bytes)}catch{res.writeHead(404);res.end()}})
await new Promise((ok,bad)=>server.listen(0,'127.0.0.1',ok).once('error',bad))
const url='http://127.0.0.1:'+server.address().port+prefix,origin=new URL(url).origin,btn=(scope,name)=>scope.getByRole('button',{name,exact:true}),ts=1700000000000,row=(id,parentId,type,name,x={})=>({id,parentId,type,name,updated:ts,order:ts,...x})
const titles=['தமிழ்','Read தமிழ் note','Network security தமிழ் அடிப்படை கருத்துகள் and the complete learning workflow for practical revision with examples'],mixed='Read தமிழ் மொழி now'
const entries=[row('notes','','notes','Book touch notes'),...titles.map((title,i)=>row('note-'+i,'notes','note',title,{html:'<p>'+mixed+'</p><p>Exact saved content '+i+'</p>'+Array.from({length:8},(_,n)=>'<p>Study paragraph '+n+' தமிழ்.</p>').join('')}))]
const issues=[],results=[]
async function snapshot(p,seed=false){return p.evaluate(async({entries,seed})=>{const pointer=JSON.parse(localStorage.getItem('study.desktop.active-library.v1')||'null'),db=await new Promise((ok,bad)=>{const r=indexedDB.open(pointer?.active.name||'study-desktop');r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error);r.onupgradeneeded=()=>{r.transaction.abort();bad(Error('unexpected disposable database'))}});try{
 if(seed)await new Promise((ok,bad)=>{const tx=db.transaction('entries','readwrite'),store=tx.objectStore('entries'),q=store.count();q.onsuccess=()=>{if(q.result!==0){tx.abort();return}entries.forEach(r=>store.put(r))};tx.oncomplete=ok;tx.onerror=()=>bad(tx.error);tx.onabort=()=>bad(Error('nonempty synthetic DB'))})
 return await new Promise((ok,bad)=>{const q=db.transaction('entries','readonly').objectStore('entries').getAll();q.onsuccess=()=>ok(q.result.sort((a,b)=>a.id.localeCompare(b.id)));q.onerror=()=>bad(q.error)})
 }finally{db.close()}},{entries,seed})}
async function measure(toc,width,theme){
 return toc.locator('li').evaluateAll(rows=>rows.map(li=>{
 const a=li.querySelector('a'),badge=li.querySelector(':scope>.notes-html-toc-row>span'),heading=document.querySelector(a.getAttribute('href'))?.querySelector('h2'),rect=el=>{const b=el.getBoundingClientRect();return{left:b.left,right:b.right,top:b.top,bottom:b.bottom,width:b.width,height:b.height}},link=rect(a),chapter=rect(badge),parts=[...a.getClientRects()].map(b=>({left:b.left,right:b.right,top:b.top,bottom:b.bottom,width:b.width,height:b.height})),style=getComputedStyle(a),coord=(x,y)=>{const hit=document.elementFromPoint(x,y);return!!hit&&(a===hit||a.contains(hit))},intersect=(x,y)=>Math.min(x.right,y.right)-Math.max(x.left,y.left)>.5&&Math.min(x.bottom,y.bottom)-Math.max(x.top,y.top)>.5
 return{title:a.textContent,href:a.getAttribute('href'),heading:heading?.textContent,badge:badge.textContent,chapter,link,parts,display:style.display,minHeight:style.minHeight,centerHit:coord((link.left+link.right)/2,(link.top+link.bottom)/2),partCenterHits:parts.map(r=>coord((r.left+r.right)/2,(r.top+r.bottom)/2)),overlapsBadge:parts.some(r=>intersect(r,chapter)),language:[...a.querySelectorAll('[lang=ta]')].map(x=>x.textContent),float:getComputedStyle(badge).cssFloat,documentOverflow:document.documentElement.scrollWidth>innerWidth+1}
 }))
}
async function nativeCopy(p,title){
 const paragraph=p.locator('.read-card').filter({has:p.getByRole('heading',{name:title,exact:true})}).getByText(mixed,{exact:true});await paragraph.scrollIntoViewIfNeeded()
 const point=await paragraph.evaluate(el=>{const w=document.createTreeWalker(el,NodeFilter.SHOW_TEXT),nodes=[];for(let n=w.nextNode();n;n=w.nextNode())if(n.nodeValue)nodes.push(n);const r=document.createRange();r.setStart(nodes[0],0);r.setEnd(nodes.at(-1),nodes.at(-1).nodeValue.length);const b=r.getBoundingClientRect();return{left:b.left,right:b.right,y:(b.top+b.bottom)/2}})
 await p.mouse.move(point.left+.5,point.y);await p.mouse.down();await p.mouse.move(point.right-.5,point.y,{steps:12});await p.mouse.up();assert.equal(await p.evaluate(()=>getSelection()?.toString()),mixed)
 await p.keyboard.press('Control+c');const paste=await p.context().newPage();try{await paste.setContent('<textarea aria-label="Native paste"></textarea>');await paste.getByRole('textbox').focus();await paste.keyboard.press('Control+v');assert.equal(await paste.getByRole('textbox').inputValue(),mixed)}finally{await paste.close();await p.bringToFront()}
}
const browser=await chromium.launch({headless:true})
try{
 const c=await browser.newContext({viewport:{width:1280,height:800},acceptDownloads:true,reducedMotion:'reduce'}),p=await c.newPage(),errors=[],external=[]
 p.on('pageerror',e=>errors.push(e.message));p.on('request',r=>{if(/^https?:/.test(r.url())&&new URL(r.url()).origin!==origin)external.push(r.url())})
 await p.goto(url);await p.locator('#desktop .finder-desktop').waitFor();const before=await snapshot(p,true);await p.reload();await p.locator('#desktop .finder-desktop').waitFor()
 await btn(p,'Book touch notes.notes — Notes File').dblclick();const win=p.locator('.window.active:not([hidden])[data-entry-id=notes]');await win.waitFor()
 const event=p.waitForEvent('download');await chooseNotesExport(p,win,'book','html');const file=await event;assert.equal(await file.failure(),null);assert.match(file.suggestedFilename(),/\.html$/i)
 const bytes=await readFile(await file.path()),book=join(out,'notes-book.html');await writeFile(book,bytes);console.log('HTML_TOC_ACTUAL_DOWNLOAD '+JSON.stringify({bytes:bytes.length,filename:file.suggestedFilename()}))
 await win.getByRole('status').filter({hasText:/HTML download prepared/i}).waitFor();assert.deepEqual(await snapshot(p),before);assert.deepEqual(errors,[]);assert.deepEqual(external,[]);await c.close()
 for(const width of [390,820,1280]){
  const coarse=width<1280,ctx=await browser.newContext({viewport:{width,height:width===390?844:width===820?1180:800},hasTouch:coarse,isMobile:coarse,offline:true,deviceScaleFactor:1}),page=await ctx.newPage(),network=[],pageErrors=[]
  page.on('request',r=>{if(/^https?:/.test(r.url()))network.push(r.url())});page.on('pageerror',e=>pageErrors.push(e.message))
  await page.goto(pathToFileURL(book).href);await page.waitForFunction(()=>document.documentElement.dataset.readerReady==='true');await page.evaluate(()=>document.fonts.ready);assert.equal(await page.evaluate(()=>matchMedia('(pointer:coarse)').matches),coarse)
  assert.equal(await page.getByRole('tab').count(),0);assert.equal(await page.getByRole('searchbox').count(),0)
  const toc=page.getByRole('navigation',{name:'Contents'});await toc.waitFor()
  for(const theme of ['light','dark']){
   await page.locator('#reader-theme button[data-reader-theme='+theme+']').click()
   await toc.scrollIntoViewIfNeeded()
   const rows=await measure(toc,width,theme);assert.equal(rows.length,titles.length);assert.deepEqual(rows.map(r=>r.title).sort(),titles.slice().sort())
   const gaps=[]
   if(process.env.STUDY_TOC_TOUCH_SCREENSHOTS)await toc.screenshot({path:join(out,'toc-'+width+'-'+theme+'.png')})
   for(const [i,r] of rows.entries()){
    assert.equal(r.title,r.heading);assert.equal(r.href,'#study-item-'+i);assert.equal(r.badge,'Chapter '+(i+1));assert.ok(r.language.length);assert.equal(r.documentOverflow,false)
    if(coarse&&(!(r.link.width>=43.9&&r.link.height>=43.9)||!r.centerHit||r.overlapsBadge))gaps.push(r)
    if(!coarse){assert.equal(r.display,'inline','Desktop TOC links must remain compact');assert.equal(r.float,'right','Desktop chapter badge stays right aligned');assert.ok(r.partCenterHits.every(Boolean));assert.equal(r.overlapsBadge,false)}
   }
   if(gaps.length)issues.push({width,theme,gaps})
   results.push({width,theme,coarse,gaps:gaps.length})
   console.log('HTML_TOC_GEOMETRY '+JSON.stringify({width,theme,coarse,rows,gaps:gaps.map(r=>r.title)}))
   // Even when the baseline target is undersized, verify the genuine native
   // anchor route with no forced click and actual chapter heading.
   for(const r of rows){const link=toc.getByRole('link',{name:r.title,exact:true});if(coarse)await link.tap();else await link.click();await page.waitForFunction(href=>location.hash===href,r.href);assert.equal(await page.locator(r.href).getByRole('heading',{name:r.title,exact:true}).count(),1)}
  }
  await nativeCopy(page,titles[0]);assert.deepEqual(network,[]);assert.deepEqual(pageErrors,[]);console.log('HTML_TOC_NATIVE_COPY '+JSON.stringify({width,exact:true}));await ctx.close()
 }
 console.log('HTML_TOC_TOUCH_RESULT '+JSON.stringify({results,issues}))
 if(process.env.STUDY_TOC_TOUCH_STRICT==='1')assert.deepEqual(issues,[],'Standalone Book TOC link must have 44px target, genuine center hit, no chapter badge overlap')
}finally{await browser.close();server.closeAllConnections?.();await new Promise(ok=>server.close(ok))}
