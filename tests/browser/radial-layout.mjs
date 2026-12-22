/** Opt-in actual Chromium mobile geometry gate. Only synthetic loopback fixture. */
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile,stat,mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {resolve,join,extname} from 'node:path'
import {createRequire} from 'node:module'
const require=createRequire(import.meta.url),{chromium}=require(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const dist=resolve(process.argv[2]||'dist'),prefix='/study-desktop/'
await stat(join(dist,'index.html'))
const mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.wasm':'application/wasm','.woff2':'font/woff2'}
const server=createServer(async(req,res)=>{
 try{const u=new URL(req.url,'http://localhost'),leaf=decodeURIComponent(u.pathname.slice(prefix.length))||'index.html';if(req.method!=='GET'||!u.pathname.startsWith(prefix)||leaf.includes('/')||leaf.includes('\\')||['.','..'].includes(leaf)){res.writeHead(404);res.end('not found');return}
  if(leaf==='radial-fixture.html'){res.writeHead(200,{'Content-Type':'text/html'});res.end('<!doctype html><title>Synthetic radial fixture</title>');return}
  const data=await readFile(join(dist,leaf));res.writeHead(200,{'Content-Type':mime[extname(leaf)]||'application/octet-stream','Cache-Control':'no-cache'});res.end(data)
 }catch(e){res.writeHead(e.code==='ENOENT'?404:500);res.end('not found')}
})
await new Promise((resolve,reject)=>server.listen(0,'127.0.0.1',resolve).once('error',reject))
const origin='http://127.0.0.1:'+server.address().port,root=await mkdtemp(join(tmpdir(),'study-radial-mobile-'))
let context
try{
 context=await chromium.launchPersistentContext(root,{headless:true,isMobile:true,hasTouch:true,viewport:{width:390,height:844},deviceScaleFactor:1})
 const page=context.pages()[0]??await context.newPage()
 await context.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort())
 await page.goto(origin+prefix+'radial-fixture.html')
 await page.evaluate(async()=>{
  const schema={entries:'id,parentId,type,updated',assets:'id',progress:'id,due',history:'id,card,time',preferences:'id',positions:'id'}
  const r=indexedDB.open('study-desktop',10)
  r.onupgradeneeded=()=>{for(const [table,desc] of Object.entries(schema)){const [key,...indexes]=desc.split(','),store=r.result.createObjectStore(table,{keyPath:key});for(const index of indexes)store.createIndex(index,index)}}
  const db=await new Promise((resolve,reject)=>{r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)})
  const tx=db.transaction(['entries','preferences'],'readwrite');for(let i=0;i<5;i++)tx.objectStore('entries').put({id:'radial-'+i,parentId:'',name:'Radial '+i,type:'folder',order:i,updated:i})
  tx.objectStore('preferences').put({id:'prefs',theme:'System',wall:'Lake',custom:'',size:74,gap:12,opacity:94,reduce:true,view:'grid',sort:'Manual',migrated:true})
  await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error)});db.close()
 })
 await page.goto(origin+prefix)
 const btn=(scope,name)=>scope.getByRole('button',{name,exact:true}),fan=page.locator('#corner-switcher')
 const tap=async(scope,name)=>{const b=btn(scope,name);await b.waitFor({state:'visible',timeout:30000});await b.tap()}
 const openFan=async side=>{await tap(page,'Quick windows ('+side+' corner)');await fan.waitFor({state:'visible'})}
 for(let i=0;i<5;i++){await tap(page.locator('#desktop'),'Radial '+i+' — Folder');await page.waitForFunction(n=>document.querySelectorAll('section[data-win]').length===n,i+1);if(i<4){await openFan('left');await tap(fan,'Show desktop')}}
 for(const [width,height,side,expectFallback] of [[320,568,'left',false],[390,844,'right',false],[844,390,'left',false],[390,220,'right',true]]){
  await page.setViewportSize({width,height});await openFan(side)
  const report=await fan.evaluate(el=>{
   const box=el.getBoundingClientRect(),arc=el.querySelector('.corner-recent-arc'),fallback=getComputedStyle(arc).display==='grid'
   const controls=[...el.querySelectorAll('button')].map(b=>{const r=b.getBoundingClientRect();return {label:b.getAttribute('aria-label'),kind:b.className,x:r.x,y:r.y,w:r.width,h:r.height}})
   return {box:{x:box.x,y:box.y,w:box.width,h:box.height},fallback,controls,count:arc.dataset.recentCount,recent:arc.querySelectorAll('.corner-fan-item').length,utilities:el.querySelectorAll('.corner-utility-action').length,scrollHeight:arc.scrollHeight,clientHeight:arc.clientHeight}
  })
  assert.equal(report.count,'5');assert.equal(report.recent,4);assert.equal(report.utilities,2);assert.equal(report.fallback,expectFallback);assert.ok(report.box.w<=236.1&&report.box.h<=236.1);assert.ok(report.box.x>=-1&&report.box.y>=-1&&report.box.x+report.box.w<=width+1&&report.box.y+report.box.h<=height+1)
  if(!expectFallback){
   for(const c of report.controls){assert.ok(c.w>=43.5&&c.h>=43.5,'small touch target '+c.label);assert.ok(c.x>=report.box.x-1&&c.y>=report.box.y-1&&c.x+c.w<=report.box.x+report.box.w+1&&c.y+c.h<=report.box.y+report.box.h+1,'control outside fan '+c.label)}
   for(let i=0;i<report.controls.length;i++)for(let j=i+1;j<report.controls.length;j++){const a=report.controls[i],b=report.controls[j];assert.ok(Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x)<=1||Math.min(a.y+a.h,b.y+b.h)-Math.max(a.y,b.y)<=1,'overlap '+a.label+' / '+b.label)}
  }else{assert.ok(report.clientHeight>0);await btn(fan,'Show Radial 1').scrollIntoViewIfNeeded();await btn(fan,'Show Radial 1').tap();await fan.waitFor({state:'hidden'});await page.waitForFunction(()=>document.querySelector('.window.active')?.getAttribute('aria-label')==='Radial 1');console.log(JSON.stringify({width,height,side,report}));continue}
  await tap(fan,'Close quick windows');await fan.waitFor({state:'hidden'});console.log(JSON.stringify({width,height,side,report}))
 }
 console.log('PASS actual mobile radial layout: bounded count, distinct utility ring, mirrored safe geometry, short fallback reachable')
}finally{await context?.close().catch(()=>{});await new Promise(resolve=>server.close(resolve));await rm(root,{recursive:true,force:true})}
