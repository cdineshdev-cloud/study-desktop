/** Actual production orchestration depth/path budgets with an isolated
 * synthetic in-memory fixture. No user database writes, UI or renderer stub. */
import assert from 'node:assert/strict'
import {build} from 'esbuild'
import {createServer} from 'node:http'
import {createRequire} from 'node:module'
const require=createRequire(import.meta.url),{chromium}=require(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const {outputFiles}=await build({stdin:{contents:`import {items,groups} from './src/storage/store';import {exportWorkspaceHtml,exportCollectionHtml,exportItemHtml} from './src/shared/workspace-html-export';window.__studyDepth={items,groups,exportWorkspaceHtml,exportCollectionHtml,exportItemHtml};`,resolveDir:process.cwd()},bundle:true,platform:'browser',format:'esm',write:false,logLevel:'error'})
const server=createServer((req,res)=>{if(req.url==='/'){res.writeHead(200,{'Content-Type':'text/html'});res.end('<!doctype html><script type="module" src="/qa.js"></script>')}else if(req.url==='/qa.js'){res.writeHead(200,{'Content-Type':'application/javascript'});res.end(outputFiles[0].contents)}else{res.writeHead(404);res.end()}})
await new Promise((ok,bad)=>server.listen(0,'127.0.0.1',ok).once('error',bad))
let browser
try{
 browser=await chromium.launch({headless:true,...(process.env.STUDY_CHROMIUM?{executablePath:process.env.STUDY_CHROMIUM,args:['--no-sandbox']}:{})})
 const page=await browser.newPage();await page.goto('http://127.0.0.1:'+server.address().port);await page.waitForFunction(()=>!!window.__studyDepth)
 const result=await page.evaluate(async()=>{
  const {items,groups,exportWorkspaceHtml,exportCollectionHtml,exportItemHtml}=window.__studyDepth,entries=[],set=(id,parentId,type,name='x')=>{const row={id,parentId,type,name,order:0,updated:1};items.set(id,row);const children=groups.get(parentId)??new Set();children.add(id);groups.set(parentId,children);entries.push(row)}
  const fixture=(depth,count)=>{items.clear();groups.clear();entries.length=0;let parent='';for(let i=0;i<depth;i++){const id='folder-'+i;set(id,parent,'folder');parent=id}set('deep-deck',parent,'deck','Terms');for(let i=0;i<count;i++)set('deep-card-'+i,'deep-deck','card','Term')}
  let anchors=0;const observer=new MutationObserver(records=>{for(const r of records)for(const n of r.addedNodes)if(n instanceof HTMLAnchorElement&&n.hasAttribute('download'))anchors++});observer.observe(document.body,{childList:true})
  const reject=async task=>{try{await task();return 'unexpected success'}catch(e){return e.message}}
  fixture(2002,1);const start=performance.now(),workspace=await reject(()=>exportWorkspaceHtml()),collection=await reject(()=>exportCollectionHtml('deep-deck')),item=await reject(()=>exportItemHtml('deep-card-0')),depthMs=performance.now()-start;const deepUnchanged=items.size===entries.length&&entries.every(row=>items.get(row.id)===row)
  fixture(1800,5000);const broadStart=performance.now(),broad=await reject(()=>exportCollectionHtml('deep-deck')),broadMs=performance.now()-broadStart;const broadUnchanged=items.size===entries.length&&entries.every(row=>items.get(row.id)===row)
  await new Promise(ok=>setTimeout(ok,0));observer.disconnect()
  return {workspace,collection,item,broad,depthMs,broadMs,deepUnchanged,broadUnchanged,anchors}
 })
 for(const key of ['workspace','collection','item'])assert.match(result[key],/2000 ancestor levels.*Nothing was downloaded or changed/)
 assert.match(result.broad,/hierarchy is too large.*Nothing was downloaded or changed/)
 assert.equal(result.anchors,0);assert.equal(result.deepUnchanged,true);assert.equal(result.broadUnchanged,true)
 console.log('WORKSPACE_HTML_DEPTH_LIMITS_NATIVE '+JSON.stringify(result))
}finally{await browser?.close();server.closeAllConnections?.();await new Promise(ok=>server.close(ok))}
