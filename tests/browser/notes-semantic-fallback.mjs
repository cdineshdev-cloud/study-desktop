import {chooseNotesExport} from './notes-export-sheet-helper.mjs'
/** Native offline actual Notes PDF fallback contract, desktop and mobile.
 * Complex supported-local renderer diagrams alone may be image-only, with a visible warning. */
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile,stat,mkdtemp,writeFile,rm,mkdir} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {resolve,join,extname} from 'node:path'
import {createRequire} from 'node:module'
import {spawnSync} from 'node:child_process'
import {PDFDocument,PDFName,PDFDict,PDFArray,PDFHexString,PDFRawStream} from 'pdf-lib'
import {vercelFixtureHeaders} from './vercel-header-fixture.mjs'
const require=createRequire(import.meta.url),{chromium}=require(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const dist=resolve(process.argv[2]||'dist'),prefix='/study-desktop/',mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.wasm':'application/wasm','.woff2':'font/woff2','.ttf':'font/ttf'}
await stat(join(dist,'index.html'));const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://localhost'),leaf=decodeURIComponent(u.pathname.slice(prefix.length))||'index.html';if(req.method!=='GET'||!u.pathname.startsWith(prefix)||leaf.includes('/')||leaf.includes('\\')||leaf==='.'||leaf==='..'){res.writeHead(404);return res.end('not found')}const data=await readFile(join(dist,leaf));res.writeHead(200,{'Content-Type':mime[extname(leaf)]||'application/octet-stream','Cache-Control':'no-cache',...vercelFixtureHeaders(leaf)});res.end(data)}catch{if(!res.headersSent)res.writeHead(404);res.end('not found')}})
await new Promise((ok,bad)=>server.listen(0,'127.0.0.1',ok).once('error',bad));const url='http://127.0.0.1:'+server.address().port+prefix
const btn=(scope,name)=>scope.getByRole('button',{name,exact:true})


const out=process.env.STUDY_AUDIT_OUTPUT?resolve(process.env.STUDY_AUDIT_OUTPUT):await mkdtemp(join(tmpdir(),'study-pdf-fallback-'));await mkdir(out,{recursive:true})
const ts=1700000000000,row=(id,parentId,type,name,fields={})=>({id,parentId,type,name,updated:ts,order:0,...fields})
const rows=[row('notes','','notes','Synthetic PDF fixture'),row('alpha','notes','note','தமிழ் Study',{html:'<h2>தமிழ் fallback note</h2><p>தமிழ்மொழி வாழ்க. Vector-safe document text <a href="https://example.invalid/fallback">reference label</a>.</p><figure data-flowchart="flow-one"></figure><figure data-flowchart="flow-two"></figure><p>Final authored searchable paragraph</p>'}),row('beta','notes','note','Second note',{html:'<p>Second saved note content exact</p>'}),row('flow-file','','flowcharts','Diagrams'),row('flow-one','flow-file','flowchart','Gantt planned',{answer:'gantt\n title Project\n dateFormat YYYY-MM-DD\n section Work\n First :a1, 2026-01-01, 3d\n Next :after a1, 2d'}),row('flow-two','flow-file','flowchart','Sankey planned',{answer:'sankey-beta\n A,B,10\n B,C,8'})]
const normalize=s=>s.normalize('NFC').replace(/\s+/g,' ').trim()
const warning='Some complex diagram labels are image-only; other document text remains selectable.'
let browser,context
const run=(bin,args)=>{const x=spawnSync(bin,args,{encoding:'utf8',maxBuffer:8*1024*1024});if(x.status!==0)throw Error(bin+' failed '+x.stderr+' '+x.error);return x.stdout}

const auditPdf=async(path,full)=>{const bytes=await readFile(path),doc=await PDFDocument.load(bytes),txt=normalize(run('pdftotext',['-enc','UTF-8',path,'-']))
 for(const marker of ['தமிழ் fallback note','தமிழ்மொழி வாழ்க','Vector-safe document text','reference label','Gantt planned','Sankey planned','Final authored searchable paragraph',...(full?['Second saved note content exact']:[])])assert.ok(txt.includes(marker),marker)
 assert.doesNotMatch(txt,/Some complex diagram|gantt\b|sankey-beta|\uFFFD/)
 const links=doc.getPages().flatMap(p=>p.node.Annots()?.asArray().map(ref=>{const ann=doc.context.lookup(ref,PDFDict),act=ann.lookup(PDFName.of('A'),PDFDict);return act.lookup(PDFName.of('URI'),PDFHexString).decodeText()})??[]);assert.deepEqual(links,['https://example.invalid/fallback'])
 const images=doc.context.enumerateIndirectObjects().filter(([,o])=>o instanceof PDFRawStream&&o.dict.get(PDFName.of('Subtype'))?.toString()==='/Image').map(([,o])=>({width:Number(o.dict.get(PDFName.of('Width')).toString()),height:Number(o.dict.get(PDFName.of('Height')).toString())}))
 assert.ok(images.length>=2&&images.length<=4&&images.every(i=>i.width>0&&i.height>0),'Only actual diagram rasters, not document page images')
 run('pdftoppm',['-f','1','-l',String(Math.min(5,doc.getPageCount())),'-r','90','-png',path,path+'-render'])
 console.log('FALLBACK_ACTUAL_PDF '+JSON.stringify({path,pages:doc.getPageCount(),images,extracted:txt,bytes:bytes.length}));return doc}
try{
 browser=await chromium.launch({headless:true,...(process.env.STUDY_CHROMIUM?{executablePath:process.env.STUDY_CHROMIUM,args:['--no-sandbox']}:{})})
 for(const touch of [false,true]){
  const device=touch?'mobile390':'desktop1280';context=await browser.newContext({viewport:touch?{width:390,height:844}:{width:1280,height:900},...(touch?{isMobile:true,hasTouch:true,deviceScaleFactor:2}:{}),acceptDownloads:true})
  const page=await context.newPage();const offOrigin=[],errors=[];page.setDefaultTimeout(45000);page.on('request',r=>{if(/^https?:/.test(r.url())&&!r.url().startsWith(url))offOrigin.push(r.url())});page.on('pageerror',e=>errors.push(e.message))
  await page.goto(url);await page.locator('#desktop .finder-desktop[role="region"]').waitFor();await page.waitForFunction(()=>document.documentElement.dataset.studyOffline==='ready'&&!!navigator.serviceWorker.controller,undefined,{timeout:120000})
  await page.evaluate(async entries=>{
   const db=await new Promise((ok,bad)=>{const r=indexedDB.open('study-desktop');r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error);r.onupgradeneeded=()=>{r.transaction.abort();bad(Error('Fixture database absent'))}})
   const c=document.createElement('canvas');c.width=96;c.height=72;const g=c.getContext('2d');g.fillStyle='#f02040';g.fillRect(0,0,96,72);g.fillStyle='#0ab020';g.fillRect(12,12,48,48);const blob=await new Promise(ok=>c.toBlob(ok,'image/png'))
   try{await new Promise((ok,bad)=>{const tx=db.transaction(['entries','assets'],'readwrite');entries.forEach(x=>tx.objectStore('entries').put(x));tx.objectStore('assets').put({id:'red',name:'fixture-red.png',blob});tx.oncomplete=ok;tx.onabort=()=>bad(tx.error)})}finally{db.close()}
  },rows)
  await context.setOffline(true);assert.ok((await page.reload()).fromServiceWorker());const desktop=page.locator('#desktop'),tile=btn(desktop,'Synthetic PDF fixture.notes — Notes File');if(touch)await tile.tap();else await tile.dblclick()
  const win=page.locator('.window.active:not([hidden])[data-entry-id="notes"]'),card=btn(win,'Open note தமிழ் Study');await card.waitFor();if(touch)await card.tap();else await card.click()
  await btn(win,'Save as PDF').waitFor()
  // Print remains a separate route; this gate never intercepts or invokes it.
  const click=(scope,label)=>btn(scope,label).click()
  async function download(label,path,collection=false){const ev=page.waitForEvent('download',{timeout:60000});await chooseNotesExport(page,win,collection?(label==='Export individual PDF ZIP'?'individual':'book'):'note','pdf');const d=await ev;await d.saveAs(path);console.log('DOWNLOAD '+JSON.stringify({path,name:d.suggestedFilename(),bytes:(await stat(path)).size}))}

  const direct=join(out,device+'-fallback-direct.pdf');await download('Download note PDF',direct);await auditPdf(direct,false)
  await win.getByText(warning,{exact:false}).waitFor();console.log('DIRECT_FALLBACK_WARNING_VISIBLE')
  const full=join(out,device+'-fallback-full.pdf');await download('Export PDF',full,true);await auditPdf(full,true);await win.getByText('PDF download prepared. '+warning,{exact:true}).waitFor();console.log('FULL_FALLBACK_WARNING_VISIBLE')
  const zipPath=join(out,device+'-fallback-individual.zip');await download('Export individual PDF ZIP',zipPath,true)
  const zip=await readFile(zipPath),end=zip.length-22;assert.equal(zip.readUInt32LE(end),0x06054b50);assert.equal(zip.readUInt16LE(end+10),2);let central=zip.readUInt32LE(end+16)
  for(let i=0;i<2;i++){assert.equal(zip.readUInt32LE(central),0x02014b50);const n=zip.readUInt16LE(central+28),local=zip.readUInt32LE(central+42),name=new TextDecoder('utf-8',{fatal:true}).decode(zip.subarray(central+46,central+46+n)),ln=zip.readUInt16LE(local+26),len=zip.readUInt32LE(local+18);assert.equal(zip.readUInt32LE(local),0x04034b50);assert.equal(zip.readUInt16LE(local+8),0);assert.equal(n,ln);assert.equal(name,i===0?'தமிழ் Study.pdf':'Second note.pdf');const memberPath=join(out,device+'-zip-'+i+'.pdf');await writeFile(memberPath,zip.subarray(local+30+n,local+30+n+len))
   if(i===0)await auditPdf(memberPath,false);else{const member=await PDFDocument.load(await readFile(memberPath));assert.equal(member.getPageCount(),1);assert.equal(member.context.enumerateIndirectObjects().filter(([,o])=>o instanceof PDFRawStream&&o.dict.get(PDFName.of('Subtype'))?.toString()==='/Image').length,0);assert.equal(normalize(run('pdftotext',['-enc','UTF-8',memberPath,'-'])),'SINGLE NOTE Second note Second saved note content exact');run('pdftoppm',['-f','1','-l','1','-r','90','-png',memberPath,memberPath+'-render'])}central+=46+n
  }assert.equal(central,end)
  await win.getByText('Individual selectable PDF ZIP prepared. '+warning,{exact:true}).waitFor();console.log('ZIP_FALLBACK_WARNING_VISIBLE')
  assert.deepEqual(offOrigin,[]);assert.deepEqual(errors,[])
  await context.close();context=null
 }
}finally{await context?.close();await browser?.close();server.closeAllConnections?.();await new Promise(ok=>server.close(ok));if(!process.env.STUDY_AUDIT_OUTPUT)await rm(out,{recursive:true,force:true})}
