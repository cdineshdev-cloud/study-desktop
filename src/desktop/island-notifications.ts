/** Lightweight, zero-dependency bridge for Dynamic Island Notification Centre,
 * Cloud Sync / Transfer telemetry, and transient save/error indicators.
 * Safe to import from any layer without pulling React or storage modules. */

export type CloudSyncKind=
 |'syncing'
 |'uploading'
 |'downloading'
 |'merging'
 |'sync-pending'
 |'sync-failed'
 |'saved'
 |'save-failed'

export type CloudSyncStatus=Readonly<{
 kind:CloudSyncKind
 title:string
 detail?:string
 percent:number|null
 bytesText?:string
 onRetry?:()=>void
 onCancel?:()=>void
 onPause?:()=>void
 onResume?:()=>void
 onOpenDetails?:()=>void
 paused?:boolean
}>

export type IslandNotificationKind='info'|'success'|'warning'|'error'|'update'

export type IslandNotification=Readonly<{
 id:string
 kind:IslandNotificationKind
 title:string
 body?:string
 createdAt:number
 actionLabel?:string
 onAction?:()=>void
 navigateLabel?:string
 onNavigate?:()=>void
 dismissible?:boolean
}>

type Listener=()=>void
const listeners=new Set<Listener>()
const EMPTY_NOTIFICATIONS:readonly IslandNotification[]=Object.freeze([])

let cloudSync:CloudSyncStatus|null=null
let notifications:readonly IslandNotification[]=EMPTY_NOTIFICATIONS
let transientTimer:ReturnType<typeof setTimeout>|undefined
let notifSeq=0

function emit(){
 for(const fn of [...listeners])try{fn()}catch{/* UI subscriber cannot disrupt sync or saves */}
}

export function subscribeIslandNotifications(listener:Listener){
 listeners.add(listener)
 return ()=>{listeners.delete(listener)}
}

export const getCloudSyncStatus=()=>cloudSync
export const getServerCloudSyncStatus=():CloudSyncStatus|null=>null

export const getIslandNotifications=()=>notifications
export const getServerIslandNotifications=()=>EMPTY_NOTIFICATIONS

export function publishCloudSyncStatus(status:CloudSyncStatus|null,autoClearMs?:number){
 if(transientTimer!==undefined){clearTimeout(transientTimer);transientTimer=undefined}
 cloudSync=status?Object.freeze({...status}):null
 emit()
 if(status&&autoClearMs&&autoClearMs>0){
  const expected=cloudSync
  transientTimer=setTimeout(()=>{
   if(cloudSync===expected){cloudSync=null;emit()}
  },autoClearMs)
 }
}

export function notifySavedSuccess(title='Saved Successfully',detail?:string){
 publishCloudSyncStatus({kind:'saved',title,detail,percent:100},3200)
}

export function notifySaveFailed(title='Save Failed',detail?:string,onRetry?:()=>void){
 publishCloudSyncStatus({kind:'save-failed',title,detail,percent:null,onRetry})
}

export function pushIslandNotification(input:Omit<IslandNotification,'id'|'createdAt'> & {id?:string}){
 const id=input.id??('island-notif-'+(++notifSeq))
 const nextItem:IslandNotification=Object.freeze({
  id,
  kind:input.kind,
  title:input.title,
  body:input.body,
  createdAt:Date.now(),
  actionLabel:input.actionLabel,
  onAction:input.onAction,
  navigateLabel:input.navigateLabel,
  onNavigate:input.onNavigate,
  dismissible:input.dismissible??true
 })
 const filtered=notifications.filter(item=>item.id!==id)
 notifications=Object.freeze([nextItem,...filtered].slice(0,8))
 emit()
 return id
}

export function dismissIslandNotification(id:string){
 const next=notifications.filter(item=>item.id!==id)
 if(next.length===notifications.length)return
 notifications=next.length?Object.freeze(next):EMPTY_NOTIFICATIONS
 emit()
}

export function clearIslandNotifications(){
 if(!notifications.length)return
 notifications=EMPTY_NOTIFICATIONS
 emit()
}
