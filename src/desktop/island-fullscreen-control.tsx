import React,{useEffect,useId,useRef,useState,useSyncExternalStore} from 'react'
import {Maximize2,Minimize2} from 'lucide-react'

type FullscreenState='off'|'on'|'unavailable'|'other'
const snapshot=():FullscreenState=>{
 const root=document.documentElement
 if(document.fullscreenElement===root)return 'on'
 if(document.fullscreenElement)return 'other'
 return document.fullscreenEnabled===true&&typeof root.requestFullscreen==='function'&&typeof document.exitFullscreen==='function'?'off':'unavailable'
}
function subscribe(notify:()=>void){
 document.addEventListener('fullscreenchange',notify);document.addEventListener('fullscreenerror',notify)
 window.addEventListener('focus',notify);window.addEventListener('pageshow',notify)
 return()=>{document.removeEventListener('fullscreenchange',notify);document.removeEventListener('fullscreenerror',notify);window.removeEventListener('focus',notify);window.removeEventListener('pageshow',notify)}
}
/** Browser-controlled presentation only. No preferences, OS settings,
 * keyboard lock, auto-entry, fake fullscreen CSS or layout replacement. */
export function IslandFullscreenControl(){
 const state=useSyncExternalStore(subscribe,snapshot,()=> 'unavailable' as FullscreenState)
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),pending=useRef(false),live=useRef(true),messageId=useId()
 useEffect(()=>{live.current=true;return()=>{live.current=false}},[])
 const toggle=async(event:React.MouseEvent<HTMLButtonElement>)=>{
  // Explicit trusted button activation (mouse, touch or keyboard). Enter
  // directly in this event, before any asynchronous work consumes activation.
  if(!event.isTrusted||pending.current)return
  const actual=snapshot()
  if(actual!=='on'&&actual!=='off')return
  pending.current=true;setBusy(true);setError('')
  try{
   if(actual==='on')await document.exitFullscreen()
   else await document.documentElement.requestFullscreen({navigationUI:'hide'})
   if(snapshot()!==(actual==='on'?'off':'on'))throw Error('Fullscreen state did not change.')
  }catch{
   if(live.current)setError(actual==='on'?'Could not leave fullscreen. Use your browser’s exit control.':'Fullscreen was not allowed by this browser. Try again if your device supports it.')
  }finally{pending.current=false;if(live.current)setBusy(false)}
 }
 const available=state==='off'||state==='on'
 const message=error||(state==='unavailable'?'Fullscreen is not available in this browser.':state==='other'?'Leave the current fullscreen view first.':'')
 return <>
  <button type="button" role="switch" aria-label="Fullscreen" aria-checked={state==='on'} aria-describedby={message?messageId:undefined} className="island-idle-toggle island-fullscreen-toggle" title="Request browser fullscreen. Your device controls whether system bars can be hidden." disabled={!available||busy} onClick={event=>void toggle(event)}><span className="island-toggle-disc" aria-hidden="true">{state==='on'?<Minimize2/>:<Maximize2/>}</span><span className="island-toggle-label">Fullscreen</span><span className="island-idle-toggle-state" aria-hidden="true">{state==='on'?'On':'Off'}</span></button>
  {message&&<p id={messageId} role="status">{message}</p>}
 </>
}
