/** Test-only actual Study Desktop downloads → file:// offline reader.
 * Synthetic records only. Product 44px target is reported separately from
 * WCAG 2.2 AA 24px dimension (which has spacing/inline exceptions). */
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile,stat,mkdir,writeFile} from 'node:fs/promises'
import {resolve,join,extname} from 'node:path'
import {pathToFileURL} from 'node:url'
import {createRequire} from 'node:module'
import {openDesktopActions,openSettingsTile,closeSettingsWindow} from '../desktop-actions-helper.mjs'
const require=createRequire(import.meta.url),{chromium}=require(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const dist=resolve(process.argv[2]||'dist'),prefix='/study-desktop/',out=resolve(process.env.STUDY_HTML_A11Y_ARTIFACTS||'/tmp/study-html-reader-a11y'),mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.wasm':'application/wasm','.woff2':'font/woff2','.ttf':'font/ttf','.bin':'application/octet-stream'}
await stat(join(dist,'index.html'));await mkdir(out,{recursive:true});const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://localhost'),leaf=decodeURIComponent(u.pathname.slice(prefix.length))||'index.html';if(req.method!=='GET'||!u.pathname.startsWith(prefix)||leaf.includes('/')||leaf.includes('\\')||leaf==='.'||leaf==='..')throw Error();const bytes=await readFile(join(dist,leaf));res.writeHead(200,{'Content-Type':mime[extname(leaf)]||'application/octet-stream','Cache-Control':'no-cache'});res.end(bytes)}catch{res.writeHead(404);res.end()}})
await new Promise((ok,bad)=>server.listen(0,'127.0.0.1',ok).once('error',bad));const url='http://127.0.0.1:'+server.address().port+prefix,origin=new URL(url).origin,btn=(s,n)=>s.getByRole('button',{name:n,exact:true})
const ts=1700000000000,row=(id,parentId,type,name,x={})=>({id,parentId,type,name,updated:ts,order:ts,...x})
// Exact known Tiptap multicolor Highlight extension serialized default
// picker (#fff090, color inherit), plus semantic unstyled mark and real
// authored custom values. No external link ever clicked by this test.
const noteBody='<p>தமிழ் English readable saved note text.</p><p><mark>Plain default highlight</mark> <a href="https://example.invalid/reference"><mark>Default highlight link</mark></a> <mark><a href="https://example.invalid/reference">Link inside default highlight</a></mark></p><p><mark data-color="#fff090" style="background-color: #fff090; color: inherit">Toolbar default highlight</mark> <a href="https://example.invalid/reference"><mark data-color="#fff090" style="background-color: #fff090; color: inherit">Toolbar highlight link</mark></a> <mark data-color="#fff090" style="background-color: #fff090; color: inherit"><a href="https://example.invalid/reference">Link inside toolbar highlight</a></mark></p><p><mark style="background-color:#ffd5e7;color:inherit">Pastel inherited தமிழ்</mark> <mark style="background-color:lightgreen">Pastel named ink</mark> <span style="color:navy"><mark style="background-color:#ffd5e7;color:inherit">Custom ancestor ink</mark></span> <mark style="background-color:#fff090;color:navy">Custom explicit yellow ink</mark> <mark style="background-color:rgba(255,240,144,.2);color:inherit">Custom translucent highlight</mark></p><p><mark data-color="#16324b" style="background-color: #16324b; color: #ffffff">Custom dark highlight</mark> <mark data-color="#ffd5e7" style="background-color: #ffd5e7; color: #4a1331">Custom pink highlight</mark> <a href="https://example.invalid/reference"><mark data-color="#16324b" style="background-color: #16324b; color: inherit">Custom authored highlight link</mark></a></p><pre><code>const label = "தமிழ்";\nreturn label;</code></pre>'
const entries=[row('notes','','notes','Reader A11Y Notes'),row('note','notes','note','Highlight accessibility note',{html:noteBody}),row('folder1','','folder','Reader Folder 1'),row('folder2','folder1','folder','Reader Folder 2'),row('folder3','folder2','folder','Reader Folder 3'),row('folder4','folder3','folder','Reader Folder 4'),row('other','folder4','notes','Deep reader file'),row('other-note','other','note','Deep saved note',{html:'<p>Separate saved note.</p>'}),row('terms','','deck','Reader A11Y Terms'),row('term','terms','card','Reader sample term',{trick:'Synthetic memory'})]
const errors=[],requests=[],observations=[],productGaps=[],contrastGaps=[]
async function seed(p){await p.evaluate(async rows=>{const pointer=JSON.parse(localStorage.getItem('study.desktop.active-library.v1')||'null'),db=await new Promise((ok,bad)=>{const r=indexedDB.open(pointer?.active.name||'study-desktop');r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error);r.onupgradeneeded=()=>{r.transaction.abort();bad(Error('unexpected fresh test database'))}});try{await new Promise((ok,bad)=>{const tx=db.transaction('entries','readwrite');const store=tx.objectStore('entries'),q=store.count();q.onsuccess=()=>{if(q.result!==0){tx.abort();return}rows.forEach(row=>store.put(row))};tx.oncomplete=ok;tx.onerror=()=>bad(tx.error);tx.onabort=()=>bad(Error('test database was not empty'))})}finally{db.close()}},entries)}
async function actualDownload(p,event,name){const d=await event;assert.equal(await d.failure(),null);assert.match(d.suggestedFilename(),/\.html$/i);const bytes=await readFile(await d.path());const file=join(out,name+'.html');await writeFile(file,bytes);const h=bytes.toString('utf8');assert.match(h,/<!doctype html>/i);for(const word of ['Toolbar default highlight','Toolbar highlight link','Custom dark highlight','Custom pink highlight','தமிழ்'])assert.ok(h.includes(word),word);console.log('HTML_A11Y_ACTUAL_DOWNLOAD '+JSON.stringify({name,bytes:bytes.length,filename:d.suggestedFilename()}));return file}
const contrastProof=async p=>p.locator('.read-card:visible').filter({hasText:'Highlight accessibility note'}).evaluate(el=>{
 const parse=s=>{const a=s.match(/[\d.]+/g)?.map(Number)??[],k=s.startsWith('color(srgb ')?255:1;return a.length>=3?[a[0]*k,a[1]*k,a[2]*k,a[3]??1]:[0,0,0,0]}
 const blend=(fg,bg)=>fg.slice(0,3).map((v,i)=>v*fg[3]+bg[i]*(1-fg[3]))
 const background=node=>{const chain=[];for(let n=node;n;n=n.parentElement){const c=parse(getComputedStyle(n).backgroundColor);chain.push(c);if(c[3]>=.999)break}let rgb=[255,255,255];for(const c of chain.reverse())rgb=blend(c,rgb);return {rgb,opaque:chain.some(c=>c[3]>=.999)}}
 const lum=rgb=>rgb.map(v=>v/255).map(v=>v<=.04045?v/12.92:Math.pow((v+.055)/1.055,2.4)).reduce((a,v,i)=>a+v*[.2126,.7152,.0722][i],0)
 const one=node=>{const s=getComputedStyle(node),bg=background(node),fg=parse(s.color),l=[lum(blend(fg,bg.rgb)),lum(bg.rgb)].sort((a,b)=>b-a);return{text:node.textContent.trim(),color:s.color,background:bg.rgb,opaque:bg.opaque,ratio:Math.round((l[0]+.05)/(l[1]+.05)*100)/100,font:s.fontSize,style:node.getAttribute('style'),mark:node.closest('mark')?.getAttribute('style')}}
 const markers=[...el.querySelectorAll('mark')].map(mark=>one(mark.querySelector('a[href]')??mark))
 return {markers,body:one(el.querySelector('.read-content p')),code:one(el.querySelector('pre code')),overflow:document.documentElement.scrollWidth>innerWidth+1,theme:document.documentElement.dataset.theme,paper:getComputedStyle(document.documentElement).getPropertyValue('--paper').trim(),scale:getComputedStyle(document.documentElement).getPropertyValue('--text-size').trim()}
})
// All standalone visible reader controls. Authored INLINE rich-text links
// have a WCAG size exception and are reported separately, never mislabeled
// as a failed 24px rule. Library-path links and TOC are standalone controls.
const UI='button,input:not([type=hidden]),select,summary,.library-map a,.notes-html-toc a'
async function measureControls(p,scope='document'){
 const loc=p.locator(UI);const count=await loc.count(),result=[]
 for(let i=0;i<count;i++){
  const l=loc.nth(i);if(!await l.isVisible())continue
  await l.evaluate(el=>el.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'}))
  const m=await l.evaluate(el=>{const b=el.getBoundingClientRect(),hit=document.elementFromPoint(b.x+b.width/2,b.y+b.height/2),label=el.getAttribute('aria-label')||Array.from(el.labels||[],x=>x.textContent?.trim()).filter(Boolean).join(' ')||el.textContent?.trim()||el.title||el.getAttribute('placeholder')||'';const metrics=/^font-(?:smaller|normal|larger)$/.test(el.id)?(()=>{const style=getComputedStyle(el),range=document.createRange();range.selectNodeContents(el);const text=range.getBoundingClientRect();return{minWidth:style.minWidth,minHeight:style.minHeight,font:style.fontFamily,fontSize:style.fontSize,fontWeight:style.fontWeight,paddingInlineStart:style.paddingInlineStart,paddingInlineEnd:style.paddingInlineEnd,clientWidth:el.clientWidth,scrollWidth:el.scrollWidth,textWidth:Math.round(text.width*100)/100,textFits:text.left>=b.left-.5&&text.right<=b.right+.5&&text.top>=b.top-.5&&text.bottom<=b.bottom+.5}})():undefined;return{tag:el.tagName,role:el.getAttribute('role'),id:el.id,name:label,title:el.title,w:Math.round(b.width*100)/100,h:Math.round(b.height*100)/100,hit:!!hit&&(el===hit||el.contains(hit)),disabled:!!el.disabled,visible:!el.closest('[hidden],[inert]'),insideReader:!!el.closest('.reader-header,.reader-main'),metrics}})
  if(!m.visible||m.disabled)continue
  // Native accessibility snapshot if this pinned Playwright supports it;
  // explicit role/name checks for key controls below regardless.
  if(typeof l.ariaSnapshot==='function'){try{m.ax=(await l.ariaSnapshot()).split('\n')[0]}catch{}}
  m.product44=m.w>=43.9&&m.h>=43.9;m.dimensions24=m.w>=23.9&&m.h>=23.9;result.push(m)
 }
 return {scope,result}
}
async function measurePhase(p,width,phase,coarse){const proof=await measureControls(p,phase),bad=coarse?proof.result.filter(x=>!x.product44):[];console.log('HTML_A11Y_CONTROLS '+JSON.stringify({width,phase,coarse,controls:proof.result,product44Gaps:bad.map(x=>({name:x.name,w:x.w,h:x.h})),under24Dimensions:proof.result.filter(x=>!x.dimensions24).map(x=>({name:x.name,w:x.w,h:x.h})),missingName:proof.result.filter(x=>!x.name),missedCenter:proof.result.filter(x=>!x.hit)}));for(const x of bad)productGaps.push({width,phase,name:x.name,w:x.w,h:x.h});observations.push({width,phase,coarse,count:proof.result.length});assert.ok(proof.result.every(x=>!!x.name),'Visible accessible UI control without a name');if(process.env.STUDY_HTML_A11Y_STRICT==='1')assert.ok(proof.result.every(x=>x.hit),JSON.stringify(proof.result.filter(x=>!x.hit)));return proof}
const browser=await chromium.launch({headless:true})
try{
 // Actual app UI → actual downloaded workspace and single-note HTML.
 let workspaceFile,noteFile,expectedSavedPaper='#20364d'
 if(process.env.STUDY_HTML_A11Y_OFFLINE_ONLY==='1'){workspaceFile=join(out,'workspace.html');noteFile=join(out,'single-note.html');await stat(workspaceFile);await stat(noteFile)}else {
  const c=await browser.newContext({viewport:{width:1280,height:800},acceptDownloads:true,reducedMotion:'reduce'}),p=await c.newPage();p.setDefaultTimeout(45000);p.on('pageerror',e=>errors.push(e.message));p.on('request',r=>{if(/^https?:/.test(r.url())&&new URL(r.url()).origin!==origin)requests.push(r.url())})
  await p.goto(url);await p.locator('#desktop .finder-desktop').waitFor();await seed(p);await p.reload();await p.locator('#desktop .finder-desktop').waitFor();await openDesktopActions(p);await openSettingsTile(p,'Themes');const themes=p.getByRole('dialog',{name:'Themes'});await themes.getByRole('radio',{name:'Glassmorphism Dark theme',exact:true}).check();await btn(themes,'Apply').click();await themes.waitFor({state:'hidden'});await p.waitForFunction(()=>document.documentElement.dataset.theme==='Glassmorphism Dark');expectedSavedPaper=await p.evaluate(()=>getComputedStyle(document.documentElement).getPropertyValue('--sheet').trim());await closeSettingsWindow(p)
  await btn(p,'Reader A11Y Notes.notes — Notes File').dblclick();const w=p.locator('.window.active:not([hidden])[data-entry-id=notes]');await w.waitFor();await btn(w,'Open note Highlight accessibility note').click();await w.locator('.notes-reader-body mark').first().waitFor();let event=p.waitForEvent('download');await btn(w,'Save as HTML').click();noteFile=await actualDownload(p,event,'single-note');await btn(w,'Close window').click();await w.waitFor({state:'hidden'})
  await openDesktopActions(p);await openSettingsTile(p,'Export study content');const d=p.getByRole('dialog',{name:'Export study content',exact:true});await d.waitFor();await d.getByRole('combobox',{name:'Export format'}).selectOption('html');event=p.waitForEvent('download');await btn(d,'Save export').click();workspaceFile=await actualDownload(p,event,'workspace');await d.getByRole('status').filter({hasText:/HTML download prepared/i}).waitFor();await btn(d,'Close dialog').click();await c.close()
 }
 // Actual generated files opened with no network in independent coarse
 // mobile/tablet browser contexts. Reader's Saved appearance = exported
 // Glassmorphism Dark. Dark/Light/Sepia are actual reader theme modes.
 for(const width of (process.env.STUDY_HTML_A11Y_WIDTHS||'390,820,1024,1280').split(',').map(Number)){
  const coarse=width<1280,c=await browser.newContext({viewport:{width,height:coarse?(width>=820?1180:844):800},hasTouch:coarse,isMobile:coarse,deviceScaleFactor:1,offline:true}),p=await c.newPage(),localErrors=[],network=[],activate=async l=>coarse?l.tap():l.click();p.setDefaultTimeout(45000);p.on('pageerror',e=>localErrors.push(e.message));p.on('request',r=>{if(/^https?:/.test(r.url()))network.push(r.url())})
  for(const [scope,file] of [['workspace',workspaceFile],['single-note',noteFile]]){
   await p.goto(pathToFileURL(file).href);await p.waitForFunction(()=>document.documentElement.dataset.readerReady==='true');await p.evaluate(()=>document.fonts.ready);assert.equal(await p.evaluate(()=>matchMedia('(pointer:coarse)').matches),coarse)
   assert.equal(await p.getByRole('button',{name:'Decrease reading text size',exact:true}).count(),1);assert.equal(await p.getByRole('button',{name:'Increase reading text size',exact:true}).count(),1);assert.equal(await p.getByRole('button',{name:'Standard reading text size',exact:true}).count(),1);assert.equal(await p.getByRole('button',{name:'Theme',exact:true}).count(),1)
   if(scope==='workspace'){assert.equal(await p.getByRole('tab').count(),5);assert.ok(await p.getByRole('tab',{name:'Notes (2)'}).isVisible());assert.equal(await p.getByRole('searchbox',{name:'Search saved items'}).count(),1)}else{assert.equal(await p.getByRole('tab').count(),0);assert.equal(await p.getByRole('searchbox').count(),0)}
   for(const theme of ['saved','dark','light','sepia']){
    if(theme!=='saved')await activate(p.locator('#reader-theme button[data-reader-theme='+theme+']'))
    const proof=await contrastProof(p);assert.equal(proof.theme,theme);assert.equal(proof.overflow,false);assert.equal(proof.markers.length,14)
    if(theme==='saved')assert.equal(proof.paper,expectedSavedPaper,'Export must retain active Glassmorphism Dark sheet appearance')
    // Exact custom authored background/foreground survive; don't assert
    // universal contrast for explicitly chosen custom color combinations.
    const dark=proof.markers.find(m=>m.text==='Custom dark highlight'),pink=proof.markers.find(m=>m.text==='Custom pink highlight');assert.deepEqual(dark.background,[22,50,75]);assert.equal(dark.color,'rgb(255, 255, 255)');assert.deepEqual(pink.background,[255,213,231]);assert.equal(pink.color,'rgb(74, 19, 49)')
    const ancestor=proof.markers.find(m=>m.text==='Custom ancestor ink'),yellow=proof.markers.find(m=>m.text==='Custom explicit yellow ink');assert.equal(ancestor.color,'rgb(0, 0, 128)');assert.equal(yellow.color,'rgb(0, 0, 128)');const defaults=proof.markers.filter(m=>!m.text.startsWith('Custom'));assert.equal(defaults.length,8);for(const m of defaults)if(m.ratio<4.5)contrastGaps.push({width,scope,theme,text:m.text,ratio:m.ratio})
    console.log('HTML_A11Y_CONTRAST '+JSON.stringify({width,scope,theme,...proof,defaultBelow45:defaults.filter(m=>m.ratio<4.5)}))
    if(process.env.STUDY_HTML_A11Y_SCREENSHOTS){await p.locator('.read-card:visible').filter({hasText:'Highlight accessibility note'}).scrollIntoViewIfNeeded();await p.screenshot({path:join(out,width+'-'+scope+'-'+theme+'.png')})}
   }
   await activate(p.getByRole('button',{name:'Increase reading text size',exact:true}));assert.equal(await p.evaluate(()=>getComputedStyle(document.documentElement).getPropertyValue('--text-size').trim()),'18px');assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false)
   const initial=await measurePhase(p,width,scope+'-initial',coarse);if(!coarse){const fonts=initial.result.filter(x=>/^font-(?:smaller|normal|larger)$/.test(x.id));assert.equal(fonts.length,3);for(const font of fonts){
    // The design sets a 36px MINIMUM, not a fixed width: the visible A−/A+
    // glyphs and system fallback metrics may need an extra pixel or two.
    // Keep all fine-pointer font buttons compact and genuinely readable.
    assert.equal(font.metrics?.minWidth,'36px');assert.equal(font.metrics?.minHeight,'30px')
    assert.ok(font.w>=35.9&&font.w<=44&&Math.abs(font.h-30)<=.1,'Fine pointer font controls must remain compact: '+JSON.stringify(font))
    assert.ok(font.metrics?.textFits&&font.metrics.scrollWidth<=font.metrics.clientWidth+1&&font.hit,'Fine pointer font label must be fully visible and hittable: '+JSON.stringify(font))
   }console.log('HTML_A11Y_FINE_FONT_INTRINSIC '+JSON.stringify({width,scope,fonts}))}
   if(scope==='workspace'){
    await p.getByRole('searchbox',{name:'Search saved items'}).fill('Highlight accessibility');await p.getByRole('button',{name:'Clear search',exact:true}).waitFor();await measurePhase(p,width,'workspace-search-clear',coarse);await activate(p.getByRole('button',{name:'Clear search',exact:true}))
    await activate(p.locator('.reader-file-path summary').first());await activate(p.locator('.library-map summary'));await measurePhase(p,width,'workspace-expanded-navigation',coarse)
    const deep=p.locator('.reader-file-path[open] ol li');assert.equal(await deep.count(),5)
   }
  }
  assert.deepEqual(network,[],'Downloaded HTML must work offline without external requests');assert.deepEqual(localErrors,[]);await c.close()
 }
 assert.deepEqual(errors,[]);assert.deepEqual(requests,[]);console.log('HTML_A11Y_NATIVE_RESULT '+JSON.stringify({observations,product44Gaps:productGaps,defaultContrastGaps:contrastGaps}))
 // Reproduction test is intentionally evidence-first. Report actual default
 // visual failures and product touch target misses distinctly; WCAG 2.2 AA
 // conformity cannot be decided from dimensions alone (e.g. inline links,
 // spacing exceptions). Use strict env only once fixing verified gaps.
 if(process.env.STUDY_HTML_A11Y_STRICT==='1'){assert.deepEqual(contrastGaps,[]);assert.deepEqual(productGaps,[])}
}finally{await browser.close();server.closeAllConnections?.();await new Promise(ok=>server.close(ok))}
