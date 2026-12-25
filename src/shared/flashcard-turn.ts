import {useLayoutEffect,useRef,useState,useSyncExternalStore} from 'react'
import {flashcardMotionAllowed,flashcardServerMotion,subscribeFlashcardMotion} from './flashcard-motion-preference'

/**
 * Two short transform-only halves around a single mounted face. Swap content
 * while edge-on rather than mounting both answers in the DOM or mirroring text.
 * The requested state remains with the caller; a new request cancels any stale
 * half-turn before it can publish the wrong face.
 */
export function useFlashcardTurn(requested:boolean,enabled:boolean){
 const [shown,setShown]=useState(requested&&enabled),motionAllowed=useSyncExternalStore(subscribeFlashcardMotion,flashcardMotionAllowed,flashcardServerMotion)
 const face=useRef<HTMLDivElement>(null),incoming=useRef(false)
 useLayoutEffect(()=>{
  const el=face.current,target=requested&&enabled
  const reduced=!motionAllowed||!flashcardMotionAllowed()
  if(!enabled||!el||reduced||typeof el.animate!=='function'){
   incoming.current=false
   if(shown!==target)setShown(target)
   return
  }
  const edge=target?'-90deg':'90deg',flat='perspective(900px) rotateY(0deg)'
  const entering='perspective(900px) rotateY('+edge+')'
  const outgoing='perspective(900px) rotateY('+(target?'90deg':'-90deg')+')'
  let active=true,animation:Animation|undefined
  try{
   if(shown!==target){
    incoming.current=false
    animation=el.animate([{transform:flat},{transform:outgoing}],{duration:144,easing:'ease-in',fill:'forwards'})
    animation.finished.then(()=>{
     if(!active)return
     incoming.current=true
     setShown(target)
    }).catch(()=>{})
   }else if(incoming.current){
    incoming.current=false
    animation=el.animate([{transform:entering},{transform:flat}],{duration:176,easing:'ease-out'})
   }
  }catch{
   incoming.current=false
   if(shown!==target)setShown(target)
  }
  return()=>{active=false;animation?.cancel()}
 },[requested,enabled,shown,motionAllowed])
 return {face,shown}
}
