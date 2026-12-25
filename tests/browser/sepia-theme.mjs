/** Native Sepia theme selection, actual themed shell/learning surfaces and
 * offline cold restart. Disposable origin; only synthetic saved records. */
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile,stat,mkdir} from 'node:fs/promises'
import {resolve,join,extname} from 'node:path'
import {createRequire} from 'node:module'
import {openDesktopActions,openSettingsTile,closeSettingsWindow} from '../desktop-actions-helper.mjs'
const require=createRequire(import.meta.url),{chromium}=require(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const dist=resolve(process.argv[2]||'dist'),prefix='/study-desktop/',shots=process.env.STUDY_SEPIA_SCREENSHOTS,mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.wasm':'application/wasm','.woff2':'font/woff2','.ttf':'font/ttf','.bin':'application/octet-stream','.txt':'text/plain'}
await stat(join(dist,'index.html'));if(shots)await mkdir(shots,{recursive:true})
const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://localhost'),leaf=decodeURIComponent(u.pathname.slice(prefix.length))||'index.html';if(req.method!=='GET'||!u.pathname.startsWith(prefix)||leaf.includes('/')||leaf.includes('\\')||leaf==='.'||leaf==='..'){res.writeHead(404);return res.end()}const data=await readFile(join(dist,leaf));res.writeHead(200,{'Content-Type':mime[extname(leaf)]||'application/octet-stream','Cache-Control':'no-cache'});res.end(data)}catch{if(!res.headersSent)res.writeHead(404);res.end()}})
await new Promise((ok,bad)=>server.listen(0,'127.0.0.1',ok).once('error',bad))
const url='http://127.0.0.1:'+server.address().port+prefix,btn=(s,n)=>s.getByRole('button',{name:n,exact:true}),paper=[255,245,226],ink=[56,43,32],blue=[20,88,169],chrome=[238,225,203]
const lum=a=>a.slice(0,3).map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((s,v,i)=>s+v*[.2126,.7152,.0722][i],0)
const ratio=(a,b)=>(Math.max(lum(a),lum(b))+.05)/(Math.min(lum(a),lum(b))+.05)
const merge=(a,b)=>a.slice(0,3).map((v,i)=>Math.round(v*a[3]/255+b[i]*(1-a[3]/255)))
async function sample(loc,expected=null){const p=await loc.evaluate(el=>{const c=document.createElement('canvas').getContext('2d',{willReadFrequently:true});const rgb=s=>{c.clearRect(0,0,1,1);c.fillStyle=s;c.fillRect(0,0,1,1);return Array.from(c.getImageData(0,0,1,1).data)};const css=getComputedStyle(el),rect=el.getBoundingClientRect();let bg=rgb(css.backgroundColor);for(let a=el.parentElement;bg[3]===0&&a;a=a.parentElement)bg=rgb(getComputedStyle(a).backgroundColor);return {fg:rgb(css.color),bg,border:rgb(css.borderTopColor),w:rect.width,h:rect.height,raw:css.backgroundColor}})
 const min=Math.min(ratio(p.fg,merge(p.bg,[0,0,0])),ratio(p.fg,merge(p.bg,[255,255,255])));assert.ok(min>=4.5,JSON.stringify({p,min}));if(expected)assert.deepEqual(p.bg.slice(0,3),expected);return {min,...p}}
const stamp=1700000000000,row=(id,parentId,type,name,extra={})=>({id,parentId,type,name,order:stamp,updated:stamp,...extra})
const rows=[row('folder','','folder','Sepia folder'),row('folder-note','folder','note','Saved folder note',{html:'<p>Folder body</p>'}),row('terms','','deck','Sepia terms'),row('term','terms','card','தமிழ் term',{answer:'Meaning',trick:'Memory தமிழ்',html:'<p>Extra notes</p>'}),row('notes','','notes','Sepia notes'),row('note','notes','note','தமிழ் reading',{html:'<p>Warm paper and readable Tamil தமிழ். <a href="https://example.invalid/study">Reference link</a></p>'})]
let browser,context
const screenshot=async(page,name)=>{if(shots)await page.screenshot({path:join(shots,name+'.png')})}
try{
 browser=await chromium.launch({headless:true})
 for(const [width,height] of [[1280,800],[390,844],[320,640]]){
  const touch=width<650;context=await browser.newContext({viewport:{width,height},hasTouch:touch,isMobile:touch,reducedMotion:'reduce',colorScheme:'dark'});const page=await context.newPage();page.setDefaultTimeout(45000);const errors=[],remote=[];page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(/^https?:/.test(r.url())&&!r.url().startsWith(url))remote.push(r.url())})
  await page.goto(url);await page.locator('#files').waitFor();await page.waitForFunction(()=>document.documentElement.dataset.studyOffline==='ready'&&!!navigator.serviceWorker.controller,undefined,{timeout:120000})
  await page.evaluate(async rows=>{const d=await new Promise((ok,bad)=>{const r=indexedDB.open('study-desktop');r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error);r.onupgradeneeded=()=>{r.transaction.abort();bad(Error('Unexpected creation'))}});try{await new Promise((ok,bad)=>{const tx=d.transaction('entries','readwrite');for(const r of rows)tx.objectStore('entries').put(r);tx.oncomplete=ok;tx.onabort=()=>bad(tx.error)})}finally{d.close()}},rows)
  await context.setOffline(true);assert.ok((await page.reload()).fromServiceWorker());await page.locator('#files').waitFor()
  await openDesktopActions(page);await openSettingsTile(page,'Themes');let theme=page.getByRole('dialog',{name:'Themes'});await theme.waitFor();assert.equal(await theme.locator('input[name=theme]').count(),12)
  const preview=theme.locator('[data-theme-preview="Sepia"]');assert.equal(await preview.evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(238, 225, 203)')
  await theme.getByRole('radio',{name:'Sepia theme',exact:true}).check();await screenshot(page,'sepia-gallery-'+width);await btn(theme,'Apply').click();await theme.waitFor({state:'hidden'})
  const settings=page.locator('.window[data-system-window="Settings"] .system-settings');const settingsPaint=await sample(settings,paper);await screenshot(page,'sepia-settings-'+width);await closeSettingsWindow(page)
  assert.equal(await page.locator('meta[name=theme-color]').getAttribute('content'),'#eee1cb');assert.equal(await page.evaluate(()=>document.documentElement.classList.contains('dark')),false)
  assert.ok((await page.reload()).fromServiceWorker());await page.locator('#files').waitFor();await page.waitForFunction(()=>document.documentElement.dataset.theme==='Sepia')
  assert.equal(await page.evaluate(()=>localStorage.getItem('study-desktop.theme-paint.v1')),'Sepia')
  const pill=page.locator('.island-pill');await pill.waitFor();const idle=await pill.evaluate(el=>({fill:getComputedStyle(el.querySelector('.island-idle-cat')).color,bg:getComputedStyle(el).backgroundColor,pseudo:getComputedStyle(el,'::before').backgroundColor}));assert.ok(idle.fill);if(!touch)assert.equal(idle.bg,'rgb(62, 46, 36)');else assert.equal(idle.pseudo,'rgb(17, 17, 19)')
  await screenshot(page,'sepia-idle-'+width);await pill.click();const panel=page.getByRole('region',{name:'Activity and focus timer'});await panel.waitFor();const island=await sample(page.locator('.dynamic-island.expanded'),paper),start=await sample(btn(panel,'Start timer'),blue);await screenshot(page,'sepia-island-'+width);await pill.click();await panel.waitFor({state:'hidden'})
  async function open(label,id){const b=btn(page,label);if(touch)await b.tap();else await b.dblclick();const w=page.locator('.window.active:not([hidden])[data-entry-id='+JSON.stringify(id)+']');await w.waitFor();return w}
  async function close(win){await win.locator('header button[aria-label="Close window"]:visible').click();await win.waitFor({state:'detached'})}
  const folder=await open('Sepia folder — Folder','folder'),finder=await sample(folder.locator(':scope>header'),[241,227,205]);await btn(folder,'Search folder').click();const field=folder.getByRole('textbox',{name:'Search this folder'});await field.waitFor();const search=await sample(folder.locator('.finder-search'));assert.ok(ratio(search.border,search.bg)>=3);await field.press('Escape')
  if(touch){const reveal=btn(page,'Show open windows');if(await reveal.isVisible())await reveal.tap()}
  const dock=await sample(page.locator('#dock-shell:has(#dock:not([hidden]))'),chrome);await screenshot(page,'sepia-finder-dock-'+width)
  if(touch){const dismiss=btn(page,'Hide open windows');if(await dismiss.isVisible())await dismiss.tap()}
  await close(folder)
  const terms=await open('Sepia terms.terms — Terms File','terms');const termCard=terms.locator('[data-card-id="term"]');await termCard.waitFor();await terms.getByRole('switch',{name:'Flashcard mode'}).check();const front=await sample(termCard.locator('.term-paper[data-side=question]'),[255,248,232]);await btn(terms,'Tap here to flip தமிழ் term').click();await termCard.locator('.term-paper[data-side=answer]').waitFor();const back=await sample(termCard.locator('.term-paper[data-side=answer]'),[239,226,204]);await screenshot(page,'sepia-flashcard-'+width);await close(terms)
  const note=await open('Sepia notes.notes — Notes File','notes');await btn(note,'Open note தமிழ் reading').click();const reader=await sample(note.locator('.notes-reader-body'),paper),link=await sample(note.getByRole('link',{name:'Reference link'}),paper);assert.deepEqual(link.fg.slice(0,3),blue);await screenshot(page,'sepia-note-'+width)
  await btn(note,'Edit note').click();const editor=note.locator('.editor-surface');await editor.waitFor();const editing=await sample(editor,paper);await screenshot(page,'sepia-editor-'+width);await btn(note,'Cancel note editing').click();await btn(note,'Edit note').waitFor();await close(note)
  await openDesktopActions(page);await openSettingsTile(page,'Backup & Restore');const backup=page.getByRole('dialog',{name:'Backups & storage'});await backup.waitFor();const backupPaint=await sample(backup,paper);await screenshot(page,'sepia-backup-'+width);await btn(backup,'Close dialog').click();await backup.waitFor({state:'hidden'});await closeSettingsWindow(page)
  assert.deepEqual(errors,[]);assert.deepEqual(remote,[]);console.log('SEPIA_SURFACES_NATIVE '+JSON.stringify({width,theme:'Sepia',offline:true,settings:settingsPaint.min,finder:finder.min,dock:dock.min,reader:reader.min,link:link.min,editor:editing.min,front:front.min,back:back.min,island:island.min,primary:start.min,backup:backupPaint.min,idle}));await context.close();context=null
 }
}finally{await context?.close();await browser?.close();server.closeAllConnections?.();await new Promise(ok=>server.close(ok))}
