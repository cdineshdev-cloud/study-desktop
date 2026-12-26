/** Native test-only language-of-parts proof for actual standalone exports.
 * Synthetic Tamil/English content. Check metadata, not screen-reader speech.
 * No saved-library changes outside the disposable fixture. */
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile,stat,mkdir,writeFile} from 'node:fs/promises'
import {resolve,join,extname} from 'node:path'
import {pathToFileURL} from 'node:url'
import {createRequire} from 'node:module'
import {chooseNotesExport} from './notes-export-sheet-helper.mjs'
import {openDesktopActions,openSettingsTile} from '../desktop-actions-helper.mjs'
const require=createRequire(import.meta.url),{chromium}=require(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const dist=resolve(process.argv[2]||'dist'),prefix='/study-desktop/',out=resolve(process.env.STUDY_HTML_LANG_ARTIFACTS||'/tmp/study-html-language-a11y'),mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.wasm':'application/wasm','.woff2':'font/woff2','.ttf':'font/ttf','.bin':'application/octet-stream'}
await stat(join(dist,'index.html'));await mkdir(out,{recursive:true});const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://localhost'),leaf=decodeURIComponent(u.pathname.slice(prefix.length))||'index.html';if(req.method!=='GET'||!u.pathname.startsWith(prefix)||leaf.includes('/')||leaf.includes('\\')||leaf==='.'||leaf==='..')throw Error();const bytes=await readFile(join(dist,leaf));res.writeHead(200,{'Content-Type':mime[extname(leaf)]||'application/octet-stream','Cache-Control':'no-cache'});res.end(bytes)}catch{res.writeHead(404);res.end()}})
await new Promise((ok,bad)=>server.listen(0,'127.0.0.1',ok).once('error',bad));const url='http://127.0.0.1:'+server.address().port+prefix,origin=new URL(url).origin,btn=(s,n)=>s.getByRole('button',{name:n,exact:true}),ts=1700000000000,row=(id,parentId,type,name,x={})=>({id,parentId,type,name,updated:ts,order:ts,...x})
const noteTitle='தமிழ் குறிப்பு',mixedTitle='Tamil தமிழ் note',pure='தமிழ் கற்றல் நல்லது.',mixed='Read தமிழ் மொழி now',space='Before  தமிழ்  after',bold='தமிழ் முக்கியம்',link='தமிழ் இணைப்பு English',tableH='தமிழ் தலைப்பு',tableD='Value தமிழ்',explicitTa='தமிழ் தனி மொழி',explicitEn='English explicit sample',latin='Vanakkam is Latin-script Tanglish.',joiners='க\u0BCD\u200Dக தமிழ்\u0301',code='const label = "தமிழ்";\n  return label;',flow='flowchart LR\n A[தமிழ்] --> B[Done]'
const noteHtml='<p>'+pure+'</p><p>'+mixed+'</p><p>'+space+'</p><p><strong>'+bold+'</strong> <em>English emphasis</em></p><p><a href="https://example.invalid/tamil">'+link+'</a></p><table><tbody><tr><th>'+tableH+'</th><th>English column</th></tr><tr><td>'+tableD+'</td><td>English value</td></tr></tbody></table><p><span lang="ta">'+explicitTa+'</span></p><p><span lang="en">'+explicitEn+'</span></p><p>'+latin+'</p><p>'+joiners+'</p><pre><code>'+code+'</code></pre>'
const rows=[row('notes','','notes','Language Notes'),row('note','notes','note',noteTitle,{html:noteHtml}),row('note2','notes','note',mixedTitle,{html:'<p>Mixed heading sample.</p>'}),row('terms','','deck','Language Terms'),row('term','terms','card','தமிழ் term',{answer:'தமிழ் பொருள்',trick:'Memory தமிழ் நினைவு',html:'<p>தமிழ் விளக்கம் English</p>'}),row('concepts','','concepts','Language Concepts'),row('concept','concepts','concept','கணினி concept',{label:'தமிழ் தலைப்பு topic',trick:'Concept தமிழ் நினைவு',answer:'தமிழ் கருத்து explanation',html:'<p>தமிழ் கருத்துரை English</p>'}),row('stickies','','stickies','Language Sticky'),row('sticky','stickies','note','தமிழ் நினைவூட்டல்',{label:'Study Desktop Sticky Note v1',color:'mint',html:'<p>தமிழ் ஒட்டுக் குறிப்பு English</p>'}),row('flows','','flowcharts','Language Flowcharts'),row('flow','flows','flowchart','தமிழ் diagram',{answer:flow})]
const issues=[],observed=[],errors=[],requests=[]
async function seed(p){await p.evaluate(async rows=>{const pointer=JSON.parse(localStorage.getItem('study.desktop.active-library.v1')||'null'),db=await new Promise((ok,bad)=>{const r=indexedDB.open(pointer?.active.name||'study-desktop');r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error);r.onupgradeneeded=()=>{r.transaction.abort();bad(Error('unexpected disposable database'))}});try{await new Promise((ok,bad)=>{const tx=db.transaction('entries','readwrite'),store=tx.objectStore('entries'),q=store.count();q.onsuccess=()=>{if(q.result!==0){tx.abort();return}rows.forEach(row=>store.put(row))};tx.oncomplete=ok;tx.onerror=()=>bad(tx.error);tx.onabort=()=>bad(Error('nonempty synthetic database'))})}finally{db.close()}},rows)}
async function snapshot(p){return p.evaluate(async()=>{const pointer=JSON.parse(localStorage.getItem('study.desktop.active-library.v1')||'null'),db=await new Promise((ok,bad)=>{const r=indexedDB.open(pointer?.active.name||'study-desktop');r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error)});try{return await new Promise((ok,bad)=>{const q=db.transaction('entries','readonly').objectStore('entries').getAll();q.onsuccess=()=>ok(q.result.sort((a,b)=>a.id.localeCompare(b.id)));q.onerror=()=>bad(q.error)})}finally{db.close()}})}
async function download(event,name){const d=await event;assert.equal(await d.failure(),null);assert.match(d.suggestedFilename(),/\.html$/i);const bytes=await readFile(await d.path()),file=join(out,name+'.html');await writeFile(file,bytes);console.log('HTML_LANG_ACTUAL_DOWNLOAD '+JSON.stringify({name,bytes:bytes.length,filename:d.suggestedFilename()}));return file}
async function languageAudit(p,scope,width){
 const proof=await p.evaluate(()=>{
  const root=document.querySelector('#reader-grid'),title=document.querySelector('.reader-title h1'),tamil=/[\u0B80-\u0BFF]/u,latin=/[A-Za-z]/u,runs=[];for(const region of [root,title].filter(Boolean)){const walker=document.createTreeWalker(region,NodeFilter.SHOW_TEXT);let n;
  while(n=walker.nextNode()){const text=n.nodeValue||'',el=n.parentElement;if(!el||!text.trim())continue;const inLiteral=!!el.closest('pre,code,svg,math'),declared=el.closest('[lang]')?.getAttribute('lang')||'',isTamil=tamil.test(text),isLatin=latin.test(text);if(isTamil||declared==='ta'||declared.startsWith('ta-'))runs.push({text,tag:el.localName,lang:declared,inLiteral,isTamil,isLatin,hidden:!!el.closest('[hidden]'),inline:getComputedStyle(el).display==='inline',region:region===title?'document-title':'learning-content'})}}
  return{rootLang:document.documentElement.lang,tamilRuns:runs.filter(x=>x.isTamil&&!x.inLiteral),literalRuns:runs.filter(x=>x.inLiteral),latinInTamil:runs.filter(x=>!x.inLiteral&&x.isLatin&&(x.lang==='ta'||x.lang.startsWith('ta-'))),overflow:document.documentElement.scrollWidth>innerWidth+1,allLang:[...root.querySelectorAll('[lang]')].map(el=>({tag:el.localName,lang:el.lang,text:el.textContent})),externalLinks:[...root.querySelectorAll('a[href^="https:"]')].map(a=>({href:a.getAttribute('href'),text:a.textContent}))}
 })
 assert.equal(proof.rootLang,'en');assert.equal(proof.overflow,false);assert.ok(proof.tamilRuns.length>0)
 const untagged=proof.tamilRuns.filter(x=>!(x.lang==='ta'||x.lang.startsWith('ta-'))),literalTagged=proof.literalRuns.filter(x=>x.lang==='ta'||x.lang.startsWith('ta-'))
 // Mixed text node under ta incorrectly covers Latin as well. Preserve
 // explicit authored language if already supported, but don't guess Latin.
 const misTaggedLatin=proof.latinInTamil.filter(x=>x.text!==explicitTa)
 if(untagged.length||literalTagged.length||misTaggedLatin.length)issues.push({scope,width,untagged:untagged.map(x=>x.text),literalTagged:literalTagged.map(x=>x.text),misTaggedLatin:misTaggedLatin.map(x=>x.text)})
 console.log('HTML_LANG_METADATA '+JSON.stringify({scope,width,rootLang:proof.rootLang,tamilRuns:proof.tamilRuns.length,untagged,literalRuns:proof.literalRuns,misTaggedLatin,allLang:proof.allLang,overflow:proof.overflow}))
 observed.push({scope,width,tamilRuns:proof.tamilRuns.length,untagged:untagged.length,literalRuns:proof.literalRuns.length})
 return proof
}
async function noteExact(p,scope,width,explicitSource){
 const card=p.locator('.read-card').filter({has:p.getByRole('heading',{name:noteTitle,exact:true})});assert.equal(await card.count(),1)
 const body=card.locator('.read-content')
 const actual=await body.evaluate(el=>{
  const get=t=>[...el.querySelectorAll(t)].map(x=>x.textContent)
  const styles=el.querySelector('strong'),a=el.querySelector('a[href]'),em=el.querySelector('em')
  return{p:get('p'),th:get('th'),td:get('td'),code:get('pre code'),bold:styles?.textContent,boldWeight:styles?getComputedStyle(styles).fontWeight:null,em:em?.textContent,emStyle:em?getComputedStyle(em).fontStyle:null,link:a?.textContent,href:a?.getAttribute('href'),decoration:a?getComputedStyle(a).textDecorationLine:null,langs:[...el.querySelectorAll('[lang]')].map(x=>({text:x.textContent,lang:x.getAttribute('lang')}))}
 })
 for(const t of [pure,mixed,space,explicitTa,explicitEn,latin,joiners])assert.ok(actual.p.includes(t),JSON.stringify({scope,width,missing:t,actual:actual.p}))
 assert.deepEqual(actual.th,[tableH,'English column']);assert.deepEqual(actual.td,[tableD,'English value']);assert.deepEqual(actual.code,[code]);assert.equal(actual.bold,bold);assert.ok(Number(actual.boldWeight)>=600);assert.equal(actual.em,'English emphasis');assert.equal(actual.emStyle,'italic');assert.equal(actual.link,link);assert.equal(actual.href,'https://example.invalid/tamil');assert.ok(actual.decoration.includes('underline'))
 if(explicitSource.ta)assert.ok(actual.langs.some(x=>x.text===explicitTa&&x.lang==='ta'),'Supported explicit Tamil lang must preserve');if(explicitSource.en)assert.ok(actual.langs.some(x=>x.text===explicitEn&&x.lang==='en'),'Supported explicit English lang must preserve')
 console.log('HTML_LANG_NOTE_EXACT '+JSON.stringify({scope,width,exactText:true,whitespace:true,code:true,format:true,link:true,table:true,explicitSource,explicitExport:actual.langs.filter(x=>[explicitTa,explicitEn].includes(x.text))}))
 // Actual trusted mouse drag across the bilingual sentence, using geometry
 // from existing text nodes only. Never inject a selection range.
 const paragraph=body.getByText(mixed,{exact:true});await paragraph.scrollIntoViewIfNeeded();const point=await paragraph.evaluate(el=>{const walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT),nodes=[];for(let n=walker.nextNode();n;n=walker.nextNode())if(n.nodeValue)nodes.push(n);const r=document.createRange();r.setStart(nodes[0],0);r.setEnd(nodes.at(-1),nodes.at(-1).nodeValue.length);const b=r.getBoundingClientRect(),rects=[...r.getClientRects()];return{left:b.left,right:b.right,y:(b.top+b.bottom)/2,oneLine:Math.min(...rects.map(x=>x.bottom))-Math.max(...rects.map(x=>x.top))>2}})
 if(point.oneLine){await p.mouse.move(point.left+0.5,point.y);await p.mouse.down();await p.mouse.move(point.right-0.5,point.y,{steps:12});await p.mouse.up();const selected=await p.evaluate(()=>getSelection()?.toString());assert.equal(selected,mixed,'Actual mixed-script selection across inline language runs must preserve exact text');console.log('HTML_LANG_NATIVE_SELECTION '+JSON.stringify({scope,width,selected,exact:true}));if(scope==='notes-book'){await p.keyboard.press('Control+c');const paste=await p.context().newPage();try{await paste.setContent('<textarea aria-label="Native paste verification"></textarea>');await paste.getByRole('textbox').focus();await paste.keyboard.press('Control+v');assert.equal(await paste.getByRole('textbox').inputValue(),mixed,'Trusted copy/paste across generated language spans must preserve every character');console.log('HTML_LANG_NATIVE_COPY '+JSON.stringify({scope,width,exact:true}))}finally{await paste.close()};await p.bringToFront()}}
 else {assert.notEqual(scope,'notes-book','Book fixture must permit real mixed-script selection');console.log('HTML_LANG_SELECTION_GEOMETRY_SKIP '+JSON.stringify({scope,width,reason:'Wrapped phrase; no artificial selection'}))}
}
async function bookTocExact(p,width){
 const toc=p.getByRole('navigation',{name:'Contents'});await toc.waitFor()
 const rows=await toc.locator('li').evaluateAll(items=>items.map(li=>{
  const a=li.querySelector('a'),inner=a?.querySelector('[lang=ta]'),badge=li.querySelector(':scope > .notes-html-toc-row > span'),style=el=>{const s=getComputedStyle(el);return{float:s.cssFloat,color:s.color,fontSize:s.fontSize,margin:s.marginInlineStart}}
  const target=a&&document.querySelector(a.getAttribute('href'));return{title:a?.textContent,href:a?.getAttribute('href'),heading:target?.querySelector('h2')?.textContent,lang:inner?.getAttribute('lang'),innerText:inner?.textContent,innerStyle:inner&&style(inner),anchorStyle:a&&style(a),badgeText:badge?.textContent,badgeStyle:badge&&style(badge)}
 }))
 assert.equal(rows.length,2)
 assert.deepEqual(rows.map(r=>r.title).sort(),[noteTitle,mixedTitle].sort())
 for(const [i,row] of rows.entries()){
  assert.equal(row.heading,row.title);assert.equal(row.lang,'ta');assert.equal(row.href,'#study-item-'+i)
  assert.equal(row.badgeText,'Chapter '+(i+1));assert.equal(row.badgeStyle.float,'right')
  assert.ok(Number.parseFloat(row.badgeStyle.fontSize)<Number.parseFloat(row.anchorStyle.fontSize))
  assert.equal(row.innerStyle.float,'none','Tamil title text must not float like the separate chapter badge')
  assert.equal(row.innerStyle.color,row.anchorStyle.color,'Tamil title must retain link color')
  assert.equal(row.innerStyle.fontSize,row.anchorStyle.fontSize,'Tamil title must retain link size')
  assert.equal(Number.parseFloat(row.innerStyle.margin),0)
 }
 const mixedRow=rows.find(r=>r.title===mixedTitle);assert.equal(mixedRow.innerText,'தமிழ்')
 await toc.getByRole('link',{name:mixedTitle,exact:true}).click()
 await p.waitForFunction(href=>location.hash===href,mixedRow.href)
 assert.equal(await p.locator(mixedRow.href).getByRole('heading',{name:mixedTitle,exact:true}).count(),1)
 assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false)
 console.log('HTML_LANG_BOOK_TOC '+JSON.stringify({width,rows,anchor:true,overflow:false}))
}
const browser=await chromium.launch({headless:true})
try{
 let workspaceFile,noteFile,bookFile,explicitSource={ta:false,en:false}
 {
  const c=await browser.newContext({viewport:{width:1280,height:800},acceptDownloads:true,reducedMotion:'reduce'}),p=await c.newPage();p.setDefaultTimeout(60000);p.on('pageerror',e=>errors.push(e.message));p.on('request',r=>{if(/^https?:/.test(r.url())&&new URL(r.url()).origin!==origin)requests.push(r.url())})
  await p.goto(url);await p.locator('#desktop .finder-desktop').waitFor();await seed(p);await p.reload();await p.locator('#desktop .finder-desktop').waitFor();const before=await snapshot(p)
  await btn(p,'Language Notes.notes — Notes File').dblclick();const w=p.locator('.window.active:not([hidden])[data-entry-id=notes]');await w.waitFor();let bookEvent=p.waitForEvent('download');await chooseNotesExport(p,w,'book','html');bookFile=await download(bookEvent,'notes-book');await w.getByRole('status').filter({hasText:/HTML download prepared/i}).waitFor();await btn(w,'Open note '+noteTitle).click();const rich=w.locator('.notes-reader-body>.rich');await rich.locator('p').first().waitFor()
  explicitSource=await rich.evaluate((el,[ta,en])=>({ta:[...el.querySelectorAll('[lang=ta]')].some(x=>x.textContent===ta),en:[...el.querySelectorAll('[lang=en]')].some(x=>x.textContent===en)}),[explicitTa,explicitEn]);console.log('HTML_LANG_AUTHORED_SUPPORT '+JSON.stringify(explicitSource))
  let event=p.waitForEvent('download');await btn(w,'Save as HTML').click();noteFile=await download(event,'single-note');await btn(w,'Close window').click();await w.waitFor({state:'hidden'})
  await openDesktopActions(p);await openSettingsTile(p,'Export study content');const d=p.getByRole('dialog',{name:'Export study content',exact:true});await d.waitFor();await d.getByRole('combobox',{name:'Export format'}).selectOption('html');event=p.waitForEvent('download');await btn(d,'Save export').click();workspaceFile=await download(event,'workspace');await d.getByRole('status').filter({hasText:/HTML download prepared/i}).waitFor();await btn(d,'Close dialog').click();assert.deepEqual(await snapshot(p),before,'HTML export must not rewrite saved library');await c.close()
 }
 for(const width of (process.env.STUDY_HTML_LANG_WIDTHS||'1280,390').split(',').map(Number)){
  const c=await browser.newContext({viewport:{width,height:width===390?844:800},hasTouch:width===390,isMobile:width===390,offline:true,deviceScaleFactor:1}),p=await c.newPage(),network=[],localErrors=[];p.setDefaultTimeout(45000);p.on('request',r=>{if(/^https?:/.test(r.url()))network.push(r.url())});p.on('pageerror',e=>localErrors.push(e.message))
  for(const [scope,file] of [['single-note',noteFile],['notes-book',bookFile],['workspace',workspaceFile]]){
   await p.goto(pathToFileURL(file).href);await p.waitForFunction(()=>document.documentElement.dataset.readerReady==='true');await p.evaluate(()=>document.fonts.ready);await noteExact(p,scope,width,explicitSource);const proof=await languageAudit(p,scope,width)
   if(scope==='workspace'){
    assert.equal(await p.getByRole('tab').count(),5)
    // Check actual saved content/title in every category, not hidden markup
    // only. Language auditing above includes all static cards, including
    // those subsequently shown through real tabs.
    const checks=[['Terms (1)',['தமிழ் term','தமிழ் பொருள்','Memory தமிழ் நினைவு','தமிழ் விளக்கம் English']],['Concepts (1)',['கணினி concept','Concept தமிழ் நினைவு','தமிழ் கருத்து explanation','தமிழ் கருத்துரை English']],['Sticky (1)',['தமிழ் நினைவூட்டல்','தமிழ் ஒட்டுக் குறிப்பு English']],['Flowcharts (1)',['தமிழ் diagram',flow]]]
    for(const [tab,expected] of checks){await p.getByRole('tab',{name:tab,exact:true}).click();assert.equal(await p.locator('.read-card:visible').count(),1);const card=p.locator('.read-card:visible'),text=await card.textContent();for(const value of expected)assert.ok(text.includes(value),JSON.stringify({tab,value,text}));if(tab.startsWith('Flowcharts'))assert.ok((await card.locator('pre code').allTextContents()).includes(flow),'Exact Mermaid source literal');assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);console.log('HTML_LANG_CATEGORY_EXACT '+JSON.stringify({width,tab,values:expected.length}))}
    assert.ok(proof.literalRuns.some(x=>x.text===code));assert.ok(proof.literalRuns.some(x=>x.text===flow))
   }else {assert.equal(await p.getByRole('tab').count(),0);if(scope==='notes-book')await bookTocExact(p,width)}
  }
  assert.deepEqual(network,[]);assert.deepEqual(localErrors,[]);await c.close()
 }
 assert.deepEqual(errors,[]);assert.deepEqual(requests,[]);console.log('HTML_LANG_NATIVE_RESULT '+JSON.stringify({observed,issues,explicitSource}))
 if(process.env.STUDY_HTML_LANG_STRICT==='1')assert.deepEqual(issues,[],'Tamil prose/title/field runs must inherit ta; Latin and code literal must not be relabeled')
}finally{await browser.close();server.closeAllConnections?.();await new Promise(ok=>server.close(ok))}
