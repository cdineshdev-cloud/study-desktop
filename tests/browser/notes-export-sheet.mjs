import {chooseNotesExport} from './notes-export-sheet-helper.mjs'
import assert from 'node:assert/strict'
import {PDFDocument,PDFName,PDFDict,PDFArray,PDFHexString} from 'pdf-lib'
import {createServer} from 'node:http'
import {readFile,writeFile,mkdir,stat} from 'node:fs/promises'
import {resolve,join,extname} from 'node:path'
import {createRequire} from 'node:module'
import {pathToFileURL} from 'node:url'
import {openDesktopActions,openSettingsTile} from '../desktop-actions-helper.mjs'
import {vercelFixtureHeaders} from './vercel-header-fixture.mjs'
const {chromium}=createRequire(import.meta.url)(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const width=Number(process.env.STUDY_WIDTH||1280),touch=width<600,dist=resolve(process.argv[2]||'dist'),output=resolve(process.env.STUDY_SAMPLE_OUTPUT||'qa/notes-export-sheet-output'),prefix='/study-desktop/',sampleTheme=process.env.STUDY_SAMPLE_THEME||'Dark'
const mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.wasm':'application/wasm','.woff2':'font/woff2','.ttf':'font/ttf'}
await stat(join(dist,'index.html'))
const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://localhost'),leaf=decodeURIComponent(u.pathname.slice(prefix.length))||'index.html';if(req.method!=='GET'||!u.pathname.startsWith(prefix)||leaf.includes('/')||leaf.includes('\\')||leaf==='.'||leaf==='..')throw Error('not found');const data=await readFile(join(dist,leaf));res.writeHead(200,{'Content-Type':mime[extname(leaf)]||'application/octet-stream','Cache-Control':'no-cache',...vercelFixtureHeaders(leaf)});res.end(data)}catch{if(!res.headersSent)res.writeHead(404);res.end('not found')}})
await new Promise(ok=>server.listen(0,'127.0.0.1',ok))
const url='http://127.0.0.1:'+server.address().port+prefix,btn=(q,name)=>q.getByRole('button',{name,exact:true})
const ts=1700000000000,row=(id,parentId,type,name,fields={})=>({id,parentId,type,name,order:0,updated:ts,...fields})
const table='<table><tbody><tr><th>Protocol</th><th>Purpose</th></tr><tr><td>DNS</td><td>Resolve names</td></tr><tr><td>HTTPS</td><td>Secure web communication</td></tr></tbody></table>'
const noteHtml='<h2>What happens when a page opens?</h2><p>DNS translates a domain name into an IP address. <strong>தமிழ்:</strong> இணையதளத்தின் பெயரை அதன் முகவரியாக மாற்றுகிறது.</p><ol><li>Resolve the domain with DNS.</li><li>Establish a connection to the server.</li><li>Send an HTTP request and receive the response.</li></ol>'+table+'<h3>Reading and practice</h3><p>Use <code>nslookup example.com</code> to explore a DNS answer. <a href="https://developer.mozilla.org/en-US/docs/Web/HTTP/Overview">HTTP overview</a></p><figure data-asset="image" data-media="image" data-width="70" data-caption="Client and server"></figure><figure data-flowchart="flow-a"></figure><p><em>Recall:</em> DNS resolves names; HTTPS protects web communication.</p>'
const source='flowchart LR\n A[Browser] --> B[DNS lookup]\n B --> C[Web server]\n C --> D[Response]\n style B fill:#bce7ff,stroke:#156dbc,color:#12344c'
const rows=[
 row('notes','','notes','Networking study notes'),row('note-a','notes','note','Networking foundations',{label:'Computer networks',html:noteHtml,updated:ts+2}),
 row('note-b','notes','note','HTTP and HTTPS',{label:'Web security',html:'<h2>HTTP and HTTPS</h2><p>HTTP describes how browsers and servers exchange requests and responses. HTTPS uses TLS to secure that communication.</p><h3>Key idea</h3><p>TLS helps protect data in transit. It does not guarantee the website itself is trustworthy.</p><p><strong>தமிழ்:</strong> பாதுகாப்பான தொடர்புக்கு HTTPS பயன்படுகிறது.</p><h3>Teach back</h3><ul><li>Why is encryption important?</li><li>What is the difference between the server and the protocol?</li></ul>',updated:ts+1}),
 row('terms','','deck','Networking vocabulary'),row('term-a','terms','card','DNS',{answer:'Domain Name System',trick:'DNS is like a phone book for domain names.',html:'<p><strong>Tamil Meaning:</strong> இணையதளப் பெயரை முகவரியாக மாற்றும் முறை.</p><p><strong>Definition:</strong> A distributed system that resolves domain names and other DNS records.</p><p><strong>Examples:</strong> A resolver finds an address for example.com.</p><p><strong>Synonyms:</strong> Domain name resolution</p><p><strong>Antonyms:</strong> No direct opposite.</p>',updated:ts+2}),
 row('term-b','terms','card','HTTPS',{answer:'Hypertext Transfer Protocol Secure',trick:'HTTP + TLS = HTTPS.',html:'<p><strong>Tamil Meaning:</strong> பாதுகாப்பான இணையத் தொடர்பு.</p><p><strong>Definition:</strong> HTTP over a TLS-protected connection.</p><p><strong>Examples:</strong> Signing in through a secure web connection.</p>',updated:ts+1}),
 row('concepts','','concepts','Networking concepts'),row('concept-a','concepts','concept','Client and server',{label:'Networking basics',trick:'Client asks; server answers.',answer:'A client initiates a request. A server provides a response or service.',html:'<h3>Example</h3><p>A browser requests a web page. The web server responds with content.</p><p>தமிழ்: வாடிக்கையாளர் கோரிக்கை அனுப்பி சேவையகத்திலிருந்து பதில் பெறுகிறார்.</p><p><a href="https://developer.mozilla.org/en-US/docs/Web/HTTP/Overview">Learn how HTTP works</a></p>',updated:ts+2}),
 row('concept-b','concepts','concept','Latency and bandwidth',{label:'Performance',trick:'Latency is delay. Bandwidth is capacity.',answer:'Latency measures time spent waiting; bandwidth measures how much data can be transferred per unit of time.',html:'<p>For example, a fast link can still have high latency on a long journey.</p>',updated:ts+1}),
 row('flows','','flowcharts','Networking diagrams'),row('flow-a','flows','flowchart','Browser request flow',{answer:source,updated:ts+2}),
 row('flow-b','flows','flowchart','Secure communication',{answer:'flowchart LR\n A[Client] --> B[TLS connection]\n B --> C[HTTPS request]\n C --> D[Response]'}),
 row('stickies','','stickies','Revision reminders'),row('sticky-a','stickies','note','DNS recall',{label:'Study Desktop Sticky Note v1',trick:'study-note-link:v1:note-a',color:'yellow',html:'<h2>DNS recall</h2><p>Domain name → IP address</p><p>தமிழ்: பெயரிலிருந்து முகவரி.</p><p>Test yourself: Can you explain DNS in one sentence?</p>',updated:ts+2}),
 row('sticky-b','stickies','note','HTTPS recall',{label:'Study Desktop Sticky Note v1',trick:'study-note-link:v1:note-b',color:'mint',html:'<h2>HTTPS recall</h2><p>HTTP + TLS = HTTPS</p><p>Never confuse encryption with complete trust in a website.</p>',updated:ts+1})
]
await mkdir(output,{recursive:true})
let browser,context
const manifest=[]
try{
 browser=await chromium.launch({headless:true,...(process.env.STUDY_CHROMIUM?{executablePath:process.env.STUDY_CHROMIUM,args:['--no-sandbox']}:{})});context=await browser.newContext({viewport:{width,height:touch?780:900},isMobile:touch,hasTouch:touch,acceptDownloads:true,reducedMotion:'reduce'})
 const page=await context.newPage();page.setDefaultTimeout(45000);const errors=[],offsite=[];page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(/^https?:/.test(r.url())&&!r.url().startsWith(url))offsite.push(r.url())})
 await page.goto(url);await page.locator('#files').waitFor();await page.waitForFunction(()=>document.documentElement.dataset.studyOffline==='ready'&&!!navigator.serviceWorker.controller,undefined,{timeout:120000})
 await page.evaluate(async ({rows,sampleTheme})=>{
  const c=document.createElement('canvas');c.width=320;c.height=120;const g=c.getContext('2d');g.fillStyle='#e9f3fd';g.fillRect(0,0,320,120);g.fillStyle='#407fba';g.fillRect(12,35,90,50);g.fillStyle='#427e6b';g.fillRect(218,35,90,50);g.strokeStyle='#334155';g.lineWidth=3;g.beginPath();g.moveTo(102,60);g.lineTo(218,60);g.stroke();g.fillStyle='white';g.font='16px sans-serif';g.textAlign='center';g.fillText('Client',57,65);g.fillText('Server',263,65);g.fillStyle='#334155';g.font='13px sans-serif';g.fillText('Request',160,48);g.fillText('Response',160,80)
  const blob=await new Promise(ok=>c.toBlob(ok,'image/png'));const db=await new Promise((ok,bad)=>{const r=indexedDB.open('study-desktop');r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error)})
  try{await new Promise((ok,bad)=>{const tx=db.transaction(['entries','assets','preferences'],'readwrite');rows.forEach(x=>tx.objectStore('entries').put(x));tx.objectStore('assets').put({id:'image',name:'client-server.png',blob});const s=tx.objectStore('preferences'),r=s.get('prefs');r.onsuccess=()=>s.put({...r.result,theme:sampleTheme});tx.oncomplete=ok;tx.onerror=()=>bad(tx.error)})}finally{db.close()}
 },{rows,sampleTheme})
 const snapshot=()=>page.evaluate(async()=>{const db=await new Promise((ok,bad)=>{const r=indexedDB.open('study-desktop');r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error)});try{return await new Promise((ok,bad)=>{const r=db.transaction('entries').objectStore('entries').getAll();r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error)})}finally{db.close()}})
 const before=await snapshot();await context.setOffline(true);assert.ok((await page.reload()).fromServiceWorker());await page.waitForFunction(t=>document.documentElement.dataset.theme===t,sampleTheme)
 const tile=async(label,id)=>{console.log('OPEN',label);if(touch)await btn(page,label).tap();else await btn(page,label).dblclick();const win=page.locator('.window.active:not([hidden])[data-entry-id='+JSON.stringify(id)+']');await win.waitFor();return win}
 const close=async win=>{console.log('CLOSE');await win.locator('header button[aria-label="Close window"]:visible').click();await win.waitFor({state:'hidden'})}
 async function save(directory,name,format,action){await mkdir(join(output,directory),{recursive:true});const event=page.waitForEvent('download',{timeout:90000});await action();const download=await event,file=join(output,directory,name+'.'+format);const bytes=await readFile(await download.path());assert.ok(download.suggestedFilename().endsWith('.'+format));await writeFile(file,bytes);manifest.push({path:directory+'/'+name+'.'+format,bytes:bytes.length});console.log('SAMPLE',file,bytes.length);return file}
 const win=await tile('Networking study notes.notes — Notes File','notes')
 const show=async expected=>{await btn(win,'Export').click();const dlg=page.getByRole('dialog',{name:'Export Notes',exact:true});await dlg.waitFor();assert.equal(await dlg.getByRole('combobox',{name:'Export scope'}).inputValue(),expected);assert.equal(await dlg.getByRole('combobox',{name:'Export format'}).inputValue(),'pdf');assert.equal(await win.getByRole('button',{name:'Export',exact:true}).count(),1);const box=await dlg.boundingBox();assert.ok(box.x>=0&&box.x+box.width<=width+1,JSON.stringify(box));if(touch)assert.ok((await dlg.getByRole('button',{name:'Save export'}).boundingBox()).height>=44);await dlg.screenshot({path:join(output,'sheet-'+expected+'.png')});return dlg}
 let dlg=await show('book');await dlg.getByRole('combobox',{name:'Export scope'}).selectOption('individual');assert.equal(await dlg.getByRole('combobox',{name:'Export format'}).locator('option[value="html"]').count(),0);assert.equal(await btn(dlg,'Print').isEnabled(),false);let unexpected=0;page.on('download',()=>unexpected++);await btn(dlg,'Cancel').click();await dlg.waitFor({state:'detached'});assert.equal(unexpected,0)
 const bookPath=await save('all-notes-book','networking-notes','pdf',()=>chooseNotesExport(page,win,'book','pdf'))
 const book=await PDFDocument.load(await readFile(bookPath)),outlines=book.catalog.lookup(PDFName.of('Outlines'),PDFDict);assert.ok(outlines,'Native book outlines missing');let outline=outlines.lookup(PDFName.of('First'),PDFDict);const outlineNames=[]
 for(let i=0;i<2;i++){outlineNames.push(outline.lookup(PDFName.of('Title'),PDFHexString).decodeText());const dest=outline.lookup(PDFName.of('Dest'),PDFArray);assert.equal(dest.get(1).toString(),'/XYZ');assert.ok(book.getPages().some(p=>p.ref.toString()===dest.get(0).toString()));if(i===0)outline=outline.lookup(PDFName.of('Next'),PDFDict)}
 assert.deepEqual(outlineNames,['Networking foundations','HTTP and HTTPS']);
 await save('all-notes-book','networking-notes','png',()=>chooseNotesExport(page,win,'book','png'))
 await save('all-notes-book','networking-notes-read-only','html',()=>chooseNotesExport(page,win,'book','html'))
 await save('individual','notes-pdf','zip',()=>chooseNotesExport(page,win,'individual','pdf'))
 await save('individual','notes-png','zip',()=>chooseNotesExport(page,win,'individual','png'))
 await btn(win,'Open note Networking foundations').click()
 const assertDetail=async reader=>{
  const toolbar=reader.locator('.notes-detail-toolbar'),group=toolbar.getByRole('group',{name:'Export this note'});await group.waitFor()
  assert.deepEqual(await group.getByRole('button').allTextContents(),['PDF','PNG','HTML'])
  assert.equal(await toolbar.getByRole('button',{name:'Export',exact:true}).count(),0);assert.equal(await toolbar.getByRole('button',{name:'Print',exact:true}).count(),0)
  const bounds=await toolbar.boundingBox();for(const action of ['PDF','PNG','HTML']){const box=await btn(group,'Save as '+action).boundingBox();assert.ok(box&&box.x>=bounds.x-1&&box.x+box.width<=bounds.x+bounds.width+1,JSON.stringify({action,box,bounds}));if(touch)assert.ok(box.width>=44&&box.height>=44,JSON.stringify(box))}
  assert.ok(await toolbar.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'Toolbar must not overflow')
 }
 await assertDetail(win);await win.locator('.notes-detail-toolbar').screenshot({path:join(output,'detail-toolbar.png')})
 await save('single-note','networking-foundations','pdf',()=>chooseNotesExport(page,win,'note','pdf'))
 await save('single-note','networking-foundations','png',()=>chooseNotesExport(page,win,'note','png'))
 await save('single-note','networking-foundations-read-only','html',()=>chooseNotesExport(page,win,'note','html'))
 await page.evaluate(()=>{window.__printNotes=[];new MutationObserver(records=>{for(const rec of records)for(const node of rec.addedNodes)if(node instanceof HTMLIFrameElement&&node.title==='Local note export')node.addEventListener('study-export-ready',()=>{node.contentWindow.print=()=>{window.__printNotes.push(node.contentDocument.querySelector('article').textContent);node.contentWindow.dispatchEvent(new Event('afterprint'))}},true)}).observe(document.body,{childList:true})});
 await chooseNotesExport(page,win,'book','print');await page.waitForFunction(()=>window.__printNotes?.length===1);assert.ok((await page.evaluate(()=>window.__printNotes[0])).includes('HTTP and HTTPS'));assert.equal(unexpected,8)
 const card=btn(win,'Open note Networking foundations')
 if(touch){const b=await card.boundingBox(),cdp=await context.newCDPSession(page);await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:b.x+b.width/2,y:b.y+Math.min(40,b.height/2)}]});await page.waitForTimeout(600);await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await cdp.detach()}else await card.click({button:'right'})
 await page.getByRole('menuitem',{name:'Open in New Window',exact:true}).click()
 const reader=page.locator('.window.active:not([hidden])[data-entry-id="note-a"][data-standalone-note="true"]');await reader.waitFor();await assertDetail(reader);await reader.locator('.notes-detail-toolbar').screenshot({path:join(output,'standalone-toolbar.png')})
 for(const format of ['pdf','png','html'])await save('standalone-note','networking-foundations',format,()=>chooseNotesExport(page,reader,'note',format))
 assert.equal(unexpected,11)
 for(const [scope,name] of [['single-note','networking-foundations-read-only'],['all-notes-book','networking-notes-read-only'],['standalone-note','networking-foundations']]){const read=await context.newPage();await read.goto(pathToFileURL(join(output,scope,name+'.html')).href);await read.waitForFunction(()=>document.documentElement.dataset.readerReady==='true');assert.equal(await read.locator('.reader-tabs,.reader-search,.reader-filter').count(),0);assert.equal(await read.locator('.notes-html-toc:visible').count(),scope==='all-notes-book'?1:0);const txt=await read.locator('body').innerText();assert.ok(txt.includes('Networking foundations'));assert.equal(txt.includes('HTTP and HTTPS'),scope==='all-notes-book');assert.equal(await read.locator('[contenteditable=true]').count(),0);await read.close()}
 assert.deepEqual(await snapshot(),before);assert.deepEqual(errors,[]);assert.deepEqual(offsite,[]);console.log('NOTES_EXPORT_SHEET_PASS',JSON.stringify({width,downloads:manifest,print:1,unchanged:true,offline:true}))
}finally{await context?.close();await browser?.close();server.closeAllConnections?.();await new Promise(ok=>server.close(ok))}
