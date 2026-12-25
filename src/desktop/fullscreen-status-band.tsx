import React,{memo,useEffect,useMemo,useState,useSyncExternalStore} from 'react'
const isFullscreen=()=>document.fullscreenElement===document.documentElement
function subscribe(notify:()=>void){document.addEventListener('fullscreenchange',notify);return()=>document.removeEventListener('fullscreenchange',notify)}
/** Real device calendar/clock, not an imitation of OS battery/network data.
 * It updates independently of the desktop, only in visible root fullscreen. */
export default memo(function FullscreenStatusBand(){
 const active=useSyncExternalStore(subscribe,isFullscreen,()=>false)
 const [now,setNow]=useState(()=>new Date())
 // Intl captures the default timezone when a formatter is constructed.
 // An already-open device may change timezone (or its UTC offset) while
 // fullscreen; refresh only when the live offset changes, not each tick.
 const offset=now.getTimezoneOffset()
 const {dateFormat,timeFormat}=useMemo(()=>({
  dateFormat:new Intl.DateTimeFormat(undefined,{year:'numeric',month:'2-digit',day:'2-digit'}),
  timeFormat:new Intl.DateTimeFormat(undefined,{hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'})
 }),[offset])
 useEffect(()=>{
  if(!active)return
  let timer:ReturnType<typeof setTimeout>|undefined
  const tick=()=>{clearTimeout(timer);if(document.visibilityState==='hidden')return;const time=new Date();setNow(time);timer=setTimeout(tick,1000-time.getMilliseconds())}
  tick();document.addEventListener('visibilitychange',tick);window.addEventListener('focus',tick)
  return()=>{clearTimeout(timer);document.removeEventListener('visibilitychange',tick);window.removeEventListener('focus',tick)}
 },[active])
 if(!active)return null
 return <aside className="fullscreen-status-band" aria-label="Fullscreen date and time"><time className="fullscreen-status-date" dateTime={now.toISOString()}>{dateFormat.format(now)}</time><time className="fullscreen-status-clock" dateTime={now.toISOString()}>{timeFormat.format(now)}</time></aside>
})
