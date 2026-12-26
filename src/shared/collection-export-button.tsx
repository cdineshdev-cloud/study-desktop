import React,{useEffect,useRef,useState} from 'react'
import {Download,X} from 'lucide-react'
import {B,modal} from './common'
import {VisualExportSheet} from './visual-export-sheet'
import {type Entry} from '../storage/store'
import {runHtmlExport} from './html-export-action'
import type {CollectionExportRow} from './collection-export'

type Builder=(row:Entry,ctx:{signal:AbortSignal})=>Promise<CollectionExportRow>
/** Explicit full-file export. No draft save, browser/network request or page
 * selection; shared exporter takes an immutable all-saved-child snapshot. */
export function CollectionExportButton({ownerId,buildRow,individualNotes=false,compact=false}:{ownerId:string;buildRow:Builder;individualNotes?:boolean;compact?:boolean}){
 const [busy,setBusy]=useState(false),[status,setStatus]=useState(''),request=useRef<AbortController|null>(null),active=useRef(true),ownerRef=useRef(ownerId);ownerRef.current=ownerId
 useEffect(()=>{active.current=true;setBusy(false);setStatus('');return()=>{active.current=false;request.current?.abort();request.current=null}},[ownerId])
 async function start(format:'pdf'|'png'|'notes-zip'|'notes-pdf-zip'|'print'|'html'){
  if(request.current||!active.current||ownerRef.current!==ownerId)return
  const controller=new AbortController();request.current=controller;setBusy(true);setStatus('Preparing all saved items…')
  try{
   if(format==='html'){
    const result=await runHtmlExport({kind:'collection',ownerId},{signal:controller.signal,onProgress:(done,total)=>{if(request.current===controller)setStatus('Preparing HTML '+done+' of '+total+'…')}})
    if(request.current===controller)setStatus('Read-only HTML download prepared · '+result.items+' saved items.')
    return
   }
   const {exportCollectionVisual,exportNotesPngZip,exportNotesPdfZip}=await import('./collection-export')
   controller.signal.throwIfAborted()
   const result=format==='notes-zip'||format==='notes-pdf-zip'?await (format==='notes-zip'?exportNotesPngZip:exportNotesPdfZip)(ownerId,{signal:controller.signal,onProgress:(done,total)=>{if(request.current===controller)setStatus('Preparing note '+done+' of '+total+'…')}}):await exportCollectionVisual(ownerId,format,{buildRow,signal:controller.signal})
   const warning=result&&'warnings' in result&&Array.isArray(result.warnings)?result.warnings.join(' '):''
   if(request.current===controller)setStatus((format==='pdf'?'PDF download prepared.':format==='print'?(individualNotes?'Print / Save as PDF opened.':'Print dialog opened.'):format==='notes-zip'?'Individual note PNG ZIP prepared.':format==='notes-pdf-zip'?'Individual selectable PDF ZIP prepared.':'PNG export prepared.')+(warning?' '+warning:''))
  }catch(error){if(request.current===controller)setStatus(controller.signal.aborted?'Export cancelled.':(error instanceof Error?error.message:String(error)))}
  finally{if(request.current===controller){request.current=null;setBusy(false)}}
 }
 const choose=()=>modal('Export collection',close=><VisualExportSheet scope="Every saved item in this file, including items outside search." details="Save or cancel unsaved changes first." close={close} start={format=>void start(format)}/>,undefined,undefined,false,'notes-export-dialog')
 return <div className={'row flex-wrap'+(compact?' collection-export-compact-wrap':'')}>
  <B label={compact?'Export':'Export collection'} cls={compact?'collection-export-icon':''} disabled={busy} on={choose}><Download size={compact?18:16} aria-hidden="true"/>{!compact&&' Export'}</B>
  {busy&&<B label="Cancel export" on={()=>request.current?.abort()}><X size={16}/>Cancel</B>}
  {status&&<small role="status" className="muted">{status}</small>}
 </div>
}
