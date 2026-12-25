/** Native reflow gate for the standalone reader's real renderer-generated
 * downloads. Synthetic small and 4-digit count fixtures; no saved library.
 * Actual file:// offline native browser, no fake count mutation.
 */
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {pathToFileURL} from 'node:url'
import {resolve} from 'node:path'
import {stat,mkdir,mkdtemp,readFile,writeFile,rm} from 'node:fs/promises'
import {createServer} from 'node:http'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {build} from 'esbuild'
const require=createRequire(import.meta.url),{chromium}=require(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const root=resolve('.'),dir=await mkdtemp(join(tmpdir(),'study-html-tab-reflow-'))
await build({stdin:{contents:`import {renderStudyHtmlDocument} from './src/shared/workspace-html-renderer';window.__renderStudyHtml=renderStudyHtmlDocument`,resolveDir:root,sourcefile:'study-html-tab-qa.ts',loader:'ts'},bundle:true,format:'esm',platform:'browser',outfile:join(dir,'export.js'),logLevel:'error'})
await writeFile(join(dir,'index.html'),'<!doctype html><meta charset="utf-8"><script type="module" src="export.js"></script>')
const mime={'.js':'application/javascript','.ttf':'font/ttf','.woff2':'font/woff2','.html':'text/html; charset=utf-8'}
const server=createServer(async(req,res)=>{try{const leaf=new URL(req.url,'http://localhost').pathname.slice(1)||'index.html';if(!/^[a-zA-Z0-9._-]+$/.test(leaf))throw Error();const path=leaf==='index.html'||leaf==='export.js'?join(dir,leaf):join(root,'public',leaf);const data=await readFile(path);res.writeHead(200,{'content-type':mime[leaf.slice(leaf.lastIndexOf('.'))]||'application/octet-stream'});res.end(data)}catch{res.writeHead(404);res.end()}})
await new Promise((ok,bad)=>server.listen(0,'127.0.0.1',ok).once('error',bad));const origin='http://127.0.0.1:'+server.address().port+'/'
const out=process.env.STUDY_TAB_REFLOW_ARTIFACTS
if(out)await mkdir(out,{recursive:true})
const browser=await chromium.launch({headless:true}),observed=[],issues=[]
try{
 const generated=await browser.newContext({acceptDownloads:true}),files=[]
 try{
  const p=await generated.newPage(),unexpected=[]
  p.on('request',r=>{if(/^https?:/.test(r.url())&&!r.url().startsWith(origin))unexpected.push(r.url())})
  await p.goto(origin);await p.waitForFunction(()=>typeof window.__renderStudyHtml==='function')
  for(const scope of ['small','large-count']){
   const event=p.waitForEvent('download')
   const counts=await p.evaluate(async scope=>{
    const types=['notes','terms','concepts','sticky','flowcharts'],ext=['notes','terms','concept','sticky','flowchart'],counts=types.map(k=>scope==='large-count'&&(k==='concepts'||k==='flowcharts')?1000:1),sections=[]
    for(const [i,kind] of types.entries())for(let j=0;j<counts[i];j++){
     const a=document.createElement('article');a.textContent='Synthetic text '+kind+' '+(j+1)
     sections.push({id:kind+'-'+j,kind,title:kind+' '+(j+1),fileId:kind+'-file',fileName:kind+'.'+ext[i],breadcrumb:['Desktop'],article:a})
    }
    const blob=await window.__renderStudyHtml({title:'Reader tab geometry',sections},new AbortController().signal,()=>true)
    const url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download=scope+'.html';document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000)
    return counts
   },scope)
   const download=await event;assert.equal(await download.failure(),null);assert.equal(download.suggestedFilename(),scope+'.html')
   const file=join(dir,scope+'.html');await download.saveAs(file);const bytes=(await stat(file)).size;assert.ok(bytes>0)
   files.push({scope,file,counts});if(out)await writeFile(resolve(out,scope+'.html'),await readFile(file))
   console.log('HTML_TAB_ACTUAL_DOWNLOAD '+JSON.stringify({scope,counts,bytes}))
  }
  assert.deepEqual(unexpected,[])
 }finally{await generated.close()}
 for(const {scope,file,counts} of files)for(const touch of [false,true])for(const width of scope==='small'?[640,680,700,767,768,820]:[680,700,767]){

  const context=await browser.newContext({viewport:{width,height:800},hasTouch:touch,isMobile:touch,deviceScaleFactor:1,offline:true})
  try{
   const p=await context.newPage(),errors=[],network=[]
   p.on('pageerror',e=>errors.push(e.message));p.on('request',r=>{if(/^https?:/.test(r.url()))network.push(r.url())})
   await p.goto(pathToFileURL(file).href);await p.waitForFunction(()=>document.documentElement.dataset.readerReady==='true');await p.evaluate(()=>document.fonts.ready)
   assert.equal(await p.getByRole('tab').count(),5);assert.deepEqual(await p.getByRole('tab').evaluateAll(tabs=>tabs.map(t=>Number(t.querySelector('.tab-count').textContent))),counts)
   const notes=p.getByRole('tab',{name:/^Notes \(/}),flows=p.getByRole('tab',{name:/^Flowcharts \(/})
   await notes.focus();await p.keyboard.press('End');assert.equal(await flows.getAttribute('aria-selected'),'true');assert.equal(await flows.evaluate(el=>document.activeElement===el),true)
   await p.keyboard.press('Home');assert.equal(await notes.getAttribute('aria-selected'),'true');assert.equal(await notes.evaluate(el=>document.activeElement===el),true)
   for(const size of ['normal','larger']){
    if(size==='larger'){await p.getByRole('button',{name:'Increase reading text size',exact:true}).click();assert.equal(await p.evaluate(()=>getComputedStyle(document.documentElement).getPropertyValue('--text-size').trim()),'18px')}
    const result=await p.evaluate(()=>{
     const rect=e=>{const r=e.getBoundingClientRect();return{left:r.left,top:r.top,right:r.right,bottom:r.bottom,width:r.width,height:r.height}}
     const tabs=[...document.querySelectorAll('[role=tab]')].map(tab=>{
      const bounds=rect(tab),children=[...tab.children].filter(el=>getComputedStyle(el).display!=='none').map(el=>{const box=rect(el),x=(box.left+box.right)/2,y=(box.top+box.bottom)/2,hit=document.elementFromPoint(x,y)?.closest('[role=tab]')===tab;return{tag:el.localName,class:el.getAttribute('class'),text:el.textContent.trim(),bounds:box,hit,inside:box.left>=bounds.left-.5&&box.right<=bounds.right+.5&&box.top>=bounds.top-.5&&box.bottom<=bounds.bottom+.5}})
      const hit=document.elementFromPoint((bounds.left+bounds.right)/2,(bounds.top+bounds.bottom)/2)?.closest('[role=tab]')===tab
      return{label:tab.getAttribute('aria-label'),bounds,children,hit}
     })
     return{width:innerWidth,screen:document.documentElement.scrollWidth,tabLabels:document.querySelector('.tab-label')&&getComputedStyle(document.querySelector('.tab-label')).display!=='none',tabs}
    })
    assert.equal(result.width,width);assert.equal(result.tabLabels,width>=680)
    assert.ok(result.tabs.every(t=>t.bounds.height>=46&&t.bounds.width>=44));assert.ok(result.tabs.every(t=>Math.abs(t.bounds.top-result.tabs[0].bounds.top)<=.5&&Math.abs(t.bounds.height-result.tabs[0].bounds.height)<=.5),'All five tabs must stay aligned');const violations=result.tabs.filter(t=>!t.hit||t.children.some(c=>!c.inside||!c.hit)).map(t=>({label:t.label,bounds:t.bounds,hit:t.hit,children:t.children.filter(c=>!c.inside||!c.hit)}))
    if(violations.length)issues.push({scope,width,touch,size,violations})
    observed.push({scope,width,touch,size,violations:violations.length})
    console.log('HTML_TAB_REFLOW '+JSON.stringify({scope,width,touch,size,rootOverflow:result.screen-result.width,violations,tabs:result.tabs}))
    if(violations.length&&out)await p.screenshot({path:resolve(out,`tab-${scope}-${width}-${touch}-${size}.png`)})
   }
   assert.deepEqual(errors,[]);assert.deepEqual(network,[])
  }finally{await context.close()}
 }
 console.log('HTML_TAB_REFLOW_RESULT '+JSON.stringify({observed,issues}))
 assert.deepEqual(issues,[],'Visible tab icon/label/count must remain inside its own actual hit region')
}finally{await browser.close();server.closeAllConnections?.();await new Promise(ok=>server.close(ok));await rm(dir,{recursive:true,force:true})}
