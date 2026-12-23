import React,{useEffect,useState,useRef} from 'react'
import {offlinePreparation,offlinePreparationLabel,activeOfflineRevision,checkOfflineUpdate} from './pwa'
function useOfflinePreparation(){
 const [state,setState]=useState(offlinePreparation)
 useEffect(()=>{const update=()=>setState(offlinePreparation());window.addEventListener('study-offline-status',update);update();return()=>window.removeEventListener('study-offline-status',update)},[])
 return state
}
export default function OfflinePreparationStatus(){
 const state=useOfflinePreparation(),[revision,setRevision]=useState(activeOfflineRevision),[checking,setChecking]=useState(false),[message,setMessage]=useState(''),live=useRef(true)
 useEffect(()=>{live.current=true;const update=()=>setRevision(activeOfflineRevision());window.addEventListener('study-offline-status',update);update();return()=>{live.current=false;window.removeEventListener('study-offline-status',update)}},[])
 const check=async()=>{if(checking)return;setChecking(true);setMessage('Checking for updates…');try{const result=await checkOfflineUpdate();if(live.current)setMessage(result)}finally{if(live.current)setChecking(false)}}
 return <div><p className="muted" role="status">{offlinePreparationLabel(state)}</p><p className="muted">Active app version: {revision??'Not verified'}</p><button type="button" disabled={checking||state==='unsupported'} onClick={()=>void check()}>Check for updates</button>{message&&<p className="muted" role="status">{message}</p>}</div>
}
export function OfflineUpdateCue({onOpen}:{onOpen:()=>void}){
 const state=useOfflinePreparation()
 return state==='update-waiting'?<button type="button" className="offline-update-cue" title={offlinePreparationLabel(state)} onClick={onOpen}>Update ready</button>:null
}
export function OfflineUpdateAnnouncement(){
 const state=useOfflinePreparation(),[message,setMessage]=useState('')
 useEffect(()=>{
  if(state!=='update-waiting'){setMessage('');return}
  setMessage('Update ready. Save your work, then close all Study Desktop tabs and installed app windows, then reopen online.')
  const timeout=window.setTimeout(()=>setMessage(''),7000)
  return()=>window.clearTimeout(timeout)
 },[state])
 return <div className="offline-update-announcement" role="status" aria-live="polite">{message&&<span>{message}</span>}</div>
}
