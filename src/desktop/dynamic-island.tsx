import {currentSafeInsets} from './safe-area'
import {IslandIdleFace} from './island-idle-face'
import {IslandFullscreenControl} from './island-fullscreen-control'
import {FocusBreakOverlay} from '../features/focus/focus-break-overlay'
import {useOfflinePreparation} from '../pwa/offline-status'
import {
 subscribeIslandNotifications,
 getCloudSyncStatus,
 getServerCloudSyncStatus,
 getIslandNotifications,
 getServerIslandNotifications,
 dismissIslandNotification,
 publishCloudSyncStatus,
} from './island-notifications'
import React,{memo,useEffect,useLayoutEffect,useId,useRef,useState,useSyncExternalStore} from 'react'
import {
 AlertCircle,AlertTriangle,ArrowUpRight,BatteryCharging,BatteryMedium,Bell,CheckCircle2,
 ChevronRight,Clock,Cloud,Coffee,Download,FileText,Flag,GitMerge,Headphones,Image,Info,
 Minimize2,Music,Pause,Play,RefreshCw,RotateCcw,Save,SkipBack,SkipForward,Sparkles,Timer,
 Upload,Wifi,WifiOff,X
} from 'lucide-react'
import {formatPodTime,getPodPlayback,getServerPodPlayback,openPodWindow,sendPodCommand,subscribePodPlayback} from './pod-playback'
import {subscribeOperationProgress,getOperationProgress,getServerOperationProgress,getOperationTasks,getServerOperationTasks,hasActiveOperations} from '../shared/operation-progress'
import {subscribeCollectionDraftActions,getCollectionDraftActionsSnapshot,saveCollectionDraft,discardCollectionDraft,canDiscardCollectionDraft,collectionDraftRevision,displayPath,type CollectionDraftAction} from './collection-routing'
import {draft,draftStatus,saveDraft} from '../shared/editor/drafts'
import {get,title,trashed} from '../storage/store'
import {FOCUS_TIMER_KEY,duration,normalizeTimer,advanceTimer,resetTimer,startTimer,pauseTimer,remainingTimer,timerLabel,type FocusTimer,type TimerMode} from '../features/focus/focus-timer'

type LegacyDraft={id:string,name:string,saving:boolean}
type BatterySnapshot={level:number,charging:boolean}
type BatteryManagerLike={level:number,charging:boolean,addEventListener:(name:string,fn:()=>void)=>void,removeEventListener:(name:string,fn:()=>void)=>void}
const EMPTY_LEGACY:readonly LegacyDraft[]=[]
let legacyCache:readonly LegacyDraft[]=EMPTY_LEGACY
function getLegacy(){
 const next:Array<LegacyDraft>=[]
 for(const [id,fields] of draft){const x=get(id);if(x&&!trashed(id))next.push({id,name:fields.name?.trim()||title(x),saving:draftStatus(id)==='saving'})}
 if(legacyCache.length!==next.length||next.some((x,i)=>{const old=legacyCache[i];return !old||x.id!==old.id||x.name!==old.name||x.saving!==old.saving}))legacyCache=next
 return legacyCache
}
function subscribeLegacy(notify:()=>void){window.addEventListener('study-draft-change',notify);window.addEventListener('study-change',notify);return()=>{window.removeEventListener('study-draft-change',notify);window.removeEventListener('study-change',notify)}}
// Avoid invalidating measured dimensions again when the pixel value has not changed.
const measuredPx=(el:HTMLElement,name:string,value:number)=>{const css=value+'px';if(el.style.getPropertyValue(name)!==css)el.style.setProperty(name,css)}
const IDLE_ANIMATION_KEY='study-desktop.island-idle-animation.v1'
const ISLAND_POS_KEY='study-desktop.island-position.v1'
type IslandPos={x:number,y:number}
function loadIslandPos():IslandPos|null{
 try{
  const raw=JSON.parse(localStorage.getItem(ISLAND_POS_KEY)||'null')
  if(raw&&Number.isFinite(raw.x)&&Number.isFinite(raw.y))return {x:raw.x,y:raw.y}
 }catch{}
 return null
}
function saveIslandPos(pos:IslandPos|null){
 try{
  if(pos)localStorage.setItem(ISLAND_POS_KEY,JSON.stringify({x:Math.round(pos.x),y:Math.round(pos.y)}))
  else localStorage.removeItem(ISLAND_POS_KEY)
 }catch{}
}
function clampIslandPos(x:number,y:number,w:number,h:number,withCat:boolean):IslandPos{
 const insets=currentSafeInsets()
 const vw=typeof window==='undefined'?1280:window.innerWidth
 const vh=typeof window==='undefined'?800:window.innerHeight
 const minX=insets.left+4
 const maxX=Math.max(minX,vw-insets.right-Math.max(44,w)-4)
 const minY=insets.top+(withCat?30:4)
 const maxY=Math.max(minY,vh-insets.bottom-Math.max(34,h)-4)
 return {x:Math.max(minX,Math.min(maxX,x)),y:Math.max(minY,Math.min(maxY,y))}
}
type IdleAnimationChoice='auto'|'on'|'off'
function loadIdleAnimation():IdleAnimationChoice{try{const value=localStorage.getItem(IDLE_ANIMATION_KEY);return value==='on'||value==='off'?value:'auto'}catch{return 'auto'}}
function loadTimer():FocusTimer{try{return normalizeTimer(JSON.parse(localStorage.getItem(FOCUS_TIMER_KEY)||'null'))}catch{return resetTimer()}}
const focusOwner=(ownerId:string)=>window.dispatchEvent(new CustomEvent('study-focus-collection-draft',{detail:{ownerId}}))
const formatClock=(ms:number)=>{try{return new Intl.DateTimeFormat(undefined,{hour:'2-digit',minute:'2-digit'}).format(ms)}catch{const d=new Date(ms);return String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0')}}
const formatStopwatch=(ms:number)=>{const total=Math.max(0,Math.floor(ms/1000)),h=Math.floor(total/3600),m=Math.floor((total%3600)/60),s=total%60,pad=(n:number)=>String(n).padStart(2,'0');return h>0?h+':'+pad(m)+':'+pad(s):pad(m)+':'+pad(s)}
type Row={key:string,ownerId:string,name:string,childName?:string,saving:boolean,manual:boolean,record?:CollectionDraftAction}
const rowPath=(row:Row)=>{const entry=get(row.ownerId);return entry?.parentId?displayPath(entry.parentId):''}
const rowLabel=(row:Row)=>[row.name+(row.childName&&row.childName!==row.name?' · '+row.childName:''),rowPath(row)].filter(Boolean).join(' — ')
// Folder renames/moves can change the disambiguating path without changing
// a document's draft registration. Only these few dirty owners are scanned.
const subscribePaths=(notify:()=>void)=>{window.addEventListener('study-change',notify);return()=>window.removeEventListener('study-change',notify)}
const getPathSnapshot=()=>JSON.stringify([...getCollectionDraftActionsSnapshot().map(row=>row.ownerId),...getLegacy().map(row=>row.id)].map(id=>{const entry=get(id);return [id,entry?.parentId?displayPath(entry.parentId):'']}))

/** Glowing circular Pomodoro progress ring matching the reference indicator. */
function PomodoroRingIcon({ratio,isBreak}:{ratio:number;isBreak:boolean}){
 const clamped=Math.max(0,Math.min(1,ratio))
 const r=6.2,c=2*Math.PI*r
 return <svg className={'island-pomo-ring'+(isBreak?' break':'')} width="16" height="16" viewBox="0 0 18 18" aria-hidden="true">
  <circle cx="9" cy="9" r={r} fill="none" stroke="currentColor" strokeOpacity=".22" strokeWidth="2.1"/>
  <circle cx="9" cy="9" r={r} fill="none" stroke={isBreak?'#34d399':'#ff5a36'} strokeWidth="2.2" strokeLinecap="round" strokeDasharray={c.toFixed(2)} strokeDashoffset={(c*(1-clamped)).toFixed(2)} transform="rotate(-90 9 9)"/>
 </svg>
}

/** Glowing amber document + orange dot icon for Unsaved File state. */
function UnsavedDocIcon(){
 return <span className="island-unsaved-badge-icon" aria-hidden="true">
  <FileText size={14}/>
  <i className="island-unsaved-dot"/>
 </span>
}

/** Glowing cyan cloud icon for Syncing Drive state. */
function SyncCloudIcon(){
 return <span className="island-sync-cloud-icon" aria-hidden="true">
  <Cloud size={15}/>
 </span>
}

/** Lo-Fi sleeping tabby cat with headphones perched atop the Island during Pod playback. */
function IslandLofiCat(){
 return <svg className="island-lofi-cat" viewBox="0 0 120 44" aria-hidden="true" focusable="false">
  <g className="island-lofi-notes" fill="#7dd3fc" opacity=".88">
   <path d="M18 12v8.5a2.6 2.6 0 1 1-1.6-2.4V10l8-2v7.5a2.6 2.6 0 1 1-1.6-2.4V9.8l-4.8 1.2Z"/>
   <path d="M98 10v7a2.2 2.2 0 1 1-1.4-2V8.8l6.2-1.5v5.8a2.2 2.2 0 1 1-1.4-2V8.5l-3.4.8Z" opacity=".78"/>
  </g>
  <ellipse cx="58" cy="36" rx="26" ry="9" fill="#d4a064"/>
  <path d="M36 33c2-11 12-16 25-15 10 .8 19 6 22 14 2 5-3 9-12 9H45c-8 0-11-3-9-8Z" fill="#e2b076"/>
  <path d="M47 20c1.5 3 2.5 6 2.5 9M54 19c1.2 3 1.8 6 1.8 9M61 19.5c1 2.8 1.5 5.8 1.5 8.5" stroke="#a66f38" strokeWidth="2" strokeLinecap="round" opacity=".68"/>
  <path d="M81 36c6 0 11 2 10 6-1 3-6 2-11 0" fill="none" stroke="#c88d52" strokeWidth="4.5" strokeLinecap="round"/>
  <circle cx="42" cy="27" r="11.5" fill="#e8bb84"/>
  <path d="M33 20l2-8 6 5ZM45 17l6-5 2 8Z" fill="#d49e62"/>
  <path d="M35 19l1.4-4.5 3.6 3ZM46 17.5l3.6-3 1.4 4.5Z" fill="#f7c8c0"/>
  <path d="M31 27.5c0-6.8 5-12 11.2-12s11.2 5.2 11.2 12" fill="none" stroke="#242936" strokeWidth="2.8" strokeLinecap="round"/>
  <rect x="28.5" y="24" width="5.2" height="8.5" rx="2.5" fill="#334155" stroke="#64748b" strokeWidth=".8"/>
  <rect x="50.5" y="24" width="5.2" height="8.5" rx="2.5" fill="#334155" stroke="#64748b" strokeWidth=".8"/>
  <path d="M37.5 27.8q2 1.6 4 0M44 27.8q2 1.6 4 0" fill="none" stroke="#3b2818" strokeWidth="1.4" strokeLinecap="round"/>
  <path d="M41.5 30.2l1.2 1.1 1.2-1.1" fill="none" stroke="#b46a55" strokeWidth="1.2" strokeLinecap="round"/>
  <ellipse cx="34" cy="39" rx="5" ry="2.6" fill="#f4dec0"/>
  <ellipse cx="48" cy="39" rx="5" ry="2.6" fill="#f4dec0"/>
 </svg>
}

/** Mobile-style Dynamic Island notification banner:
 *  - Desktop: displays a crisp X close button to dismiss.
 *  - Mobile/touch: swipe horizontally (left or right) to dismiss cleanly. */
function IslandToastBanner({
 item,
 onDismiss,
 onOpenAction,
}:{
 item:ReturnType<typeof getIslandNotifications>[number]
 onDismiss:()=>void
 onOpenAction:()=>void
}){
 const [offsetX,setOffsetX]=useState(0)
 const [swiping,setSwiping]=useState(false)
 const drag=useRef<{id:number,startX:number}|null>(null)
 const onDown=(e:React.PointerEvent<HTMLDivElement>)=>{
  if(e.pointerType==='mouse'||(e.target instanceof Element&&e.target.closest('button')))return
  drag.current={id:e.pointerId,startX:e.clientX}
  setSwiping(true)
  try{e.currentTarget.setPointerCapture(e.pointerId)}catch{}
 }
 const onMove=(e:React.PointerEvent<HTMLDivElement>)=>{
  if(!drag.current||drag.current.id!==e.pointerId)return
  setOffsetX(e.clientX-drag.current.startX)
 }
 const onEnd=(e:React.PointerEvent<HTMLDivElement>,cancelled=false)=>{
  if(!drag.current||drag.current.id!==e.pointerId)return
  const dx=cancelled?0:e.clientX-drag.current.startX
  drag.current=null
  setSwiping(false)
  try{e.currentTarget.releasePointerCapture(e.pointerId)}catch{}
  if(!cancelled&&Math.abs(dx)>=60&&item.dismissible!==false){
   setOffsetX(dx>0?260:-260)
   window.setTimeout(onDismiss,120)
  }else{
   setOffsetX(0)
  }
 }
 const opacity=Math.max(0.2,1-Math.abs(offsetX)/220)
 const Icon=item.kind==='error'?AlertCircle:item.kind==='warning'?AlertTriangle:item.kind==='success'?CheckCircle2:Bell
 const iconCls=item.kind==='error'?'island-icon-red':item.kind==='warning'?'island-icon-amber':item.kind==='success'?'island-icon-green':'island-icon-cyan'
 return <div
  role={item.kind==='error'?'alert':'status'}
  className={'island-banner-toast tone-'+item.kind+(swiping?' swiping':'')}
  style={offsetX?{transform:`translateX(${offsetX}px)`,opacity}:undefined}
  onPointerDown={onDown}
  onPointerMove={onMove}
  onPointerUp={e=>onEnd(e,false)}
  onPointerCancel={e=>onEnd(e,true)}
  onLostPointerCapture={e=>onEnd(e,true)}
 >
  <Icon size={15} className={iconCls+' island-banner-icon'} aria-hidden="true"/>
  <div className="island-banner-copy">
   <strong>{item.title}</strong>
   {item.body&&<small>{item.body}</small>}
  </div>
  {item.onAction&&<button type="button" className="island-banner-action" onClick={onOpenAction}>{item.actionLabel||'Open'}</button>}
  {item.dismissible!==false&&<button type="button" className="island-banner-close" aria-label="Dismiss notification" onClick={onDismiss}><X size={14} aria-hidden="true"/></button>}
 </div>
}

export default memo(function DynamicIsland({dockVisible=false,onOpenUpdate}:{dockVisible?:boolean;onOpenUpdate?:()=>void}={}){
 const progress=useSyncExternalStore(subscribeOperationProgress,getOperationProgress,getServerOperationProgress)
 const tasks=useSyncExternalStore(subscribeOperationProgress,getOperationTasks,getServerOperationTasks)
 const manual=useSyncExternalStore(subscribeCollectionDraftActions,getCollectionDraftActionsSnapshot,getCollectionDraftActionsSnapshot)
 const legacy=useSyncExternalStore(subscribeLegacy,getLegacy,()=>EMPTY_LEGACY)
 const pod=useSyncExternalStore(subscribePodPlayback,getPodPlayback,getServerPodPlayback)
 const cloudSync=useSyncExternalStore(subscribeIslandNotifications,getCloudSyncStatus,getServerCloudSyncStatus)
 const notifications=useSyncExternalStore(subscribeIslandNotifications,getIslandNotifications,getServerIslandNotifications)
 const offlineState=useOfflinePreparation()
 useSyncExternalStore(subscribePaths,getPathSnapshot,()=> '[]')
 const [timer,setTimer]=useState(loadTimer),[now,setNow]=useState(Date.now),[expanded,setExpanded]=useState(false),[savingKey,setSavingKey]=useState(''),[discardingKey,setDiscardingKey]=useState(''),[feedback,setFeedback]=useState(''),[idleChoice,setIdleChoice]=useState(loadIdleAnimation)
 const [customPos,setCustomPos]=useState<IslandPos|null>(loadIslandPos)
 const [dragging,setDragging]=useState(false)
 const dragRef=useRef<{id:number,startX:number,startY:number,originX:number,originY:number,w:number,h:number,moved:boolean}|null>(null)
 const suppressClickRef=useRef(false)
 const customPosRef=useRef<IslandPos|null>(customPos)
 customPosRef.current=customPos
 const [online,setOnline]=useState(()=>typeof navigator==='undefined'?true:navigator.onLine)
 const [battery,setBattery]=useState<BatterySnapshot|null>(null)
 const [stopwatchOpen,setStopwatchOpen]=useState(false)
 const [swRunning,setSwRunning]=useState(false)
 const [swBaseMs,setSwBaseMs]=useState(0)
 const [swStartedAt,setSwStartedAt]=useState<number|null>(null)
 const [swLapMs,setSwLapMs]=useState<number|null>(null)
 const idleAnimation=idleChoice!=='off'
 const saveLock=useRef(false),live=useRef(true),host=useRef<HTMLDivElement>(null),trigger=useRef<HTMLButtonElement>(null),savedFocus=useRef<string|null>(null),panelId=useId()
 useEffect(()=>{live.current=true;return()=>{live.current=false}},[])
 // Live network & optional browser Battery API telemetry (no fake values).
 useEffect(()=>{
  const syncNet=()=>setOnline(navigator.onLine)
  window.addEventListener('online',syncNet);window.addEventListener('offline',syncNet)
  let manager:BatteryManagerLike|null=null,cancelled=false
  const readBattery=()=>{if(manager&&!cancelled)setBattery({level:Math.round(manager.level*100),charging:manager.charging})}
  const nav=navigator as Navigator&{getBattery?:()=>Promise<BatteryManagerLike>}
  if(typeof nav.getBattery==='function'){
   void nav.getBattery().then(b=>{
    if(cancelled)return
    manager=b;readBattery()
    b.addEventListener('levelchange',readBattery);b.addEventListener('chargingchange',readBattery)
   }).catch(()=>{})
  }
  return()=>{
   cancelled=true
   window.removeEventListener('online',syncNet);window.removeEventListener('offline',syncNet)
   manager?.removeEventListener('levelchange',readBattery);manager?.removeEventListener('chargingchange',readBattery)
  }
 },[])
 // Keep clock fresh only while expanded or stopwatch is actively ticking.
 useEffect(()=>{
  if(!expanded&&!swRunning)return
  setNow(Date.now())
  const id=window.setInterval(()=>setNow(Date.now()),swRunning?500:15000)
  return()=>window.clearInterval(id)
 },[expanded,swRunning])
 const toastMeasureRef=useRef<(dockRect?:DOMRect)=>void>(()=>{})
 useLayoutEffect(()=>{
  const island=host.current,dock=document.getElementById('dock'),shell=document.getElementById('dock-shell')
  if(!island)return
  if(!dockVisible||!dock||dock.hidden||!shell){island.style.removeProperty('--island-dock-height');return}
  const measure=()=>{
   const dockRect=shell.getBoundingClientRect(),height=Math.ceil(dockRect.height)
   if(height<=0)return
   measuredPx(island,'--island-dock-height',height)
   toastMeasureRef.current(dockRect)
   const insets=currentSafeInsets(),safeTop=insets.top,safeBottom=insets.bottom
   const visibleHeight=Math.min(innerHeight,window.visualViewport?.height??innerHeight)
   if(expanded&&visibleHeight-safeTop-safeBottom-height-16-52<76){
    if(island.contains(document.activeElement))trigger.current?.focus({preventScroll:true})
    setExpanded(false)
   }
  }
  measure()
  let resizeFrame=0
  const scheduleMeasure=()=>{if(!resizeFrame)resizeFrame=requestAnimationFrame(()=>{resizeFrame=0;measure()})}
  const observer=typeof ResizeObserver==='function'?new ResizeObserver(scheduleMeasure):null;observer?.observe(shell)
  window.addEventListener('resize',measure);window.visualViewport?.addEventListener('resize',measure);window.visualViewport?.addEventListener('scroll',measure)
  return()=>{observer?.disconnect();if(resizeFrame)cancelAnimationFrame(resizeFrame);window.removeEventListener('resize',measure);window.visualViewport?.removeEventListener('resize',measure);window.visualViewport?.removeEventListener('scroll',measure);island.style.removeProperty('--island-dock-height')}
 },[dockVisible,expanded])

 useLayoutEffect(()=>{
  const island=host.current,toast=document.getElementById('toast')
  if(!island||!toast)return
  const measure=(measuredDock?:DOMRect)=>{
   if(toast.hidden){island.style.removeProperty('--island-toast-height');island.style.removeProperty('--island-toast-dock-offset');toast.style.removeProperty('--toast-dock-offset');toast.style.removeProperty('--toast-island-height');return}
   const shell=document.getElementById('dock-shell'),dockRect=measuredDock??shell?.getBoundingClientRect()
   const dockOffset=dockRect&&dockRect.height>0?Math.max(0,Math.ceil(innerHeight-dockRect.top)):0
   measuredPx(island,'--island-toast-dock-offset',dockOffset);measuredPx(toast,'--toast-dock-offset',dockOffset)
   const islandHeight=Math.ceil(island.getBoundingClientRect().height)
   if(islandHeight>0)measuredPx(toast,'--toast-island-height',islandHeight)
   const height=Math.ceil(toast.getBoundingClientRect().height)
   if(height>0)measuredPx(island,'--island-toast-height',height)
   if(expanded&&height>0){
    const box=island.getBoundingClientRect(),t=toast.getBoundingClientRect()
    if(box.height>0&&Math.min(t.bottom,box.bottom)-Math.max(t.top,box.top)>1&&Math.min(t.right,box.right)-Math.max(t.left,box.left)>1){
     if(island.contains(document.activeElement))trigger.current?.focus({preventScroll:true})
     setExpanded(false)
    }
   }
  }
  const refresh=()=>measure()
  toastMeasureRef.current=dockRect=>{if(!toast.hidden)measure(dockRect)}
  let resizeFrame=0
  const scheduleRefresh=()=>{if(!resizeFrame)resizeFrame=requestAnimationFrame(()=>{resizeFrame=0;refresh()})}
  const resize=typeof ResizeObserver==='function'?new ResizeObserver(scheduleRefresh):null
  resize?.observe(toast);resize?.observe(island);const shell=document.getElementById('dock-shell');if(shell&&!dockVisible)resize?.observe(shell)
  const mutation=new MutationObserver(refresh);mutation.observe(toast,{attributes:true,attributeFilter:['hidden'],childList:true,subtree:true,characterData:true})
  refresh()
  window.addEventListener('resize',refresh);window.visualViewport?.addEventListener('resize',refresh)
  return()=>{toastMeasureRef.current=()=>{};resize?.disconnect();if(resizeFrame)cancelAnimationFrame(resizeFrame);mutation.disconnect();window.removeEventListener('resize',refresh);window.visualViewport?.removeEventListener('resize',refresh);island.style.removeProperty('--island-toast-height');island.style.removeProperty('--island-toast-dock-offset');toast.style.removeProperty('--toast-dock-offset');toast.style.removeProperty('--toast-island-height')}
 },[expanded,dockVisible])

 const left=remainingTimer(timer,now),running=timer.deadline!==null&&left>0,complete=timer.deadline===null&&timer.remainingMs===0
 useEffect(()=>{try{localStorage.setItem(FOCUS_TIMER_KEY,JSON.stringify(timer))}catch{}},[timer])
 useEffect(()=>{if(timer.deadline===null)return
  const tick=()=>{const current=Date.now();setNow(current);if(remainingTimer(timer,current)===0)setTimer(value=>value.mode===timer.mode&&value.deadline===timer.deadline?advanceTimer(value,current):value)}
  tick();const id=window.setInterval(tick,500);document.addEventListener('visibilitychange',tick);return()=>{window.clearInterval(id);document.removeEventListener('visibilitychange',tick)}
 },[timer.deadline,timer.mode])
 useEffect(()=>{if(!expanded)return
  const pointer=(event:PointerEvent)=>{if(event.target instanceof Node&&!host.current?.contains(event.target))setExpanded(false)}
  const key=(event:KeyboardEvent)=>{if(event.key==='Escape'&&host.current?.contains(document.activeElement)){if(document.fullscreenElement===document.documentElement){if(event.isTrusted&&typeof document.exitFullscreen==='function')void document.exitFullscreen().catch(()=>{})}else{event.preventDefault();event.stopPropagation()}setExpanded(false);trigger.current?.focus({preventScroll:true})}}
  window.addEventListener('pointerdown',pointer);window.addEventListener('keydown',key,true);return()=>{window.removeEventListener('pointerdown',pointer);window.removeEventListener('keydown',key,true)}
 },[expanded])
 const rows:Row[]=[...manual.map(r=>({key:'manual:'+r.ownerId,ownerId:r.ownerId,name:r.name,childName:r.childName,saving:r.saving,manual:true,record:r})),...legacy.filter(r=>!manual.some(m=>m.ownerId===r.id)).map(r=>({key:'legacy:'+r.id,ownerId:r.id,name:r.name,saving:r.saving,manual:false}))]
 useLayoutEffect(()=>{
  const previous=savedFocus.current
  if(!previous||rows.some(row=>row.key===previous))return
  savedFocus.current=null
  if(!expanded||document.activeElement!==document.body)return
  const first=host.current?.querySelector<HTMLButtonElement>('.island-unsaved-actions button:not(:disabled)')
  ;(first??trigger.current)?.focus({preventScroll:true})
 },[rows,expanded])

 const swElapsed=swBaseMs+(swRunning&&swStartedAt!==null?Math.max(0,now-swStartedAt):0)
 const swActive=swRunning||swElapsed>0
 const timerActive=running||complete||timer.remainingMs<duration(timer.mode)
 const podActive=!!pod?.hasTrack
 const updateWaiting=offlineState==='update-waiting'
 const syncActive=Boolean(cloudSync)
 const hasNotifCenter=syncActive||notifications.length>0||updateWaiting||!online
 const idle=!progress&&!rows.length&&!timerActive&&!podActive&&!swActive&&!syncActive&&!updateWaiting&&notifications.length===0
 const changeIdleAnimation=()=>{const next=idleAnimation?'off':'on';setIdleChoice(next);try{localStorage.setItem(IDLE_ANIMATION_KEY,next)}catch{/* UI still works without persistent browser storage */}}
 const timerAction=running?'Pause':timerActive&&!complete?'Resume':'Start'
 function toggleTimer(){const current=Date.now();setNow(current);setTimer(t=>t.deadline!==null?pauseTimer(t,current):startTimer(t,current))}
 function switchMode(mode:TimerMode){setNow(Date.now());setTimer(resetTimer(mode))}
 function stopBreak(){setNow(Date.now());setTimer(value=>value.mode==='break'?resetTimer():value)}
 function toggleStopwatch(){
  const current=Date.now();setNow(current)
  if(swRunning){setSwBaseMs(prev=>prev+(swStartedAt!==null?Math.max(0,current-swStartedAt):0));setSwStartedAt(null);setSwRunning(false)}
  else{setSwStartedAt(current);setSwRunning(true);setStopwatchOpen(true)}
 }
 function resetStopwatch(){setSwRunning(false);setSwStartedAt(null);setSwBaseMs(0);setSwLapMs(null)}
 async function saveRow(row:Row,button:HTMLButtonElement){
  if(saveLock.current||row.saving)return
  saveLock.current=true;setSavingKey(row.key);setFeedback('');if(document.activeElement===button)savedFocus.current=row.key
  try{
   focusOwner(row.ownerId)
   await new Promise<void>(resolve=>requestAnimationFrame(()=>resolve()))
   const ok=row.manual?!!row.record&&await saveCollectionDraft(row.ownerId,row.record):(await saveDraft(row.ownerId),draftStatus(row.ownerId)==='saved')
   if(!ok)savedFocus.current=null
   if(live.current)setFeedback(ok?'Saved locally.':'Not saved. Open the file to resolve validation or attachment status, then retry.')
  }catch(error){savedFocus.current=null;if(live.current)setFeedback(error instanceof Error?error.message:'Could not save. Your changes are still pending.')}
  finally{saveLock.current=false;if(live.current)setSavingKey('')}
 }
 async function discardRow(row:Row,button:HTMLButtonElement){
  const record=row.record
  if(saveLock.current||row.saving||!record||!canDiscardCollectionDraft(record))return
  const operationBusy=()=>!!document.querySelector('[data-attachment-busy]')||hasActiveOperations()
  if(operationBusy()){setFeedback('Wait for the current operation to finish.');return}
  const revision=collectionDraftRevision(record)
  if(!revision)return
  if(!window.confirm('Discard unsaved changes to “'+rowLabel(row)+'”?'))return
  if(!canDiscardCollectionDraft(record)||collectionDraftRevision(record)!==revision||operationBusy()){
   setFeedback('This item or the current operation changed. Review it again.');return
  }
  saveLock.current=true;setDiscardingKey(row.key);setFeedback('');if(document.activeElement===button)savedFocus.current=row.key
  try{
   const ok=await discardCollectionDraft(record,revision)
   if(!ok)savedFocus.current=null
   if(live.current)setFeedback(ok?'Unsaved changes discarded.':'This item changed or could not be discarded. Open it and review again.')
  }catch{savedFocus.current=null;if(live.current)setFeedback('Could not discard. Your draft is still pending.')}
  finally{saveLock.current=false;if(live.current)setDiscardingKey('')}
 }

 const operationLabel=progress?progress.kind==='import'?'Import':progress.kind==='export'?'Export':progress.kind==='save'?'Saving':progress.kind==='prepare'?'Preparing':'Compressing':null
 const measurableLabel=progress?.phase==='Exporting media'?'Media':progress?.phase==='Preparing backup records'?'Records':progress?.phase==='Reading and staging backup file'?'Reading':operationLabel
 const taskCount=tasks.length+(running?1:0)+(pod?.playing?1:0)+(swRunning?1:0)+(cloudSync&&cloudSync.kind!=='saved'&&cloudSync.kind!=='sync-pending'&&cloudSync.kind!=='sync-failed'&&cloudSync.kind!=='save-failed'?1:0)
 const podSummary=podActive?(pod.title||(pod.playing?'Now Playing':'Pod paused')):''
 const operationText=progress?(progress.kind==='save'?(taskCount>1?'Saving…':'Saving · '+(progress.fileName||'file')):progress.kind==='prepare'?'Preparing · '+(progress.fileName||'highlights'):progress.percent===null?operationLabel+'…':measurableLabel+' '+Math.round(progress.percent)+'%'):''
 const cloudCompactText=cloudSync?(cloudSync.percent!==null&&cloudSync.kind!=='saved'?`${cloudSync.title} ${cloudSync.percent}%`:cloudSync.title):''
 const notifCompactText=updateWaiting?'Update ready':notifications.length?notifications[0].title:''
 const compactText=progress?operationText:cloudSync?cloudCompactText:rows.length?rows.length+' unsaved':pod?.playing?podSummary:timerActive?(complete?'Done':timerLabel(left)):swActive?formatStopwatch(swElapsed):podActive?podSummary:notifCompactText||'Focus'
 const tinyText=progress?(progress.kind==='save'?'Save':progress.kind==='prepare'?'Prep':progress.percent===null?'…':Math.round(progress.percent)+'%'):cloudSync?(cloudSync.percent!==null?cloudSync.percent+'%':cloudSync.kind==='saved'?'Done':'!'):rows.length?String(rows.length):pod?.playing?'Pod':timerActive?(complete?'Done':timerLabel(left)):swActive?formatStopwatch(swElapsed):podActive?'Pod':updateWaiting?'Update':notifications.length?String(notifications.length):!online?'Off':''
 const activityAnnouncement=taskCount>1?taskCount+' active tasks':progress?.savingFiles?.length?'Saving '+progress.savingFiles.join(', '):progress?.preparingFiles?.length?'Preparing highlights: '+progress.preparingFiles.join(', '):progress?(progress.phase?operationLabel+': '+progress.phase:operationLabel||'Activity'):cloudSync?cloudSync.title+(cloudSync.detail?': '+cloudSync.detail:''):pod?.playing?'Pod playing: '+(pod.title||'audio'):updateWaiting?'Update ready':''

 const timerRatio=timerActive?left/Math.max(1,duration(timer.mode)):1
 const showLofiCat=Boolean(pod?.playing&&!progress&&!cloudSync&&!rows.length&&!expanded)

 useEffect(()=>{
  if(!customPos)return
  const clampNow=()=>{
   const el=host.current
   if(!el)return
   const r=el.getBoundingClientRect()
   const next=clampIslandPos(customPos.x,customPos.y,r.width,r.height,showLofiCat)
   if(Math.abs(next.x-customPos.x)>1||Math.abs(next.y-customPos.y)>1){
    setCustomPos(next)
    saveIslandPos(next)
   }
  }
  clampNow()
  window.addEventListener('resize',clampNow)
  return()=>window.removeEventListener('resize',clampNow)
 },[customPos?.x,customPos?.y,showLofiCat])

 const onPillPointerDown=(e:React.PointerEvent<HTMLButtonElement>)=>{
  if(e.button!==0&&e.pointerType==='mouse')return
  const el=host.current
  if(!el)return
  const r=el.getBoundingClientRect()
  dragRef.current={
   id:e.pointerId,
   startX:e.clientX,
   startY:e.clientY,
   originX:r.left,
   originY:r.top,
   w:r.width,
   h:r.height,
   moved:false,
  }
  suppressClickRef.current=false
  try{e.currentTarget.setPointerCapture(e.pointerId)}catch{}
 }
 const onPillPointerMove=(e:React.PointerEvent<HTMLButtonElement>)=>{
  const d=dragRef.current
  if(!d||d.id!==e.pointerId)return
  const dx=e.clientX-d.startX,dy=e.clientY-d.startY
  if(!d.moved&&Math.hypot(dx,dy)<6)return
  if(!d.moved){d.moved=true;setDragging(true)}
  const clamped=clampIslandPos(d.originX+dx,d.originY+dy,d.w,d.h,showLofiCat)
  setCustomPos(clamped)
 }
 const finishPillDrag=(e:React.PointerEvent<HTMLButtonElement>,cancelled=false)=>{
  const d=dragRef.current
  if(!d||d.id!==e.pointerId)return
  dragRef.current=null
  try{e.currentTarget.releasePointerCapture(e.pointerId)}catch{}
  if(d.moved){
   setDragging(false)
   suppressClickRef.current=true
   if(!cancelled&&customPosRef.current)saveIslandPos(customPosRef.current)
  }
 }
 const resetIslandPos=()=>{
  setCustomPos(null)
  saveIslandPos(null)
 }

 const renderCompactIcon=()=>{
  if(progress){
   const Icon=progress.kind==='import'?Upload:progress.kind==='export'?Download:progress.kind==='save'?Save:progress.kind==='prepare'?Clock:Image
   return <Icon size={15} aria-hidden="true"/>
  }
  if(cloudSync){
   if(cloudSync.kind==='syncing')return <SyncCloudIcon/>
   if(cloudSync.kind==='uploading')return <Upload size={15} className="island-icon-cyan" aria-hidden="true"/>
   if(cloudSync.kind==='downloading')return <Download size={15} className="island-icon-cyan" aria-hidden="true"/>
   if(cloudSync.kind==='merging')return <GitMerge size={15} className="island-icon-cyan" aria-hidden="true"/>
   if(cloudSync.kind==='sync-pending')return <span className="island-sync-pending-dot" aria-hidden="true"/>
   if(cloudSync.kind==='saved')return <CheckCircle2 size={15} className="island-icon-green" aria-hidden="true"/>
   return <AlertTriangle size={15} className="island-icon-red" aria-hidden="true"/>
  }
  if(rows.length)return <UnsavedDocIcon/>
  if(pod?.playing)return <Headphones size={15} className="island-icon-cyan" aria-hidden="true"/>
  if(timerActive)return timer.mode==='break'?<Coffee size={15} className="island-icon-green" aria-hidden="true"/>:<PomodoroRingIcon ratio={timerRatio} isBreak={false}/>
  if(swActive)return <Timer size={15} aria-hidden="true"/>
  if(podActive)return <Headphones size={15} aria-hidden="true"/>
  if(updateWaiting||notifications.length)return <Bell size={15} className="island-icon-cyan" aria-hidden="true"/>
  if(!online)return <WifiOff size={15} className="island-icon-amber" aria-hidden="true"/>
  return <Clock size={15} aria-hidden="true"/>
 }

 const pillToneClass=cloudSync?.kind==='sync-pending'?' state-sync-pending':cloudSync?.kind==='sync-failed'||cloudSync?.kind==='save-failed'?' state-failed':cloudSync?.kind==='saved'?' state-success':rows.length||!online?' state-warning':cloudSync||progress?' state-progress':''
 const customStyle:React.CSSProperties|undefined=customPos?(()=>{
  const vw=typeof window==='undefined'?1280:window.innerWidth
  const vh=typeof window==='undefined'?800:window.innerHeight
  const insets=currentSafeInsets()
  const renderX=expanded?Math.max(insets.left+4,Math.min(vw-insets.right-Math.min(330,vw-insets.left-insets.right-16)-4,customPos.x)):customPos.x
  const inLowerHalf=customPos.y>vh/2
  const renderY=inLowerHalf&&expanded?Math.max(insets.top+4,customPos.y):customPos.y
  return {
   left:renderX+'px',
   top:inLowerHalf&&expanded?'auto':renderY+'px',
   bottom:inLowerHalf&&expanded?Math.max(insets.bottom+4,vh-customPos.y-44)+'px':'auto',
   right:'auto',
   transform:'none',
   flexDirection:inLowerHalf?'column-reverse':'column',
   alignItems:customPos.x>vw*0.6?'flex-end':customPos.x<vw*0.25?'flex-start':'center',
  }
 })():undefined

 return <div ref={host} className={'dynamic-island'+(expanded?' expanded':'')+(idle?' idle':'')+(showLofiCat?' has-lofi-cat':'')+pillToneClass} data-island-custom-pos={customPos?'true':undefined} data-island-dragging={dragging?'true':undefined} style={customStyle}>
  <span className="sr-only" role="status" aria-live="polite">{activityAnnouncement}</span>
  {showLofiCat&&<IslandLofiCat/>}
  <button ref={trigger} type="button" className="island-pill" aria-label={'Dynamic Island: '+compactText+(taskCount>1?' · '+taskCount+' active tasks':'')} aria-expanded={expanded} aria-controls={panelId} title={(activityAnnouncement||'Focus timer and activity')+' (Drag to move)'} onPointerDown={onPillPointerDown} onPointerMove={onPillPointerMove} onPointerUp={e=>finishPillDrag(e,false)} onPointerCancel={e=>finishPillDrag(e,true)} onLostPointerCapture={e=>finishPillDrag(e,true)} onClick={()=>{if(suppressClickRef.current){suppressClickRef.current=false;return}setExpanded(v=>!v)}}>
   {idle&&!expanded&&idleAnimation?<IslandIdleFace explicitMotion={idleChoice==='on'}/>:<>
    {renderCompactIcon()}
    <span className="island-summary">{compactText}</span>
    {cloudSync&&cloudSync.kind==='syncing'&&<span className="island-sync-spinner" aria-hidden="true"/>}
    {pod?.playing&&!progress&&!cloudSync&&!rows.length&&<><span className="island-wave" aria-hidden="true"><i/><i/><i/><i/></span><Music size={12} className="island-now-playing-note" aria-hidden="true"/></>}
    {tinyText&&<span className="island-tiny-summary" aria-hidden="true">{tinyText}</span>}
    {taskCount>1&&<span className="island-task-count" aria-hidden="true">{taskCount}</span>}
   </>}
  </button>
  {!expanded&&notifications.length>0&&<div className="island-banner-stack" aria-live="polite">
   {notifications.slice(0,2).map(item=><IslandToastBanner key={item.id} item={item} onDismiss={()=>dismissIslandNotification(item.id)} onOpenAction={()=>{item.onAction?.();dismissIslandNotification(item.id)}}/>)}
  </div>}
  {expanded&&<section id={panelId} className="island-panel" aria-label="Activity and focus timer">
   <div className="island-live-bar" aria-label="Live status">
    <span className="island-live-clock">{formatClock(now)}</span>
    <span className="island-live-chips">
     <span className="island-live-chip"><span className={'island-live-dot'+(online?'':' offline')} aria-hidden="true"/>{online?<Wifi size={11} aria-hidden="true"/>:<WifiOff size={11} aria-hidden="true"/>}{online?'Online':'Offline'}</span>
     {battery&&<span className="island-live-chip">{battery.charging?<BatteryCharging size={12} aria-hidden="true"/>:<BatteryMedium size={12} aria-hidden="true"/>}{battery.level}%</span>}
    </span>
   </div>
   {hasNotifCenter&&<section className="island-notif-center" aria-label="Notifications and system status">
    {!online&&<div className="island-notif-card tone-warning" role="status">
     <div className="island-notif-head"><WifiOff size={14} className="island-icon-amber" aria-hidden="true"/><strong>Offline · Reconnecting…</strong></div>
     <p>Changes are saved safely in this browser and will sync once online.</p>
    </div>}
    {updateWaiting&&<div className="island-notif-card tone-update" role="status">
     <div className="island-notif-head"><Bell size={14} className="island-icon-cyan" aria-hidden="true"/><strong>App Update Available</strong></div>
     <p>A newer version of Study Desktop is ready to install.</p>
     <div className="island-notif-actions">
      <button type="button" className="primary island-action" onClick={()=>{setExpanded(false);onOpenUpdate?.()}}><RefreshCw size={13} aria-hidden="true"/>Update</button>
      <button type="button" onClick={()=>setExpanded(false)}><Minimize2 size={13} aria-hidden="true"/>Collapse</button>
     </div>
    </div>}
    {cloudSync&&<div className={'island-notif-card tone-'+cloudSync.kind} role="status">
     <div className="island-notif-head">
      {cloudSync.kind==='sync-pending'?<span className="island-sync-pending-dot" aria-hidden="true"/>:cloudSync.kind==='saved'?<CheckCircle2 size={14} className="island-icon-green" aria-hidden="true"/>:cloudSync.kind==='sync-failed'||cloudSync.kind==='save-failed'?<AlertCircle size={14} className="island-icon-red" aria-hidden="true"/>:cloudSync.kind==='merging'?<GitMerge size={14} className="island-icon-cyan" aria-hidden="true"/>:<Cloud size={14} className="island-icon-cyan" aria-hidden="true"/>}
      <strong>{cloudSync.title}</strong>
      {cloudSync.percent!==null&&<span className="island-notif-pct">{cloudSync.percent}%</span>}
     </div>
     {cloudSync.detail&&<p>{cloudSync.detail}</p>}
     {cloudSync.bytesText&&<small>{cloudSync.bytesText}</small>}
     {cloudSync.percent!==null&&cloudSync.kind!=='saved'&&<progress aria-label={cloudSync.title} max={100} value={cloudSync.percent}/>}
     <div className="island-notif-actions">
      {cloudSync.paused&&cloudSync.onResume&&<button type="button" onClick={cloudSync.onResume}><Play size={13} aria-hidden="true"/>Resume</button>}
      {!cloudSync.paused&&cloudSync.onPause&&<button type="button" onClick={cloudSync.onPause}><Pause size={13} aria-hidden="true"/>Pause</button>}
      {cloudSync.onCancel&&<button type="button" onClick={cloudSync.onCancel}><X size={13} aria-hidden="true"/>Cancel</button>}
      {cloudSync.onRetry&&<button type="button" className="primary island-action" onClick={cloudSync.onRetry}>{cloudSync.kind==='sync-pending'?<><Upload size={13} aria-hidden="true"/>Sync now</>:<><RotateCcw size={13} aria-hidden="true"/>Retry</>}</button>}
      {cloudSync.onOpenDetails&&<button type="button" onClick={()=>{cloudSync.onOpenDetails?.();setExpanded(false)}}><Info size={13} aria-hidden="true"/>Open Details</button>}
      {(cloudSync.kind==='saved'||cloudSync.kind==='sync-failed'||cloudSync.kind==='save-failed')&&<button type="button" onClick={()=>publishCloudSyncStatus(null)}><X size={13} aria-hidden="true"/>Dismiss</button>}
     </div>
    </div>}
    {notifications.map(item=><div key={item.id} className={'island-notif-card tone-'+item.kind} role="status">
     <div className="island-notif-head"><Bell size={14} className="island-icon-cyan" aria-hidden="true"/><strong>{item.title}</strong></div>
     {item.body&&<p>{item.body}</p>}
     <div className="island-notif-actions">
      {item.onAction&&<button type="button" className="primary island-action" onClick={()=>{item.onAction?.();setExpanded(false)}}>{item.actionLabel||'Open'}</button>}
      {item.onNavigate&&<button type="button" onClick={()=>{item.onNavigate?.();setExpanded(false)}}><ArrowUpRight size={13} aria-hidden="true"/>{item.navigateLabel||'Navigate'}</button>}
      {item.dismissible!==false&&<button type="button" onClick={()=>dismissIslandNotification(item.id)}><X size={13} aria-hidden="true"/>Dismiss</button>}
     </div>
    </div>)}
   </section>}
   {tasks.length>0&&<section aria-label="Active operations"><strong>Active tasks ({taskCount})</strong>{tasks.map(task=><div key={task.id} className="island-operation island-task" role="status"><div className="row"><strong>{task.kind==='import'?'Import':task.kind==='export'?'Export':task.kind==='save'?'Saving':task.kind==='prepare'?'Preparing':'Compressing'}</strong><span>{task.percent===null?'Working…':task.percent+'%'}</span></div>
    {task.fileName&&<p>{task.fileName}</p>}<p>{task.phase}</p><progress aria-label={task.phase} max={100} value={task.percent===null?undefined:task.percent}/></div>)}</section>}
   {podActive&&pod&&<section className="island-pod" aria-label="Pod playback">
    <div className="row island-section-heading"><strong>{pod.source==='youtube'?'YouTube · Pod':'Pod'}{pod.playing?' · Playing':pod.loading?' · Loading…':pod.failed?' · Error':' · Paused'}</strong><button type="button" className="island-pod-open" aria-label="Open Pod window" onClick={()=>{openPodWindow();setExpanded(false)}}><ChevronRight size={15} aria-hidden="true"/>Open</button></div>
    <p className="island-pod-title" title={pod.title||'Pod audio'}>{pod.title||'Pod audio'}</p>
    {pod.canSeek&&pod.durationSeconds!==null&&<div className="island-pod-seek"><input type="range" min={0} max={Math.max(1,Math.floor(pod.durationSeconds))} value={Math.min(Math.floor(pod.elapsedSeconds),Math.floor(pod.durationSeconds))} aria-label="Seek Pod playback" onChange={e=>sendPodCommand({action:'seek',seconds:Number(e.target.value)},pod.source??'audio',pod.playbackEpoch)}/><div className="row island-pod-times"><span>{formatPodTime(pod.elapsedSeconds)}</span><span>{formatPodTime(pod.durationSeconds)}</span></div></div>}
    <div className="row island-pod-controls" role="group" aria-label="Pod playback controls">
     <button type="button" aria-label="Previous track" disabled={!pod.canPrevious} onClick={()=>sendPodCommand({action:'previous'},pod.source??'audio',pod.playbackEpoch)}><SkipBack size={16} aria-hidden="true"/></button>
     <button type="button" className="primary island-action" aria-label={pod.playing?'Pause Pod':'Play Pod'} onClick={()=>sendPodCommand({action:pod.playing?'pause':'play'},pod.source??'audio',pod.playbackEpoch)}>{pod.playing?<Pause size={16} aria-hidden="true"/>:<Play size={16} aria-hidden="true"/>}{pod.playing?'Pause':'Play'}</button>
     <button type="button" aria-label="Next track" disabled={!pod.canNext} onClick={()=>sendPodCommand({action:'next'},pod.source??'audio',pod.playbackEpoch)}><SkipForward size={16} aria-hidden="true"/></button>
    </div>
   </section>}
   <div className="island-timer"><div className="row island-section-heading"><strong>Pomodoro{running?' · Running':''}</strong><div className="island-modes" role="group" aria-label="Timer mode"><button type="button" aria-pressed={timer.mode==='focus'} disabled={running} onClick={()=>{if(timer.mode!=='focus')switchMode('focus')}}>Focus 25m</button><button type="button" aria-pressed={timer.mode==='break'} disabled={running} onClick={()=>{if(timer.mode!=='break')switchMode('break')}}>Break 5m</button></div></div>
    <div className="row island-timer-row"><span className="island-time" aria-label="Time remaining">{timerLabel(left)}</span><div className="row"><button type="button" aria-label={timerAction+' timer'} className="island-action primary" onClick={toggleTimer}>{running?<Pause/>:<Play/>}{timerAction}</button><button type="button" aria-label="Reset timer" onClick={()=>switchMode(timer.mode)}><RotateCcw/></button></div></div>
    {complete&&<p role="status">{timer.mode==='focus'?'Focus session finished.':'Break finished.'}</p>}
   </div>
   {(stopwatchOpen||swActive)&&<section className="island-stopwatch" aria-label="Stopwatch">
    <div className="row island-section-heading"><strong>Stopwatch{swRunning?' · Live':''}</strong>{swLapMs!==null&&<span className="island-stopwatch-lap">Lap {formatStopwatch(swLapMs)}</span>}</div>
    <div className="row island-stopwatch-row"><span className="island-stopwatch-time" aria-label="Stopwatch elapsed">{formatStopwatch(swElapsed)}</span><div className="row"><button type="button" className="primary island-action" aria-label={swRunning?'Pause stopwatch':'Start stopwatch'} onClick={toggleStopwatch}>{swRunning?<Pause size={15}/>:<Play size={15}/>}{swRunning?'Pause':swElapsed>0?'Resume':'Start'}</button><button type="button" aria-label="Lap stopwatch" disabled={!swActive} onClick={()=>setSwLapMs(swElapsed)}><Flag size={15}/></button><button type="button" aria-label="Reset stopwatch" disabled={!swActive} onClick={resetStopwatch}><RotateCcw size={15}/></button></div></div>
   </section>}
   <div className="island-quick-row" role="group" aria-label="Quick actions">
    <button type="button" onClick={()=>{openPodWindow();setExpanded(false)}}><Headphones size={14} aria-hidden="true"/>Pod</button>
    <button type="button" aria-pressed={stopwatchOpen||swActive} onClick={()=>setStopwatchOpen(v=>!v)}><Timer size={14} aria-hidden="true"/>Stopwatch</button>
   </div>
   <section className="island-unsaved" aria-label="Unsaved files"><div className="row island-section-heading"><strong>Unsaved files</strong><span className="island-count">{rows.length}</span></div>
    {rows.length?<ul className="island-unsaved-list" role="list" aria-label="Unsaved draft list">{rows.map(row=>{
     const label=rowLabel(row),path=rowPath(row),discarding=discardingKey===row.key,busy=!discarding&&(row.saving||savingKey===row.key),actionBusy=!!savingKey||!!discardingKey
     return <li key={row.key} className="island-unsaved-row"><div className="island-unsaved-name" title={label}><strong>{row.name}</strong>{row.childName&&row.childName!==row.name&&<span>{row.childName}</span>}{path&&<small>{path}</small>}</div>
      <div className="island-unsaved-actions"><button type="button" aria-label={'Open '+label} disabled={!!discardingKey} onClick={()=>{focusOwner(row.ownerId);setExpanded(false)}}><ChevronRight aria-hidden="true"/>Open</button><button type="button" className="primary island-action" disabled={actionBusy||row.saving} aria-label={(busy?'Saving ':'Save ')+label} onClick={e=>void saveRow(row,e.currentTarget)}><Save aria-hidden="true"/>{busy?'Saving…':'Save'}</button>{row.record&&(discarding||canDiscardCollectionDraft(row.record))&&<button type="button" disabled={actionBusy||row.saving} aria-label={(discarding?'Discarding ':'Discard ')+label} onClick={e=>void discardRow(row,e.currentTarget)}>{discarding?'Discarding…':'Discard'}</button>}</div>
     </li>
    })}</ul>:<p>No unsaved files.</p>}
    {feedback&&<p role="status">{feedback}</p>}
   </section>
   <div className="island-quick-settings" role="group" aria-label="Island quick settings">
    <IslandFullscreenControl/>
    <button type="button" role="switch" aria-label="Idle animation" aria-checked={idleAnimation} className="island-idle-toggle" title="On enables cute robot reactions; app Reduce motion always pauses them." onClick={changeIdleAnimation}><span className="island-toggle-disc" aria-hidden="true"><Sparkles/></span><span className="island-toggle-label">Idle animation</span><span className="island-idle-toggle-state" aria-hidden="true">{idleAnimation?'On':'Off'}</span></button>
    {customPos&&<button type="button" className="island-reset-pos" onClick={resetIslandPos}><RotateCcw size={13} aria-hidden="true"/>Reset position</button>}
   </div>
  </section>}
  {running&&timer.mode==='break'&&<FocusBreakOverlay left={left} onStop={stopBreak}/>}
 </div>
})
