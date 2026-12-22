// Isolated native IndexedDB proof. Never opens or selects a user database.
import {TABLE,SEARCH,installQueryStores,createQueryAdapter,dexieV2,normalizeSearch} from './query-adapter.mjs';
const STATE='projectionState',VERSION=1,STATE_KEY='query-projection';
const GLOBAL='[visible+id]',LOCAL='[parentId+visible+id]';
export const schemaV2Projection={...dexieV2,entryQuery:dexieV2.entryQuery+','+GLOBAL+','+LOCAL,projectionState:'id'};
export function addProjectionStores(db,upgradeTx){
  installQueryStores(db);
  const table=upgradeTx.objectStore(TABLE);table.createIndex(GLOBAL,['visible','id']);table.createIndex(LOCAL,['parentId','visible','id']);
  db.createObjectStore(STATE,{keyPath:'id'});
}
function abortError(){return new DOMException('Query cancelled or library changed','AbortError')}
function projectionError(message){return new Error(message)}
const request=(r,success,fail)=>{r.onsuccess=()=>success(r.result);r.onerror=()=>fail(r.error)};
function transact(db,stores,mode,signal,body){
 if(signal?.aborted)return Promise.reject(abortError());
 return new Promise((resolve,reject)=>{
  const tx=db.transaction(stores,mode);let value,error;
  const fail=e=>{error=e;try{tx.abort()}catch{reject(e)}};
  const abort=()=>fail(abortError()),clean=()=>signal?.removeEventListener('abort',abort);
  tx.oncomplete=()=>{clean();error?reject(error):resolve(value)};tx.onabort=()=>{clean();reject(error??tx.error??abortError())};tx.onerror=()=>{error??=tx.error};
  signal?.addEventListener('abort',abort,{once:true});
  if(signal?.aborted){abort();return}
  try{body(tx,v=>{value=v},fail)}catch(e){fail(e)}
 });
}
function identity(state,scope){
 return state?.version===VERSION&&state.generation===scope.generation&&state.sourceEpoch===scope.sourceEpoch;
}
function assertScope(scope){
 if(!scope||!Number.isSafeInteger(scope.generation)||scope.generation<0||typeof scope.sourceEpoch!=='string'||!scope.sourceEpoch)throw TypeError('Invalid projection identity');
}
function sameStatus(state,scope){return identity(state,scope)&&state.status==='ready'}
function metadata(entry,visible){
 if(typeof entry.id!=='string'||typeof entry.parentId!=='string'||typeof entry.name!=='string'||!Number.isFinite(entry.order)||!Number.isFinite(entry.updated))throw projectionError('Malformed source entry; projection not activated');
 return {id:entry.id,parentId:entry.parentId,visible:visible?1:0,name:entry.name,nameKey:normalizeSearch(entry.name.trim()),type:entry.type,order:entry.order,updated:entry.updated,slot:entry.slot,star:!!entry.star,color:entry.color,symbol:entry.symbol,label:entry.type==='card'?undefined:entry.label,sort:entry.sort,view:entry.view,trash:entry.trash};
}
export function readProjectionState(db,{signal}={}){
 return transact(db,[STATE],'readonly',signal,(tx,done,fail)=>request(tx.objectStore(STATE).get(STATE_KEY),s=>done(s??null),fail));
}
// Explicit, caller-gated start; must hold exclusive workspace writer lock and
// not allow source mutation until ready. Never clears source entries or markers.
export function beginProjection(db,scope,{signal}={}){
 assertScope(scope);
 return transact(db,['entries',TABLE,SEARCH,STATE],'readwrite',signal,(tx,done,fail)=>{
  const state=tx.objectStore(STATE);
  request(state.get(STATE_KEY),prior=>{
   if(identity(prior,scope)&&['building','ready'].includes(prior.status)){done(prior);return}
   request(tx.objectStore('entries').count(),total=>{
    request(tx.objectStore(TABLE).clear(),()=>request(tx.objectStore(SEARCH).clear(),()=>{
     const next={id:STATE_KEY,version:VERSION,...scope,status:'building',lastId:null,processed:0,total,searchReady:false};
     request(state.put(next),()=>done(next),fail);
    },fail),fail);
   },fail);
  },fail);
 });
}
// One atomic checkpoint per bounded batch. Interrupted tx commits neither rows
// nor checkpoint; subsequent call resumes from last durable key.
export function buildProjectionPage(db,scope,{limit=64,signal}={}){
 assertScope(scope);if(!Number.isSafeInteger(limit)||limit<1||limit>200)throw RangeError('Invalid projection page bound');
 return transact(db,['entries',TABLE,STATE],'readwrite',signal,(tx,done,fail)=>{
  const entries=tx.objectStore('entries'),summaries=tx.objectStore(TABLE),states=tx.objectStore(STATE);
  request(states.get(STATE_KEY),state=>{
   if(!identity(state,scope)){fail(projectionError('Projection generation or source revision changed'));return}
   if(state.status==='ready'){done(state);return}
   if(state.status!=='building'){fail(projectionError('Projection unavailable'));return}
   let processed=0,last=state.lastId;
   // Cache only per page; holds ancestor visibility flags, never content.
   const visibilityCache=new Map();
   function remember(id,v){if(visibilityCache.size>=512)visibilityCache.delete(visibilityCache.keys().next().value);visibilityCache.set(id,v)}
   function visible(entry,callback){
    const seen=new Set([entry.id]);let hidden=!!entry.trash;
    const step=parent=>{
     if(!parent){remember(entry.id,!hidden);callback(!hidden);return}
     if(seen.has(parent)){fail(projectionError('Source hierarchy cycle; no projection activation'));return}
     seen.add(parent);
     if(visibilityCache.has(parent)){hidden=hidden||!visibilityCache.get(parent);remember(entry.id,!hidden);callback(!hidden);return}
     request(entries.get(parent),ancestor=>{
      if(!ancestor){fail(projectionError('Source ancestor missing; no projection activation'));return}
      hidden=hidden||!!ancestor.trash;step(ancestor.parentId);
     },fail);
    };step(entry.parentId);
   }
   function checkpoint(lastPage){
    const next={...state,lastId:last,processed:state.processed+processed,status:lastPage?'ready':'building'};
    if(!lastPage){request(states.put(next),()=>done(next),fail);return}
    // Source count and summary count are checked in the same transaction.
    if(next.processed!==state.total){fail(projectionError('Source changed during projection build'));return}
    request(entries.count(),sourceCount=>request(summaries.count(),count=>{
     if(sourceCount!==state.total||count!==state.total){fail(projectionError('Projection count mismatch; not activated'));return}
     request(states.put(next),()=>done(next),fail);
    },fail),fail);
   }
   const cursor=entries.openCursor(last===null?null:IDBKeyRange.lowerBound(last,true));
   cursor.onerror=()=>fail(cursor.error);cursor.onsuccess=()=>{
    const c=cursor.result;if(!c){checkpoint(true);return}if(processed===limit){checkpoint(false);return}
    const entry=c.value;
    visible(entry,v=>{
     let summary;try{summary=metadata(entry,v)}catch(e){fail(e);return}
     request(summaries.put(summary),()=>{processed++;last=c.primaryKey;c.continue()},fail);
    });
   };
  },fail);
 });
}
// Read-only startup. Caller has already verified the selected DB activation
// marker; isCurrent checks pointer generation/epoch after each await.
export function createStartupReader(db,scope,{isCurrent=()=>true,plainText}={}){
 assertScope(scope);
 if(typeof plainText!=='function')throw TypeError('Supply explicit inert plain-text extraction');
 const check=()=>{if(!isCurrent(scope))throw abortError()};
 const base=createQueryAdapter(db);
 async function ready(signal){check();const status=await readProjectionState(db,{signal});check();if(!sameStatus(status,scope))throw projectionError('Metadata is preparing; do not display empty folders');return status}
 async function guarded(fn,signal){await ready(signal);const value=await fn();await ready(signal);return value}
 return {
  async boot({signal,limit=48}={}){
   check();const status=await readProjectionState(db,{signal});check();
   if(!sameStatus(status,scope))return {status:'preparing',checkpoint:identity(status,scope)?status:null};
   const preferences=await transact(db,['preferences'],'readonly',signal,(tx,done,fail)=>request(tx.objectStore('preferences').get('prefs'),p=>done(p??null),fail));
   const root=await base.folderPage({parentId:'',limit,signal});await ready(signal);
   return {status:'ready',generation:scope.generation,preferences,root,total:status.total};
  },
  folderPage:options=>guarded(()=>base.folderPage(options),options?.signal),
  async readFile(id,{signal}={}){
   check();const value=await transact(db,['entries',STATE],'readonly',signal,(tx,done,fail)=>request(tx.objectStore(STATE).get(STATE_KEY),status=>{
    if(!sameStatus(status,scope)){fail(projectionError('Metadata is preparing; file query unavailable'));return}
    request(tx.objectStore('entries').get(id),entry=>done(entry??null),fail);
   },fail));check();return value;
  },
  async searchPage({query,parentId,limit=40,scanLimit=128,after,signal}={}){
   if(typeof query!=='string'||(parentId!==undefined&&typeof parentId!=='string')||!Number.isSafeInteger(limit)||limit<1||limit>200||!Number.isSafeInteger(scanLimit)||scanLimit<1||scanLimit>2000)throw TypeError('Invalid search query');
   const q=normalizeSearch(query.trim());await ready(signal);if(!q)return {rows:[],next:null,scanned:0};
   const prefix=parentId===undefined?[1]:[parentId,1],signature=JSON.stringify([scope.generation,scope.sourceEpoch,parentId??null,q]);
   let last=null;
   if(after){if(after.signature!==signature||!Array.isArray(after.key)||after.key.length!==prefix.length+1||prefix.some((x,i)=>after.key[i]!==x)||typeof after.key.at(-1)!=='string')throw TypeError('Continuation does not match search');last=after.key}
   const range=IDBKeyRange.bound(last??prefix,[...prefix,[]],!!last,true);
   const value=await transact(db,[TABLE,'entries',STATE],'readonly',signal,(tx,done,fail)=>{
    request(tx.objectStore(STATE).get(STATE_KEY),status=>{
     if(!sameStatus(status,scope)){fail(projectionError('Metadata changed during search'));return}
     const rows=[];let scanned=0;
     const entries=tx.objectStore('entries'),cursor=tx.objectStore(TABLE).index(parentId===undefined?GLOBAL:LOCAL).openCursor(range);
     cursor.onerror=()=>fail(cursor.error);cursor.onsuccess=()=>{
      const c=cursor.result;if(!c){done({rows,next:null,scanned});return}
      if(scanned===scanLimit||rows.length===limit){done({rows,next:{signature,key:last},scanned});return}
      scanned++;last=c.key;
      request(entries.get(c.primaryKey),entry=>{
       if(!entry){fail(projectionError('Source file missing; projection inconsistent'));return}
       // Only queried source records are read; no global HTML/text index.
       let text;try{text=normalizeSearch([entry.name,entry.label,entry.answer,entry.trick,plainText(entry.html??'')].map(x=>x??'').join(' '))}catch(e){fail(e);return}
       if(text.includes(q))rows.push(c.value);c.continue();
      },fail);
     };
    },fail);
   });check();return value;
  }
 };
}
