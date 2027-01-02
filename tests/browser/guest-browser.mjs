import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {resolve,join,extname} from 'node:path'
import {createRequire} from 'node:module'
const require=createRequire(import.meta.url),{chromium}=require(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const dist=resolve(process.argv[2]||'dist'),parent='https://study-desktop-dc.vercel.app'
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.webmanifest':'application/manifest+json','.wasm':'application/wasm','.svg':'image/svg+xml','.png':'image/png','.woff2':'font/woff2'}
const browser=await chromium.launch({headless:true})
try{
 const ctx=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true,serviceWorkers:'block'})
 const requests=[]
 await ctx.route('**/*',async route=>{
  const u=new URL(route.request().url())
  if(u.origin===parent){const path=decodeURIComponent(u.pathname).slice(1)||'index.html';if(path.includes('..'))return route.abort();try{return route.fulfill({body:await readFile(join(dist,path)),contentType:mime[extname(path)]||'application/octet-stream'})}catch{return route.fulfill({status:404,body:'not found'})}}
  requests.push(u.href)
  if(u.origin==='https://blocked.example')return route.fulfill({contentType:'text/html',headers:{'X-Frame-Options':'DENY'},body:'<!doctype html><h1>Not embeddable</h1>'})
  if(u.origin==='https://en.wikipedia.org'||u.origin==='https://example.com')return route.fulfill({contentType:'text/html',body:'<!doctype html><html><body><h1>Synthetic study page</h1></body></html>'})
  return route.abort()
 })
 const page=await ctx.newPage(),errors=[]
 page.on('pageerror',e=>errors.push(e.message))
 await page.goto(parent+'/');await page.locator('#desktop').waitFor()
 // Browser was intentionally removed at the owner's request. Neither the
 // old Island launcher nor a stale client event may mount the guest iframe.
 await page.locator('.island-pill').click()
 await page.locator('.island-panel').waitFor()
 assert.equal(await page.getByRole('button',{name:'Browser',exact:true}).count(),0)
 const before=await page.locator('.window').count()
 await page.evaluate(()=>window.dispatchEvent(new CustomEvent('study-open-browser')))
 await page.waitForTimeout(200)
 assert.equal(await page.locator('[data-system-window="Browser"],.guest-browser').count(),0)
 assert.equal(await page.locator('.window').count(),before)
 assert.equal(requests.length,0)
 // Existing Island remains open and functional; no data or browsing fetch.
 assert.equal(await page.locator('.island-panel').isVisible(),true)
 assert.deepEqual(errors,[])
 console.log('PASS removed Browser launcher and stale event, no iframe or network, Island preserved')
 await ctx.close()
}finally{await browser.close()}
