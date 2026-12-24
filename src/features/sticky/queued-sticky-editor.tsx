import React,{useState,useRef} from 'react'
import {type Entry,clean,fresh,get,trashed,stickyNoteMarker,STICKY_LABEL} from '../../storage/store'
import {StickyFormat} from './sticky-collection'
import {derivedTitle,textOf} from './sticky-text'
import {B} from '../../shared/common'
import {canonicalRecoveryEntry,type NestedStickyRecovery} from '../../recovery/notes-recovery'
export default function QueuedStickyEditor({noteId,currentFolder,notesOwnerId,onQueue,onCancel,draft,onChange,linkedOnly=false,disabled=false}:{noteId:string;currentFolder?:string;notesOwnerId?:string;onQueue:(entry:Entry)=>void;onCancel:()=>void;draft:NestedStickyRecovery;onChange:(draft:NestedStickyRecovery)=>void;linkedOnly?:boolean;disabled?:boolean}){
 const {name,html}=draft,[error,setError]=useState('')
 const current=useRef(draft);current.current=draft
 const update=(fields:Partial<NestedStickyRecovery>)=>{if(disabled)return;const next={...current.current,...fields};current.current=next;onChange(next)}
 function queue(){
  if(disabled)return
  const {destination,name,colour,html,destinationBase}=current.current
  const owner=get(destination),body=clean(html)
  if(destination&&(!owner||owner.type!=='stickies'||trashed(owner.id))){setError('Choose a sticky file outside Trash.');return}
  if(owner&&canonicalRecoveryEntry(owner)!==destinationBase){setError('The sticky file changed. Choose it again.');return}
  if(!textOf(body).trim()){setError('Enter sticky text.');return}
  onQueue({...fresh('note',owner?.id??'',name.trim()||derivedTitle(body)),label:STICKY_LABEL,trick:stickyNoteMarker(noteId),html:body,color:colour})
 }
 return <section aria-label={linkedOnly?"Linked sticky fields":"Queue linked sticky"} className="sticky-linked-dialog-fields">
  <label>Title (optional)<input aria-label={linkedOnly?"Linked sticky title":"Queued sticky title"} disabled={disabled} value={name} maxLength={160} onChange={e=>update({name:e.target.value})}/></label>
  <StickyFormat compact initial={html} disabled={disabled} onChange={value=>update({html:value})}/>
  <div className="row"><B label={linkedOnly?"Cancel":"Cancel queued sticky"} disabled={disabled} on={onCancel}>{linkedOnly?"Cancel":"Cancel sticky"}</B><B label={linkedOnly?"Save sticky":"Queue sticky"} disabled={disabled} cls="primary" on={queue}>{linkedOnly?"Save sticky":"Add to draft"}</B></div>
  {error&&<p role="alert">{error}</p>}
 </section>
}
