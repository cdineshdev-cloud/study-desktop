import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {resolve,join,extname} from 'node:path'
import {createRequire} from 'node:module'
const require=createRequire(import.meta.url),{chromium}=require(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const dist=resolve(process.argv[2]||'dist'),parent='https://project-8bwkj.vercel.app'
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
 const open=async()=>{await page.locator('.island-pill').click();await page.getByRole('button',{name:'Browser',exact:true}).click()}
 await open()
 const guest=page.locator('.guest-browser'),input=guest.getByRole('textbox',{name:'Search or enter URL'}),frame=guest.locator('iframe')
 await guest.waitFor();assert.equal(await page.evaluate(()=>navigator.onLine),true)
 const nav=async url=>{await input.fill(url);await input.press('Enter')}
 await nav('http://en.wikipedia.org/wiki/Example?utm_source=fixture&keep=1')
 await guest.frameLocator('iframe').getByRole('heading',{name:'Synthetic study page'}).waitFor()
 assert.equal(await frame.getAttribute('sandbox'),'allow-scripts allow-forms')
 assert.equal(await frame.getAttribute('referrerpolicy'),'no-referrer')
 assert.equal(await frame.getAttribute('src'),'https://en.wikipedia.org/wiki/Example?keep=1')
 assert.equal(await input.inputValue(),'https://en.wikipedia.org/wiki/Example?keep=1')
 assert.ok(requests.includes('https://en.wikipedia.org/wiki/Example?keep=1'))
 const n=requests.length
 await nav('https://doubleclick.net/')
 await guest.getByRole('alert').getByText(/Blocked ad\/tracker domain/).waitFor()
 assert.equal(requests.length,n)
 await nav('https://example.com/')
 await guest.frameLocator('iframe').getByRole('heading',{name:'Synthetic study page'}).waitFor()
 assert.equal(await frame.getAttribute('sandbox'),'allow-scripts allow-forms')
 assert.ok(requests.includes('https://example.com/'))
 assert.equal(await guest.getByRole('link',{name:'Open in new tab'}).getAttribute('href'),'https://example.com/')
 await nav('https://blocked.example/')
 await guest.getByRole('link',{name:'Open in new tab'}).waitFor()
 assert.equal(await guest.getByRole('link',{name:'Open in new tab'}).getAttribute('href'),'https://blocked.example/')
 await guest.getByRole('button',{name:'Shields UP'}).click()
 await nav('http://example.com/')
 await guest.getByRole('link',{name:'Open site in new tab'}).waitFor();assert.equal(await frame.count(),0)
 assert.equal(await guest.getByRole('link',{name:'Open site in new tab'}).getAttribute('href'),'http://example.com/')
 await guest.getByRole('button',{name:'Clear guest session'}).click()
 assert.equal(await input.inputValue(),'');assert.equal(await frame.count(),0)
 assert.equal(await guest.getByRole('button',{name:'Back',exact:true}).isDisabled(),true)
 assert.equal(await guest.getByRole('button',{name:'Forward',exact:true}).isDisabled(),true)
 assert.equal(await guest.getByRole('heading',{name:'Guest Browser · Shields OFF'}).count(),1)
 await guest.getByRole('button',{name:'Wikipedia',exact:true}).click()
 await guest.frameLocator('iframe').getByRole('heading',{name:'Synthetic study page'}).waitFor()
 assert.equal(await frame.getAttribute('sandbox'),'allow-scripts allow-forms')
 await ctx.setOffline(true)
 await guest.getByText(/Guest Browser needs an internet connection/).waitFor();assert.equal(await frame.count(),0)
 await ctx.setOffline(false);await guest.frameLocator('iframe').getByRole('heading',{name:'Synthetic study page'}).waitFor()
 await guest.getByRole('button',{name:'Clear guest session'}).click()
 assert.equal(await input.inputValue(),'');assert.equal(await frame.count(),0)
 assert.deepEqual(errors,[])
 console.log('PASS online Guest Browser: arbitrary HTTPS restricted embed, URL filtering, HTTP external fallback, session clear, offline recovery, zero page errors')
 await ctx.close()
}finally{await browser.close()}
