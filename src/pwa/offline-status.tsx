import React,{useEffect,useState,useRef} from 'react'
import {offlinePreparation,offlinePreparationLabel,activeOfflineRevision,checkOfflineUpdate,verifiedWaitingRevision} from './pwa'
export function useOfflinePreparation(){
 const [state,setState]=useState(offlinePreparation)
 useEffect(()=>{const update=()=>setState(offlinePreparation());window.addEventListener('study-offline-status',update);update();return()=>window.removeEventListener('study-offline-status',update)},[])
 return state
}
export default function OfflinePreparationStatus({softwareUpdate=false,onRestart}:{softwareUpdate?:boolean,onRestart?:()=>void}){
 const state=useOfflinePreparation(),[revision,setRevision]=useState(activeOfflineRevision),[checking,setChecking]=useState(false),[message,setMessage]=useState(''),[waitingRevision,setWaitingRevision]=useState<string|undefined>(),live=useRef(true),running=useRef(false)
 useEffect(()=>{live.current=true;const update=()=>setRevision(activeOfflineRevision());window.addEventListener('study-offline-status',update);update();return()=>{live.current=false;window.removeEventListener('study-offline-status',update)}},[])
 const waiting=state==='update-waiting'
 useEffect(()=>{
  if(!softwareUpdate||!waiting){setWaitingRevision(undefined);return}
  let active=true,sequence=0
  const refresh=()=>{const request=++sequence;setWaitingRevision(undefined);void verifiedWaitingRevision().then(value=>{if(active&&request===sequence)setWaitingRevision(value)})}
  window.addEventListener('study-offline-status',refresh);refresh()
  return()=>{active=false;window.removeEventListener('study-offline-status',refresh)}
 },[softwareUpdate,waiting])
 const check=async()=>{
  if(running.current)return;running.current=true;setChecking(true);setMessage('Checking for updates…')
  try{const result=await checkOfflineUpdate();if(live.current)setMessage(result)}
  finally{running.current=false;if(live.current)setChecking(false)}
 }
 return <div className={softwareUpdate?'software-update-panel':undefined}>
  <p className="muted" role="status">{offlinePreparationLabel(state)}</p>
  <p className="muted">Active app version: {revision??'Not verified'}</p>
  {softwareUpdate&&waiting&&<p className="muted">Waiting app version: {waitingRevision??'Not verified yet'}</p>}
  {softwareUpdate&&<>
   <p>{waiting?'A new version is ready. Save and close all Study Desktop tabs and app windows, then reopen online.':'Check for a new version or restart the app.'}</p>
   <div className="row software-update-actions"><button type="button" disabled={checking||state==='unsupported'} onClick={()=>void check()}>Check for updates</button><button type="button" className="primary" disabled={checking||!waiting&&state!=='ready'} onClick={onRestart}>{waiting?'Finish update':'Restart'}</button></div>
   {message&&<p className="muted" role="status">{message}</p>}
  </>}
 </div>
}
export function OfflineUpdateCue({onOpen}:{onOpen:()=>void}){
 const state=useOfflinePreparation()
 return state==='update-waiting'?<button type="button" className="offline-update-cue" title={offlinePreparationLabel(state)} onClick={onOpen}>Update ready</button>:null
}
export function OfflineUpdateAnnouncement(){
 const state=useOfflinePreparation(),[message,setMessage]=useState('')
 useEffect(()=>{
  if(state!=='update-waiting'){setMessage('');return}
  setMessage('Update ready.')
  const timeout=window.setTimeout(()=>setMessage(''),7000)
  return()=>window.clearTimeout(timeout)
 },[state])
 return <div className="offline-update-announcement" role="status" aria-live="polite">{message&&<span>{message}</span>}</div>
}
