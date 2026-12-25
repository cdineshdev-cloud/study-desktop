/** Native Chromium verifies actual theme changes and first-paint bootstrap.
 * OS chrome pixels are outside headless browser and are NOT claimed tested. */
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile,stat} from 'node:fs/promises'
import {resolve,join,extname} from 'node:path'
import {createRequire} from 'node:module'
import {openDesktopActions,openSettingsTile,closeSettingsWindow} from '../desktop-actions-helper.mjs'
const require=createRequire(import.meta.url),{chromium}=require(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const dist=resolve(process.argv[2]||'dist'),prefix='/study-desktop/',mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.wasm':'application/wasm','.woff2':'font/woff2'}
await stat(join(dist,'index.html'));const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://localhost'),leaf=decodeURIComponent(u.pathname.slice(prefix.length))||'index.html';if(req.method!=='GET'||!u.pathname.startsWith(prefix)||leaf.includes('/')||leaf.includes('\\')||leaf==='.'||leaf==='..'){res.writeHead(404);return res.end('not found')}const data=await readFile(join(dist,leaf));res.writeHead(200,{'Content-Type':mime[extname(leaf)]||'application/octet-stream','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'});res.end(data)}catch{if(!res.headersSent)res.writeHead(404);res.end('not found')}})
await new Promise((ok,bad)=>server.listen(0,'127.0.0.1',ok).once('error',bad));const url='http://127.0.0.1:'+server.address().port+prefix
const key='study-desktop.theme-paint.v1'
const palette={Light:'#f4f7fc',Dark:'#202839',Focus:'#252523',Retro:'#fff4dc',Sketch:'#fafaf9',Notebook:'#f7edda','Index Cards':'#f4eee1','Glassmorphism Light':'#edf5fb','Glassmorphism Dark':'#20364d','Bubble Glass':'#fff3e5',Sepia:'#eee1cb'}
const rgb=hex=>'rgb('+[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)).join(', ')+')'
const ready=page=>page.locator('#desktop .finder-desktop[role="region"]').waitFor()
async function applyTheme(page,name){
 await openDesktopActions(page);await openSettingsTile(page,'Themes')
 const dialog=page.getByRole('dialog',{name:'Themes'});await dialog.getByRole('radio',{name:name+' theme',exact:true}).check()
 await dialog.getByRole('button',{name:'Apply',exact:true}).click();await dialog.waitFor({state:'hidden'})
 await page.waitForFunction(name=>document.documentElement.dataset.theme===name,name)
}
async function verify(page,name,resolved,inset=0,standalone=false,phase='theme'){
 const expected=palette[resolved],dark=['Dark','Focus','Glassmorphism Dark'].includes(resolved)
 const state=await page.evaluate(key=>{
  const root=document.documentElement,style=getComputedStyle(root),before=getComputedStyle(document.body,'::before')
  return {theme:root.dataset.theme,dark:root.classList.contains('dark'),scheme:style.colorScheme,meta:[...document.querySelectorAll('meta[name="theme-color"]')].map(m=>({color:m.content,media:m.media})),token:style.getPropertyValue('--study-system-bar').trim(),background:style.backgroundColor,hint:localStorage.getItem(key),paint:{height:before.height,background:before.backgroundColor,pointer:before.pointerEvents,position:before.position},standalone:matchMedia('(display-mode: standalone)').matches||navigator.standalone===true,nativeDisplayMode:matchMedia('(display-mode: standalone)').matches}
 },key)
 assert.deepEqual(state.meta,[{color:expected,media:''}],phase+' exactly one theme meta '+JSON.stringify(state))
 assert.equal(state.theme,name);assert.equal(state.dark,dark);assert.equal(state.scheme,dark?'dark':'light')
 assert.equal(state.token,expected);assert.equal(state.background,rgb(expected));assert.equal(state.hint,name)
 if(inset){assert.equal(state.paint.height,inset+'px');assert.equal(state.paint.background,rgb(expected));assert.equal(state.paint.pointer,'none');assert.equal(state.paint.position,'fixed')}
 assert.equal(state.standalone,standalone)
 console.log('THEME_CHROME_VERIFIED '+JSON.stringify({phase,name,resolved,inset,standalone,state}))
}
const browser=await chromium.launch({headless:true})
try{
 const mobile=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:1,colorScheme:'light',serviceWorkers:'block'})
 const page=await mobile.newPage();await page.goto(url);await ready(page)
 await page.evaluate(()=>document.documentElement.style.setProperty('--safe-top','24px'))
 await verify(page,'System','Light',24)
 // The new meta must update while the actual Settings app is still open.
 for(const name of Object.keys(palette)){await applyTheme(page,name);await verify(page,name,name,24);await closeSettingsWindow(page)}
 await applyTheme(page,'System');await closeSettingsWindow(page)
 await page.emulateMedia({colorScheme:'dark'});await page.waitForFunction(()=>document.querySelector('meta[name="theme-color"]').content==='#202839');await verify(page,'System','Dark',24,false,'live system dark')
 await page.emulateMedia({colorScheme:'light'});await page.waitForFunction(()=>document.querySelector('meta[name="theme-color"]').content==='#f4f7fc');await verify(page,'System','Light',24,false,'live system light')
 await applyTheme(page,'Focus');await closeSettingsWindow(page);await page.emulateMedia({colorScheme:'dark'});await verify(page,'Focus','Focus',24,false,'explicit theme ignores OS switch')
 // Actual early paint path: stop only main app JS while the same-origin
 // bootstrap and stylesheet complete. The real previously saved theme
 // must already shape the single meta tag and theme CSS without the app.
 let release,continued;const hold=new Promise(r=>release=r),didContinue=new Promise(r=>continued=r)
 await page.route('**/app.js',async route=>{await hold;await route.continue();continued()})
 const navigating=page.reload({waitUntil:'commit'})
 await navigating;await page.waitForFunction(()=>document.documentElement.dataset.theme==='Focus'&&getComputedStyle(document.documentElement).colorScheme==='dark')
 assert.equal(await page.locator('#desktop').count(),0)
 await page.evaluate(()=>document.documentElement.style.setProperty('--safe-top','24px'))
 await verify(page,'Focus','Focus',24,false,'before app JS')
 release();await didContinue;await ready(page);await page.unroute('**/app.js');await verify(page,'Focus','Focus',24,false,'cold preference reconciliation')
 // The hint is never a canonical preference: stale/invalid hint values
 // are reconciled from the verified saved workspace after reload.
 await page.evaluate(key=>localStorage.setItem(key,'invalid-theme'),key);await page.reload();await ready(page);await verify(page,'Focus','Focus',0,false,'invalid hint reconciled from DB')
 await page.evaluate(()=>document.documentElement.style.setProperty('--safe-top','24px'))
 // Real Chromium's display-mode media emulation is independent of actual
 // Android installation; it validates CSS/metadata, not OS pixels.
 const session=await mobile.newCDPSession(page);await session.send('Emulation.setEmulatedMedia',{features:[{name:'display-mode',value:'standalone'},{name:'prefers-color-scheme',value:'dark'}]})
 const actualStandalone=await page.evaluate(()=>matchMedia('(display-mode: standalone)').matches)
 if(!actualStandalone){
  // Chromium CDP may not emulate display-mode. Use the same standalone
  // platform flag as install tests and retain real mobile CSS geometry.
  // This deliberately does NOT assert an actual CSS display-mode match.
  await page.evaluate(()=>Object.defineProperty(navigator,'standalone',{value:true,configurable:true}))
  console.log('STANDALONE_PLATFORM_FLAG_EMULATED; CDP display-mode not supported')
 }
 await verify(page,'Focus','Focus',24,true,'standalone emulation')
 await applyTheme(page,'Retro');await verify(page,'Retro','Retro',24,true,'standalone Settings change');await closeSettingsWindow(page)
 await mobile.close()

 const desktop=await browser.newContext({viewport:{width:1280,height:800},colorScheme:'light',serviceWorkers:'allow'})
 const d=await desktop.newPage();await d.goto(url);await ready(d)
 for(const name of Object.keys(palette)){await applyTheme(d,name);await verify(d,name,name,0);await closeSettingsWindow(d)}
 await applyTheme(d,'System');await closeSettingsWindow(d)
 await d.emulateMedia({colorScheme:'dark'});await d.waitForFunction(()=>document.querySelector('meta[name="theme-color"]').content==='#202839');await verify(d,'System','Dark',0,false,'desktop live system dark')
 // Ensure bootstrap is actually part of the verified offline shell, not
 // merely the network path. A fresh reload must load it without network.
 await d.waitForFunction(()=>document.documentElement.dataset.studyOffline==='ready',undefined,{timeout:120000})
 await d.waitForFunction(async()=>{const reg=await navigator.serviceWorker.getRegistration();if(!reg?.active||!navigator.serviceWorker.controller)return false;return !!await caches.match(new URL('theme-bootstrap.js',location.href))},undefined,{timeout:120000})
 await desktop.setOffline(true);await d.reload();await ready(d);await verify(d,'System','Dark',0,false,'offline reload')
 await desktop.close()
 console.log('THEME_CHROME_NATIVE_PASS')
} finally{await browser.close();await new Promise(resolve=>{server.close(()=>resolve());server.closeAllConnections?.()})}
