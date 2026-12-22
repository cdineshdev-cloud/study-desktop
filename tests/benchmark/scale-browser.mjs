/** Opt-in Playwright Chromium benchmark. Disposable loopback origin/profile only. */
import {createServer} from 'node:http';
import {readFile,mkdtemp,rm,statfs,writeFile} from 'node:fs/promises';
import {tmpdir,totalmem} from 'node:os';
import {resolve,join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
const MiB=1024*1024,root=join(dirname(fileURLToPath(import.meta.url)),'scale');
const requested=process.env.STUDY_SCALE_RECORDS??'1000',records=Number(requested);
if(!['1000','10000','100000','1000000'].includes(requested))throw Error('Only smoke/10k/100k/1M allowed; 10M disabled');
const allowLarge=process.env.STUDY_SCALE_ALLOW_LARGE==='YES';
if(records===1000000&&!allowLarge)throw Error('Explicit 1M opt-in required');
const capMiB=Number(process.env.STUDY_SCALE_CAP_MIB??(records===1000000?'512':'256')),phaseSeconds=Number(process.env.STUDY_SCALE_PHASE_SECONDS??'180');
if(!Number.isInteger(capMiB)||capMiB<32||capMiB>1280||!Number.isInteger(phaseSeconds)||phaseSeconds<15||phaseSeconds>600)throw Error('Invalid storage/time guard');
const fs=await statfs(tmpdir()),available=Number(fs.bavail)*Number(fs.bsize);
const reportPath=process.env.STUDY_SCALE_REPORT;
const output=async report=>{console.log(JSON.stringify(report,null,2));if(reportPath)await writeFile(resolve(reportPath),JSON.stringify(report,null,2)+'\n')};
if(available<(4*capMiB+768)*MiB){await output({status:'guarded',requestedRecords:records,reason:'Host temporary-file free-space guard',availableBytes:available,requiredBytes:(4*capMiB+768)*MiB});process.exit(0)}
const require=createRequire(import.meta.url),{chromium}=require(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright');
const files=new Set(['index.html','browser-entry.mjs','scale-benchmark.mjs','startup-adapter.mjs','query-adapter.mjs']);
const server=createServer(async(req,res)=>{
 try{const url=new URL(req.url,'http://localhost'),leaf=url.pathname.slice(1)||'index.html';if(req.method!=='GET'||!files.has(leaf)){res.writeHead(404);res.end('not found');return}
  const data=await readFile(join(root,leaf));res.writeHead(200,{'Content-Type':leaf.endsWith('.html')?'text/html; charset=utf-8':'text/javascript; charset=utf-8','Cache-Control':'no-store','Content-Security-Policy':"default-src 'self'; object-src 'none'; base-uri 'none'; connect-src 'self'; frame-ancestors 'none'"});res.end(data)
 }catch{res.writeHead(500);res.end('unavailable')}
});
await new Promise((resolve,reject)=>server.listen(0,'127.0.0.1',resolve).once('error',reject));
const origin='http://127.0.0.1:'+server.address().port,profile=await mkdtemp(join(tmpdir(),'study-scale-disposable-'));
let context,timer,report,cleanup=false;const browserErrors=[];
try{
 context=await chromium.launchPersistentContext(profile,{headless:true,viewport:{width:1280,height:800}});
 await context.route('**/*',route=>{const url=new URL(route.request().url());return url.origin===origin||url.protocol==='data:'||url.protocol==='about:'?route.continue():route.abort()});
 const page=context.pages()[0]??await context.newPage();page.on('pageerror',e=>browserErrors.push(e.message));
 await page.goto(origin+'/',{waitUntil:'load'});await page.waitForFunction(()=>typeof window.runStudySyntheticScale==='function',undefined,{timeout:30000});
 const watchdog=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Runner total time guard reached')),Math.min(20*60_000,phaseSeconds*4500+60_000))});
 report=await Promise.race([page.evaluate(options=>window.runStudySyntheticScale(options),{records,capMiB,phaseSeconds,allowLarge,allowMap:totalmem()>=3*1024*MiB}),watchdog]);
 report.browser={engine:'chromium',playwrightVersion:require((process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')+'/package.json').version,version:context.browser()?.version()??null,synthetic:true};
 report.runnerHost={availableBeforeBytes:available,totalMemoryBytes:totalmem()};
 if(browserErrors.length){report.status='failed';report.browserErrors=browserErrors}
 if(!report.cleanup){report.status='failed';report.cleanupError??='Browser-side synthetic DB cleanup did not complete'}
}catch(error){report={status:error.name==='ScaleGuard'?'guarded':'failed',requestedRecords:records,error:String(error.message??error),browserErrors}}
finally{
 clearTimeout(timer);await context?.close().catch(()=>{});await new Promise(resolve=>server.close(resolve));
 try{await rm(profile,{recursive:true,force:true});cleanup=true}catch{}
}
report.profileCleanup=cleanup;
await output(report);
if(report.status==='failed'||!cleanup)process.exitCode=1;
