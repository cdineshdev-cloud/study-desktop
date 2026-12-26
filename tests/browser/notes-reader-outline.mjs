import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile,mkdir,stat,writeFile,mkdtemp} from 'node:fs/promises'
import {resolve,join,extname} from 'node:path'
import {tmpdir} from 'node:os'
import {createRequire} from 'node:module'
import {createHash} from 'node:crypto'
const dist=resolve(process.argv[2]||'dist'),out=process.env.STUDY_PROOF?resolve(process.env.STUDY_PROOF):await mkdtemp(join(tmpdir(),'study-note-outline-')),prefix='/study-desktop/'
const req=createRequire(import.meta.url),{chromium}=req(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const sha=b=>createHash('sha256').update(b).digest('hex')
await mkdir(out,{recursive:true});await stat(join(dist,'index.html'))
const mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.wasm':'application/wasm','.woff2':'font/woff2','.ttf':'font/ttf','.bin':'application/octet-stream'}
const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://localhost'),leaf=decodeURIComponent(u.pathname.slice(prefix.length))||'index.html';if(req.method!=='GET'||!u.pathname.startsWith(prefix)||leaf.includes('/')||leaf.includes('\\')||leaf==='.'||leaf==='..')throw Error('404');const data=await readFile(join(dist,leaf));res.writeHead(200,{'Content-Type':mime[extname(leaf)]||'application/octet-stream','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'});res.end(data)}catch{if(!res.headersSent)res.writeHead(404);res.end('not found')}})
await new Promise((ok,bad)=>server.listen(0,'127.0.0.1',ok).once('error',bad));const url='http://127.0.0.1:'+server.address().port+prefix


const width=Number(process.env.STUDY_WIDTH||320),touch=width<650,btn=(s,n)=>s.getByRole('button',{name:n,exact:true}),stamp=1700000000000
const title='Mixed headings note',singleTitle='Single heading note',duplicate='Repeated தமிழ்',mixed='Mixed English தமிழ்'
const filler=i=>Array.from({length:7},(_,n)=>'<p>SECTION '+i+' · Study paragraph '+n+' தமிழ். '+('Clear bilingual reading text. '.repeat(5))+'</p>').join('')
const html='<h2>'+duplicate+'</h2>'+filler(1)+'<h3>Mixed <strong>English</strong> தமிழ்</h3>'+filler(2)+'<h2>'+duplicate+'</h2>'+filler(3)+'<h4>   </h4><h2>Final chapter</h2>'+filler(4)
const rows=[{id:'notes',parentId:'',type:'notes',name:'Outline fixture',order:0,updated:stamp},{id:'multiple',parentId:'notes',type:'note',name:title,html,order:1,updated:stamp},{id:'single',parentId:'notes',type:'note',name:singleTitle,html:'<h2>Only one heading</h2><p>One body தமிழ்</p>',order:2,updated:stamp}]
let browser,context
try{
 browser=await chromium.launch({headless:true,...(process.env.STUDY_CHROMIUM?{executablePath:process.env.STUDY_CHROMIUM}:{}),args:['--no-sandbox','--disable-dev-shm-usage']});context=await browser.newContext({viewport:{width,height:touch?844:900},hasTouch:touch,isMobile:touch,acceptDownloads:true})
 const page=await context.newPage();page.setDefaultTimeout(25000);const errors=[],consoleErrors=[],offsite=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')consoleErrors.push(m.text())});page.on('request',r=>{if(/^https?:/.test(r.url())&&!r.url().startsWith(url))offsite.push(r.url())})
 await page.goto(url);await page.locator('#desktop .finder-desktop').waitFor();await page.waitForFunction(()=>document.documentElement.dataset.studyOffline==='ready'&&!!navigator.serviceWorker.controller,undefined,{timeout:120000})
 await page.evaluate(async rows=>{const db=await new Promise((ok,bad)=>{const r=indexedDB.open('study-desktop');r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error)});try{await new Promise((ok,bad)=>{const t=db.transaction(['entries','preferences'],'readwrite'),p=t.objectStore('preferences'),r=p.get('prefs');r.onsuccess=()=>p.put({...r.result,theme:'Dark'});rows.forEach(x=>t.objectStore('entries').put(x));t.oncomplete=ok;t.onerror=()=>bad(t.error)})}finally{db.close()}},rows)
 const saved=()=>page.evaluate(async()=>{const db=await new Promise((ok,bad)=>{const r=indexedDB.open('study-desktop');r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error)});try{return await Promise.all(['entries','assets'].map(n=>new Promise((ok,bad)=>{const r=db.transaction(n).objectStore(n).getAll();r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error)})))}finally{db.close()}})
 const before=await saved();await context.setOffline(true);assert.ok((await page.reload()).fromServiceWorker());await page.waitForFunction(()=>document.documentElement.dataset.theme==='Dark')
 const tile=btn(page,'Outline fixture.notes — Notes File'),act=async l=>touch?l.tap():l.click();if(touch)await tile.tap();else await tile.dblclick()
 const owner=page.locator('.window[data-entry-id="notes"]:not([hidden])');await owner.waitFor()
 const expected=[duplicate,mixed,duplicate,'Final chapter'],navigation=[],layouts=[]
 async function outlineTest(win,mode){
  const outline=win.locator('.notes-reader-outline'),summary=outline.locator('summary'),body=win.locator('.notes-reader-body .rich');await outline.waitFor()
  assert.equal(await summary.innerText(),'Contents (4)');assert.equal(await outline.getAttribute('open'),null)
  assert.equal(await win.locator('.editor.tiptap').count(),0)
  const target=outline.getByRole('navigation',{name:'Note contents'}),buttons=outline.locator('nav ol button')
  const h=body.locator(':scope>h1,:scope>h2,:scope>h3,:scope>h4,:scope>h5,:scope>h6');assert.equal(await h.count(),5)
  for(const [buttonIndex,headingIndex] of [[0,0],[1,1],[2,2],[3,4]]){
   await summary.scrollIntoViewIfNeeded()
   if(touch)await summary.tap();else{await summary.focus();await summary.press('Enter')}
   await target.waitFor();assert.deepEqual(await buttons.allTextContents(),expected);assert.equal(await buttons.count(),4)
   const l=await outline.evaluate(el=>{const s=el.querySelector('summary'),n=el.querySelector('nav'),r=s.getBoundingClientRect(),b=[...n.querySelectorAll('button')].map(x=>{const r=x.getBoundingClientRect(),hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return {width:r.width,height:r.height,hit:!!hit&&(x===hit||x.contains(hit))}});return {summary:{w:r.width,h:r.height},nav:{scroll:n.scrollWidth,client:n.clientWidth},buttons:b,windowOverflow:el.closest('.window').scrollWidth>el.closest('.window').clientWidth+1}})
   if(buttonIndex===0){assert.equal(l.windowOverflow,false);assert.ok(l.nav.scroll<=l.nav.client+1);if(touch){assert.ok(l.summary.h>=43.9);assert.ok(l.buttons.every(x=>x.height>=43.9))}layouts.push({mode,...l});await outline.screenshot({path:join(out,mode+'-contents-expanded.png')})}
   const selected=buttons.nth(buttonIndex);await selected.scrollIntoViewIfNeeded();if(touch)await selected.tap();else{await selected.focus();await selected.press('Enter')}
   await page.waitForFunction(({mode,headingIndex})=>{const w=document.querySelector(mode==='embedded'?'.window[data-entry-id="notes"]:not([hidden])':'.window[data-standalone-note="true"]:not([hidden])');return document.activeElement===w?.querySelectorAll('.notes-reader-body .rich > h1,.notes-reader-body .rich > h2,.notes-reader-body .rich > h3,.notes-reader-body .rich > h4,.notes-reader-body .rich > h5,.notes-reader-body .rich > h6')[headingIndex]}, {mode,headingIndex})
   assert.equal(await outline.getAttribute('open'),null);assert.equal(await h.nth(headingIndex).getAttribute('tabindex'),'-1')
   const geo=await h.nth(headingIndex).evaluate(el=>{const r=el.getBoundingClientRect(),w=el.closest('.window'),wr=w.getBoundingClientRect(),panel=w.querySelector(':scope>header').getBoundingClientRect(),hit=document.elementFromPoint(r.x+Math.min(12,r.width/3),r.y+r.height/2);return{text:el.textContent,active:document.activeElement===el,y:r.y,bottom:r.bottom,windowTop:wr.top,windowBottom:wr.bottom,headerBottom:panel.bottom,hit:!!hit&&(el===hit||el.contains(hit)),hitDOM:hit?.outerHTML.slice(0,300),toolbar:w.querySelector('.notes-detail-toolbar').getBoundingClientRect().toJSON(),toolbarPosition:getComputedStyle(w.querySelector('.notes-detail-toolbar')).position,scrollTop:el.closest('.notes-collection').scrollTop}})
   console.log('OUTLINE_FOCUS_HIT_RAW',JSON.stringify({mode,buttonIndex,headingIndex,...geo}));await win.screenshot({path:join(out,mode+'-actual-focused-heading-'+headingIndex+'.png')});assert.equal(geo.text,expected[buttonIndex]);assert.ok(geo.active&&geo.y>=Math.max(geo.headerBottom,geo.toolbar.bottom)-.5&&geo.bottom<=Math.min(geo.windowBottom,touch?844:900)+.5&&geo.hit,JSON.stringify(geo))
   navigation.push({mode,buttonIndex,headingIndex,...geo})
   await win.screenshot({path:join(out,mode+'-focused-heading-'+headingIndex+'.png')})
  }
 }
 await act(btn(owner,'Open note '+title));await outlineTest(owner,'embedded')
 await btn(owner,'All notes').scrollIntoViewIfNeeded();await act(btn(owner,'All notes'));await act(btn(owner,'Open note '+singleTitle));await owner.locator('.notes-reader-body h2').waitFor();assert.equal(await owner.locator('.notes-reader-outline').count(),0)
 await act(btn(owner,'All notes'))
 async function openStandalone(name,id){
  const card=btn(owner,'Open note '+name);await card.waitFor();await card.scrollIntoViewIfNeeded()
  if(!touch){await card.click({button:'right'})}else{const b=await card.boundingBox(),cdp=await context.newCDPSession(page);try{await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:b.x+b.width/2,y:b.y+Math.min(40,b.height/2)}]});await page.waitForTimeout(650);await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})}finally{await cdp.detach()}}
  const menu=page.getByRole('menu',{name:'Actions for '+name,exact:true});await menu.waitFor();await act(menu.getByRole('menuitem',{name:'Open in New Window',exact:true}))
  const reader=page.locator('.window[data-entry-id="'+id+'"][data-standalone-note="true"]:not([hidden])');await reader.waitFor();return reader
 }
 const reader=await openStandalone(title,'multiple');await outlineTest(reader,'standalone')
 const close=async w=>{const c=w.locator('header button[aria-label="Close window"]:visible');await act(c);await w.waitFor({state:'detached'})}
 await close(reader);await owner.waitFor()
 const single=await openStandalone(singleTitle,'single');await single.locator('.notes-reader-body h2').waitFor();assert.equal(await single.locator('.notes-reader-outline').count(),0);await close(single);await owner.waitFor()
 const restored=await openStandalone(title,'multiple');await restored.locator('.notes-reader-outline').waitFor();assert.equal(await restored.locator('.notes-reader-outline').getAttribute('open'),null);await close(restored)
 assert.deepEqual(await saved(),before);assert.deepEqual(errors,[]);assert.deepEqual(consoleErrors,[]);assert.deepEqual(offsite,[])
 const result={synthetic:true,offline:true,width,navigation,layouts,singleNoOutlineBoth:true,noteSwitchReset:true,unchanged:true,pageErrors:errors.length,consoleErrors:consoleErrors.length,offsite:offsite.length,appSHA:sha(await readFile(join(dist,'app.js'))),swSHA:sha(await readFile(join(dist,'sw.js')))}
 await writeFile(join(out,'proof.json'),JSON.stringify(result,null,2)+'\n');console.log('NOTE_OUTLINE_NATIVE_PASS '+JSON.stringify(result))
}finally{await context?.close();await browser?.close();server.closeAllConnections?.();await new Promise(ok=>server.close(ok))}
