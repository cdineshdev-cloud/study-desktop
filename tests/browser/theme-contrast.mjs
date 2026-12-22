/** Actual mobile UI state contrast, no remote services or user data. */
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile,stat} from 'node:fs/promises'
import {resolve,join,extname} from 'node:path'
import {createRequire} from 'node:module'
const require=createRequire(import.meta.url),{chromium}=require(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const dist=resolve(process.argv[2]||'dist'),prefix='/study-desktop/',mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.wasm':'application/wasm','.woff2':'font/woff2'}
await stat(join(dist,'index.html'));const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://localhost'),leaf=decodeURIComponent(u.pathname.slice(prefix.length))||'index.html';if(req.method!=='GET'||!u.pathname.startsWith(prefix)||leaf.includes('/')||leaf.includes('\\')||leaf==='.'||leaf==='..'){res.writeHead(404);return res.end('not found')}const data=await readFile(join(dist,leaf));res.writeHead(200,{'Content-Type':mime[extname(leaf)]||'application/octet-stream','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'});res.end(data)}catch{if(!res.headersSent)res.writeHead(404);res.end('not found')}})
await new Promise((ok,bad)=>server.listen(0,'127.0.0.1',ok).once('error',bad));const url='http://127.0.0.1:'+server.address().port+prefix
let browser,context
const btn=(scope,name)=>scope.getByRole('button',{name,exact:true}),active=p=>p.locator('.window.active:not([hidden])')
async function action(page,name){const create=btn(page,'Create or manage desktop');await create.focus();await create.click();await page.getByRole('menuitem',{name,exact:true}).click()}
async function create(page,kind,name){await action(page,'New '+kind);const d=page.locator('dialog[open]');await d.locator('input[name=name]').fill(name);await btn(d,'Create').click();await d.waitFor({state:'hidden'})}
async function theme(page,value){await action(page,'Change Wallpaper / Appearance');const d=page.locator('dialog[open]');await d.locator('select[name=theme]').selectOption(value);await btn(d,'Apply').click();await d.waitFor({state:'hidden'});await page.waitForFunction(v=>document.documentElement.dataset.theme===v,value)}
function luminance(rgb){const match=/^rgba?\(([^, ]+)[, ]+([^, ]+)[, ]+([^, )]+)/.exec(rgb);assert.ok(match,'unexpected computed color: '+rgb);return match.slice(1).map(n=>Number(n)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((s,v,i)=>s+v*[.2126,.7152,.0722][i],0)}
const contrast=(a,b)=>{const x=luminance(a),y=luminance(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05)}
try{
 browser=await chromium.launch({headless:true});context=await browser.newContext({viewport:{width:320,height:780},isMobile:true,hasTouch:true,deviceScaleFactor:1,reducedMotion:'reduce'});const page=await context.newPage();page.setDefaultTimeout(45000);await page.goto(url)
 await create(page,'Folder','Theme QA')
 await create(page,'Terms File (.terms)','Theme terms');await active(page).waitFor();await active(page).locator('header button[aria-label="Close window"]:visible').click();await active(page).waitFor({state:'hidden'})
 const results=[]
 for(const [name,width] of [['Dark',320],['Focus',390],['Light',320],['Retro',390],['Sketch',320],['Notebook',390]]){
  await page.setViewportSize({width,height:780});await theme(page,name)
  await btn(page,'Theme terms.terms — Terms File').tap();const toggle=active(page).getByRole('switch',{name:'Flashcard mode'});await toggle.waitFor();if(!await toggle.isChecked())await toggle.check()
  const colors=await toggle.evaluate(el=>({thumb:getComputedStyle(el,'::before').backgroundColor,track:getComputedStyle(el).backgroundColor}))
  const switchRatio=contrast(colors.thumb,colors.track);assert.ok(switchRatio>=3,JSON.stringify({name,width,colors,switchRatio}))
  await active(page).locator('header button[aria-label="Close window"]:visible').click();await active(page).waitFor({state:'hidden'})
  await action(page,'Select multiple');await btn(page,'Theme QA — Folder').tap();const check=page.locator('.finder-check');await check.waitFor()
  const glyph=await check.evaluate(el=>({foreground:getComputedStyle(el).color,background:getComputedStyle(el).backgroundColor}))
  const selectionRatio=contrast(glyph.foreground,glyph.background);assert.ok(selectionRatio>=3,JSON.stringify({name,width,glyph,selectionRatio}))
  await action(page,'Exit selection');await check.waitFor({state:'hidden'});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1))
  results.push({name,width,switch:Math.round(switchRatio*100)/100,selection:Math.round(selectionRatio*100)/100})
 }
 console.log('THEME_STATE_CONTRAST_VERIFIED '+JSON.stringify(results))
}finally{await context?.close();await browser?.close();server.closeAllConnections?.();await new Promise(ok=>server.close(ok))}
