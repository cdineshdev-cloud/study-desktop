/** UI-only progress bridge. No application operation is started or cancelled
 * by this store; no storage, worker or archive dependency is loaded at startup. */
export type OperationKind='import'|'export'|'compress'
export type OperationProgress=Readonly<{
 kind:OperationKind;phase:string;percent:number|null;processed?:number;total?:number
}>
type Listener=()=>void
const listeners=new Set<Listener>(),active=new Map<symbol,OperationProgress>()
let snapshot:OperationProgress|null=null,selectedToken:symbol|null=null
export const getOperationProgress=()=>snapshot
export const getServerOperationProgress=():null=>null
export function subscribeOperationProgress(listener:Listener){listeners.add(listener);return ()=>{listeners.delete(listener)}}
function publish(){
 let next:OperationProgress|null=null,token:symbol|null=null
 // Backup stages take priority over image preparation; concurrent jobs have
 // individual tokens. Ending one reveals another still genuinely active.
 for(const [id,state] of active)if(!next||next.kind==='compress'||state.kind!=='compress'){next=state;token=id}
 if(next===snapshot&&selectedToken===token)return
 if(selectedToken===token&&next&&snapshot&&next.kind===snapshot.kind&&next.phase===snapshot.phase&&next.percent===snapshot.percent&&next.total===snapshot.total)return
 snapshot=next;selectedToken=token
 // Telemetry cannot break an editor/backup if a presentation subscriber throws.
 for(const listener of [...listeners])try{listener()}catch{/* retain actual operation */}
}
function measured(kind:OperationKind,phase:string,processed?:number,total?:number):OperationProgress{
 if(processed!==undefined&&total!==undefined&&Number.isFinite(processed)&&Number.isFinite(total)&&total>0&&processed>=0&&processed<=total)
  return Object.freeze({kind,phase,percent:Math.floor(processed/total*100),processed,total})
 return Object.freeze({kind,phase,percent:null})
}
export function beginOperationProgress(kind:OperationKind,phase:string){
 const token=Symbol(kind)
 active.set(token,measured(kind,phase));publish()
 return {
  update(phase:string,processed?:number,total?:number){if(!active.has(token))return;active.set(token,measured(kind,phase,processed,total));publish()},
  end(){if(active.delete(token))publish()}
 }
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
