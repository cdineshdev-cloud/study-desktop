export type PodPlaybackState={
 /** Audio keeps its original state shape; YouTube is visibility-scoped. */
 source?:'youtube'
 playbackEpoch?:number
 playing:boolean
 loading:boolean
 failed:boolean
 hasTrack:boolean
 title:string
 canPrevious:boolean
 canNext:boolean
 canSeek:boolean
 elapsedSeconds:number
 durationSeconds:number|null
}

export type PodPlaybackCommand=
 |{action:'play'|'pause'|'previous'|'next'}
 |{action:'seek',seconds:number}

const listeners=new Set<()=>void>()
let current:PodPlaybackState|null=null
let sender:((command:PodPlaybackCommand)=>void)|null=null

const emit=()=>{for(const fn of listeners)fn()}

export function subscribePodPlayback(listener:()=>void){
 listeners.add(listener)
 return()=>{listeners.delete(listener)}
}

export function getPodPlayback():PodPlaybackState|null{return current}
export function getServerPodPlayback():PodPlaybackState|null{return null}

export function setPodPlaybackState(next:PodPlaybackState|null){
 const normalized=next&&next.hasTrack?next:null
 if(current===normalized)return
 if(current&&normalized&&
  current.source===normalized.source&&
  current.playbackEpoch===normalized.playbackEpoch&&
  current.playing===normalized.playing&&
  current.loading===normalized.loading&&
  current.failed===normalized.failed&&
  current.title===normalized.title&&
  current.canPrevious===normalized.canPrevious&&
  current.canNext===normalized.canNext&&
  current.canSeek===normalized.canSeek&&
  current.elapsedSeconds===normalized.elapsedSeconds&&
  current.durationSeconds===normalized.durationSeconds)return
 current=normalized
 emit()
}

export function setPodCommandSender(fn:((command:PodPlaybackCommand)=>void)|null){
 sender=fn
}

export function sendPodCommand(command:PodPlaybackCommand,expectedSource?:'audio'|'youtube',expectedEpoch?:number):boolean{
 if(!sender||expectedSource&&(!current||(current.source??'audio')!==expectedSource||expectedSource==='youtube'&&current.playbackEpoch!==expectedEpoch))return false
 sender(command)
 return true
}

export function openPodWindow(){
 window.dispatchEvent(new CustomEvent('study-open-pod'))
}

export function formatPodTime(seconds:number):string{
 const s=Math.max(0,Math.floor(Number.isFinite(seconds)?seconds:0))
 const h=Math.floor(s/3600),m=Math.floor((s%3600)/60),r=s%60
 const pad=(n:number)=>String(n).padStart(2,'0')
 return h>0?h+':'+pad(m)+':'+pad(r):m+':'+pad(r)
}
