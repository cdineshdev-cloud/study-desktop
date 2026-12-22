import React,{useEffect,useState} from 'react'
import {offlinePreparation,offlinePreparationLabel} from './pwa'
export default function OfflinePreparationStatus(){
 const [state,setState]=useState(offlinePreparation)
 useEffect(()=>{const update=()=>setState(offlinePreparation());window.addEventListener('study-offline-status',update);update();return()=>window.removeEventListener('study-offline-status',update)},[])
 return <p className="muted" role="status">{offlinePreparationLabel(state)}</p>
}
