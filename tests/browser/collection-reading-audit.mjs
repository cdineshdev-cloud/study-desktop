/** Synthetic saved-reader readability/contrast audit, actual browser geometry.
 * No real library, no author-custom low contrast colors. Decorative/nonopaque
 * backgrounds are reported separately rather than fabricating contrast. */
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile,stat,mkdir} from 'node:fs/promises'
import {resolve,join,extname} from 'node:path'
import {createRequire} from 'node:module'
import {openDesktopActions,openSettingsTile,closeSettingsWindow} from '../desktop-actions-helper.mjs'
const require=createRequire(import.meta.url),{chromium}=require(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const dist=resolve(process.argv[2]||'dist'),prefix='/study-desktop/',out=resolve(process.env.STUDY_READ_AUDIT_ARTIFACTS||'/tmp/study-collection-read-audit'),mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.wasm':'application/wasm','.woff2':'font/woff2','.ttf':'font/ttf','.bin':'application/octet-stream'}
await stat(join(dist,'index.html'));await mkdir(out,{recursive:true});const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://localhost'),leaf=decodeURIComponent(u.pathname.slice(prefix.length))||'index.html';if(req.method!=='GET'||!u.pathname.startsWith(prefix)||leaf.includes('/')||leaf.includes('\\')||leaf==='.'||leaf==='..')throw Error();const bytes=await readFile(join(dist,leaf));res.writeHead(200,{'Content-Type':mime[extname(leaf)]||'application/octet-stream','Cache-Control':'no-cache'});res.end(bytes)}catch{res.writeHead(404);res.end()}});await new Promise((ok,bad)=>server.listen(0,'127.0.0.1',ok).once('error',bad));const url='http://127.0.0.1:'+server.address().port+prefix,origin=new URL(url).origin,btn=(s,n)=>s.getByRole('button',{name:n,exact:true}),ts=1700000000000,row=(id,parentId,type,name,x={})=>({id,parentId,type,name,updated:ts,order:ts,...x})
const titles={notes:'Network security தமிழ் notes',terms:'Network security தமிழ் term',concepts:'Network security தமிழ் concept',stickies:'Network security தமிழ் sticky',flows:'Network security தமிழ் flow'}
const rows=[row('notes','','notes','Reading Notes'),row('note','notes','note',titles.notes,{label:'Topic தமிழ்',html:'<h2>Important heading தமிழ்</h2><p>Readable saved note தமிழ் விளக்கம். <a href="https://example.invalid/reference">Reference link</a>.</p><ul><li>First item தமிழ்</li></ul><pre><code>const term = "தமிழ்";</code></pre>'}),row('terms','','deck','Reading Terms'),row('term','terms','card',titles.terms,{answer:'Meaning தமிழ் விளக்கம்',trick:'Memory trick தமிழ் நினைவு',html:'<p><strong>Examples:</strong> A natural example தமிழ்.</p><p><strong>Synonyms:</strong> Study words.</p><p><strong>தமிழ் சொல்:</strong> Extra content.</p>'}),row('concepts','','concepts','Reading Concepts'),row('concept','concepts','concept',titles.concepts,{label:'Topic தமிழ்',trick:'Memory trick தமிழ் நினைவு',answer:'Explanation தமிழ் விளக்கம்',html:'<p>Concept details தமிழ்.</p>'}),row('stickies','','stickies','Reading Sticky'),row('sticky','stickies','note',titles.stickies,{label:'Study Desktop Sticky Note v1',color:'mint',html:'<h2>Sticky idea தமிழ்</h2><p>Practice reminder தமிழ்.</p><p><a href="https://example.invalid/reference">Sticky reference</a></p>'}),row('flows','','flowcharts','Reading Flowcharts'),row('flow','flows','flowchart',titles.flows,{answer:'flowchart LR\n A[தமிழ்] --> B[Done]'})]
async function seed(p){return p.evaluate(async rows=>{const pointer=JSON.parse(localStorage.getItem('study.desktop.active-library.v1')||'null'),db=await new Promise((ok,bad)=>{const r=indexedDB.open(pointer?.active.name||'study-desktop');r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error);r.onupgradeneeded=()=>{r.transaction.abort();bad(Error('unexpected new database'))}});try{await new Promise((ok,bad)=>{const tx=db.transaction('entries','readwrite'),store=tx.objectStore('entries'),q=store.count();q.onsuccess=()=>{if(q.result!==0){tx.abort();return}rows.forEach(row=>store.put(row))};tx.oncomplete=ok;tx.onerror=()=>bad(tx.error);tx.onabort=()=>bad(Error('nonempty synthetic DB'))})}finally{db.close()}},rows)}
async function audit(scope,meta){
 const actual=await scope.evaluate(el=>{
  const parse=s=>{const m=s.match(/[\d.]+/g)?.map(Number)??[],k=s.startsWith('color(srgb ')?255:1;return m.length>=3?[m[0]*k,m[1]*k,m[2]*k,m[3]??1]:[0,0,0,0]},blend=(a,b)=>a.slice(0,3).map((v,i)=>v*a[3]+b[i]*(1-a[3])),lum=v=>v.map(x=>x/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4).reduce((a,x,i)=>a+x*[.2126,.7152,.0722][i],0),bg=e=>{const chain=[];let supported=true,opaque=false;for(let n=e;n;n=n.parentElement){const s=getComputedStyle(n),c=parse(s.backgroundColor);if(s.backgroundImage!=='none'||parseFloat(s.opacity)<.999)supported=false;chain.push(c);if(c[3]>=.999){opaque=true;break}}let rgb=[255,255,255];for(const c of chain.reverse())rgb=blend(c,rgb);return{rgb,opaque,supported}}
  const walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT),texts=[],gaps=[],overflow=[]
  for(let n=walker.nextNode();n;n=walker.nextNode()){
   const e=n.parentElement,text=n.nodeValue?.trim();if(!e||!text||e.closest('svg,script,style,[hidden],[aria-hidden=true],button:disabled,[aria-disabled=true]'))continue
   const s=getComputedStyle(e);if(s.display==='none'||s.visibility==='hidden'||Number(s.opacity)===0)continue
   const r=document.createRange();r.selectNodeContents(n);const b=r.getBoundingClientRect();if(b.width<2||b.height<2||b.bottom<=0||b.top>=innerHeight||b.right<=0||b.left>=innerWidth)continue
   const back=bg(e),fg=parse(s.color),l=[lum(blend(fg,back.rgb)),lum(back.rgb)].sort((a,b)=>b-a),ratio=Math.round((l[0]+.05)/(l[1]+.05)*100)/100,size=parseFloat(s.fontSize),large=size>=24||size>=18.66&&parseInt(s.fontWeight)>=700,threshold=large?3:4.5,rec={text:text.slice(0,140),tag:e.tagName,cls:String(e.className).slice(0,140),color:s.color,bg:back.rgb,opaque:back.opaque,supported:back.supported,ratio,size,weight:s.fontWeight,threshold,rect:{x:b.x,y:b.y,w:b.width,h:b.height}}
   texts.push(rec);if(back.opaque&&back.supported&&ratio<threshold)gaps.push(rec)
   // Only own text-bearing element's actual scroll width; intentional
   // scrollable code and ellipsis controls are reported, not blanket errors.
   if(e.scrollWidth>e.clientWidth+2&&e.clientWidth>5&&s.overflowX==='hidden'&&s.textOverflow!=='ellipsis')overflow.push({...rec,width:e.clientWidth,scroll:e.scrollWidth})
  }
  return{textCount:texts.length,gaps,overflow,tamil:texts.filter(r=>/[\u0b80-\u0bff]/u.test(r.text)),windowOverflow:el.scrollWidth>el.clientWidth+2}
 })
 console.log('COLLECTION_READ_AUDIT '+JSON.stringify({...meta,...actual}));return actual
}
const browser=await chromium.launch({headless:true}),results=[]
try{
 for(const width of (process.env.STUDY_READ_AUDIT_WIDTHS||'1280,320').split(',').map(Number)){
  const touch=width<=650,c=await browser.newContext({viewport:{width,height:touch?780:800},hasTouch:touch,isMobile:touch,deviceScaleFactor:1,reducedMotion:'reduce'}),p=await c.newPage(),errors=[],network=[]
  p.on('pageerror',e=>errors.push(e.message));p.on('request',r=>{if(/^https?:/.test(r.url())&&new URL(r.url()).origin!==origin)network.push(r.url())})
  await p.goto(url);await p.locator('#desktop .finder-desktop').waitFor();await seed(p);await p.reload();await p.locator('#desktop .finder-desktop').waitFor()
  for(const theme of (process.env.STUDY_READ_AUDIT_THEMES||'Light|Dark|Sepia').split('|')){
   await openDesktopActions(p);await openSettingsTile(p,'Themes');const dialog=p.getByRole('dialog',{name:'Themes'});await dialog.getByRole('radio',{name:theme+' theme',exact:true}).check();await btn(dialog,'Apply').click();await dialog.waitFor({state:'hidden'});await p.waitForFunction(t=>document.documentElement.dataset.theme===t,theme);await closeSettingsWindow(p)
   for(const [id,label] of [['notes','Reading Notes.notes — Notes File'],['terms','Reading Terms.terms — Terms File'],['concepts','Reading Concepts.concept — Concept File'],['stickies','Reading Sticky.sticky — Sticky File'],['flows','Reading Flowcharts.flowchart — Flowchart File']].filter(([id])=>!process.env.STUDY_READ_AUDIT_TYPE||id===process.env.STUDY_READ_AUDIT_TYPE)){
    const tile=btn(p,label);if(touch)await tile.tap();else await tile.dblclick();const w=p.locator('.window.active:not([hidden])[data-entry-id='+JSON.stringify(id)+']');await w.waitFor();const max=btn(w,'Maximize / restore window');if(!touch&&await max.isVisible())await max.click()
    if(id==='notes'){await btn(w,'Open note '+titles.notes.replace(/\.notes$/,'')).click();await w.locator('.notes-reader-body .rich').waitFor()}
    if(id==='terms')await w.locator('[data-card-id=term]').waitFor()
    if(id==='concepts')await w.locator('[data-card-id=concept]').waitFor()
    if(id==='stickies')await w.locator('[data-sticky-id=sticky]').waitFor()
    if(id==='flows'){await btn(w,'Open '+titles.flows).click();await w.locator('.flowchart-diagram').waitFor();await w.locator('summary').filter({hasText:'Original Mermaid code'}).click()}
    if(id==='concepts'){
     const g=await w.evaluate(w=>{const header=w.querySelector('.collection-list-header'),search=w.querySelector('.concept-search-controls'),card=w.querySelector('.collection-concept-card'),group=w.querySelector('.collection-group'),count=header.querySelector('small'),heading=header.querySelector('h2'),add=header.querySelector('button[aria-label="Add concept"]'),exporter=header.querySelector('button[aria-label="Export"],button[aria-label="Export collection"]'),find=search.querySelector('button[aria-label="Open search concepts"]'),toggle=search.querySelector('.concept-flash-switch'),rect=e=>{const b=e.getBoundingClientRect(),hit=document.elementFromPoint(b.x+b.width/2,b.y+b.height/2);return{x:b.x,y:b.y,w:b.width,h:b.height,bottom:b.bottom,right:b.right,hit:!!hit&&(e===hit||e.contains(hit)),text:e.textContent.trim()}};return{window:rect(w),header:rect(header),search:rect(search),card:rect(card),group:rect(group),count:rect(count),heading:rect(heading),headingSemantic:heading.tagName==='H2'&&!heading.closest('[hidden],[aria-hidden=true]'),add:rect(add),exporter:rect(exporter),find:rect(find),toggle:rect(toggle),firstCardOffset:card.getBoundingClientRect().top-w.getBoundingClientRect().top,overflow:w.scrollWidth>w.clientWidth+1}})
     console.log('CONCEPT_TOOLBAR_READ_GEOMETRY '+JSON.stringify({width,theme,...g}))
     if(process.env.STUDY_CONCEPT_TOOLBAR_STRICT==='1'&&touch){assert.equal(g.count.text,'1 concept');assert.equal(g.headingSemantic,true);assert.ok(g.heading.w<=1&&g.heading.h<=1,'Redundant generic heading remains available semantically, not visually');assert.ok(Math.abs(g.count.y-(g.add.y+g.add.h/2-g.count.h/2))<=2,'Count and actions must share compact first row');assert.ok(g.header.h<=46&&g.add.hit&&g.exporter.hit&&g.find.hit&&g.toggle.hit&&!g.overflow,JSON.stringify(g));assert.ok([g.add,g.exporter,g.find,g.toggle].every(x=>x.h>=43.9),JSON.stringify(g))}
    }
    const proof=await audit(w,{width,theme,type:id});results.push({width,theme,type:id,gaps:proof.gaps.length,overflow:proof.overflow.length});await w.screenshot({path:join(out,width+'-'+theme+'-'+id+'.png')})
    await btn(w,'Close window').click();await w.waitFor({state:'hidden'})
   }
   if(!process.env.STUDY_READ_AUDIT_TYPE){await openDesktopActions(p);await openSettingsTile(p,'Themes');const settings=p.getByRole('dialog',{name:'Themes'});const proof=await audit(settings,{width,theme,type:'settings'});results.push({width,theme,type:'settings',gaps:proof.gaps.length,overflow:proof.overflow.length});await settings.screenshot({path:join(out,width+'-'+theme+'-settings.png')});await btn(settings,'Close dialog').click();await settings.waitFor({state:'hidden'});await closeSettingsWindow(p)}
  }
  assert.deepEqual(errors,[]);assert.deepEqual(network,[]);await c.close()
 }
 console.log('COLLECTION_READ_AUDIT_SUMMARY '+JSON.stringify(results))
}finally{await browser.close();server.closeAllConnections?.();await new Promise(ok=>server.close(ok))}
