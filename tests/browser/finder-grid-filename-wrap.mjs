/** Native visual/geometry proof: short and medium collection stems can wrap
 * inside Finder grid, still preserve suffix, exact full accessible names,
 * compact Home slots and existing list alignment. Synthetic data only. */
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile,stat,mkdir} from 'node:fs/promises'
import {resolve,join,extname} from 'node:path'
import {createRequire} from 'node:module'
import {openDesktopActions,openSettingsTile,closeSettingsWindow} from '../desktop-actions-helper.mjs'
const require=createRequire(import.meta.url),{chromium}=require(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const dist=resolve(process.argv[2]||'dist'),prefix='/study-desktop/',mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.wasm':'application/wasm','.woff2':'font/woff2','.ttf':'font/ttf','.bin':'application/octet-stream'}
await stat(join(dist,'index.html'));const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://localhost'),leaf=decodeURIComponent(u.pathname.slice(prefix.length))||'index.html';if(req.method!=='GET'||!u.pathname.startsWith(prefix)||leaf.includes('/')||leaf.includes('\\')||leaf==='.'||leaf==='..')throw Error();const d=await readFile(join(dist,leaf));res.writeHead(200,{'Content-Type':mime[extname(leaf)]||'application/octet-stream','Cache-Control':'no-cache'});res.end(d)}catch{res.writeHead(404);res.end()}})
await new Promise((ok,bad)=>server.listen(0,'127.0.0.1',ok).once('error',bad));const url='http://127.0.0.1:'+server.address().port+prefix
const baseline=process.env.STUDY_FINDER_WRAP_BASELINE==='1',shots=process.env.STUDY_FINDER_WRAP_SCREENSHOTS;if(shots)await mkdir(shots,{recursive:true})
const themes=process.env.STUDY_FINDER_WRAP_THEMES?.split('|')??['System','Light','Dark','Focus','Retro','Sketch','Notebook','Index Cards','Glassmorphism Light','Glassmorphism Dark','Bubble Glass','Sepia']
const btn=(s,n)=>s.getByRole('button',{name:n,exact:true}),ts=1700000000000,row=(id,parentId,type,name)=>({id,parentId,type,name,updated:ts,order:ts})
const short=['QA Concepts','Study Notes','Tamil Words'],tamil='கணினி பாதுகாப்பு',long='An Extremely Long Technical Collection Filename With Several Words',rows=[row('folder','','folder','QA Workspace'),row('home','','notes','Home Reading Notes'),row('concept','folder','concepts',short[0]),row('notes','folder','notes',short[1]),row('terms','folder','deck',short[2]),row('tamil','folder','stickies',tamil),row('long','folder','flowcharts',long),row('short','folder','deck','TCP')]
const active=(page,id)=>page.locator('.window.active:not([hidden])[data-entry-id="'+id+'"]')
async function prepare(page){await page.goto(url);await page.locator('#desktop .finder-desktop').waitFor();await page.evaluate(async rows=>{const db=await new Promise((ok,bad)=>{const r=indexedDB.open('study-desktop');r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error)});try{await new Promise((ok,bad)=>{const tx=db.transaction('entries','readwrite');rows.forEach(row=>tx.objectStore('entries').put(row));tx.oncomplete=ok;tx.onerror=()=>bad(tx.error)})}finally{db.close()}},rows);await page.reload();await page.locator('#desktop .finder-desktop').waitFor()}
async function apply(page,theme){await openDesktopActions(page);await openSettingsTile(page,'Themes');const dlg=page.getByRole('dialog',{name:'Themes'});await dlg.getByRole('radio',{name:theme+' theme',exact:true}).check();await btn(dlg,'Apply').click();await dlg.waitFor({state:'hidden'});await page.waitForFunction(t=>document.documentElement.dataset.theme===t,theme);const w=page.locator('.window[data-system-window=Settings]'),grid=w.locator('.system-settings-grid');const actual=await grid.evaluate(el=>({scrollWidth:el.scrollWidth,clientWidth:el.clientWidth,tiles:[...el.querySelectorAll('button')].map(b=>({w:b.getBoundingClientRect().width,h:b.getBoundingClientRect().height}))}));assert.ok(actual.scrollWidth<=actual.clientWidth+1&&actual.tiles.every(t=>t.w>=44&&t.h>=44));await closeSettingsWindow(page)}
async function labels(scope){
 return scope.locator('.file-name-with-extension').evaluateAll(xs=>xs.map(label=>{
  const stem=label.querySelector('.file-name-stem'),suffix=label.querySelector('.file-name-suffix'),tile=label.closest('.file-tile'),lr=label.getBoundingClientRect(),tr=tile.getBoundingClientRect(),sr=stem.getBoundingClientRect(),xr=suffix.getBoundingClientRect(),range=document.createRange(),style=getComputedStyle(stem)
  range.selectNodeContents(stem);const runs=[...range.getClientRects()].map(r=>({left:r.left,right:r.right,top:r.top,bottom:r.bottom})),lineCount=new Set(runs.map(r=>Math.round(r.top))).size
  range.selectNodeContents(suffix);const ext=[...range.getClientRects()];return {name:stem.textContent,suffix:suffix.textContent,full:label.textContent,aria:tile.getAttribute('aria-label'),title:tile.title,stemW:stem.clientWidth,stemH:stem.clientHeight,scrollW:stem.scrollWidth,scrollH:stem.scrollHeight,clipped:stem.scrollWidth>stem.clientWidth+1||stem.scrollHeight>stem.clientHeight+1,lines:lineCount,clamp:style.webkitLineClamp,ellipsis:style.textOverflow,whiteSpace:style.whiteSpace,oneLine:Math.abs((sr.top+sr.height/2)-(xr.top+xr.height/2))<=3,extensionWithin:ext.length===1&&ext.every(r=>r.left>=lr.left-1&&r.right<=lr.right+1&&r.bottom<=lr.bottom+1&&r.bottom<=tr.bottom+1),tileH:tr.height,tileW:tr.width}
 }))
}
function safety(items){for(const item of items){assert.equal(item.title,item.full);assert.ok(item.aria.startsWith(item.full+' — '));assert.ok(item.extensionWithin&&item.ellipsis==='ellipsis',JSON.stringify(item));assert.ok(item.tileW>=44)}}
const browser=await chromium.launch({headless:true})
try{
 for(const [width,height,touch] of (process.env.STUDY_FINDER_WRAP_QUICK==='1'?[[1280,800,false],[390,844,true]]:[[1280,800,false],[820,1180,true],[390,844,true],[320,780,true],[568,320,true]])){
  const context=await browser.newContext({viewport:{width,height},isMobile:touch,hasTouch:touch,deviceScaleFactor:1,reducedMotion:'reduce'}),page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(45000);await prepare(page)
  for(const theme of themes){
   await apply(page,theme);const home=await labels(page.locator('#desktop'));safety(home);assert.ok(home.every(x=>x.oneLine&&x.whiteSpace==='nowrap'),'Home geometry deliberately unchanged')
   const tile=btn(page,'QA Workspace — Folder');if(touch)await tile.tap();else await tile.dblclick();const win=active(page,'folder');await win.waitFor();const grid=win.locator('.finder-grid');await grid.waitFor();const measured=await labels(grid);assert.equal(measured.length,6);safety(measured)
   const moderate=measured.filter(x=>[...short,tamil].includes(x.name)),clipped=moderate.filter(x=>x.clipped)
   if(!baseline){assert.equal(clipped.length,0,JSON.stringify({width,theme,clipped}));assert.ok(measured.some(x=>x.lines>=2&&x.name!=='TCP'));assert.equal(measured.find(x=>x.name===long).clipped,true);assert.ok(measured.every(x=>x.clamp===((width<=360||(height<=360&&touch))?'3':'2')))}
   const geo=await grid.evaluate(el=>{const cells=[...el.querySelectorAll('.finder-item')].map(x=>x.getBoundingClientRect());let overlap=0;for(let i=0;i<cells.length;i++)for(let j=i+1;j<cells.length;j++)if(Math.min(cells[i].right,cells[j].right)-Math.max(cells[i].left,cells[j].left)>1&&Math.min(cells[i].bottom,cells[j].bottom)-Math.max(cells[i].top,cells[j].top)>1)overlap++;return {width:el.clientWidth,scrollWidth:el.scrollWidth,overlap,rows:[...new Set(cells.map(c=>Math.round(c.top)))].length}});assert.ok(geo.scrollWidth<=geo.width+1&&geo.overlap===0)
   // Touch activation may leave the titlebar's intentional :active/grabbing
   // cursor for a short frame after opening a window. Check settled idle
   // chrome, not that transitional pointer state; report both on failure.
   const header=win.locator(':scope>header'),inspectOuter=()=>header.evaluate(el=>({cursor:getComputedStyle(el).cursor,touchAction:getComputedStyle(el).touchAction,active:el.matches(':active')})),before=await inspectOuter()
   if(!['grab','default'].includes(before.cursor)){
    try{await page.waitForFunction(()=>{const el=document.querySelector('.window.active:not([hidden])[data-entry-id="folder"]>header');return !!el&&['grab','default'].includes(getComputedStyle(el).cursor)},undefined,{timeout:3000})}catch{}
   }
   const outer=await inspectOuter();assert.ok(['grab','default'].includes(outer.cursor),JSON.stringify({width,height,theme,before,outer}));if(before.cursor!==outer.cursor)console.log('FINDER_TITLEBAR_SETTLED '+JSON.stringify({width,height,theme,before,outer}))
   if(shots&&['Light','Dark','Retro','Bubble Glass'].includes(theme))await page.screenshot({path:join(shots,'finder-'+width+'-'+height+'-'+theme+'.png')})
   // Actual file menu remains available and keeps the full unmodified name.
   const chosen=win.locator('[data-file-id=long] .file-tile');await chosen.click({button:'right'});const menu=page.getByRole('menu',{name:'File actions'});await menu.waitFor();assert.ok(await menu.getByRole('menuitem',{name:'Rename',exact:true}).isVisible());await page.keyboard.press('Escape');await menu.waitFor({state:'hidden'})
   // Explicit list mode is still one-line, suffix intact. Toggle back so the
   // next theme and saved layout use the same unchanged Finder preferences.
   const view=win.getByRole('button',{name:'Switch to list view',exact:true});assert.ok(await view.isVisible());{await view.click();const list=win.locator('.finder-list');await list.waitFor();const l=await labels(list);safety(l);assert.ok(l.every(x=>x.oneLine&&x.whiteSpace==='nowrap'));await win.getByRole('button',{name:'Switch to grid view',exact:true}).click();await grid.waitFor()}
   await btn(win,'Close window').click();await win.waitFor({state:'hidden'});console.log('FINDER_WRAP_NATIVE '+JSON.stringify({width,height,theme,baseline,moderateVisible:moderate.length-clipped.length,moderate:moderate.length,clippedNames:clipped.map(x=>x.name),geo,measured,home}))
  }
  assert.deepEqual(errors,[]);await context.close()
 }
 console.log('FINDER_GRID_WRAP_PASS')
}finally{await browser.close();server.closeAllConnections?.();await new Promise(ok=>server.close(ok))}
