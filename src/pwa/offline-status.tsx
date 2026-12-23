import React,{useEffect,useState} from 'react'
import {offlinePreparation,offlinePreparationLabel} from './pwa'
function useOfflinePreparation(){
 const [state,setState]=useState(offlinePreparation)
 useEffect(()=>{const update=()=>setState(offlinePreparation());window.addEventListener('study-offline-status',update);update();return()=>window.removeEventListener('study-offline-status',update)},[])
 return state
}
export default function OfflinePreparationStatus(){
 const state=useOfflinePreparation()
 return <p className="muted" role="status">{offlinePreparationLabel(state)}</p>
}
export function OfflineUpdateCue({onOpen}:{onOpen:()=>void}){
 const state=useOfflinePreparation()
 return state==='update-waiting'?<button type="button" className="offline-update-cue" title={offlinePreparationLabel(state)} onClick={onOpen}>Update ready</button>:null
}
export function OfflineUpdateAnnouncement(){
 const state=useOfflinePreparation(),[message,setMessage]=useState('')
 useEffect(()=>{
  if(state!=='update-waiting'){setMessage('');return}
  setMessage('Update ready. Save your work, then close all Study Desktop tabs and reopen online.')
  const timeout=window.setTimeout(()=>setMessage(''),7000)
  return()=>window.clearTimeout(timeout)
 },[state])
 return <div className="offline-update-announcement" role="status" aria-live="polite">{message&&<span>{message}</span>}</div>
}
