import React,{useEffect,useRef,useState} from 'react'
import {Download,X} from 'lucide-react'
import {B,modal} from './common'
import type {Entry} from '../storage/store'
import type {CollectionExportRow} from './collection-export'

type Builder=(row:Entry,ctx:{signal:AbortSignal})=>Promise<CollectionExportRow>
/** Explicit full-file export. No draft save, browser/network request or page
 * selection; shared exporter takes an immutable all-saved-child snapshot. */
export function CollectionExportButton({ownerId,buildRow}:{ownerId:string;buildRow:Builder}){
 const [busy,setBusy]=useState(false),[status,setStatus]=useState(''),request=useRef<AbortController|null>(null)
 useEffect(()=>{setBusy(false);setStatus('');return()=>{request.current?.abort();request.current=null}},[ownerId])
 async function start(format:'pdf'|'png'){
  if(request.current)return
  const controller=new AbortController();request.current=controller;setBusy(true);setStatus('Preparing all saved items…')
  try{
   const {exportCollectionVisual}=await import('./collection-export')
   controller.signal.throwIfAborted()
   await exportCollectionVisual(ownerId,format,{buildRow,signal:controller.signal})
   if(request.current===controller)setStatus(format==='pdf'?'Print / Save as PDF opened.':'PNG export prepared.')
  }catch(error){if(request.current===controller)setStatus(controller.signal.aborted?'Export cancelled.':(error instanceof Error?error.message:String(error)))}
  finally{if(request.current===controller){request.current=null;setBusy(false)}}
 }
 const choose=()=>modal('Export collection',close=><><p>Export every saved item in this file, including items outside the current search or page. Save or cancel unsaved changes before exporting.</p><div className="actions"><B label="Export PDF" on={()=>{close();void start('pdf')}}>PDF</B><B label="Export PNG" on={()=>{close();void start('png')}}>PNG</B></div></>)
 return <div className="row flex-wrap">
  <B label="Export collection" disabled={busy} on={choose}><Download size={16}/> Export</B>
  {busy&&<B label="Cancel export" on={()=>request.current?.abort()}><X size={16}/>Cancel</B>}
  {status&&<small role="status" className="muted">{status}</small>}
 </div>
}
