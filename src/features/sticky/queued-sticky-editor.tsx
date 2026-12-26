import React,{useState,useRef,useEffect} from 'react'
import {type Entry,clean,fresh,get,trashed,stickyNoteMarker,STICKY_LABEL} from '../../storage/store'
import {StickyFormat} from './sticky-collection'
import {derivedTitle,textOf} from './sticky-text'
import {B} from '../../shared/common'
import {canonicalRecoveryEntry,type NestedStickyRecovery} from '../../recovery/notes-recovery'
export default function QueuedStickyEditor({noteId,currentFolder,notesOwnerId,onQueue,onCancel,draft,onChange,linkedOnly=false,disabled=false,focusOnOpen=false}:{noteId:string;currentFolder?:string;notesOwnerId?:string;onQueue:(entry:Entry)=>void;onCancel:()=>void;draft:NestedStickyRecovery;onChange:(draft:NestedStickyRecovery)=>void;linkedOnly?:boolean;disabled?:boolean;focusOnOpen?:boolean}){
 const {html}=draft,[error,setError]=useState('')
 const fields=useRef<HTMLElement>(null)
 useEffect(()=>{
  if(!focusOnOpen)return
  let frame=0,attempts=0
  const reveal=()=>{const section=fields.current,body=section?.querySelector<HTMLElement>('[aria-label="Sticky text"]');if(!section?.isConnected)return;if(body){section.scrollIntoView({block:'center',inline:'nearest'});body.focus({preventScroll:true})}else if(++attempts<12)frame=requestAnimationFrame(reveal);else section.scrollIntoView({block:'center',inline:'nearest'})}
  frame=requestAnimationFrame(reveal);return()=>cancelAnimationFrame(frame)
 },[focusOnOpen])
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
 return <section ref={fields} aria-label={linkedOnly?"Linked sticky fields":"Queue linked sticky"} className="sticky-linked-dialog-fields">

  <StickyFormat initial={html} disabled={disabled} onChange={value=>update({html:value})}/>
  <div className="row"><B label={linkedOnly?"Cancel":"Cancel queued sticky"} disabled={disabled} on={onCancel}>{linkedOnly?"Cancel":"Cancel sticky"}</B><B label={linkedOnly?"Save sticky":"Queue sticky"} disabled={disabled} cls="primary" on={queue}>{linkedOnly?"Save sticky":"Add to draft"}</B></div>
  {error&&<p role="alert">{error}</p>}
 </section>
}
