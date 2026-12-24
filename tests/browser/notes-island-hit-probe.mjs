import {portableFixture,activateVerifiedFixture} from './portable-fixture-helper.mjs'
import {openDesktopActions,openSettingsTile} from '../desktop-actions-helper.mjs'
/** Native Notes-only rich formatting groups using synthetic local fixtures. */
import assert from 'node:assert/strict'
import {verifyUiContrast} from './ui-contrast-probe.mjs'
import {createServer} from 'node:http'
import {readFile,stat,mkdir} from 'node:fs/promises'
import {resolve,join,extname} from 'node:path'
import {createRequire} from 'node:module'
const require=createRequire(import.meta.url),{chromium}=require(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const dist=resolve(process.argv[2]||'dist'),screens=process.env.STUDY_NOTES_FORMAT_SCREENSHOTS
const mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.wasm':'application/wasm','.woff2':'font/woff2','.bin':'application/octet-stream'}
await stat(join(dist,'index.html'))
const server=createServer(async(req,res)=>{try{const leaf=decodeURIComponent(new URL(req.url,'http://localhost').pathname.slice(1))||'index.html';if(req.method!=='GET'||leaf.includes('/')||leaf.includes('\\')||leaf==='.'||leaf==='..'){res.writeHead(404);return res.end()}const data=await readFile(join(dist,leaf));res.writeHead(200,{'Content-Type':mime[extname(leaf)]||'application/octet-stream','Cache-Control':'no-cache'});res.end(data)}catch{if(!res.headersSent)res.writeHead(404);res.end()}})
await new Promise((ok,bad)=>server.listen(0,'127.0.0.1',ok).once('error',bad))
const url='http://127.0.0.1:'+server.address().port+'/'
const btn=(scope,name)=>scope.getByRole('button',{name,exact:true})
const row=(id,parentId,type,name,extra={})=>({id,parentId,type,name,updated:1700000000000,order:1700000000000,...extra})
const fixture={version:2,entries:[row('notes','','notes','QA Notes'),row('note','notes','note','Toolbar fixture',{html:'<p>தமிழ் Heading</p><p>Table placeholder</p><p>InlineExample</p><p>const sample = 7;</p><p>Reference link</p>'})],prefs:{id:'prefs',theme:'Light',wall:'Lake',custom:'',size:74,gap:12,opacity:94,reduce:true,view:'grid',sort:'Manual',migrated:true},progress:[],positions:[],history:[],assets:[]}
const snap=async(page,name)=>{if(screens){await mkdir(screens,{recursive:true});await page.screenshot({path:join(screens,name+'.png')})}}
let browser
try{
 browser=await chromium.launch({headless:true})
 for(const [width,height,touch] of [[390,844,true],[320,780,true],[320,640,true]]){
  const context=await browser.newContext({viewport:{width,height},hasTouch:touch,isMobile:touch,reducedMotion:'reduce'})
  const page=await context.newPage();page.setDefaultTimeout(30000)
  await page.route('https://example.invalid/**',r=>r.abort())
  await page.goto(url);await page.locator('#files').waitFor()
  await openDesktopActions(page);await openSettingsTile(page,'Backup & Restore')
  const backup=page.getByRole('dialog',{name:'Backups & storage'}),chooser=page.waitForEvent('filechooser')
  await btn(backup,'Import Study Desktop backup').click()
  const theme=width===1280?'Glassmorphism Light':width===390?'Glassmorphism Dark':'Bubble Glass'
  await (await chooser).setFiles(await portableFixture({...fixture,prefs:{...fixture.prefs,theme}},'toolbar-fixture.json'))
  await activateVerifiedFixture(page);await page.waitForFunction(theme=>document.documentElement.dataset.theme===theme,theme)
  const tile=btn(page,'QA Notes.notes — Notes File');await tile.waitFor();if(touch)await tile.tap();else await tile.dblclick()
  const win=page.locator('.window.active[data-entry-id="notes"]');await win.waitFor()
  await btn(win,'Open note Toolbar fixture').click();await btn(win,'Edit note').click()
  const toolbar=win.getByRole('toolbar',{name:'Formatting',exact:true}),body=win.getByRole('textbox',{name:'Rich text content'})
  await body.waitFor();await toolbar.waitFor()
  const add=btn(win,'Add sticky (queued linked draft)');await add.waitFor({state:'attached'})
  const geometry=()=>add.evaluate(el=>{const b=el.getBoundingClientRect(),pill=document.querySelector('.dynamic-island .island-pill'),i=pill?.getBoundingClientRect(),hit=document.elementFromPoint(b.x+b.width/2,b.y+b.height/2);let p=el.parentElement;const scrolls=[];while(p){if(p.scrollHeight>p.clientHeight+1)scrolls.push({cls:p.className,scrollTop:p.scrollTop,client:p.clientHeight,height:p.scrollHeight});p=p.parentElement}return {button:b.toJSON(),island:i?.toJSON(),centerHit:el.contains(hit),hit:hit?.outerHTML.slice(0,250),overlap:!!i&&b.left<i.right&&b.right>i.left&&b.top<i.bottom&&b.bottom>i.top,scrolls}})
  const initial=await geometry();await add.scrollIntoViewIfNeeded();const afterScrollIntoView=await geometry();let tapSuccess=false,error='';try{await add.tap({timeout:3000});tapSuccess=true}catch(e){error=String(e).slice(0,300)}
  assert.ok(afterScrollIntoView.centerHit&&!afterScrollIntoView.overlap&&tapSuccess,JSON.stringify({width,height,theme,initial,afterScrollIntoView,error}));console.log('NOTES_ISLAND_HIT '+JSON.stringify({width,height,theme,initial,afterScrollIntoView,tapSuccess,error}))
  await context.close()
 }
}finally{await browser?.close();await new Promise(ok=>server.close(ok))}
