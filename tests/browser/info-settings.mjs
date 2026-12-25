import {portableFixture,activateVerifiedFixture} from './portable-fixture-helper.mjs'
/** Actual native Settings Info dialog: honest storage estimates, exact active
 * library Counts, read-only Refresh, theme contrast and responsive geometry. */
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile,stat,mkdir} from 'node:fs/promises'
import {resolve,join,extname} from 'node:path'
import {createRequire} from 'node:module'
import {openDesktopActions,openSettingsTile,closeSettingsWindow} from '../desktop-actions-helper.mjs'
const require=createRequire(import.meta.url),{chromium}=require(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const dist=resolve(process.argv[2]||'dist'),prefix='/study-desktop/',mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.wasm':'application/wasm','.woff2':'font/woff2'}
await stat(join(dist,'index.html'));const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://localhost'),leaf=decodeURIComponent(u.pathname.slice(prefix.length))||'index.html';if(req.method!=='GET'||!u.pathname.startsWith(prefix)||leaf.includes('/')||leaf.includes('\\')||leaf==='.'||leaf==='..'){res.writeHead(404);return res.end('not found')}const data=await readFile(join(dist,leaf));res.writeHead(200,{'Content-Type':mime[extname(leaf)]||'application/octet-stream','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'});res.end(data)}catch{if(!res.headersSent)res.writeHead(404);res.end('not found')}})
await new Promise((ok,bad)=>server.listen(0,'127.0.0.1',ok).once('error',bad));const url='http://127.0.0.1:'+server.address().port+prefix
const btn=(scope,name)=>scope.getByRole('button',{name,exact:true}),baseline=process.env.STUDY_INFO_BASELINE==='1'
const screenshot=async(page,label)=>{const dir=process.env.STUDY_INFO_SCREENSHOTS;if(dir){await mkdir(dir,{recursive:true});await page.screenshot({path:resolve(dir,label+'.png')})}}
const ready=page=>page.locator('#desktop .finder-desktop[role="region"]').waitFor()
const stamp=1700000000000,row=(id,parentId,type,name,fields={})=>({id,parentId,type,name,updated:stamp,order:stamp,...fields})
const raster=''
const fixture={version:2,entries:[
 row('folder','','folder','Info fixture folder'),
 row('terms','folder','deck','Terms'),row('term','terms','card','தமிழ் term',{trick:'Memory',answer:'Meaning',html:'<p>Extra</p>'}),
 row('notes','folder','notes','Notes'),row('note','notes','note','தமிழ் note',{html:'<p>Saved text</p><figure data-asset="raster" data-media="image"></figure>'}),
 row('concepts','folder','concepts','Concepts'),row('concept','concepts','concept','Concept',{trick:'Memory',html:'<p>Extra</p>'}),
 row('flows','folder','flowcharts','Flowcharts'),row('flow','flows','flowchart','Diagram',{answer:'flowchart LR\n A[தமிழ்] --> B[Study]'}),
 row('stickies','folder','stickies','Stickies'),row('sticky','stickies','note','Sticky',{label:'Study Desktop Sticky Note v1',color:'yellow',html:'<p>Sticky</p>'}),
 row('trash','','folder','Trashed synthetic folder',{trash:stamp})
 ],prefs:{id:'prefs',theme:'Light',wall:'Lake',custom:'',size:74,gap:12,opacity:94,reduce:true,view:'grid',sort:'Manual',migrated:true},progress:[],positions:[],history:[],assets:[{id:'raster',name:'synthetic-info.png',mime:'image/png',data:raster}]}
async function seed(page){
 await openDesktopActions(page);await openSettingsTile(page,'Backup & Restore')
 const backup=page.getByRole('dialog',{name:'Backups & storage'}),chooser=page.waitForEvent('filechooser')
 await btn(backup,'Import Study Desktop backup').click();const raster=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=32;c.height=32;const g=c.getContext('2d');g.fillStyle='#ed405a';g.fillRect(0,0,32,32);return c.toDataURL('image/png').split(',')[1]});await(await chooser).setFiles(await portableFixture({...fixture,assets:[{...fixture.assets[0],data:raster}]},'info-fixture.json'))
 await activateVerifiedFixture(page);await btn(page,'Info fixture folder — Folder').waitFor()
 await closeSettingsWindow(page)
}
async function openInfo(page){await openDesktopActions(page);await openSettingsTile(page,'Info');const dialog=page.getByRole('dialog',{name:'Info',exact:true});await dialog.locator('[data-info="record-count"]').waitFor();return dialog}
async function closeInfo(page,d){await btn(d,'Close dialog').click();await d.waitFor({state:'hidden'});await closeSettingsWindow(page)}
async function snapshot(page){return page.evaluate(async()=>{
 const raw=localStorage.getItem('study.desktop.active-library.v1'),name=raw?JSON.parse(raw).active.name:'study-desktop'
 const db=await new Promise((ok,bad)=>{const r=indexedDB.open(name);r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error);r.onupgradeneeded=()=>{r.transaction.abort();bad(Error('Expected existing workspace'))}})
 const read=store=>new Promise((ok,bad)=>{const r=db.transaction(store,'readonly').objectStore(store).getAll();r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error)})
 try{const entries=await read('entries'),assets=await read('assets');return {raw,entries:entries.sort((a,b)=>a.id.localeCompare(b.id)),assets:await Promise.all(assets.map(async a=>({id:a.id,name:a.name,size:a.blob.size,sha:Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await a.blob.arrayBuffer()))).map(n=>n.toString(16).padStart(2,'0')).join('')})))}}
 finally{db.close()}
})}
const exactCounts=(entries)=>Object.fromEntries(['folder','note','deck','card','concept','flowchart','notes','concepts','flowcharts','stickies'].map(k=>[k,entries.filter(e=>e.type===k).length]))
async function verifyInfo(page,dialog,data,width,touch,theme){
 const expected=exactCounts(data.entries),dataBytes=data.assets.reduce((n,a)=>n+a.size,0)
 const view=await dialog.evaluate(d=>{
  const el=d.querySelector('.system-info'),box=d.getBoundingClientRect(),meter=d.querySelector('progress'),refresh=el.querySelector('.system-info-refresh')
  const values=Object.fromEntries([...el.querySelectorAll('[data-info]')].map(x=>[x.dataset.info,x.textContent]))
  const counts=Object.fromEntries([...el.querySelectorAll('[data-info-type]')].map(x=>[x.dataset.infoType,Number(x.textContent.replace(/,/g,''))]))
  const rr=refresh.getBoundingClientRect(),hit=document.elementFromPoint(rr.x+rr.width/2,rr.y+rr.height/2)
  const rgb=x=>x.match(/[\d.]+/g)?.slice(0,3).map(Number)||[],lum=x=>rgb(x).map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((s,v,i)=>s+v*[.2126,.7152,.0722][i],0)
  const ratio=(text,bg)=>{const a=lum(getComputedStyle(text).color),b=lum(getComputedStyle(bg).backgroundColor);return (Math.max(a,b)+.05)/(Math.min(a,b)+.05)}
  return {x:box.x,right:box.right,width:box.width,scroll:d.scrollWidth,client:d.clientWidth,groups:[...el.querySelectorAll('.system-info-card,.system-info-kind-group')].map(x=>({w:x.clientWidth,scroll:x.scrollWidth})),values,counts,bytes:el.querySelector('[data-info="asset-bytes"]').parentElement.textContent,meter:meter&&{max:meter.max,value:meter.value},refresh:{w:rr.width,h:rr.height,hit:refresh.contains(hit)},contrast:Math.min(...[...el.querySelectorAll('.system-info-card')].flatMap(card=>[...card.querySelectorAll('h3,dt>span:last-child,dd,.system-info-caption')].map(text=>ratio(text,card)))),icons:el.querySelectorAll('.system-info-art').length}
 })
 const estimate=await page.evaluate(()=>navigator.storage.estimate())
 assert.ok(view.x>=0&&view.right<=width+1&&view.scroll<=view.client+1&&view.groups.every(x=>x.scroll<=x.w+1),JSON.stringify(view))
 assert.deepEqual(view.counts,expected);assert.equal(Number(view.values['record-count'].replace(/,/g,'')),data.entries.length);assert.equal(Number(view.values['asset-count'].replace(/,/g,'')),data.assets.length);assert.ok(view.bytes.includes('('+dataBytes.toLocaleString('en-IN')+' bytes)'))
 assert.ok(view.meter&&view.meter.max===estimate.quota&&Math.abs(view.meter.value-estimate.usage)<1024*1024,JSON.stringify({estimate,view}))
 assert.ok(view.refresh.hit&&view.refresh.w>=44&&view.refresh.h>=(touch?44:36)&&view.contrast>=4.5&&view.icons>=12,JSON.stringify(view))
 console.log('INFO_SETTINGS_NATIVE '+JSON.stringify({width,touch,theme,view,estimate}))
}
const browser=await chromium.launch({headless:true})
try{
 for(const [width,height,touch] of [[1280,800,false],[390,844,true],[320,780,true]]){
  const context=await browser.newContext({viewport:{width,height},isMobile:touch,hasTouch:touch,deviceScaleFactor:1,reducedMotion:'reduce'})
  const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(url);await ready(page)
  await page.waitForFunction(()=>document.documentElement.dataset.studyOffline==='ready',undefined,{timeout:120000})
  await seed(page)
  if(touch)await page.evaluate(()=>{for(const [k,v] of Object.entries({top:12,left:6,right:8,bottom:14}))document.documentElement.style.setProperty('--safe-'+k,v+'px')})
  const data=await snapshot(page);assert.equal(data.entries.length,fixture.entries.length);assert.equal(data.assets.length,1)
  let dialog=await openInfo(page);await screenshot(page,(baseline?'before':'after')+'-'+width)
  if(baseline){await context.close();continue}
  await verifyInfo(page,dialog,data,width,touch,'Light')
  await dialog.getByRole('region',{name:'Saved records by type',exact:true}).scrollIntoViewIfNeeded();await screenshot(page,'records-'+width);await dialog.evaluate(el=>{el.scrollTop=0})
  await btn(dialog,'Refresh').click();await dialog.locator('[data-info="record-count"]').waitFor()
  assert.deepEqual(await snapshot(page),data)
  await closeInfo(page,dialog)
  if(width===390){
   const themes=['System','Dark','Focus','Retro','Sketch','Notebook','Index Cards','Glassmorphism Light','Glassmorphism Dark','Bubble Glass','Sepia']
   for(const theme of themes){
    await openDesktopActions(page);await openSettingsTile(page,'Themes')
    const d=page.getByRole('dialog',{name:'Themes'}),radio=d.getByRole('radio',{name:theme+' theme',exact:true})
    if(theme==='Glassmorphism'&&await radio.count()===0){await btn(d,'Close dialog').click();await d.waitFor({state:'hidden'});await closeSettingsWindow(page);continue}
    await radio.check();await btn(d,'Apply').click();await d.waitFor({state:'hidden'});await closeSettingsWindow(page)
    dialog=await openInfo(page);await verifyInfo(page,dialog,data,width,touch,theme);await screenshot(page,'theme-'+theme.toLowerCase().replaceAll(' ','-'));await closeInfo(page,dialog)
   }
   // Simulate only an unavailable browser estimate; active stored counts
   // must still be real and no progress/usage/quota fabricated.
   await page.evaluate(()=>Object.defineProperty(navigator.storage,'estimate',{configurable:true,value:async()=>{throw Error('estimate unavailable')}}))
   dialog=await openInfo(page);await dialog.getByText('Unavailable in this browser.',{exact:true}).waitFor()
   assert.equal(await dialog.locator('progress,[data-info="usage"],[data-info="quota"]').count(),0)
   assert.equal(await dialog.locator('[data-info="record-count"]').innerText(),String(data.entries.length))
   await closeInfo(page,dialog)
  }
  assert.deepEqual(await snapshot(page),data);assert.deepEqual(errors,[])
  await context.close()
 }
 if(!baseline)console.log('INFO_SETTINGS_NATIVE_PASS')
}finally{await browser.close();await new Promise(resolve=>{server.close(()=>resolve());server.closeAllConnections?.()})}
