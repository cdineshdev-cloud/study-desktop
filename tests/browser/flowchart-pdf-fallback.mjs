import {chooseNotesExport} from './notes-export-sheet-helper.mjs'
import {chooseVisualFormat} from './visual-export-sheet-helper.mjs'
/** Native actual PDF/PNG download gate for the two valid Mermaid families
 * with unsupported vector blend/transparency. Text outside those diagrams
 * stays genuinely selectable. Synthetic disposable browser origin only. */
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile,stat,mkdir,mkdtemp,rm,writeFile} from 'node:fs/promises'
import {resolve,join,extname} from 'node:path'
import {tmpdir} from 'node:os'
import {createRequire} from 'node:module'
import {execFileSync} from 'node:child_process'
import {PDFDocument,PDFName,PDFRawStream} from 'pdf-lib'
const {chromium}=createRequire(import.meta.url)(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const dist=resolve(process.argv[2]||'dist'),prefix='/study-desktop/',mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.wasm':'application/wasm','.woff2':'font/woff2','.ttf':'font/ttf'}
await stat(join(dist,'index.html'))
const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://localhost'),leaf=decodeURIComponent(u.pathname.slice(prefix.length))||'index.html';if(req.method!=='GET'||!u.pathname.startsWith(prefix)||leaf.includes('/')||leaf.includes('\\')||leaf==='.'||leaf==='..')throw Error('not found');const body=await readFile(join(dist,leaf));res.writeHead(200,{'Content-Type':mime[extname(leaf)]||'application/octet-stream','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'});res.end(body)}catch{if(!res.headersSent)res.writeHead(404);res.end()}})
await new Promise(ok=>server.listen(0,'127.0.0.1',ok))
const url='http://127.0.0.1:'+server.address().port+prefix,btn=(scope,name)=>scope.getByRole('button',{name,exact:true}),sourceA='gantt\n title Project schedule\n dateFormat YYYY-MM-DD\n section Work\n First :a1, 2026-01-01, 3d\n Next :after a1, 2d',sourceB='sankey-beta\n A,B,10\n B,C,8'
const output=process.env.STUDY_FLOW_FALLBACK_SHOTS||await mkdtemp(join(tmpdir(),'study-flow-fallback-'));await mkdir(output,{recursive:true})
const browser=await chromium.launch({headless:true,...(process.env.STUDY_CHROMIUM?{executablePath:process.env.STUDY_CHROMIUM,args:['--no-sandbox']}:{})})
try{
 for(const [width,height,touch,theme] of [[1280,800,false,'Dark'],[390,844,true,'Retro']]){
  const context=await browser.newContext({viewport:{width,height},isMobile:touch,hasTouch:touch,acceptDownloads:true,reducedMotion:'reduce'}),page=await context.newPage();page.setDefaultTimeout(20000)
  const errors=[],offsite=[];page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(/^https?:/.test(r.url())&&!r.url().startsWith(url))offsite.push(r.url())})
  await page.goto(url);await page.locator('#files').waitFor();await page.waitForFunction(()=>document.documentElement.dataset.studyOffline==='ready'&&!!navigator.serviceWorker.controller,undefined,{timeout:120000})
  await page.evaluate(async({a,b,theme})=>{const stamp=1700000000000,row=(id,parentId,type,name,fields={})=>({id,parentId,type,name,updated:stamp,order:stamp,...fields}),rows=[row('flows','','flowcharts','Fallback diagrams'),row('gantt','flows','flowchart','Gantt தமிழ்',{answer:a,updated:stamp+1}),row('sankey','flows','flowchart','Sankey தமிழ்',{answer:b}),row('notes','','notes','Linked fallback'),row('note','notes','note','Related note தமிழ்',{html:'<p>Saved related body தமிழ்</p><figure data-flowchart="gantt"></figure>'})];const db=await new Promise((ok,bad)=>{const r=indexedDB.open('study-desktop');r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error)});try{await new Promise((ok,bad)=>{const tx=db.transaction(['entries','preferences'],'readwrite');for(const x of rows)tx.objectStore('entries').put(x);tx.objectStore('preferences').put({id:'prefs',theme,wall:'Lake',custom:'',size:74,gap:12,opacity:94,reduce:true,view:'grid',sort:'Manual',migrated:true});tx.oncomplete=ok;tx.onerror=()=>bad(tx.error)})}finally{db.close()}},{a:sourceA,b:sourceB,theme})
  await context.setOffline(true);assert.ok((await page.reload())?.fromServiceWorker());await btn(page,'Fallback diagrams.flowchart — Flowchart File').waitFor()
  const snapshot=()=>page.evaluate(async()=>{const d=await new Promise((ok,bad)=>{const r=indexedDB.open('study-desktop');r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error)});try{return await new Promise((ok,bad)=>{const r=d.transaction('entries').objectStore('entries').getAll();r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error)})}finally{d.close()}})
  const before=await snapshot(),tap=async l=>touch?l.tap():l.click()
  await page.evaluate(()=>{
   window.__diagramWarnings=[];window.__diagramProof=null;window.__dropGanttImage='';window.__dropCount=0;window.__primaryWithImage=0
   const t=document.getElementById('toast');new MutationObserver(()=>{if(/complex diagram labels are image-only/i.test(t.textContent||''))window.__diagramWarnings.push(t.textContent)}).observe(t,{childList:true,characterData:true,subtree:true})
   new MutationObserver(records=>{for(const r of records)for(const node of r.addedNodes)if(node instanceof HTMLIFrameElement&&node.title==='Local note export')node.addEventListener('study-export-ready',()=>{
    const a=node.contentDocument?.querySelector('article'),i=a?.querySelector('img');if(!a||!i||!i.src.startsWith('data:image/png'))return
    const p=a.getBoundingClientRect(),b=i.getBoundingClientRect();window.__diagramProof={source:i.src,x:b.x-p.x,y:b.y-p.y,width:b.width,height:b.height}
   })}).observe(document.body,{childList:true})
   const d=Object.getOwnPropertyDescriptor(HTMLImageElement.prototype,'src')
   Object.defineProperty(HTMLImageElement.prototype,'src',{...d,set(value){if(typeof value==='string'&&value.startsWith('data:image/svg+xml')){
    try{const data=value.slice(value.indexOf(',')+1),svg=value.includes(';base64,')?new TextDecoder().decode(Uint8Array.from(atob(data),x=>x.charCodeAt(0))):decodeURIComponent(data)
     if(svg.includes('<foreignObject')&&svg.includes('data:image/png')){window.__primaryWithImage++;if(window.__dropGanttImage==='both'||window.__dropGanttImage==='first'&&!window.__dropCount){window.__dropCount++;d.set.call(this,'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg.replace(/src="data:image\/png;base64,[^"]+"/g,'src=""')));return}}
    }catch{}
   }d.set.call(this,value)}})
  })
  const openFile=async label=>{const l=btn(page,label);if(touch)await l.tap();else await l.dblclick();const win=page.locator('.window.active:not([hidden])');await win.waitFor();return win}
  let win=await openFile('Fallback diagrams.flowchart — Flowchart File');await win.locator('.collection-flow-card img.flowchart-diagram').first().waitFor()
  const result=[]
  async function download(label,route,pdf,required,expectedImages,forbidden=[]){
   console.log('ROUTE',width,label);await page.evaluate(()=>{window.__diagramWarnings=[];window.__diagramProof=null;window.__primaryWithImage=0});const pending=page.waitForEvent('download',{timeout:20000});pending.catch(()=>{});try{await route()}catch(e){console.log('ROUTE_ERROR',await page.locator('body').innerText());throw e}const d=await pending.catch(async e=>{console.log('DOWNLOAD_ERROR',await page.locator('body').innerText());throw e}),bytes=await readFile(await d.path()),file=join(output,width+'-'+label+(pdf?'.pdf':'.png'));await writeFile(file,bytes)
   if(pdf){assert.equal(bytes.subarray(0,5).toString(),'%PDF-');const doc=await PDFDocument.load(bytes),text=execFileSync('pdftotext',['-raw','-enc','UTF-8',file,'-'],{encoding:'utf8'}).normalize('NFC').replace(/\s+/gu,' ').trim();for(const t of required)assert.ok(text.includes(t.normalize('NFC')),text+' missing '+t);for(const t of forbidden)assert.ok(!text.includes(t),text+' unexpectedly contains '+t)
    const images=doc.context.enumerateIndirectObjects().map(([,o])=>o).filter(o=>o instanceof PDFRawStream&&o.dict.get(PDFName.of('Subtype'))?.toString()==='/Image'&&o.dict.get(PDFName.of('ColorSpace'))?.toString()==='/DeviceRGB').map(o=>({width:o.dict.get(PDFName.of('Width')).asNumber(),height:o.dict.get(PDFName.of('Height')).asNumber()}))
    assert.equal(images.length,expectedImages);assert.ok(images.every(i=>i.width<=4096&&i.height<=4096&&i.width*i.height<=8e6));if(label.includes('gantt')||label==='linked')assert.ok(images.some(i=>i.width/i.height>5));if(label.includes('sankey'))assert.ok(images.some(i=>i.width/i.height>1.3&&i.width/i.height<1.7))
    await page.waitForFunction(()=>window.__diagramWarnings.length>0);assert.equal(new Set(await page.evaluate(()=>window.__diagramWarnings)).size,1)
    execFileSync('pdftoppm',['-f','1','-l','1','-scale-to','900','-png','-singlefile',file,file.replace(/\.pdf$/,'-opened')],{timeout:60000});const opened=await readFile(file.replace(/\.pdf$/,'-opened.png'));assert.equal(opened.subarray(0,8).toString('hex'),'89504e470d0a1a0a')
    result.push({label,bytes:bytes.length,pages:doc.getPageCount(),text,images,warning:true})
   }else{assert.equal(bytes.subarray(0,8).toString('hex'),'89504e470d0a1a0a');const image=await page.evaluate(async s=>{const bm=await createImageBitmap(new Blob([Uint8Array.from(atob(s),c=>c.charCodeAt(0))],{type:'image/png'})),cv=new OffscreenCanvas(bm.width,bm.height),g=cv.getContext('2d');g.drawImage(bm,0,0);const p=g.getImageData(0,0,cv.width,cv.height).data;let n=0;for(let i=4;i<p.length;i+=4)if(Math.max(Math.abs(p[i]-p[0]),Math.abs(p[i+1]-p[1]),Math.abs(p[i+2]-p[2]))>20)n++
    const proof=window.__diagramProof;if(!proof||!proof.width||!proof.height)throw Error('No validated diagram source layout for independent PNG proof.')
    const ref=new Image();ref.src=proof.source;await ref.decode();const sample=64,a=new OffscreenCanvas(sample,sample),b=new OffscreenCanvas(sample,sample),ar=a.getContext('2d'),br=b.getContext('2d');const scale=bm.width/800;const target=new OffscreenCanvas(Math.max(1,Math.round(proof.width*scale)),Math.max(1,Math.round(proof.height*scale)));target.getContext('2d').drawImage(ref,0,0,target.width,target.height);ar.drawImage(target,0,0,sample,sample);br.drawImage(bm,proof.x*scale,proof.y*scale,proof.width*scale,proof.height*scale,0,0,sample,sample);target.width=target.height=0
    const expected=ar.getImageData(0,0,sample,sample).data,actual=br.getImageData(0,0,sample,sample).data,paper=[expected[0],expected[1],expected[2]];let foreground=0,matched=0
    for(let i=0;i<expected.length;i+=4){if(expected[i+3]<240)continue;const divergence=Math.max(...paper.map((v,k)=>Math.abs(v-expected[i+k])));if(divergence<12)continue;foreground++;const delta=Math.max(Math.abs(expected[i]-actual[i]),Math.abs(expected[i+1]-actual[i+1]),Math.abs(expected[i+2]-actual[i+2]));if(delta<=Math.max(10,Math.min(28,divergence*.55)))matched++}
    bm.close();return {width:cv.width,height:cv.height,varied:n,foreground,matched}},bytes.toString('base64'));assert.equal(image.width,2400,'Short diagram PNG is actual 3x');assert.ok(image.varied>100&&image.foreground>=8&&image.matched/image.foreground>=.72,'Actual PNG diagram visual content missing/changed: '+JSON.stringify(image));assert.deepEqual(await page.evaluate(()=>window.__diagramWarnings),[]);result.push({label,bytes:bytes.length,image})}
  }
  const dialog=page.getByRole('dialog',{name:'Download diagram preview'})
  for(const [name,key] of [['Gantt தமிழ்','gantt'],['Sankey தமிழ்','sankey']]){
   const card=win.locator('.collection-flow-card').filter({hasText:name});await card.scrollIntoViewIfNeeded();if(!await card.locator('img.flowchart-diagram').count())await tap(btn(card,'Preview '+name));console.log('CARD',width,name);await card.locator('img.flowchart-diagram').waitFor().catch(async e=>{console.log('PREVIEW_ERROR',await page.locator('body').innerText());throw e})
   await download(key+'-pdf',async()=>{await tap(btn(card,'Download preview '+name));await chooseVisualFormat(dialog,'pdf')},true,[name,'Mermaid source',key==='gantt'?sourceA.replace(/\s+/g,' '):sourceB.replace(/\s+/g,' ')],1,[name==='Gantt தமிழ்'?'sankey-beta':'dateFormat',name==='Gantt தமிழ்'?'Sankey தமிழ்':'Gantt தமிழ்'])
   await download(key+'-png',async()=>{await tap(btn(card,'Download preview '+name));await chooseVisualFormat(dialog,'png')},false,[],0)
   if(key==='gantt'){
    assert.ok(await page.evaluate(()=>window.__primaryWithImage)>=1,'Primary foreignObject must include hydrated actual Gantt source')
    for(const mode of ['first','both']){
     await page.evaluate(mode=>{window.__dropGanttImage=mode;window.__dropCount=0},mode)
     await download('gantt-forced-'+mode+'-png',async()=>{await tap(btn(card,'Download preview '+name));await chooseVisualFormat(dialog,'png')},false,[],0)
     const counters=await page.evaluate(()=>{window.__dropGanttImage='';return {dropped:window.__dropCount,encodings:window.__primaryWithImage}})
     assert.ok(mode==='first'?counters.dropped===1&&counters.encodings>=2:counters.dropped>=2,'Damaged primary encodings did not recover: '+JSON.stringify(counters))
    }
   }
  }
  await download('full',async()=>{await tap(btn(win,'Export'));await chooseVisualFormat(page.getByRole('dialog',{name:'Export collection'}),'pdf')},true,['Gantt தமிழ்','Sankey தமிழ்','Mermaid source',sourceA.replace(/\s+/g,' '),sourceB.replace(/\s+/g,' ')],2,[])
  // Independent app-entry fault injection: mutate only a synthetic export
  // worker's valid result, never the saved source, preview, or live data.
  await page.evaluate(()=>{
   const Original=window.Worker,descriptor=Object.getOwnPropertyDescriptor(Original.prototype,'onmessage')
   if(!descriptor?.set)throw Error('Native worker event descriptor unavailable.')
   window.__diagramPoison='';window.__poisonedWorker=0
   function Instrumented(url,options){const worker=new Original(url,options);if(options?.name==='study-mermaid-export'){
    let callback=null
    Object.defineProperty(worker,'onmessage',{configurable:true,get:()=>callback,set(fn){callback=fn;descriptor.set.call(worker,event=>{const e=event.data,poison=window.__diagramPoison;if(poison&&e?.kind==='result'&&e.diagram?.svg){
     const addition=poison==='remote'?'<image href="https://bad.invalid/x.png" width="10" height="10"/>':'<path d="M 1 L"/>'
     window.__poisonedWorker++;fn?.call(worker,{data:{...e,diagram:{...e.diagram,svg:e.diagram.svg.replace('</svg>',addition+'</svg>')}}});return
    }fn?.call(worker,event)})}})
   }return worker}
   Instrumented.prototype=Original.prototype;window.Worker=Instrumented
  })
  for(const [poison,message] of [['remote','unsupported active or image element'],['malformed','Invalid saved diagram path operands']]){
   await page.evaluate(mode=>{window.__diagramPoison=mode;window.__poisonedWorker=0;window.__diagramWarnings=[]},poison)
   let unexpected=0;const listen=()=>unexpected++;page.on('download',listen)
   await tap(btn(win,'Export'));await chooseVisualFormat(page.getByRole('dialog',{name:'Export collection'}),'pdf')
   await page.waitForFunction(message=>window.__poisonedWorker>0&&document.body.textContent.includes(message),message)
   await page.waitForTimeout(300);page.off('download',listen);assert.equal(unexpected,0,poison+' malformed/unsafe worker SVG generated a download');assert.deepEqual(await page.evaluate(()=>window.__diagramWarnings),[])
  }
  await page.evaluate(()=>{window.__diagramPoison=''})
  await tap(btn(win,'Close window'));await win.waitFor({state:'detached'})
  win=await openFile('Linked fallback.notes — Notes File')
  await download('linked',async()=>{await chooseNotesExport(page,win,'book','pdf')},true,['Related note தமிழ்','Saved related body தமிழ்','Gantt தமிழ்'],1,['dateFormat','Mermaid source'])
  assert.deepEqual(await snapshot(),before);assert.deepEqual(errors,[]);assert.deepEqual(offsite,[]);console.log('FLOWCHART_PDF_FALLBACK_NATIVE '+JSON.stringify({width,theme,offline:true,result,unsafeAndMalformedRefused:true,unchanged:true}))
  await context.close()
 }
}finally{await browser.close();server.closeAllConnections?.();await new Promise(ok=>server.close(ok));if(!process.env.STUDY_FLOW_FALLBACK_SHOTS)await rm(output,{recursive:true,force:true})}
