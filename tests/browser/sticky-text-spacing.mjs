/** Native compact learning toolbar and saved rich-content integrity gate. */
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile,stat,mkdir} from 'node:fs/promises'
import {resolve,join,extname} from 'node:path'
import {createRequire} from 'node:module'
import {vercelFixtureHeaders,assertVercelFrameHeaders} from './vercel-header-fixture.mjs'
const require=createRequire(import.meta.url),{chromium}=require(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const dist=resolve(process.argv[2]||'dist'),prefix='/study-desktop/'
const mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.wasm':'application/wasm','.woff2':'font/woff2'}
await stat(join(dist,'index.html'));const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://localhost'),leaf=decodeURIComponent(u.pathname.slice(prefix.length))||'index.html';if(req.method!=='GET'||!u.pathname.startsWith(prefix)||leaf.includes('/')||leaf.includes('\\')||leaf==='.'||leaf==='..'){res.writeHead(404);return res.end('not found')}const data=await readFile(join(dist,leaf));res.writeHead(200,{'Content-Type':mime[extname(leaf)]||'application/octet-stream','Cache-Control':'no-cache',...vercelFixtureHeaders(leaf)});res.end(data)}catch{if(!res.headersSent)res.writeHead(404);res.end('not found')}})
await new Promise((ok,bad)=>server.listen(0,'127.0.0.1',ok).once('error',bad));const url='http://127.0.0.1:'+server.address().port+prefix
let browser,context
const btn=(scope,name)=>scope.getByRole('button',{name,exact:true})

const baseline=process.env.STUDY_STICKY_BASELINE==='1'
const shot=async(page,name)=>{if(process.env.STUDY_STICKY_SPACING_SHOTS){const dir=resolve(process.env.STUDY_STICKY_SPACING_SHOTS);await mkdir(dir,{recursive:true});await page.screenshot({path:join(dir,name+'.png')})}}
async function geometry(editor){
 return editor.evaluate(el=>{
  const rect=n=>{const r=n.getBoundingClientRect();return{x:r.x,y:r.y,w:r.width,h:r.height,right:r.right,bottom:r.bottom}}
  const css=n=>{const s=getComputedStyle(n);return{padding:[s.paddingTop,s.paddingRight,s.paddingBottom,s.paddingLeft].map(parseFloat),margin:[s.marginTop,s.marginRight,s.marginBottom,s.marginLeft].map(parseFloat),maxWidth:s.maxWidth,minHeight:s.minHeight,box:rect(n)}}
  const wrap=el.closest('.sticky-collection-format'),surface=el.closest('.editor-surface')||el.parentElement,field=el.closest('.sticky-collection-fields')||el.closest('.sticky-linked-dialog-fields')
  const range=document.createRange();range.selectNodeContents(el.firstElementChild||el);const line=range.getBoundingClientRect(),e=rect(el),f=rect(wrap),a=rect(surface),outer=rect(field)
  return{editor:css(el),wrap:css(wrap),surface:css(surface),fields:css(field),line:{x:line.x,y:line.y,w:line.width,h:line.height},gutter:{left:line.x-f.x,top:line.y-e.y,right:f.right-e.right+parseFloat(getComputedStyle(el).paddingRight),bottom:f.bottom-e.bottom+parseFloat(getComputedStyle(el).paddingBottom)},viewport:[innerWidth,innerHeight],overflow:[document.documentElement.scrollWidth,el.scrollWidth,el.clientWidth]}
 })
}
function gate(g){
 if(baseline)return
 assert.deepEqual(g.editor.padding,[4,4,6,4],JSON.stringify(g));assert.deepEqual(g.wrap.padding,[4,4,4,4],JSON.stringify(g))
 assert.ok(g.gutter.left<=10&&g.gutter.left>=8&&g.gutter.right<=10&&g.gutter.right>=8&&g.gutter.top<=9&&g.gutter.bottom<=12,JSON.stringify(g))
 assert.ok(g.overflow[0]<=g.viewport[0]+1&&g.overflow[1]<=g.overflow[2]+1,JSON.stringify(g))
}
try{
 browser=await chromium.launch({headless:true})
 for(const width of [320,390,820,1280]){
  const touch=width<1000
  context=await browser.newContext({viewport:{width,height:width===320?640:900},isMobile:touch,hasTouch:touch,reducedMotion:'reduce',serviceWorkers:'allow'})
  const page=await context.newPage();page.setDefaultTimeout(45000);const errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(url);await page.locator('#desktop .finder-desktop[role=region]').waitFor()
  const ts=1700000000000,row=(id,parentId,type,name,fields={})=>({id,parentId,type,name,updated:ts,order:ts,...fields})
  const rows=[row('sticky-file','','stickies','Spacing sticky'),row('notes','','notes','Spacing notes'),row('note','notes','note','Saved note',{html:'<p>Existing note content</p>'})]
  await page.evaluate(async entries=>{const pointer=JSON.parse(localStorage.getItem('study.desktop.active-library.v1')||'null'),db=await new Promise((ok,bad)=>{const r=indexedDB.open(pointer?.active.name||'study-desktop');r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error);r.onupgradeneeded=()=>{r.transaction.abort();bad(Error('Unexpected DB creation'))}});try{await new Promise((ok,bad)=>{const tx=db.transaction('entries','readwrite');entries.forEach(x=>tx.objectStore('entries').put(x));tx.oncomplete=ok;tx.onabort=()=>bad(tx.error);tx.onerror=()=>bad(tx.error)})}finally{db.close()}},rows)
  await page.reload();const desktop=page.locator('#desktop');await desktop.waitFor()
  const open=async name=>{const tile=btn(desktop,name);await tile.waitFor();if(touch)await tile.tap();else await tile.dblclick()}
  const reach=async b=>{await b.scrollIntoViewIfNeeded();const r=await b.boundingBox();assert.ok(r&&r.width>=(touch?44:24)&&r.height>=(touch?44:24),JSON.stringify(r));assert.ok(await b.evaluate(el=>{const r=el.getBoundingClientRect(),p=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return p===el||el.contains(p)}))}
  await open('Spacing sticky.sticky — Sticky File');const win=page.locator('.window[data-entry-id="sticky-file"]');await btn(win,'Add sticky').click();const editor=win.getByRole('textbox',{name:'Sticky text'});await editor.waitFor();await editor.fill('தமிழ் compact sticky text')
  const bar=win.getByRole('toolbar',{name:'Formatting',exact:true});await reach(btn(bar,'Bold'));await reach(btn(win,'Save sticky'));await reach(btn(win,'Cancel sticky'))
  await editor.scrollIntoViewIfNeeded();const standalone=await geometry(editor);gate(standalone);await shot(page,'standalone-'+width)
  await btn(win,'Save sticky').click();await btn(win,'Edit sticky: தமிழ் compact sticky text').waitFor()
  await btn(win,'Close window').click();await win.waitFor({state:'detached'})
  await open('Spacing notes.notes — Notes File');const notes=page.locator('.window[data-entry-id="notes"]');await btn(notes,'Open note Saved note').click();await btn(notes,'Add sticky (linked to this note)').click()
  const dialog=page.getByRole('dialog',{name:'Add linked sticky'});await dialog.waitFor();const quick=dialog.getByRole('textbox',{name:'Sticky text'});await quick.waitFor();await quick.fill('தமிழ் linked sticky')
  await reach(btn(dialog.getByRole('toolbar',{name:'Sticky formatting'}),'Bold'));await reach(btn(dialog,'Save sticky'));await reach(btn(dialog,'Cancel'))
  await quick.scrollIntoViewIfNeeded();const linked=await geometry(quick);gate(linked);await shot(page,'linked-'+width)
  await btn(dialog,'Save sticky').click();await dialog.waitFor({state:'hidden'});await notes.locator('.notes-linked-paper').waitFor();assert.match(await notes.locator('.notes-linked-paper').innerText(),/தமிழ் linked sticky/)
  assert.deepEqual(errors,[]);console.log('STICKY_PADDING_NATIVE '+JSON.stringify({width,touch,baseline,standalone,linked,save:true}));await context.close();context=undefined
 }
 console.log('STICKY_PADDING_NATIVE_PASS')
}finally{await context?.close();await browser?.close();server.closeAllConnections?.();await new Promise(ok=>server.close(ok))}
