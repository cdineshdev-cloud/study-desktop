/** Exact DOM compiler + worker, actual binary, synthetic only. */
import assert from 'node:assert/strict'
import {build} from 'esbuild'
import {createServer} from 'node:http'
import {readFile,writeFile,mkdir} from 'node:fs/promises'
import {resolve,join,extname} from 'node:path'
import {createRequire} from 'node:module'
import {execFileSync} from 'node:child_process'
const require=createRequire(import.meta.url),{chromium}=require(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const dist=resolve(process.argv[2]||'dist'),out=resolve(process.env.STUDY_PDF_READING_ARTIFACTS||'semantic-pdf-reading-artifacts')
await mkdir(out,{recursive:true})
const source=await build({stdin:{contents:"import {compilePreparedPdfArticle} from './src/shared/semantic-pdf-dom'; import {renderSelectablePdf} from './src/shared/semantic-pdf-client'; window.__compile=compilePreparedPdfArticle;window.__render=renderSelectablePdf;",resolveDir:process.cwd()},bundle:true,platform:'browser',format:'esm',write:false,logLevel:'error'})
const worker=await build({entryPoints:['src/workers/semantic-pdf-worker.ts'],bundle:true,format:'esm',platform:'browser',target:'es2022',external:['module','node:module','fs','node:fs','path','node:path','url','node:url'],write:false,logLevel:'error'})
const mime={'.ttf':'font/ttf','.woff2':'font/woff2','.wasm':'application/wasm'}
const server=createServer(async(req,res)=>{const leaf=new URL(req.url,'http://127.0.0.1').pathname.slice(1);if(!leaf){res.writeHead(200,{'Content-Type':'text/html'});return res.end('<!doctype html><script type=module src="/qa.js"></script>')}if(leaf==='qa.js'||leaf==='semantic-pdf-worker.js'){res.writeHead(200,{'Content-Type':'application/javascript'});return res.end((leaf==='qa.js'?source:worker).outputFiles[0].contents)}if(!mime[extname(leaf)]||leaf.includes('/')){res.writeHead(404);return res.end()}try{const data=await readFile(join(dist,leaf));res.writeHead(200,{'Content-Type':mime[extname(leaf)]});res.end(data)}catch{res.writeHead(404);res.end()}})
await new Promise((ok,bad)=>server.listen(0,'127.0.0.1',ok).once('error',bad))
let browser
try{
 browser=await chromium.launch({headless:true});const page=await browser.newPage();await page.goto('http://127.0.0.1:'+server.address().port);await page.waitForFunction(()=>typeof window.__compile==='function')
 const result=await page.evaluate(async()=>{
  const article=document.createElement('article');article.className='note-export-themed'
  article.innerHTML='<h1>Reading order fixture</h1><p>BEFORE தமிழ் கெ கொ</p><table><thead><tr><th>Protocol</th><th>Purpose</th></tr></thead><tbody><tr><td>DNS</td><td>Resolve names</td></tr><tr><td>HTTPS</td><td>Secure web communication</td></tr><tr><td><strong>தமிழ்</strong></td><td>கெ கொ</td></tr></tbody></table><p>AFTER table</p><pre>def sample():\n    print("தமிழ்")\n        return 1</pre><p>END fixture</p>'
  const model=await window.__compile(article,'Table and code',new AbortController().signal,()=>true)
  const bytes=await window.__render(model);return {bytes:Array.from(bytes),commands:model.pages.flatMap(p=>p.commands.filter(x=>x.kind==='text'))}
 })
 const file=join(out,'table-code.pdf');await writeFile(file,Uint8Array.from(result.bytes));await writeFile(join(out,'text-commands.json'),JSON.stringify(result.commands,null,2))
 const raw=execFileSync('pdftotext',['-raw',file,'-'],{encoding:'utf8'});console.log('RAW',JSON.stringify(raw))
 const ordered=['BEFORE தமிழ் கெ கொ','Protocol Purpose','DNS Resolve names','HTTPS Secure web communication','தமிழ் கெ கொ','AFTER table','def sample():','    print("தமிழ்")','        return 1','END fixture']
 // Poppler raw extraction must maintain logical row order and exact source
 // indentation, not merely visually sort the screen layout.
 const orderText=raw.split('\n').map(line=>line.replace(/([^ ]) {2,}(?=[^ ])/g,'$1 ')).join('\n');let prior=-1;for(const token of ordered){const i=orderText.indexOf(token,prior+1);assert.ok(i>prior,'Missing or reordered raw token: '+JSON.stringify(token));prior=i}
 assert.match(raw,/^ {4}print\("தமிழ்"\) *$/m);assert.match(raw,/^ {8}return 1 *$/m)
 const boundary=result.commands.filter(c=>c.cellSeparator).map(c=>c.text)
 assert.deepEqual(boundary,['Protocol','DNS','HTTPS','தமிழ்'])
 const fonts=execFileSync('pdffonts',[file],{encoding:'utf8'});assert.match(fonts,/Type 3/);assert.match(fonts,/yes\s+(?:yes|no)\s+yes/)
 const images=execFileSync('pdfimages',['-list',file],{encoding:'utf8'});assert.equal(images.trim().split('\n').length,2,'No raster page or image in synthetic text/table fixture')
 // Wrapped marks may have multiple visual fragments. Ensure no enclosing
 // fill paints the unselected lead/trail text or the gaps between lines.
 const wrapped=await page.evaluate(async()=>{
  const article=document.createElement('article');article.className='note-export-themed'
  const marker='தமிழ் English highlighted phrase '.repeat(10)+'END MARK'
  article.innerHTML='<p>UNHIGHLIGHTED LEAD <mark style="background-color:#edc3f5">'+marker+'</mark> UNHIGHLIGHTED TAIL</p>'
  const model=await window.__compile(article,'Wrapped highlight',new AbortController().signal,()=>true)
  const commands=model.pages.flatMap(p=>p.commands)
  const rects=commands.filter(x=>x.kind==='rect'&&x.fill==='#edc3f5')
  const bytes=await window.__render(model);return {rects,bytes:Array.from(bytes)}
 })
 assert.ok(wrapped.rects.length>=3,JSON.stringify(wrapped.rects))
 assert.ok(wrapped.rects.every(r=>r.height<45&&r.width>0),JSON.stringify(wrapped.rects))
 assert.ok(new Set(wrapped.rects.map(r=>Math.round(r.y))).size>=3)
 assert.ok(wrapped.rects[0].x>wrapped.rects[1].x+15,'Leading unhighlighted text must not be painted')
 assert.ok(wrapped.rects.at(-1).width<Math.max(...wrapped.rects.map(r=>r.width)),'Trailing unhighlighted text must not be painted')
 const wrappedFile=join(out,'wrapped-highlight.pdf');await writeFile(wrappedFile,Uint8Array.from(wrapped.bytes))
 const wrappedText=execFileSync('pdftotext',['-raw',wrappedFile,'-'],{encoding:'utf8'})
 assert.match(wrappedText,/தமிழ்/);assert.match(wrappedText,/UNHIGHLIGHTED LEAD/);assert.match(wrappedText,/END MARK UNHIGHLIGHTED TAIL/)
 console.log('SEMANTIC_WRAPPED_MARK_NATIVE '+JSON.stringify({fragments:wrapped.rects.length,selectableTamil:true}))
 console.log('SEMANTIC_READING_ORDER_NATIVE '+JSON.stringify({boundaries:boundary,exactRawIndentation:true,logicalOrder:true,vectorText:true}))
}finally{await browser?.close();server.closeAllConnections?.();await new Promise(ok=>server.close(ok))}
