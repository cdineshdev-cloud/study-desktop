/** Native source compiler security/responsiveness gate, disposable local page
 * only. Bundle production compiler into the test page without publishing a
 * debugging hook to the application. No user data, no network dependencies. */
import assert from 'node:assert/strict'
import {build} from 'esbuild'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {resolve} from 'node:path'
import {createRequire} from 'node:module'
const require=createRequire(import.meta.url),{chromium}=require(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const font=await readFile(resolve(process.argv[2]||'dist','study-noto-sans-tamil.woff2'))
const {outputFiles}=await build({stdin:{contents:"import {compilePreparedPdfArticle} from './src/shared/semantic-pdf-dom'; window.__compile=compilePreparedPdfArticle;",resolveDir:process.cwd()},bundle:true,platform:'browser',format:'esm',write:false,logLevel:'error'})
const server=createServer((req,res)=>{if(req.url==='/'){res.writeHead(200,{'Content-Type':'text/html'});res.end('<!doctype html><script type=module src="/qa.js"></script>')}else if(req.url==='/qa.js'){res.writeHead(200,{'Content-Type':'application/javascript'});res.end(outputFiles[0].contents)}else if(req.url==='/study-noto-sans-tamil.woff2'){res.writeHead(200,{'Content-Type':'font/woff2'});res.end(font)}else{res.writeHead(404);res.end()}})
await new Promise((ok,bad)=>server.listen(0,'127.0.0.1',ok).once('error',bad))
let browser
try{
 browser=await chromium.launch({headless:true,...(process.env.STUDY_CHROMIUM?{executablePath:process.env.STUDY_CHROMIUM,args:['--no-sandbox']}:{})})
 const page=await browser.newPage();await page.goto('http://127.0.0.1:'+server.address().port);await page.waitForFunction(()=>typeof window.__compile==='function')
 const reject=await page.evaluate(async()=>{
  const article=document.createElement('article'),img=document.createElement('img'),b=new Uint8Array(34),d=new DataView(b.buffer)
  b.set([137,80,78,71,13,10,26,10],0);d.setUint32(8,13);b.set([73,72,68,82],12);d.setUint32(16,65535);d.setUint32(20,65535);img.dataset.exportSource='data:image/png;base64,'+btoa(String.fromCharCode(...b));article.append(img)
  let added=0;const observer=new MutationObserver(records=>{for(const r of records)for(const node of r.addedNodes)if(node instanceof HTMLIFrameElement)added++});observer.observe(document.body,{childList:true})
  let error='';try{await window.__compile(article,'Oversize',new AbortController().signal,()=>true)}catch(e){error=e.message}await new Promise(ok=>setTimeout(ok,0));observer.disconnect()
  return {added,error,sourceInert:!img.hasAttribute('src'),remaining:document.querySelectorAll('iframe').length}
 })
 assert.match(reject.error,/pixel limit/);assert.equal(reject.added,0);assert.equal(reject.remaining,0);assert.equal(reject.sourceInert,true)
 const staged=await page.evaluate(async()=>{
  const article=document.createElement('article'),p=document.createElement('p');p.textContent='தமிழ் bounded images';article.append(p)
  const sources=['#f02040','#0ab020'].map(colour=>{const c=document.createElement('canvas');c.width=32;c.height=32;const ctx=c.getContext('2d');ctx.fillStyle=colour;ctx.fillRect(0,0,32,32);return c.toDataURL('image/png')})
  for(const src of sources){const figure=document.createElement('figure'),img=document.createElement('img');img.dataset.exportSource=src;figure.append(img);article.append(figure)}
  let active=0,maxActive=0,calls=0
  const observer=new MutationObserver(records=>{for(const r of records)for(const node of r.addedNodes)if(node instanceof HTMLIFrameElement&&node.title==='Local note export')node.addEventListener('load',()=>{const proto=node.contentWindow.HTMLImageElement.prototype,original=proto.decode;proto.decode=async function(){active++;calls++;maxActive=Math.max(maxActive,active);try{return await original.call(this)}finally{active--}}},{capture:true})});observer.observe(document.body,{childList:true})
  const model=await window.__compile(article,'Bounded',new AbortController().signal,()=>true);observer.disconnect()
  return {calls,maxActive,modelImages:model.pages.flatMap(p=>p.commands.filter(c=>c.kind==='image')).length,sourceInert:[...article.querySelectorAll('img')].every((img,i)=>!img.hasAttribute('src')&&img.dataset.exportSource===sources[i]),remaining:document.querySelectorAll('iframe').length}
 })
 assert.equal(staged.calls,2);assert.equal(staged.maxActive,1);assert.equal(staged.modelImages,2);assert.equal(staged.sourceInert,true);assert.equal(staged.remaining,0)
 const cancelled=await page.evaluate(async()=>{
  const article=document.createElement('article'),p=document.createElement('p');p.textContent='தமிழ் searchable content '.repeat(5000);article.append(p)
  let ready=false,abortAt=0,result='',beats=0,maxGap=0,last=performance.now(),start=last
  const controller=new AbortController(),observer=new MutationObserver(records=>{for(const r of records)for(const node of r.addedNodes)if(node instanceof HTMLIFrameElement&&node.title==='Local note export')node.addEventListener('study-export-ready',()=>{ready=true;setTimeout(()=>{abortAt=performance.now();controller.abort()},25)})});observer.observe(document.body,{childList:true})
  const timer=setInterval(()=>{const now=performance.now();maxGap=Math.max(maxGap,now-last);last=now;beats++},5)
  try{await window.__compile(article,'Cancelable',controller.signal,()=>true);result='unexpected completion'}catch(e){result=e.name}
  clearInterval(timer);observer.disconnect()
  return {ready,result,beats,maxGap,elapsed:performance.now()-start,afterAbort:abortAt?performance.now()-abortAt:null,remaining:document.querySelectorAll('iframe').length,preserved:p.textContent==='தமிழ் searchable content '.repeat(5000)}
 })
 assert.equal(cancelled.ready,true);assert.equal(cancelled.result,'AbortError');assert.ok(cancelled.beats>0&&cancelled.afterAbort!==null&&cancelled.afterAbort<500);assert.equal(cancelled.remaining,0);assert.equal(cancelled.preserved,true)
 console.log('SEMANTIC_DOM_LIMITS_NATIVE '+JSON.stringify({reject,staged,cancelled}))
}finally{await browser?.close();server.closeAllConnections?.();await new Promise(ok=>server.close(ok))}
