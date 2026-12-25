import React,{useEffect,useRef,useState} from 'react'
import {Download,X} from 'lucide-react'
import {B,modal} from './common'
import {VisualExportSheet} from './visual-export-sheet'
import {get,type Entry} from '../storage/store'
import {runHtmlExport} from './html-export-action'
import type {CollectionExportRow} from './collection-export'

type Builder=(row:Entry,ctx:{signal:AbortSignal})=>Promise<CollectionExportRow>
/** Explicit full-file export. No draft save, browser/network request or page
 * selection; shared exporter takes an immutable all-saved-child snapshot. */
export function CollectionExportButton({ownerId,buildRow,individualNotes=false,compact=false}:{ownerId:string;buildRow:Builder;individualNotes?:boolean;compact?:boolean}){
 const sticky=get(ownerId)?.type==='stickies',concept=get(ownerId)?.type==='concepts',terms=get(ownerId)?.type==='deck'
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
 const choose=()=>individualNotes?modal('Export collection',close=><><p>Export every saved item in this file, including items outside the current search or page. Save or cancel unsaved changes before exporting.</p><div className="actions"><B label="Export PDF" on={()=>{close();void start('pdf')}}>{individualNotes?'Full file PDF (selectable)':sticky||concept||terms?'PDF (selectable)':'PDF'}</B>{individualNotes?<><B label="Export individual PDF ZIP" on={()=>{close();void start('notes-pdf-zip')}}>Individual PDF ZIP (selectable)</B><B label="Export PNG" on={()=>{close();void start('notes-zip')}}>Individual PNGs (.zip)</B><B label="Export full PNG" on={()=>{close();void start('png')}}>Full file PNG</B><B label="Print selectable PDF" on={()=>{close();void start('print')}}>Print selectable PDF</B></>:<B label="Export PNG" on={()=>{close();void start('png')}}>PNG</B>}{(concept||terms)&&<B label="Print selectable PDF" on={()=>{close();void start('print')}}>Print selectable PDF</B>}<B label="Export HTML" on={()=>{close();void start('html')}}>HTML (offline, read-only)</B></div>{(concept||terms)&&<p>PDF downloads preserve formatted, searchable/selectable text and safe clickable links. PNG remains an image.</p>}{sticky&&<p>PDF downloads directly with selectable text and the saved card appearance.</p>}{individualNotes&&<p>One ZIP with each saved note named separately. Very long notes use numbered PNG sheets or multiple PDF pages. PDF downloads use formatted, searchable/selectable text and safe clickable links. PNGs show links visually.</p>}</>):modal('Export collection',close=><VisualExportSheet scope="Every saved item in this file, including items outside search." details="Save or cancel unsaved changes first." canPrint={terms||concept} close={close} start={format=>void start(format)}/>,undefined,undefined,false,'notes-export-dialog')
 return <div className={'row flex-wrap'+(compact?' collection-export-compact-wrap':'')}>
  <B label={compact?'Export':'Export collection'} cls={compact?'collection-export-icon':''} disabled={busy} on={choose}><Download size={compact?18:16} aria-hidden="true"/>{!compact&&' Export'}</B>
  {busy&&<B label="Cancel export" on={()=>request.current?.abort()}><X size={16}/>Cancel</B>}
  {status&&<small role="status" className="muted">{status}</small>}
 </div>
}
