import React,{useLayoutEffect,useRef} from 'react'
import {createPortal} from 'react-dom'
import {Square} from 'lucide-react'
import {timerLabel} from './focus-timer'

/** An app-local, native dialog makes the live workspace inert without
 * unmounting its windows/editors, requesting OS fullscreen, or saving drafts. */
export function FocusBreakOverlay({left,onStop}:{left:number,onStop:()=>void}){
 const dialog=useRef<HTMLDialogElement>(null),stop=useRef<HTMLButtonElement>(null),action=useRef(onStop)
 action.current=onStop
 useLayoutEffect(()=>{
  const el=dialog.current
  if(!el)return
  const previous=document.activeElement instanceof HTMLElement?document.activeElement:null
  // A background import/other already-running task may create a new native
  // dialog while the break is visible. Keep the break in the top layer,
  // leaving that dialog mounted and ready when the break ends.
  let restore=previous
  const present=()=>{el.showModal();stop.current?.focus({preventScroll:true})}
  try{present()}catch{action.current();return}
  const observer=new MutationObserver(records=>{
   const opened=records.some(record=>record.type==='attributes'&&record.target!==el&&record.target instanceof HTMLDialogElement&&record.target.open)
   if(!opened||!el.open)return
   const active=document.activeElement
   if(active instanceof HTMLElement&&!el.contains(active))restore=active
   el.close()
   try{present()}catch{action.current()}
  })
  observer.observe(document.body,{subtree:true,attributes:true,attributeFilter:['open']})
  const escape=(e:KeyboardEvent)=>{if(el.open&&e.key==='Escape'&&!e.isComposing){e.preventDefault();e.stopImmediatePropagation();action.current()}}
  const cancel=(e:Event)=>{e.preventDefault();action.current()}
  window.addEventListener('keydown',escape,true);el.addEventListener('cancel',cancel)
  return()=>{
   observer.disconnect();window.removeEventListener('keydown',escape,true);el.removeEventListener('cancel',cancel)
   if(el.open)el.close()
   const active=document.activeElement
   // Native dialog restores focus itself; use the saved target only if
   // nothing usable has obtained focus meanwhile.
   if(restore?.isConnected&&!restore.closest('[hidden],[inert]')&&!restore.matches(':disabled')&&(!active||active===document.body||active===document.documentElement||el.contains(active)))restore.focus({preventScroll:true})
  }
 },[])
 return createPortal(<dialog ref={dialog} className="focus-break-overlay" aria-label="Pomodoro break" data-private="" onContextMenu={e=>{e.preventDefault();e.stopPropagation()}}>
  <div className="focus-break-clock" role="timer" aria-label={'Break remaining '+timerLabel(left)}>{timerLabel(left)}</div>
  <button ref={stop} className="focus-break-stop" type="button" aria-label="Stop break" title="Stop break" onClick={onStop}><Square aria-hidden="true" fill="currentColor"/></button>
 </dialog>,document.body)
}
