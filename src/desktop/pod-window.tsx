import {useEffect,useLayoutEffect,useRef,useState} from 'react'
import {getPodPlayback,setPodCommandSender,setPodPlaybackState,type PodPlaybackCommand,type PodPlaybackState} from './pod-playback'

export const STUDY_POD_PARENT='https://study-desktop-dc.vercel.app'
export const POD_ORIGIN='https://dc-podcast-streaming-app-hygu.vercel.app'
export const POD_URL=POD_ORIGIN+'/embed/study-desktop'
export const POD_DOWNLOADS_URL=POD_ORIGIN+'/?view=downloads'
const SECONDS=30*24*60*60
const fields=['type','v','playing','loading','failed','hasTrack','title','canPrevious','canNext','canSeek','elapsedSeconds','durationSeconds']
const videoFields=[...fields,'rate','rates','playbackEpoch']
const bools=['playing','loading','failed','hasTrack','canPrevious','canNext','canSeek']
export type PodMessage={kind:'ready'}|{kind:'state',state:PodPlaybackState}|{kind:'theme',theme:{bg:string,chrome:string,edge:string,ink:string}}
/** The bridge accepts only fixed v1 data from the exact live iframe. No URL,
 * learner data, credentials, storage keys or arbitrary commands cross it. */
export function readPodMessage(event:Pick<MessageEvent,'origin'|'source'|'data'>,source:Window|null):PodMessage|null{
 if(!source||event.origin!==POD_ORIGIN||event.source!==source)return null
 const data=event.data
 if(!data||typeof data!=='object'||Array.isArray(data)||Object.getPrototypeOf(data)!==Object.prototype||data.v!==1)return null
 const shape=(keys:string[])=>Object.keys(data).length===keys.length&&keys.every(k=>Object.hasOwn(data,k))
 if(data.type==='study-desktop-pod-ready'&&shape(['type','v']))return {kind:'ready'}
 if(data.type==='study-desktop-pod-theme'&&shape(['type','v','bg','chrome','edge','ink'])){
  const color=(v:unknown):v is string=>typeof v==='string'&&/^(?:#[0-9a-f]{3,8}|rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}(?:\s*,\s*(?:0|1|0?\.\d+))?\s*\))$/i.test(v)
  if(!color(data.bg)||!color(data.chrome)||!color(data.edge)||!color(data.ink))return null
  return {kind:'theme',theme:{bg:data.bg,chrome:data.chrome,edge:data.edge,ink:data.ink}}
 }
 const seconds=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=SECONDS
 const video=data.type==='study-desktop-pod-video-state'
 const validRate=(value:unknown):value is number=>typeof value==='number'&&Number.isFinite(value)&&value>=.25&&value<=4
 if(video&&(!shape(videoFields)||!Number.isInteger(data.playbackEpoch)||data.playbackEpoch<1||data.playbackEpoch>4294967295||!validRate(data.rate)||!Array.isArray(data.rates)||data.rates.length>16||!Array.from(data.rates).every(validRate)||new Set(data.rates).size!==data.rates.length||!data.hasTrack))return null
 if((!video&&(data.type!=='study-desktop-pod-state'||!shape(fields)))||!bools.every(k=>typeof data[k]==='boolean')||
 typeof data.title!=='string'||data.title.length>320||Array.from(data.title).length>160||/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/.test(data.title)||
 !seconds(data.elapsedSeconds)||data.durationSeconds!==null&&(!seconds(data.durationSeconds)||data.durationSeconds<=0||data.elapsedSeconds>data.durationSeconds)||
 data.canSeek!==(data.durationSeconds!==null)||!data.hasTrack&&(data.playing||data.loading||data.failed||data.title!==''||data.canPrevious||data.canNext||data.canSeek||data.elapsedSeconds!==0))return null
 return {
  kind:'state',
  state:{
   ...(video?{source:'youtube' as const,playbackEpoch:data.playbackEpoch}:{}),
   playing:data.playing,loading:data.loading,failed:data.failed,hasTrack:data.hasTrack,
   title:data.title,canPrevious:data.canPrevious,canNext:data.canNext,canSeek:data.canSeek,
   elapsedSeconds:data.elapsedSeconds,durationSeconds:data.durationSeconds
  }
 }
}
/** Video controls are offered only for a connected, foreground Pod window
 * with a substantially visible host frame. Pod itself additionally checks
 * the real video viewport, document visibility and official player readiness. */
export function canExposePodVideo(active:boolean,frame:HTMLIFrameElement|null){
 if(!active||document.visibilityState!=='visible'||!frame?.isConnected||frame.closest('[hidden]'))return false
 const rect=frame.getBoundingClientRect(),width=Math.min(rect.right,innerWidth)-Math.max(rect.left,0),height=Math.min(rect.bottom,innerHeight)-Math.max(rect.top,0)
 return rect.width>=200&&rect.height>=200&&width>=200&&height>=200&&width*height>=rect.width*rect.height*.5
}
export default function PodWindow({active,pip=false}:{active:boolean;pip?:boolean}){
 const supported=window.location.origin===STUDY_POD_PARENT
 const [online,setOnline]=useState(navigator.onLine)
 const [attempt,retry]=useState(0)
 const [connection,setConnection]=useState<'connecting'|'connected'|'failed'>('connecting')
 const frame=useRef<HTMLIFrameElement>(null),onLoad=useRef<()=>void>(()=>{}),activeRef=useRef(active),pipRef=useRef(pip),intersectionRef=useRef(true),parkedRef=useRef(false),wasVisible=useRef(false),resyncRef=useRef<()=>void>(()=>{})
 const videoVisible=()=>!parkedRef.current&&(intersectionRef.current||!!frame.current&&document.fullscreenElement===frame.current)&&canExposePodVideo(activeRef.current,frame.current)
 const clearVideo=()=>{
  const state=getPodPlayback()
  if(state?.source!=='youtube')return
  // Source-specific pause cannot inadvertently pause Pod audio or a newer
  // video; the child still enforces its own actual viewport visibility.
  if(state.playing||state.loading)frame.current?.contentWindow?.postMessage({type:'study-desktop-pod-video-command',v:1,playbackEpoch:state.playbackEpoch,action:'pause'},POD_ORIGIN)
  setPodPlaybackState(null)
 }
 // Resize/intersection notifications run after React's restore commit. If
 // a valid video report arrives in that gap, it is deliberately refused;
 // once geometry is eligible, request a fresh authoritative child snapshot.
 const clearHiddenVideo=()=>{
  const visible=videoVisible(),previous=wasVisible.current
  wasVisible.current=visible
  if(!visible)clearVideo()
  else if(!previous)resyncRef.current()
 }

 useLayoutEffect(()=>{activeRef.current=active;clearHiddenVideo()},[active])
 useEffect(()=>{
  pipRef.current=pip
  frame.current?.contentWindow?.postMessage({type:'study-desktop-pod-pip',v:1,active:pip},POD_ORIGIN)
 },[pip])
 useEffect(()=>{
  const hide=()=>{parkedRef.current=true;clearHiddenVideo()}
  const show=()=>{parkedRef.current=false;clearHiddenVideo()}
  document.addEventListener('visibilitychange',clearHiddenVideo);document.addEventListener('fullscreenchange',clearHiddenVideo)
  window.addEventListener('pagehide',hide);window.addEventListener('pageshow',show);window.addEventListener('resize',clearHiddenVideo)
  return()=>{document.removeEventListener('visibilitychange',clearHiddenVideo);document.removeEventListener('fullscreenchange',clearHiddenVideo);window.removeEventListener('pagehide',hide);window.removeEventListener('pageshow',show);window.removeEventListener('resize',clearHiddenVideo)}
 },[])
 useEffect(()=>{const update=()=>{setOnline(navigator.onLine)};window.addEventListener('online',update);window.addEventListener('offline',update);return()=>{window.removeEventListener('online',update);window.removeEventListener('offline',update)}},[])
 useEffect(()=>{
  if(!supported){setPodCommandSender(null);setPodPlaybackState(null);return}
  let stopped=false,ready=false,timer:ReturnType<typeof setInterval>|undefined,deadline:ReturnType<typeof setTimeout>|undefined
  const clear=()=>{clearInterval(timer);clearTimeout(deadline)}
  const postCommand=(command:PodPlaybackCommand)=>{
   const target=frame.current?.contentWindow
   if(!target||!ready)return
   const state=getPodPlayback()
   // The current source is authoritative. A stale Island button cannot start
   // hidden video after the visible state has been cleared.
   if(state?.source==='youtube'&&!videoVisible()){clearVideo();return}
   const envelope=state?.source==='youtube'?{type:'study-desktop-pod-video-command',v:1,playbackEpoch:state.playbackEpoch}:{type:'study-desktop-pod-command',v:1}
   if(command.action==='seek'){
    if(!Number.isFinite(command.seconds)||command.seconds<0||command.seconds>SECONDS)return
    target.postMessage({...envelope,action:'seek',seconds:command.seconds},POD_ORIGIN)
   }else{
    target.postMessage({...envelope,action:command.action},POD_ORIGIN)
   }
  }
  const hello=()=>frame.current?.contentWindow?.postMessage({type:'study-desktop-pod-hello',v:1},POD_ORIGIN)
  resyncRef.current=()=>{if(!stopped&&ready)hello()}
  const begin=()=>{clear();ready=false;wasVisible.current=false;setPodCommandSender(null);setPodPlaybackState(null);setConnection('connecting');hello();timer=setInterval(hello,300);deadline=setTimeout(()=>{clear();if(!stopped&&!ready)setConnection('failed')},15000)}
  const receive=(event:MessageEvent)=>{
   if(stopped)return
   const message=readPodMessage(event,frame.current?.contentWindow??null)
   if(!message)return
   if(message.kind==='ready'){ready=true;wasVisible.current=videoVisible();clear();setPodCommandSender(postCommand);setConnection('connected');frame.current?.contentWindow?.postMessage({type:'study-desktop-pod-pip',v:1,active:pipRef.current},POD_ORIGIN)}
   else if(message.kind==='theme'){
    const win=frame.current?.closest<HTMLElement>('.window')
    if(win){
     win.style.setProperty('--pod-bg',message.theme.bg)
     win.style.setProperty('--pod-chrome',message.theme.chrome)
     win.style.setProperty('--pod-edge',message.theme.edge)
     win.style.setProperty('--pod-ink',message.theme.ink)
    }
   }
   else if(message.kind==='state'&&ready){
    if(message.state.source==='youtube'&&!videoVisible()){wasVisible.current=false;clearVideo();return}
    setPodPlaybackState(message.state)
   }
  }
  intersectionRef.current=true
  const resize=typeof ResizeObserver==='undefined'?null:new ResizeObserver(clearHiddenVideo)
  const intersection=typeof IntersectionObserver==='undefined'?null:new IntersectionObserver(entries=>{
   intersectionRef.current=!entries.some(entry=>entry.intersectionRatio<.5)
   clearHiddenVideo()
  },{threshold:[0,.5,1]})
  if(frame.current){resize?.observe(frame.current);intersection?.observe(frame.current)}
  window.addEventListener('message',receive);onLoad.current=begin;begin()
  return()=>{resize?.disconnect();intersection?.disconnect();stopped=true;clear();setPodCommandSender(null);setPodPlaybackState(null);window.removeEventListener('message',receive);onLoad.current=()=>{};resyncRef.current=()=>{};wasVisible.current=false}
 },[supported,attempt])
 const available=supported
 return <div className="pod-system-window" data-connected={available&&connection==='connected'}>
  {!available||connection!=='connected'?<div className="pod-system-message" role="status">
   {!supported?'Pod in Study Desktop is available on the primary Study Desktop site only.':connection==='failed'?!online?'Pod could not open offline. Open saved downloads in standalone Pod or reconnect.':'Pod could not connect.':!online?'Opening Pod offline…':'Connecting to Pod…'}
   {connection==='failed'&&available&&<button type="button" onClick={()=>{setConnection('connecting');retry(x=>x+1)}}>Retry</button>}
   {(!available||connection==='failed')&&<a href={POD_ORIGIN+'/'} target="_blank" rel="noopener noreferrer">Open Pod separately</a>}
  </div>:null}
  {available&&<iframe key={attempt} ref={frame} title="Pod listener" src={POD_URL} sandbox="allow-scripts allow-same-origin" allow="autoplay 'none'; camera 'none'; microphone 'none'; geolocation 'none'; payment 'none'; fullscreen https://dc-podcast-streaming-app-hygu.vercel.app; display-capture 'none'" allowFullScreen referrerPolicy="no-referrer" tabIndex={active&&connection==='connected'?0:-1} onLoad={()=>onLoad.current()} style={{pointerEvents:active&&connection==='connected'?'auto':'none'}}/>}
 </div>
}
