import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {resolve,join,extname} from 'node:path'
import {createRequire} from 'node:module'
const {chromium}=createRequire(import.meta.url)(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const dist=resolve(process.argv[2]),prefix='/study-desktop/',mime={'.html':'text/html; charset=utf-8','.js':'application/javascript','.css':'text/css','.json':'application/json','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml','.wasm':'application/wasm','.woff2':'font/woff2','.bin':'application/octet-stream'}
const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://localhost'),leaf=decodeURIComponent(u.pathname.slice(prefix.length))||'index.html';if(!u.pathname.startsWith(prefix)||leaf.includes('/')||leaf==='.'||leaf==='..')throw Error();const data=await readFile(join(dist,leaf));res.writeHead(200,{'Content-Type':mime[extname(leaf)]||'application/octet-stream','Cache-Control':'no-cache'});res.end(data)}catch{res.writeHead(404);res.end()}})
await new Promise(ok=>server.listen(0,'127.0.0.1',ok))
const url='http://127.0.0.1:'+server.address().port+prefix
const browser=await chromium.launch()
try{
for(const [width,touch] of [[320,true],[390,true],[820,true],[1366,false],[390,false]]){
 const ctx=await browser.newContext({viewport:{width,height:844},isMobile:touch,hasTouch:touch,deviceScaleFactor:1,serviceWorkers:'allow'})
 const page=await ctx.newPage();await page.goto(url);const help=page.locator('.desktop-creation-hint');await help.waitFor()
 const info=await help.evaluate(e=>({text:e.innerText,coarse:matchMedia('(pointer:coarse)').matches,fine:matchMedia('(pointer:fine)').matches}))
 assert.equal(info.coarse,touch);assert.equal(info.fine,!touch)
 if(touch){assert.match(info.text,/Touch and hold/);assert.doesNotMatch(info.text,/right-click|keyboard|Shift\+F10/i)}
 else{assert.match(info.text,/Right-click.*desktop/s);assert.match(info.text,/Shift\+F10/);assert.doesNotMatch(info.text,/touch and hold/i)}
 console.log('DEVICE_HINT_NATIVE '+JSON.stringify({width,touch,...info}));await ctx.close()
}
}finally{await browser.close();server.closeAllConnections?.();await new Promise(ok=>server.close(ok))}
