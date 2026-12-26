import {currentSafeInsets} from './safe-area'
import {IslandIdleFace} from './island-idle-face'
import {IslandFullscreenControl} from './island-fullscreen-control'
import {FocusBreakOverlay} from '../features/focus/focus-break-overlay'
import React,{memo,useEffect,useLayoutEffect,useId,useRef,useState,useSyncExternalStore} from 'react'
import {Clock,Pause,Play,RotateCcw,Save,Download,Upload,Image,ChevronRight} from 'lucide-react'
import {subscribeOperationProgress,getOperationProgress,getServerOperationProgress,getOperationTasks,getServerOperationTasks,hasActiveOperations} from '../shared/operation-progress'
import {subscribeCollectionDraftActions,getCollectionDraftActionsSnapshot,saveCollectionDraft,discardCollectionDraft,canDiscardCollectionDraft,collectionDraftRevision,displayPath,type CollectionDraftAction} from './collection-routing'
import {draft,draftStatus,saveDraft} from '../shared/editor/drafts'
import {get,title,trashed} from '../storage/store'
import {FOCUS_TIMER_KEY,duration,normalizeTimer,advanceTimer,resetTimer,startTimer,pauseTimer,remainingTimer,timerLabel,type FocusTimer,type TimerMode} from '../features/focus/focus-timer'

type LegacyDraft={id:string,name:string,saving:boolean}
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
type IdleAnimationChoice='auto'|'on'|'off'
function loadIdleAnimation():IdleAnimationChoice{try{const value=localStorage.getItem(IDLE_ANIMATION_KEY);return value==='on'||value==='off'?value:'auto'}catch{return 'auto'}}
function loadTimer():FocusTimer{try{return normalizeTimer(JSON.parse(localStorage.getItem(FOCUS_TIMER_KEY)||'null'))}catch{return resetTimer()}}
const focusOwner=(ownerId:string)=>window.dispatchEvent(new CustomEvent('study-focus-collection-draft',{detail:{ownerId}}))
type Row={key:string,ownerId:string,name:string,childName?:string,saving:boolean,manual:boolean,record?:CollectionDraftAction}
const rowPath=(row:Row)=>{const entry=get(row.ownerId);return entry?.parentId?displayPath(entry.parentId):''}
const rowLabel=(row:Row)=>[row.name+(row.childName&&row.childName!==row.name?' · '+row.childName:''),rowPath(row)].filter(Boolean).join(' — ')
// Folder renames/moves can change the disambiguating path without changing
// a document's draft registration. Only these few dirty owners are scanned.
const subscribePaths=(notify:()=>void)=>{window.addEventListener('study-change',notify);return()=>window.removeEventListener('study-change',notify)}
const getPathSnapshot=()=>JSON.stringify([...getCollectionDraftActionsSnapshot().map(row=>row.ownerId),...getLegacy().map(row=>row.id)].map(id=>{const entry=get(id);return [id,entry?.parentId?displayPath(entry.parentId):'']}))
export default memo(function DynamicIsland({dockVisible=false}:{dockVisible?:boolean}={}){
 const progress=useSyncExternalStore(subscribeOperationProgress,getOperationProgress,getServerOperationProgress)
 const tasks=useSyncExternalStore(subscribeOperationProgress,getOperationTasks,getServerOperationTasks)
 const manual=useSyncExternalStore(subscribeCollectionDraftActions,getCollectionDraftActionsSnapshot,getCollectionDraftActionsSnapshot)
 const legacy=useSyncExternalStore(subscribeLegacy,getLegacy,()=>EMPTY_LEGACY)
 useSyncExternalStore(subscribePaths,getPathSnapshot,()=> '[]')
 const [timer,setTimer]=useState(loadTimer),[now,setNow]=useState(Date.now),[expanded,setExpanded]=useState(false),[savingKey,setSavingKey]=useState(''),[discardingKey,setDiscardingKey]=useState(''),[feedback,setFeedback]=useState(''),[idleChoice,setIdleChoice]=useState(loadIdleAnimation)
 const idleAnimation=idleChoice!=='off'
 const saveLock=useRef(false),live=useRef(true),host=useRef<HTMLDivElement>(null),trigger=useRef<HTMLButtonElement>(null),savedFocus=useRef<string|null>(null),panelId=useId()
 useEffect(()=>{live.current=true;return()=>{live.current=false}},[])
 const toastMeasureRef=useRef<(dockRect?:DOMRect)=>void>(()=>{})
 // Measure just the visible Dock's real height, before paint and on its
 // actual resize. The CSS safe-area/bottom offset then stays correct even
 // when only inset values change. This never changes workspace geometry.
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
  // The observer's measurement writes layout-affecting custom properties.
  // Deliver those updates on the next frame, outside resize delivery.
  let resizeFrame=0
  const scheduleMeasure=()=>{if(!resizeFrame)resizeFrame=requestAnimationFrame(()=>{resizeFrame=0;measure()})}
  const observer=typeof ResizeObserver==='function'?new ResizeObserver(scheduleMeasure):null;observer?.observe(shell)
  window.addEventListener('resize',measure);window.visualViewport?.addEventListener('resize',measure);window.visualViewport?.addEventListener('scroll',measure)
  return()=>{observer?.disconnect();if(resizeFrame)cancelAnimationFrame(resizeFrame);window.removeEventListener('resize',measure);window.visualViewport?.removeEventListener('resize',measure);window.visualViewport?.removeEventListener('scroll',measure);island.style.removeProperty('--island-dock-height')}
 },[dockVisible,expanded])
 
 // The shared toast remains a fixed aria-live status. Observe its real
 // rendered height without publishing a React state update on save/typing.
 // Expanded popovers make room only while a toast is visible; no app layout
 // changes and no extra timer, resize work or startup editor import.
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
   // Extremely short visual viewports cannot contain both interactive
   // popover and status. Only then collapse, retaining trigger focus.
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
  // An expanded panel's height depends on the toast measurement. It is
  // itself observed here; synchronously changing it from the callback can
  // cause a resize notification loop. Coalesce observer-only work per frame.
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
 // A successful save removes only its own row. Restore keyboard focus
 // if that disappearing row owned it, but never steal newer deliberate focus.
 useLayoutEffect(()=>{
  const previous=savedFocus.current
  if(!previous||rows.some(row=>row.key===previous))return
  savedFocus.current=null
  if(!expanded||document.activeElement!==document.body)return
  const first=host.current?.querySelector<HTMLButtonElement>('.island-unsaved-actions button:not(:disabled)')
  ;(first??trigger.current)?.focus({preventScroll:true})
 },[rows,expanded])
 const timerActive=running||complete||timer.remainingMs<duration(timer.mode)
 const idle=!progress&&!rows.length&&!timerActive
 const changeIdleAnimation=()=>{const next=idleAnimation?'off':'on';setIdleChoice(next);try{localStorage.setItem(IDLE_ANIMATION_KEY,next)}catch{/* UI still works without persistent browser storage */}}
 const timerAction=running?'Pause':timerActive&&!complete?'Resume':'Start'
 function toggleTimer(){const current=Date.now();setNow(current);setTimer(t=>t.deadline!==null?pauseTimer(t,current):startTimer(t,current))}
 function switchMode(mode:TimerMode){setNow(Date.now());setTimer(resetTimer(mode))}
 function stopBreak(){setNow(Date.now());setTimer(value=>value.mode==='break'?resetTimer():value)}
 async function saveRow(row:Row,button:HTMLButtonElement){
  if(saveLock.current||row.saving)return
  saveLock.current=true;setSavingKey(row.key);setFeedback('');if(document.activeElement===button)savedFocus.current=row.key
  try{
   // Raise the owning file WITHOUT altering its child route. Modal editor
   // may mount/reopen in the next animation frame before explicit Save.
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
   // Do not activate or remount another editor between confirmation and
   // discard; the registered callback rechecks the exact draft revision.
   const ok=await discardCollectionDraft(record,revision)
   if(!ok)savedFocus.current=null
   if(live.current)setFeedback(ok?'Unsaved changes discarded.':'This item changed or could not be discarded. Open it and review again.')
  }catch{savedFocus.current=null;if(live.current)setFeedback('Could not discard. Your draft is still pending.')}
  finally{saveLock.current=false;if(live.current)setDiscardingKey('')}
 }
 const operationLabel=progress?progress.kind==='import'?'Import':progress.kind==='export'?'Export':progress.kind==='save'?'Saving':progress.kind==='prepare'?'Preparing':'Compressing':null
 const measurableLabel=progress?.phase==='Exporting media'?'Media':progress?.phase==='Preparing backup records'?'Records':progress?.phase==='Reading and staging backup file'?'Reading':operationLabel
 const taskCount=tasks.length+(running?1:0)
 const operationText=progress?(progress.kind==='save'?(taskCount>1?'Saving…':'Saving · '+(progress.fileName||'file')):progress.kind==='prepare'?'Preparing · '+(progress.fileName||'highlights'):progress.percent===null?operationLabel+'…':measurableLabel+' '+Math.round(progress.percent)+'%'):''
 const compactText=progress?operationText:rows.length?rows.length+' unsaved':timerActive?(complete?'Done':timerLabel(left)):'Focus'
 const tinyText=progress?(progress.kind==='save'?'Save':progress.kind==='prepare'?'Prep':progress.percent===null?'…':Math.round(progress.percent)+'%'):rows.length?String(rows.length):timerActive?(complete?'Done':timerLabel(left)):''
 const activityAnnouncement=taskCount>1?taskCount+' active tasks':progress?.savingFiles?.length?'Saving '+progress.savingFiles.join(', '):progress?.preparingFiles?.length?'Preparing highlights: '+progress.preparingFiles.join(', '):progress?(progress.phase?operationLabel+': '+progress.phase:operationLabel||'Activity'):''
 const CompactIcon=progress?progress.kind==='import'?Upload:progress.kind==='export'?Download:progress.kind==='save'?Save:progress.kind==='prepare'?Clock:Image:rows.length?Save:Clock
 return <div ref={host} className={'dynamic-island'+(expanded?' expanded':'')+(idle?' idle':'')}>
  <span className="sr-only" role="status" aria-live="polite">{activityAnnouncement}</span>
  <button ref={trigger} type="button" className="island-pill" aria-label={'Dynamic Island: '+compactText+(taskCount>1?' · '+taskCount+' active tasks':'')} aria-expanded={expanded} aria-controls={panelId} title={activityAnnouncement||'Focus timer and activity'} onClick={()=>setExpanded(v=>!v)}>
   {idle&&!expanded&&idleAnimation?<IslandIdleFace explicitMotion={idleChoice==='on'}/>:<><CompactIcon size={15} aria-hidden="true"/><span className="island-summary">{compactText}</span>{tinyText&&<span className="island-tiny-summary" aria-hidden="true">{tinyText}</span>}{taskCount>1&&<span className="island-task-count" aria-hidden="true">{taskCount}</span>}</>}
  </button>
  {expanded&&<section id={panelId} className="island-panel" aria-label="Activity and focus timer">
   {tasks.length>0&&<section aria-label="Active operations"><strong>Active tasks ({taskCount})</strong>{tasks.map(task=><div key={task.id} className="island-operation island-task" role="status"><div className="row"><strong>{task.kind==='import'?'Import':task.kind==='export'?'Export':task.kind==='save'?'Saving':task.kind==='prepare'?'Preparing':'Compressing'}</strong><span>{task.percent===null?'Working…':task.percent+'%'}</span></div>
    {task.fileName&&<p>{task.fileName}</p>}<p>{task.phase}</p><progress aria-label={task.phase} max={100} value={task.percent===null?undefined:task.percent}/></div>)}</section>}
   <div className="island-timer"><div className="row island-section-heading"><strong>Pomodoro{running?' · Running':''}</strong><div className="island-modes" role="group" aria-label="Timer mode"><button type="button" aria-pressed={timer.mode==='focus'} disabled={running} onClick={()=>{if(timer.mode!=='focus')switchMode('focus')}}>Focus 25m</button><button type="button" aria-pressed={timer.mode==='break'} disabled={running} onClick={()=>{if(timer.mode!=='break')switchMode('break')}}>Break 5m</button></div></div>
    <div className="row island-timer-row"><span className="island-time" aria-label="Time remaining">{timerLabel(left)}</span><div className="row"><button type="button" aria-label={timerAction+' timer'} className="island-action primary" onClick={toggleTimer}>{running?<Pause/>:<Play/>}{timerAction}</button><button type="button" aria-label="Reset timer" onClick={()=>switchMode(timer.mode)}><RotateCcw/></button></div></div>
    {complete&&<p role="status">{timer.mode==='focus'?'Focus session finished.':'Break finished.'}</p>}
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
   <IslandFullscreenControl/>
   <button type="button" role="switch" aria-label="Idle animation" aria-checked={idleAnimation} className="island-idle-toggle" title="On enables cat reactions; app Reduce motion always pauses them." onClick={changeIdleAnimation}><span>Idle animation</span><span className="island-idle-toggle-state" aria-hidden="true">{idleAnimation?'On':'Off'}<span className="island-idle-switch"/></span></button>
  </section>}
  {running&&timer.mode==='break'&&<FocusBreakOverlay left={left} onStop={stopBreak}/>}
 </div>
})
