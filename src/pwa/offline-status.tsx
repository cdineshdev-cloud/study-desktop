import React,{useEffect,useState,useRef} from 'react'
import {unsaved} from '../storage/store'
import {getCollectionDraftActionsSnapshot} from '../desktop/collection-routing'
import {draft} from '../shared/editor/drafts'
import {hasActiveOperations} from '../shared/operation-progress'
import {offlinePreparation,offlinePreparationLabel,activeOfflineRevision,checkOfflineUpdate,verifiedWaitingRevision,requestSafeOfflineReload} from './pwa'
function useOfflinePreparation(){
 const [state,setState]=useState(offlinePreparation)
 useEffect(()=>{const update=()=>setState(offlinePreparation());window.addEventListener('study-offline-status',update);update();return()=>window.removeEventListener('study-offline-status',update)},[])
 return state
}
export default function OfflinePreparationStatus({softwareUpdate=false}:{softwareUpdate?:boolean}){
 const state=useOfflinePreparation(),[revision,setRevision]=useState(activeOfflineRevision),[checking,setChecking]=useState(false),[message,setMessage]=useState(''),[waitingRevision,setWaitingRevision]=useState<string|undefined>(),[reloading,setReloading]=useState(false),live=useRef(true),running=useRef(false),panelRef=useRef<HTMLDivElement>(null)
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
 const localBlocker=()=>{
  if(unsaved()||draft.size||getCollectionDraftActionsSnapshot().length)return 'Unsaved changes exist. Save or Cancel your work explicitly before reloading.'
  if(document.querySelector('[data-attachment-busy]')||hasActiveOperations())return 'An attachment, backup, save or preparation is still running. Wait for it to finish.'
  if(document.querySelectorAll('dialog[open]').length!==1)return 'Close other dialogs and complete pending work first.'
 }
 const recovery=async()=>{
  try{const {currentRecoverySummaries}=await import('../recovery/notes-recovery')
   if((await currentRecoverySummaries()).length)return 'A recovery draft needs review. Restore or discard it explicitly before reloading.'
  }catch{return 'Recovery and workspace safety could not be verified. Keep your work open and check again.'}
 }
 const reload=async()=>{
  if(running.current)return
  running.current=true;setReloading(true);setMessage('Checking safe reload conditions…')
  try{const result=await requestSafeOfflineReload({blocked:localBlocker,recovery,isCurrent:()=>live.current&&!!panelRef.current?.closest('dialog[open][aria-label="Software Update"]')});if(live.current)setMessage(result)}
  catch{if(live.current)setMessage('A safe reload could not be verified. Your saved data has not been changed.')}
  finally{running.current=false;if(live.current)setReloading(false)}
 }
 return <div ref={panelRef} className={softwareUpdate?'software-update-panel':undefined}>
  <p className="muted" role="status">{offlinePreparationLabel(state)}</p>
  <p className="muted">Active app version: {revision??'Not verified'}</p>
  {softwareUpdate&&waiting&&<p className="muted">Waiting app version: {waitingRevision??'Not verified yet'}</p>}
  {softwareUpdate&&<>
   <p>{waiting?'A new version is waiting. Reloading this tab cannot guarantee safe activation. Save and close all Study Desktop tabs and app windows, then reopen online.':'Check for a new version, or reload the verified active version only after your work is saved.'}</p>
   <div className="row software-update-actions"><button type="button" disabled={checking||reloading||state==='unsupported'} onClick={()=>void check()}>Check for updates</button><button type="button" className="primary" disabled={checking||reloading||!waiting&&state!=='ready'} onClick={()=>void reload()}>{reloading?'Checking…':waiting?'Review safe reload':'Reload safely'}</button></div>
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
  setMessage('Update ready. Save your work, then close all Study Desktop tabs and installed app windows, then reopen online.')
  const timeout=window.setTimeout(()=>setMessage(''),7000)
  return()=>window.clearTimeout(timeout)
 },[state])
 return <div className="offline-update-announcement" role="status" aria-live="polite">{message&&<span>{message}</span>}</div>
}
