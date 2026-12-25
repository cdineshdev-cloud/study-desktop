/** UI-only progress bridge. No application operation is started or cancelled
 * by this store; no storage, worker or archive dependency is loaded at startup. */
export type OperationKind='import'|'export'|'compress'|'save'|'prepare'
export type OperationProgress=Readonly<{
 kind:OperationKind;phase:string;percent:number|null;processed?:number;total?:number;fileName?:string;savingFiles?:readonly string[];preparingFiles?:readonly string[]
}>
type Listener=()=>void
const listeners=new Set<Listener>(),active=new Map<number,OperationProgress>()
let delayedOperations=0
export const hasActiveOperations=()=>active.size>0||delayedOperations>0
// Separate visibility-independent activity edge, including quick saves and
// preparations that correctly never show a progress pill.
const activityListeners=new Set<Listener>()
let activitySnapshot=false
export function subscribeOperationActivity(listener:Listener){activityListeners.add(listener);return ()=>{activityListeners.delete(listener)}}
function publishActivity(){const next=hasActiveOperations();if(next===activitySnapshot)return;activitySnapshot=next;for(const listener of [...activityListeners])try{listener()}catch{/* decorative subscriber cannot affect work */}}
export type OperationTask=Readonly<OperationProgress & {id:number}>
const EMPTY_TASKS:readonly OperationTask[]=Object.freeze([])
let tasks:readonly OperationTask[]=EMPTY_TASKS
export const getOperationTasks=()=>tasks
export const getServerOperationTasks=()=>EMPTY_TASKS
let snapshot:OperationProgress|null=null,selectedToken:number|null=null
export const getOperationProgress=()=>snapshot
export const getServerOperationProgress=():null=>null
export function subscribeOperationProgress(listener:Listener){listeners.add(listener);return ()=>{listeners.delete(listener)}}
const priority=(kind:OperationKind)=>kind==='import'||kind==='export'?4:kind==='save'?3:kind==='compress'?2:1
const sameFiles=(a?:readonly string[],b?:readonly string[])=>a?.length===b?.length&&(!a||a.every((name,index)=>b?.[index]===name))
function publish(){
 let next:OperationProgress|null=null,token:number|null=null
 const saving:string[]=[],preparing:string[]=[]
 // Backup operations remain highest priority. Actual delayed saves and
 // reader preparations retain their distinct tokens even when not selected.
 for(const [id,state] of active){
  if(state.kind==='save'&&state.fileName)saving.push(state.fileName)
  if(state.kind==='prepare'&&state.fileName)preparing.push(state.fileName)
  if(!next||priority(state.kind)>=priority(next.kind)){next=state;token=id}
 }
 const previous=tasks
 const ordered=[...active].sort((a,b)=>priority(b[1].kind)-priority(a[1].kind))
 // No rerender for byte-only changes within the same displayed percentage.
 const same=(a:OperationProgress,b:OperationProgress)=>a.kind===b.kind&&a.phase===b.phase&&a.percent===b.percent&&a.total===b.total&&a.fileName===b.fileName
 const nextTasks=ordered.map(([id,state])=>{
  const old=previous.find(row=>row.id===id)
  return old&&same(old,state)?old:Object.freeze({...state,id})
 })
 if(previous.length===nextTasks.length&&nextTasks.every((row,i)=>row===previous[i]))return
 tasks=nextTasks.length?Object.freeze(nextTasks):EMPTY_TASKS
 if(!(selectedToken===token&&next&&snapshot&&same(next,snapshot)&&sameFiles(saving.length?saving:undefined,snapshot.savingFiles)&&sameFiles(preparing.length?preparing:undefined,snapshot.preparingFiles))){
  snapshot=next?Object.freeze({...next,...(saving.length?{savingFiles:Object.freeze(saving)}:{}),...(preparing.length?{preparingFiles:Object.freeze(preparing)}:{})}):null;selectedToken=token
 }
 // Telemetry cannot break an editor/backup if a presentation subscriber throws.
 for(const listener of [...listeners])try{listener()}catch{/* retain actual operation */}
}
function measured(kind:OperationKind,phase:string,processed?:number,total?:number,fileName?:string):OperationProgress{
 const file=fileName?{fileName}:{}
 if(kind!=='save'&&kind!=='prepare'&&processed!==undefined&&total!==undefined&&Number.isFinite(processed)&&Number.isFinite(total)&&total>0&&processed>=0&&processed<=total)
  return Object.freeze({kind,phase,percent:Math.floor(processed/total*100),processed,total,...file})
 return Object.freeze({kind,phase,percent:null,...file})
}
let taskSerial=0
export function beginOperationProgress(kind:OperationKind,phase:string,fileName?:string){
 const token=++taskSerial
 active.set(token,measured(kind,phase,undefined,undefined,fileName));publishActivity();publish()
 return {
  update(phase:string,processed?:number,total?:number){if(!active.has(token))return;active.set(token,measured(kind,phase,processed,total,fileName));publish()},
  setFileName(name:string){const state=active.get(token);if(!state)return;fileName=name;active.set(token,Object.freeze({...state,fileName:name}));publish()},
  end(){if(active.delete(token)){publishActivity();publish()}}
 }
}
/** No status flash for quick operations; show only if the real caller is
 * still awaiting a Save or committed reader preparation after the delay. */
export function beginDelayedOperationProgress(kind:'save'|'prepare',phase:string,fileName:string,delayMs=250){
 let running=true,handle:ReturnType<typeof beginOperationProgress>|undefined
 delayedOperations++;publishActivity()
 const timer=setTimeout(()=>{if(running)handle=beginOperationProgress(kind,phase,fileName)},delayMs)
 return {end(){if(!running)return;running=false;delayedOperations--;clearTimeout(timer);handle?.end();publishActivity()}}
}
type Handle=ReturnType<typeof beginOperationProgress>
type PortableProgress={phase:string;stats?:{archiveBytes:number;mediaBytes:number;counts:Record<string,number>};totalBytes?:number;totalMediaBytes?:number;totalRecords?:number}
/** Percentage is of a named measurable phase, NOT an invented overall
 * duration/remaining time. Manifest/relationship verification and disk
 * finalization have no progress denominator in the existing implementation. */
export function reportPortableProgress(handle:Handle,kind:'import'|'export',p:PortableProgress){
 const s=p.stats
 if(s){
  if(kind==='import'&&p.totalBytes&&p.totalBytes>0){handle.update('Reading and staging backup file',s.archiveBytes,p.totalBytes);return}
  if(kind==='export'){
   const count=Object.values(s.counts).reduce((a,b)=>a+b,0)
   if(p.totalMediaBytes&&p.totalMediaBytes>0&&s.mediaBytes>0){handle.update('Exporting media',s.mediaBytes,p.totalMediaBytes);return}
   if(p.totalRecords&&p.totalRecords>0){handle.update('Preparing backup records',count,p.totalRecords);return}
  }
 }
 handle.update(p.phase)
}
