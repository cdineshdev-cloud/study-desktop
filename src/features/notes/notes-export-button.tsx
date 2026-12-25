import React,{useEffect,useRef,useState} from 'react'
import {Download,Printer,X} from 'lucide-react'
import {B,modal} from '../../shared/common'
import {get,trashed,linkedStickyRows,type Entry} from '../../storage/store'
import {runHtmlExport} from '../../shared/html-export-action'
import type {CollectionExportBuilder} from '../../shared/collection-export'
type Scope='note'|'book'|'individual'
type Format='pdf'|'png'|'html'
function ExportSheet({close,start}:{close:()=>void;start:(scope:Scope,format:Format|'print')=>void}){
 const [scope,setScope]=useState<Scope>('book'),[format,setFormat]=useState<Format>('pdf')
 const chooseScope=(next:Scope)=>{setScope(next);if(next==='individual'&&format==='html')setFormat('pdf')}
 return <div className="notes-export-sheet">
  <label className="notes-export-field"><span>Export</span><select aria-label="Export scope" value={scope} onChange={e=>chooseScope(e.currentTarget.value as Scope)}><option value="book">All Notes (Book)</option><option value="individual">Individual Files (ZIP)</option></select></label>
  <p className="notes-export-hint">{scope==='book'?'All saved notes in one continuous book.':'One named file per saved note, in a ZIP.'}</p>
  <label className="notes-export-field"><span>Format</span><select aria-label="Export format" value={format} onChange={e=>setFormat(e.currentTarget.value as Format)}><option value="pdf">PDF</option><option value="png">PNG</option>{scope!=='individual'&&<option value="html">HTML</option>}</select></label>
  <p className="notes-export-hint">{format==='pdf'?'Selectable text and clickable links.':format==='png'?'Crisp image; very long exports use numbered sheets.':'Offline, read-only document.'}</p>
  <p className="notes-export-hint">Saved content only, including linked notes and diagrams.</p>
  <div className="notes-export-footer"><B label="Print" disabled={scope==='individual'} cls="notes-export-print" on={()=>{close();start(scope,'print')}}><Printer size={16} aria-hidden="true"/> Print…</B><div className="notes-export-actions"><B label="Cancel" on={close}>Cancel</B><B label="Save export" cls="primary" on={()=>{close();start(scope,format)}}>Export</B></div></div>
 </div>
}
/** One explicit Save sheet for Notes; all actual export paths retain their existing snapshot guards. */
export function NotesExportButton({ownerId,note,buildRow,disabled=false}:{ownerId:string;note?:Entry;buildRow:CollectionExportBuilder;disabled?:boolean}){
 const [busy,setBusy]=useState(false),[status,setStatus]=useState(''),request=useRef<AbortController|null>(null),active=useRef(true),identity=useRef(note?.id),route=ownerId+'\0'+(note?.id??''),routeRef=useRef(route);identity.current=note?.id;routeRef.current=route
 useEffect(()=>{active.current=true;setBusy(false);setStatus('');return()=>{active.current=false;request.current?.abort();request.current=null}},[ownerId,note?.id])
 async function start(scope:Scope,format:Format|'print'){
  if(request.current||disabled||!active.current||routeRef.current!==route||(note?scope!=='note'||format==='print':scope==='note'))return
  const controller=new AbortController(),signal=controller.signal;request.current=controller;setBusy(true);setStatus('Preparing saved notes…')
  const valid=()=>active.current&&routeRef.current===route&&request.current===controller&&!signal.aborted
  try{
   if(format==='html'){
    if(scope==='individual'||scope==='note'&&!note)throw Error('Choose a valid export scope.')
    const result=await runHtmlExport(scope==='note'&&note?{kind:'item',row:note}:{kind:'collection',ownerId},{signal,onProgress:(done,total)=>{if(valid())setStatus('Preparing HTML '+done+' of '+total+'…')}})
    if(valid())setStatus('HTML download prepared · '+result.items+' saved items.');return
   }
   const mod=await import('../../shared/collection-export');signal.throwIfAborted()
   if(scope==='note'){
    if(!note)throw Error('The selected note is unavailable.')
    const linked=linkedStickyRows(note.id),current=()=>{const actual=linkedStickyRows(note.id);return valid()&&identity.current===note.id&&get(note.id)===note&&!trashed(note.id)&&actual.length===linked.length&&actual.every((x,i)=>x===linked[i])}
    const result=await mod.exportReadingNoteVisual(note,linked,format,current,signal)
    if(valid())setStatus(format==='print'?'Print dialog opened.':format==='pdf'?'PDF downloaded. Text is selectable and links are clickable.'+('warnings' in result&&Array.isArray(result.warnings)&&result.warnings.length?' '+result.warnings.join(' '):''):(result.pages>1?'PNG sheets ZIP downloaded.':'PNG downloaded.')+' Links are visual only.')
   }else if(scope==='individual'){
    if(format==='print')throw Error('Choose All Notes or This Note for printing.')
    const result=await (format==='pdf'?mod.exportNotesPdfZip:mod.exportNotesPngZip)(ownerId,{signal,onProgress:(done,total)=>{if(valid())setStatus('Preparing note '+done+' of '+total+'…')}})
    if(valid())setStatus((format==='pdf'?'Individual selectable PDF ZIP prepared.':'Individual note PNG ZIP prepared.')+(result.warnings.length?' '+result.warnings.join(' '):''))
   }else{
    const result=await mod.exportCollectionVisual(ownerId,format,{buildRow,signal})
    if(valid())setStatus((format==='print'?'Print dialog opened.':format==='pdf'?'PDF download prepared.':'PNG book export prepared.')+(result&&'warnings' in result&&Array.isArray(result.warnings)&&result.warnings.length?' '+result.warnings.join(' '):''))
   }
  }catch(error){if(active.current&&request.current===controller)setStatus(signal.aborted?'Export cancelled.':error instanceof Error?error.message:'Unable to export notes.')}
  finally{if(request.current===controller){request.current=null;setBusy(false)}}
 }
 const choose=()=>modal('Export Notes',close=><ExportSheet close={close} start={(scope,format)=>void start(scope,format)}/>,undefined,undefined,false,'notes-export-dialog')
 return <div className="notes-export-button">{note?<div className="row" role="group" aria-label="Export this note">{(['pdf','png','html'] as const).map(format=><B key={format} label={'Save as '+format.toUpperCase()} disabled={busy||disabled} on={()=>void start('note',format)}>{format.toUpperCase()}</B>)}</div>:<B label="Export" cls="collection-export-icon" disabled={busy||disabled} on={choose}><Download size={18} aria-hidden="true"/></B>}{busy&&<B label="Cancel export" on={()=>request.current?.abort()}><X size={16}/></B>}{status&&<small role="status" className="notes-export-status muted">{status}</small>}</div>
}
