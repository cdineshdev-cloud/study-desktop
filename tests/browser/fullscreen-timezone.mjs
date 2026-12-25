/** Actual Chromium native timezone override while root fullscreen stays open.
 * No real device timezone or learning data modified. */
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile,stat} from 'node:fs/promises'
import {resolve,join,extname} from 'node:path'
import {createRequire} from 'node:module'
const require=createRequire(import.meta.url),{chromium}=require(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const dist=resolve(process.argv[2]||'dist'),mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.woff2':'font/woff2','.ttf':'font/ttf','.wasm':'application/wasm','.webmanifest':'application/manifest+json','.bin':'application/octet-stream'}
await stat(join(dist,'index.html'))
const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://localhost'),leaf=decodeURIComponent(u.pathname.slice(1))||'index.html';if(req.method!=='GET'||leaf.includes('/')||leaf.includes('\\')||leaf==='.'||leaf==='..'){res.writeHead(404);return res.end()}const data=await readFile(join(dist,leaf));res.writeHead(200,{'Content-Type':mime[extname(leaf)]||'application/octet-stream','Cache-Control':'no-cache',...(u.searchParams.has('blocked')?{'Permissions-Policy':'fullscreen=()'}:{})});res.end(data)}catch{if(!res.headersSent)res.writeHead(404);res.end()}})
await new Promise((ok,bad)=>server.listen(0,'127.0.0.1',ok).once('error',bad));const url='http://127.0.0.1:'+server.address().port+'/'
const browser=await chromium.launch({headless:true})
const expected=()=>{const d=new Date();return {date:new Intl.DateTimeFormat(undefined,{year:'numeric',month:'2-digit',day:'2-digit'}).format(d),time:new Intl.DateTimeFormat(undefined,{hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).format(d),iso:d.toISOString(),offset:d.getTimezoneOffset()}}
const readBand=async(p)=>p.evaluate(()=>({date:document.querySelector('.fullscreen-status-date')?.textContent,time:document.querySelector('.fullscreen-status-clock')?.textContent,iso:document.querySelector('.fullscreen-status-clock')?.getAttribute('datetime'),fullscreen:document.fullscreenElement===document.documentElement,sentinel:window.__clockSameDocument}))
async function verify(p,label){
 const target=await p.evaluate(expected)
 await p.waitForFunction(target=>document.querySelector('.fullscreen-status-date')?.textContent===target.date&&document.querySelector('.fullscreen-status-clock')?.textContent===target.time,target,{timeout:4000})
 const actual=await readBand(p); assert.deepEqual(actual,{date:target.date,time:target.time,iso:target.iso,fullscreen:true,sentinel:'same'});console.log('FULLSCREEN_ZONE '+JSON.stringify({label,target,actual}))
}
try{
 const c=await browser.newContext({viewport:{width:1280,height:800},locale:'en-IN',serviceWorkers:'block'}),p=await c.newPage(),errors=[];p.on('pageerror',e=>errors.push(e.message))
 const cdp=await c.newCDPSession(p),epoch=Date.parse('2026-12-31T18:30:00Z'); await cdp.send('Emulation.setTimezoneOverride',{timezoneId:'Asia/Kolkata'}); await p.clock.setFixedTime(epoch)
 await p.goto(url);await p.locator('.island-pill').waitFor();await p.evaluate(()=>window.__clockSameDocument='same')
 await p.locator('.island-pill').click();await p.getByRole('switch',{name:'Fullscreen',exact:true}).click();await p.waitForFunction(()=>document.fullscreenElement===document.documentElement)
 await verify(p,'Asia/Kolkata');
 await cdp.send('Emulation.setTimezoneOverride',{timezoneId:'America/Los_Angeles'})
 await p.waitForFunction(()=>new Date().getTimezoneOffset()===480)
 if(process.env.STUDY_CLOCK_BASELINE==='1'){
  await p.waitForTimeout(2200)
  const target=await p.evaluate(expected),actual=await readBand(p)
  console.log('FULLSCREEN_ZONE_BASELINE '+JSON.stringify({target,actual}));assert.notEqual(actual.time,target.time);assert.notEqual(actual.date,target.date)
 }else{
  await verify(p,'America/Los_Angeles same fullscreen');
  await p.clock.setFixedTime(epoch+1000);await verify(p,'Los Angeles seconds');
  await cdp.send('Emulation.setTimezoneOverride',{timezoneId:'Asia/Kolkata'});await p.waitForFunction(()=>new Date().getTimezoneOffset()===-330);await verify(p,'Asia/Kolkata same fullscreen again');
  // Ordinary fullscreen exit/reentry retains current device time.
  await p.evaluate(()=>document.exitFullscreen());await p.locator('.fullscreen-status-band').waitFor({state:'detached'});
  await cdp.send('Emulation.setTimezoneOverride',{timezoneId:'Pacific/Auckland'});await p.waitForFunction(()=>new Date().getTimezoneOffset()===-780)
  const sw=p.getByRole('switch',{name:'Fullscreen',exact:true});if(!await sw.isVisible())await p.locator('.island-pill').click();await sw.click();await p.waitForFunction(()=>document.fullscreenElement===document.documentElement);await verify(p,'Pacific/Auckland reentry');
 }
 assert.deepEqual(errors,[]);await c.close();console.log('FULLSCREEN_TIMEZONE_NATIVE_PASS')
}finally{await browser.close();server.closeAllConnections?.();await new Promise(ok=>server.close(ok))}
