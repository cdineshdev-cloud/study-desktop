import {collectionSearch} from '../collection-search-helper.mjs'
import {verifyFlashcardMotion} from './flashcard-motion.mjs'
import {openDesktopActions,openSettingsTile} from '../desktop-actions-helper.mjs'
/** Focused actual Chromium collection touch layout; synthetic local-only fixture.
 * This does not repeat the full responsive matrix, persistence or backup suite.
 * Actual main 84b01c modern collection types only; no legacy behavior changes or future queue.
 * Coarse pointer/viewport emulation is not physical-device/native certification. */
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile,stat} from 'node:fs/promises'
import {resolve,join,extname} from 'node:path'
import {createRequire} from 'node:module'
const require=createRequire(import.meta.url),{chromium}=require(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const dist=resolve(process.argv[2]||'dist'),prefix='/study-desktop/'
const mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.wasm':'application/wasm','.woff2':'font/woff2'}
await stat(join(dist,'index.html'))
const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://localhost'),leaf=decodeURIComponent(u.pathname.slice(prefix.length))||'index.html';if(req.method!=='GET'||!u.pathname.startsWith(prefix)||leaf.includes('/')||leaf.includes('\\')||leaf==='.'||leaf==='..'){res.writeHead(404);return res.end('not found')}const bytes=await readFile(join(dist,leaf));res.writeHead(200,{'Content-Type':mime[extname(leaf)]||'application/octet-stream','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'});res.end(bytes)}catch{if(!res.headersSent)res.writeHead(404);res.end('not found')}})
await new Promise((ok,bad)=>server.listen(0,'127.0.0.1',ok).once('error',bad));const url='http://127.0.0.1:'+server.address().port+prefix,origin=new URL(url).origin
const ts=1700000000000,row=(id,parentId,type,name,fields={})=>({id,parentId,type,name,updated:ts,order:ts,...fields})
// Known synthetic floating geometry, equivalent to the original 390×844
// default. React fits this saved rect per viewport while phone CSS fills it.
const floating={x:25,y:81.28,w:340,h:641.44,max:false}
const longQuestion='தமிழ் வினா · '+('Study concepts and examples in Tamil and English. '.repeat(2))+'UnbrokenLongTerm'.repeat(2)
const longMemory='நினைவு · '+('Remember this through a story with an example. '.repeat(3))+'\nSecond line · '+'LongMemoryToken'.repeat(3)
const fullAnswer='Private explanation only in Details'
const extra='<p>Details raster:</p><figure data-asset="flash-raster" data-media="image" data-caption="QA raster"></figure>'
const fixture={version:2,entries:[
 row('notes','','notes','QA Notes'),row('note','notes','note','QA note',{html:'<p>தமிழ் content</p>'}),
 row('terms','','deck','QA Terms'),row('term','terms','card','QA term',{trick:'தமிழ் memory',answer:'Meaning',html:'<p>Extra</p>'}),
 row('long-term','terms','card',longQuestion,{trick:longMemory,answer:fullAnswer,html:extra}),
 row('concepts','','concepts','QA Concepts'),row('concept','concepts','concept','QA concept',{trick:'தமிழ் memory',html:'<p>Extra</p>'}),
 row('long-concept','concepts','concept',longQuestion,{trick:longMemory,answer:fullAnswer,html:extra}),
 row('flows','','flowcharts','QA Flows'),row('flow','flows','flowchart','QA diagram',{answer:'flowchart LR\n A[தமிழ்] --> B[Review]'}),
 row('stickies','','stickies','QA Stickies'),row('sticky','stickies','note','QA sticky',{label:'Study Desktop Sticky Note v1',color:'yellow',html:'<p>தமிழ் sticky</p>'})
],prefs:{id:'prefs',theme:'Light',wall:'Lake',custom:'',size:74,gap:12,opacity:94,reduce:true,view:'grid',sort:'Manual',migrated:true},progress:[],positions:['notes','terms','concepts','flows','stickies'].map(id=>({id,...floating})),history:[],assets:[]}
const viewports=[
 {width:320,height:780,top:12,right:0,bottom:18,left:0},
 {width:390,height:844,top:20,right:8,bottom:24,left:8},
 {width:844,height:390,top:8,right:8,bottom:15,left:56},
 {width:820,height:1180,top:0,right:0,bottom:0,left:0}
]
const btn=(scope,name)=>scope.getByRole('button',{name,exact:true})
const active=(page,id)=>page.locator('.window.active:not([hidden])[data-entry-id='+JSON.stringify(id)+']')
let browser,context,page,phase='launch';const results=[],errors=[],offsite=[]

async function compact(page,win,id,shortId,mode,touch,width){
 const term=mode==='terms',faceSelector=term?'.term-paper':'.collection-turn-face',flipSelector=term?'.term-flip-button':'.collection-flip'
 if(term)await win.getByRole('switch',{name:'Flashcard mode'}).check();else await btn(win,'Flashcard').click()
 const cards=win.locator(term?'.term-flash':'.collection-concept-card.collection-flash');await cards.nth(1).waitFor()
 const first=win.locator('[data-card-id="'+shortId+'"]'),long=win.locator('[data-card-id="'+id+'"]')
 const geometry=async(card,side)=>{
  const flip=card.locator(flipSelector),face=card.locator(faceSelector+'[data-side="'+side+'"]')
  await face.waitFor();await flip.scrollIntoViewIfNeeded()
  const caption=await flip.innerText();assert.equal(caption.trim(),touch?'Flip':term&&side==='answer'?'Flip to text':'Tap here to flip')
  const g=await card.evaluate((el,{flipSelector,faceSelector,touch})=>{
   const flip=el.querySelector(flipSelector),label=flip.querySelector(touch?'.flip-label-short':'.flip-label-wide'),icon=flip.querySelector('svg'),face=el.querySelector(faceSelector),box=e=>{const r=e.getBoundingClientRect();return{x:r.x,y:r.y,right:r.right,bottom:r.bottom,w:r.width,h:r.height}},r=box(flip),l=box(label),i=box(icon),hit=e=>{const b=e.getBoundingClientRect(),p=document.elementFromPoint(b.x+b.width/2,b.y+b.height/2);return !!p&&(p===e||e.contains(p))}
   return {button:r,label:l,icon:i,font:parseFloat(getComputedStyle(label).fontSize),hit:hit(flip),card:box(el),faceOverflow:face.scrollWidth>face.clientWidth+1||face.scrollHeight>face.clientHeight+1,cardOverflow:el.scrollWidth>el.clientWidth+1,neighbors:[...el.querySelectorAll('button[aria-label^="Pronounce "],button[aria-label^="Edit "]')].map(b=>({rect:box(b),hit:hit(b)}))}
  },{flipSelector,faceSelector,touch})
  assert.ok(g.hit&&!g.faceOverflow&&!g.cardOverflow,JSON.stringify({mode,width,side,g}))
  assert.ok(g.label.x>=g.button.x-1&&g.label.right<=g.button.right+1&&g.label.y>=g.button.y-1&&g.label.bottom<=g.button.bottom+1,JSON.stringify({mode,width,side,g}))
  if(touch){assert.ok(g.button.w>=44&&g.button.h>=44&&g.button.h<=52&&g.font>=12&&g.font<=13.5&&g.label.h<20,JSON.stringify({mode,width,side,g}));for(const n of g.neighbors)assert.ok(n.rect.w>=44&&n.rect.h>=44&&n.hit,JSON.stringify({mode,width,side,g}));if(g.icon.w>0)assert.ok(g.icon.x>=g.button.x-1&&g.icon.right<=g.label.x+1)}
  return g
 }
 const a=await geometry(first,'question'),b=await geometry(long,'question')
 if(term&&width===390){assert.ok(Math.abs(a.card.y-b.card.y)<=1&&a.card.w<200&&b.card.w<200,'two compact Terms cards must remain side by side at 390 '+JSON.stringify({a:a.card,b:b.card}))}
 const flip=long.locator(flipSelector);assert.match(await flip.getAttribute('aria-label'),/Tap here to flip/)
 if(touch)await flip.tap();else {await flip.focus();await flip.press('Space')}
 await long.locator(faceSelector+'[data-side="answer"]').waitFor()
 const back=await geometry(long,'answer');assert.equal(await flip.getAttribute('aria-pressed'),'true')
 if(touch)await flip.tap();else await flip.press('Enter');await long.locator(faceSelector+'[data-side="question"]').waitFor()
 if(width===820)await verifyFlashcardMotion(page,win,longQuestion,fullAnswer,false,{card:long,faceSelector,flipSelector,memory:longMemory,detailsLabel:term?'Show all details for '+longQuestion:'Concept details: '+longQuestion,concept:!term})
 return {short:a,front:b,back}
}
try {
 browser=await chromium.launch({headless:true})
 for(const width of [320,390,820,1280]){
  const touch=width!==1280;context=await browser.newContext({viewport:{width,height:width===820?1180:844},isMobile:touch,hasTouch:touch,deviceScaleFactor:1,reducedMotion:'reduce',serviceWorkers:'allow'})
  page=await context.newPage();page.setDefaultTimeout(30000);page.on('pageerror',e=>errors.push(e.message))
  fixture.prefs.theme='Focus';fixture.assets=[]
 await page.goto(url);await page.locator('#files').waitFor();assert.equal(await page.locator('#files [data-file-id]').count(),0)
 const red=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=32;c.height=32;const g=c.getContext('2d');g.fillStyle='#f02040';g.fillRect(0,0,32,32);return c.toDataURL('image/png').split(',')[1]})
 fixture.assets.push({id:'flash-raster',name:'qa-flash-raster.png',mime:'image/png',data:red})
 await openDesktopActions(page);await openSettingsTile(page,'Backup & Restore')
 const backup=page.getByRole('dialog',{name:'Backups & storage'}),chooser=page.waitForEvent('filechooser');await backup.locator('summary').filter({hasText:'Import older backup'}).click();await btn(backup,'Import older backup').click();await (await chooser).setFiles({name:'touch-fixture.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(fixture))})
 const replace=page.getByRole('dialog',{name:'Replace this desktop?'});await replace.waitFor();await btn(replace,'Replace').click()
 await btn(page,'QA Notes.notes — Notes File').waitFor()


  await page.waitForFunction(()=>document.documentElement.dataset.theme==='Focus')
  for(const [owner,label,id,shortId,mode] of [['terms','QA Terms.terms — Terms File','long-term','term','terms'],['concepts','QA Concepts.concept — Concept File','long-concept','concept','concepts']]){
   const tile=btn(page,label);if(touch)await tile.tap();else await tile.dblclick();const win=active(page,owner);await win.waitFor()
   if(width===820||width===1280){await btn(win,'Maximize / restore window').click();await win.locator('.collection-card-grid,.term-list').first().waitFor()}
   const output=await compact(page,win,id,shortId,mode,touch,width)
   console.log('COMPACT_FLIP '+JSON.stringify({mode,width,touch,short:{button:output.short.button,label:output.short.label,font:output.short.font},front:{button:output.front.button,label:output.front.label,card:output.front.card,font:output.front.font},back:{button:output.back.button,label:output.back.label,font:output.back.font}}))
   await win.locator('header button[aria-label="Close window"]:visible').click();await win.waitFor({state:'hidden'})
  }
  await context.close();context=undefined
 }
 assert.deepEqual(errors,[]);console.log('COMPACT_FLIP_VERIFIED')
}finally{await context?.close();await browser?.close();server.closeAllConnections?.();await new Promise(ok=>server.close(ok))}
