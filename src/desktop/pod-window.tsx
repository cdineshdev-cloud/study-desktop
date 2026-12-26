import {Download} from 'lucide-react'
import {useEffect,useRef,useState} from 'react'
import {sendPodCommand,setPodCommandSender,setPodPlaybackState,type PodPlaybackCommand,type PodPlaybackState} from './pod-playback'

export const STUDY_POD_PARENT='https://project-8bwkj.vercel.app'
export const POD_ORIGIN='https://dc-podcast-streaming-app-hygu.vercel.app'
export const POD_URL=POD_ORIGIN+'/embed/study-desktop'
export const POD_DOWNLOADS_URL=POD_ORIGIN+'/?view=downloads'
const SECONDS=30*24*60*60
const fields=['type','v','playing','loading','failed','hasTrack','title','canPrevious','canNext','canSeek','elapsedSeconds','durationSeconds']
const bools=['playing','loading','failed','hasTrack','canPrevious','canNext','canSeek']
export type PodMessage={kind:'ready'}|{kind:'state',state:PodPlaybackState}
/** The bridge accepts only fixed v1 data from the exact live iframe. No URL,
 * learner data, credentials, storage keys or arbitrary commands cross it. */
export function readPodMessage(event:Pick<MessageEvent,'origin'|'source'|'data'>,source:Window|null):PodMessage|null{
 if(!source||event.origin!==POD_ORIGIN||event.source!==source)return null
 const data=event.data
 if(!data||typeof data!=='object'||Array.isArray(data)||Object.getPrototypeOf(data)!==Object.prototype||data.v!==1)return null
 const shape=(keys:string[])=>Object.keys(data).length===keys.length&&keys.every(k=>Object.hasOwn(data,k))
 if(data.type==='study-desktop-pod-ready'&&shape(['type','v']))return {kind:'ready'}
 const seconds=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=SECONDS
 if(data.type!=='study-desktop-pod-state'||!shape(fields)||!bools.every(k=>typeof data[k]==='boolean')||
 typeof data.title!=='string'||data.title.length>320||Array.from(data.title).length>160||/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/.test(data.title)||
 !seconds(data.elapsedSeconds)||data.durationSeconds!==null&&(!seconds(data.durationSeconds)||data.durationSeconds<=0||data.elapsedSeconds>data.durationSeconds)||
 data.canSeek!==(data.durationSeconds!==null)||!data.hasTrack&&(data.playing||data.loading||data.failed||data.title!==''||data.canPrevious||data.canNext||data.canSeek||data.elapsedSeconds!==0))return null
 return {
  kind:'state',
  state:{
   playing:data.playing,loading:data.loading,failed:data.failed,hasTrack:data.hasTrack,
   title:data.title,canPrevious:data.canPrevious,canNext:data.canNext,canSeek:data.canSeek,
   elapsedSeconds:data.elapsedSeconds,durationSeconds:data.durationSeconds
  }
 }
}
export default function PodWindow({active}:{active:boolean}){
 const supported=window.location.origin===STUDY_POD_PARENT
 const [online,setOnline]=useState(navigator.onLine)
 const [attempt,retry]=useState(0)
 const [connection,setConnection]=useState<'connecting'|'connected'|'failed'>('connecting')
 const frame=useRef<HTMLIFrameElement>(null),onLoad=useRef<()=>void>(()=>{})
 useEffect(()=>{const update=()=>{setConnection('connecting');setOnline(navigator.onLine)};window.addEventListener('online',update);window.addEventListener('offline',update);return()=>{window.removeEventListener('online',update);window.removeEventListener('offline',update)}},[])
 useEffect(()=>{
  if(!supported||!online){setPodCommandSender(null);setPodPlaybackState(null);return}
  let stopped=false,ready=false,timer:ReturnType<typeof setInterval>|undefined,deadline:ReturnType<typeof setTimeout>|undefined
  const clear=()=>{clearInterval(timer);clearTimeout(deadline)}
  const postCommand=(command:PodPlaybackCommand)=>{
   const target=frame.current?.contentWindow
   if(!target||!ready)return
   if(command.action==='seek'){
    if(!Number.isFinite(command.seconds)||command.seconds<0||command.seconds>SECONDS)return
    target.postMessage({type:'study-desktop-pod-command',v:1,action:'seek',seconds:command.seconds},POD_ORIGIN)
   }else{
    target.postMessage({type:'study-desktop-pod-command',v:1,action:command.action},POD_ORIGIN)
   }
  }
  const hello=()=>frame.current?.contentWindow?.postMessage({type:'study-desktop-pod-hello',v:1},POD_ORIGIN)
  const begin=()=>{clear();ready=false;setPodCommandSender(null);setPodPlaybackState(null);setConnection('connecting');hello();timer=setInterval(hello,300);deadline=setTimeout(()=>{clear();if(!stopped&&!ready)setConnection('failed')},15000)}
  const receive=(event:MessageEvent)=>{
   if(stopped)return
   const message=readPodMessage(event,frame.current?.contentWindow??null)
   if(!message)return
   if(message.kind==='ready'){ready=true;clear();setPodCommandSender(postCommand);setConnection('connected')}
   else if(message.kind==='state'&&ready){setPodPlaybackState(message.state)}
  }
  window.addEventListener('message',receive);onLoad.current=begin;begin()
  return()=>{stopped=true;clear();setPodCommandSender(null);setPodPlaybackState(null);window.removeEventListener('message',receive);onLoad.current=()=>{}}
 },[supported,online,attempt])
 const available=supported&&online
 return <div className="pod-system-window" data-connected={available&&connection==='connected'}>
  <div className="pod-download-bar"><a href={POD_DOWNLOADS_URL} target="_blank" rel="noopener noreferrer" onClick={()=>sendPodCommand({action:'pause'})}><Download size={16} aria-hidden="true"/> Offline downloads <span className="pod-download-detail">(opens Pod)</span></a></div>
  {!available||connection!=='connected'?<div className="pod-system-message" role="status">
   {!supported?'Pod in Study Desktop is available on the primary Study Desktop site only.':!online?'Pod requires an internet connection.':connection==='failed'?'Pod could not connect.':'Connecting to Pod…'}
   {connection==='failed'&&available&&<button type="button" onClick={()=>{setConnection('connecting');retry(x=>x+1)}}>Retry</button>}
   {(!available||connection==='failed')&&<a href={POD_ORIGIN+'/'} target="_blank" rel="noopener noreferrer">Open Pod separately</a>}
  </div>:null}
  {available&&<iframe key={attempt} ref={frame} title="Pod listener" src={POD_URL} sandbox="allow-scripts allow-same-origin" allow="autoplay 'none'; camera 'none'; microphone 'none'; geolocation 'none'; payment 'none'; fullscreen 'none'; display-capture 'none'" referrerPolicy="no-referrer" tabIndex={active&&connection==='connected'?0:-1} onLoad={()=>onLoad.current()} style={{pointerEvents:active&&connection==='connected'?'auto':'none'}}/>}
 </div>
}
