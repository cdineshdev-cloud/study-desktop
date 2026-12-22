import {addProjectionStores,beginProjection,buildProjectionPage,createStartupReader} from './startup-adapter.mjs';
import {normalizeSearch} from './query-adapter.mjs';
const MiB=1024*1024,BATCH=256,NAMESPACE='study-scale-synthetic-v1-';
const MAX_RECORDS=1_000_000,ALLOWED=new Set([1000,10000,100000,1000000]);
const now=()=>performance.now();
const req=r=>new Promise((resolve,reject)=>{r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});
const finish=tx=>new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error??Error('transaction aborted'));tx.onerror=()=>{}});
const measure=async(fn)=>{const t=now(),value=await fn();return {ms:now()-t,value}};
const heap=()=>typeof performance.memory?.usedJSHeapSize==='number'?performance.memory.usedJSHeapSize:null;
const guardError=message=>Object.assign(Error(message),{name:'ScaleGuard'});
function validate(options){
 const {records,capMiB=256,phaseSeconds=180,allowLarge=false}=options;
 if(!ALLOWED.has(records)||records>MAX_RECORDS)throw guardError('Unsupported synthetic scale (10M deliberately disabled)');
 if(!Number.isInteger(capMiB)||capMiB<32||capMiB>1280)throw guardError('Storage cap must be 32–1280 MiB');
 if(!Number.isInteger(phaseSeconds)||phaseSeconds<15||phaseSeconds>600)throw guardError('Time cap must be 15–600 seconds');
 if(records>100000&&!allowLarge)throw guardError('1M requires explicit large-run opt-in');
 return {records,capMiB,phaseSeconds,allowLarge};
}
async function openNew(name){
 if(!name.startsWith(NAMESPACE))throw Error('Synthetic namespace required');
 return new Promise((resolve,reject)=>{
  const r=indexedDB.open(name,1);let created=false;
  r.onupgradeneeded=()=>{
   created=true;
   const db=r.result,entries=db.createObjectStore('entries',{keyPath:'id'});
   entries.createIndex('parentId','parentId');entries.createIndex('type','type');entries.createIndex('updated','updated');
   db.createObjectStore('preferences',{keyPath:'id'});
   addProjectionStores(db,r.transaction);
  };
  r.onblocked=()=>reject(Error('Synthetic DB creation blocked'));
  r.onerror=()=>reject(r.error);
  r.onsuccess=()=>{if(!created){r.result.close();reject(Error('Refusing existing synthetic name'))}else resolve(r.result)};
 });
}
async function reopen(name){
 if(!name.startsWith(NAMESPACE))throw Error('Synthetic namespace required');
 return new Promise((resolve,reject)=>{const r=indexedDB.open(name);r.onupgradeneeded=()=>{r.transaction.abort();reject(Error('Synthetic DB disappeared'))};r.onerror=()=>reject(r.error);r.onsuccess=()=>resolve(r.result)});
}
async function remove(name){
 if(!name.startsWith(NAMESPACE))throw Error('Synthetic namespace required');
 return new Promise((resolve,reject)=>{const r=indexedDB.deleteDatabase(name);r.onsuccess=()=>resolve();r.onerror=()=>reject(r.error);r.onblocked=()=>reject(Error('Synthetic DB cleanup blocked'))});
}
function id(prefix,n){return prefix+'-'+String(n).padStart(7,'0')}
function fixture(i,folders,total){
 if(i<folders)return {id:id('f',i),parentId:'',name:'Synthetic folder '+i,type:'folder',order:i,updated:i};
 const n=i-folders,folder=n%2===0?0:1+(Math.floor(n/2)%(folders-1));
 return {id:id('n',n),parentId:id('f',folder),name:'Synthetic note '+n,type:'note',order:n,updated:n,html:'<p>தமிழ் English study fixture '+(n%97===0?'lookup-anchor':'ordinary content')+' '+n+'</p>'};
}
async function count(db,table){const tx=db.transaction(table,'readonly');return req(tx.objectStore(table).count())}
async function sourceFolderPage(db,parent,after=null,limit=144){
 const tx=db.transaction('entries','readonly'),index=tx.objectStore('entries').index('parentId'),rows=[];
 return new Promise((resolve,reject)=>{
  const r=index.openCursor(IDBKeyRange.only(parent));r.onerror=()=>reject(r.error);
  r.onsuccess=()=>{
   const c=r.result;if(!c||rows.length===limit){resolve(rows);return}
   if(after!==null&&c.primaryKey<=after){
    if(c.primaryKey===after)c.continue();else c.continuePrimaryKey(parent,after);
    return;
   }
   rows.push(c.value);c.continue();
  };
 });
}
async function sourcePage(db,after,limit){
 const tx=db.transaction('entries','readonly'),store=tx.objectStore('entries');
 return req(store.getAll(after===null?null:IDBKeyRange.lowerBound(after,true),limit));
}
const cleanText=html=>html.replace(/<[^>]*>/g,' '); // exact synthetic HTML only; production uses inert parser
async function runMapHydration(db,total,deadline,heapLimit){
 let last=null,loaded=0,peak=heap(),items=new Map(),groups=new Map(),reason=null;
 try{
  while(loaded<total){
   if(now()>deadline){reason='phase time cap';break}
   const rows=await sourcePage(db,last,128);if(!rows.length)break;
   for(const entry of rows){items.set(entry.id,entry);if(!groups.has(entry.parentId))groups.set(entry.parentId,new Set());groups.get(entry.parentId).add(entry.id);loaded++;last=entry.id}
   const sampled=heap();if(sampled!==null){peak=Math.max(peak??0,sampled);if(sampled>heapLimit){reason='JS heap guard';break}}
  }
  if(loaded!==total)return {status:'guarded',loaded,expected:total,reason:reason??'incomplete',peakSampledJsHeapBytes:peak};
  const folder=id('f',0);
  const sorted=await measure(()=>{const records=Array.from(groups.get(folder)??[],key=>items.get(key));records.sort((a,b)=>a.order-b.order||a.name.localeCompare(b.name)||a.id.localeCompare(b.id));return records.slice(0,144)});
  return {status:'complete',loaded,groups:groups.size,folderRows:groups.get(folder)?.size??0,folderSortFirstPageMs:sorted.ms,firstPage:sorted.value.length,peakSampledJsHeapBytes:peak};
 }finally{items.clear();groups.clear();items=null;groups=null}
}
async function sourceSearch(db,deadline,maxScan=20000){
 let after=null,scanned=0,matches=0,pages=0,firstPageMs=null;
 while(scanned<maxScan&&matches<100&&now()<deadline){
  const p=await measure(()=>sourcePage(db,after,Math.min(96,maxScan-scanned)));if(firstPageMs===null)firstPageMs=p.ms;
  if(!p.value.length)break;
  for(const x of p.value){scanned++;after=x.id;if(normalizeSearch(x.name+' '+cleanText(x.html??'')).includes('lookup-anchor'))matches++}
  pages++;
 }
 return {scanned,matches,pages,firstPageMs,status:matches>=100?'target reached':scanned>=maxScan?'scan cap':now()>=deadline?'time cap':'exhausted'};
}
async function storageEstimate(){
 try{const value=await navigator.storage?.estimate?.();return Number.isFinite(value?.usage)&&Number.isFinite(value?.quota)?{usage:value.usage,quota:value.quota}:null}catch{return null}
}
export async function runSyntheticScale(raw){
 const opts=validate(raw),{records,capMiB,phaseSeconds}=opts;
 if(typeof location!=='undefined'&&!['127.0.0.1','localhost'].includes(location.hostname))throw guardError('Benchmark is restricted to a disposable loopback origin');
 const name=NAMESPACE+crypto.randomUUID(),encoder=new TextEncoder(),cap=capMiB*MiB;
 const report={version:1,scope:'isolated synthetic browser IDB; no app data or images',requestedRecords:records,storageCapBytes:cap,phaseSeconds,userAgent:navigator.userAgent??null,deviceMemoryGiB:navigator.deviceMemory??null,heapMeasurement:'sampled JS heap when supported; not process RSS or exact peak',status:'running',phases:{},cleanup:false};
 let db,created=false,estimated=0,guardChecks=0;const baseline=await storageEstimate();report.storageBefore=baseline;
 if(!baseline&&records>10000)throw guardError('Storage quota/usage estimate unavailable; large run refused');
 const effectiveCap=Math.min(cap,baseline?Math.floor((baseline.quota-baseline.usage)*.25):cap);
 if(effectiveCap<16*MiB)throw guardError('Insufficient origin quota margin');
 const check=async(add=0)=>{
  if(estimated+add>effectiveCap)throw guardError('Conservative synthetic byte budget reached');
  const usage=await storageEstimate();guardChecks++;
  if(baseline&&usage&&usage.usage-baseline.usage+add>effectiveCap*.9)throw guardError('Observed origin storage budget reached');
  if(baseline&&usage&&usage.quota-usage.usage<effectiveCap*.5)throw guardError('Origin free quota margin reached');
 };
 const folders=Math.min(100,Math.max(10,Math.floor(records/1000))),largeFolder=id('f',0);
 try{
  db=await openNew(name);created=true;
  const seedStart=now();let seeded=0;
  try{
   while(seeded<records){
    if(now()-seedStart>phaseSeconds*1000)throw guardError('Seed time cap reached');
    const batch=Array.from({length:Math.min(BATCH,records-seeded)},(_,n)=>fixture(seeded+n,folders,records));
    // Conservative accounting includes JSON bytes, source index amplification
    // and engine overhead. Actual quota estimate is separately checked.
    const cost=batch.reduce((sum,x)=>sum+2*encoder.encode(JSON.stringify(x)).byteLength+160,0);
    await check(cost);
    const tx=db.transaction(['entries','preferences'],'readwrite');const complete=finish(tx);
    for(const x of batch)tx.objectStore('entries').put(x);
    if(!seeded)tx.objectStore('preferences').put({id:'prefs',theme:'Synthetic'});
    await complete;estimated+=cost;seeded+=batch.length;
   }
   report.phases.seed={status:'complete',records:seeded,ms:now()-seedStart,estimatedBytes:estimated,actualCount:await count(db,'entries')};
  }catch(e){report.phases.seed={status:'guarded',records:seeded,ms:now()-seedStart,estimatedBytes:estimated,reason:String(e.message??e)};if(e.name!=='ScaleGuard')throw e;report.status='guarded';return report}
  if(report.phases.seed.actualCount!==records)throw Error('Source record count mismatch');
  const sourceFirst=await measure(()=>sourceFolderPage(db,largeFolder));
  const sourceNext=await measure(()=>sourceFolderPage(db,largeFolder,sourceFirst.value.at(-1)?.id??null));
  if(sourceFirst.value.some(x=>x.parentId!==largeFolder)||sourceNext.value.some(x=>sourceFirst.value.some(y=>y.id===x.id)))throw Error('Source folder page overlap');
  report.phases.sourceIndex={status:'complete',firstPage:sourceFirst.value.length,firstPageMs:sourceFirst.ms,nextPageMs:sourceNext.ms,nextPage:sourceNext.value.length};
  db.close();const reopened=await measure(()=>reopen(name));db=reopened.value;
  // Conservative JS memory guard; larger map hydration is skipped rather than
  // causing browser OOM. No claim for guarded scales.
  if(records*800>384*MiB||raw.allowMap===false)report.phases.currentMap={status:'guarded',reason:'conservative full-map memory guard',records};
  else{const mapped=await measure(()=>runMapHydration(db,records,now()+phaseSeconds*1000,512*MiB));report.phases.currentMap={...mapped.value,openMs:reopened.ms,hydrateMs:mapped.ms,openAndHydrateMs:reopened.ms+mapped.ms}}
  const q=await measure(()=>sourceSearch(db,now()+Math.min(60,phaseSeconds)*1000));
  report.phases.sourceSearch={...q.value,ms:q.ms};
  const scope={generation:1,sourceEpoch:'synthetic-1'},projectionStart=now();let state;
  try{
   state=await beginProjection(db,scope);
   while(state.status!=='ready'){
    if(now()-projectionStart>phaseSeconds*1000)throw guardError('Projection time cap reached');
    const batch=Math.min(200,records-state.processed||1),cost=batch*480;
    await check(cost);
    state=await buildProjectionPage(db,scope,{limit:batch});estimated+=cost;
   }
   report.phases.projection={status:'complete',processed:state.processed,total:state.total,ms:now()-projectionStart,estimatedBytes:estimated,actualCount:await count(db,'entryQuery')};
  }catch(e){report.phases.projection={status:'guarded',processed:state?.processed??0,total:records,ms:now()-projectionStart,estimatedBytes:estimated,reason:String(e.message??e)};if(e.name!=='ScaleGuard')throw e;report.status='guarded';return report}
  if(report.phases.projection.actualCount!==records)throw Error('Projection record count mismatch');
  db.close();const metadataOpen=await measure(()=>reopen(name));db=metadataOpen.value;
  const reader=createStartupReader(db,scope,{plainText:cleanText});
  const boot=await measure(()=>reader.boot({limit:48}));
  if(boot.value.status!=='ready'||boot.value.total!==records)throw Error('Metadata boot incorrectly incomplete');
  report.phases.metadataBoot={status:'complete',openMs:metadataOpen.ms,pageMs:boot.ms,openAndPageMs:metadataOpen.ms+boot.ms,rootMetadataRows:boot.value.root.rows.length,total:boot.value.total};
  const first=await measure(()=>reader.folderPage({parentId:largeFolder,limit:144}));const next=await measure(()=>reader.folderPage({parentId:largeFolder,limit:144,after:first.value.next}));
  if(first.value.rows.some(x=>x.parentId!==largeFolder||'html' in x)||next.value.rows.some(x=>first.value.rows.some(y=>y.id===x.id)))throw Error('Metadata folder page invalid');
  report.phases.metadataFolder={status:'complete',firstPageMs:first.ms,firstPage:first.value.rows.length,nextPageMs:next.ms,nextPage:next.value.rows.length};
  const searchStart=now();let continuation=null,scanned=0,matches=0,pages=0,firstPageMs=null;
  do{
   const p=await measure(()=>reader.searchPage({query:'lookup-anchor',limit:Math.min(100-matches,100),scanLimit:Math.min(96,20000-scanned),after:continuation}));
   firstPageMs??=p.ms;scanned+=p.value.scanned;matches+=p.value.rows.length;pages++;continuation=p.value.next;
  }while(continuation&&matches<100&&scanned<20000&&now()-searchStart<Math.min(60,phaseSeconds)*1000);
  report.phases.metadataSearch={status:matches>=100?'target reached':continuation?'guarded partial':'exhausted',scanned,matches,pages,firstPageMs,ms:now()-searchStart};
  report.status=report.phases.currentMap.status==='guarded'||report.phases.metadataSearch.status==='guarded partial'||['scan cap','time cap'].includes(report.phases.sourceSearch.status)?'partial':'complete';return report;
 }catch(e){report.status='failed';report.error=String(e.message??e);return report}
 finally{
  report.storageAfter=await storageEstimate();report.guardChecks=guardChecks;
  db?.close();if(created)try{await remove(name);report.cleanup=true}catch(e){report.cleanupError=String(e.message??e)}
 }
}
