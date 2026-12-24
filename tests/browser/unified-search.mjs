import {collectionSearch} from '../collection-search-helper.mjs'
import {openDesktopActions,openSettingsTile} from '../desktop-actions-helper.mjs'
/** Synthetic actual Chromium full collection visual export gate. No user data. */
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile,stat} from 'node:fs/promises'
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


async function verify(win,label,touch,trigger='Open '+label.toLowerCase(),inputRole='searchbox',max=340){
 const button=btn(win,trigger),search=win.getByRole(inputRole,{name:label,exact:true})
 await button.waitFor();assert.equal(await search.count(),0)
 if(touch){const r=await button.boundingBox();assert.ok(r.width>=44&&r.height>=44);await button.tap()}else await button.click()
 await search.waitFor();assert.ok(await search.evaluate(e=>e===document.activeElement))
 const geometry=await search.evaluate(e=>{const w=e.parentElement,b=w.getBoundingClientRect(),i=e.getBoundingClientRect(),s=w.querySelector(':scope>svg').getBoundingClientRect(),c=getComputedStyle(w),q=getComputedStyle(e);return {width:b.width,left:b.left,right:b.right,viewport:innerWidth,inputWidth:i.width,iconInside:s.left>=b.left&&s.right<=b.right,outerOutline:c.outlineStyle,innerOutline:q.outlineStyle,innerShadow:q.boxShadow}})
 assert.ok(geometry.width<=max+1&&geometry.left>=-1&&geometry.right<=geometry.viewport+1&&geometry.inputWidth>=44&&geometry.iconInside&&geometry.outerOutline==='solid'&&geometry.innerOutline==='none'&&geometry.innerShadow==='none',JSON.stringify({label,geometry}))
 await search.fill('தமிழ்');await search.press('Escape')
 if(label==='Search this folder'){assert.equal(await search.inputValue(),'தமிழ்');await btn(win,'Clear search').click()}else{await button.waitFor();await button.click();assert.equal(await search.inputValue(),'தமிழ்');await btn(win,'Clear '+label.toLowerCase()).click();await search.press('Escape')}
 await button.waitFor();assert.ok(await button.evaluate(e=>e===document.activeElement))
 return geometry.width
}
try{
 browser=await chromium.launch({headless:true})
 for(const width of [320,390,820,1280,2560]){
  const touch=width<=820;context=await browser.newContext({viewport:{width,height:800},isMobile:touch,hasTouch:touch});const page=await context.newPage();page.setDefaultTimeout(12000);await page.goto(url);await page.locator('#files').waitFor()
  const results={}
  for(const [name,label,max] of [['Favourites','Search favourites',260],['Flowchart Documentation','Search flowchart documentation',340]]){
   const icon=btn(page,name);if(touch)await icon.tap();else {await icon.focus();await icon.press('Enter')}
   const win=page.getByRole('region',{name,exact:true});await win.waitFor()
   results[name]=await verify(win,label,touch,undefined,undefined,max)
   await btn(win,'Close window').click();await win.waitFor({state:'detached'})
  }
  const desktop=page.getByRole('region',{name:'Desktop',exact:true});await desktop.focus();await desktop.press('Control+k');const spot=page.getByRole('dialog',{name:'Spotlight'});await spot.waitFor();const input=spot.getByRole('searchbox',{name:'Search Study Desktop'});await input.waitFor();assert.ok(await input.evaluate(el=>el===document.activeElement));await btn(spot,'Close dialog').click()
  console.log('SEARCH_GEOMETRY '+JSON.stringify({width,touch,results}))
  await context.close();context=undefined
 }
}finally{await context?.close();await browser?.close();server.closeAllConnections?.();await new Promise(ok=>server.close(ok))}
