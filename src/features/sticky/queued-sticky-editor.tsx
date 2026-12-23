import React,{useState,useRef} from 'react'
import {type Entry,clean,fresh,get,trashed,stickyNoteMarker,STICKY_LABEL} from '../../storage/store'
import {StickyFormat,colours} from './sticky-collection'
import {StickyLinkPicker} from './sticky-linked-picker'
import {derivedTitle,textOf} from './sticky-text'
import {B} from '../../shared/common'
export default function QueuedStickyEditor({noteId,currentFolder,notesOwnerId,onQueue,onCancel}:{noteId:string;currentFolder?:string;notesOwnerId?:string;onQueue:(entry:Entry)=>void;onCancel:()=>void}){
 const [destination,setDestination]=useState(''),[name,setName]=useState(''),[colour,setColour]=useState<typeof colours[number]>('yellow'),[error,setError]=useState('')
 const html=useRef('<p></p>')
 function queue(){
  const owner=get(destination),body=clean(html.current)
  if(!owner||owner.type!=='stickies'||trashed(owner.id)){setError('Choose a sticky file outside Trash.');return}
  if(!textOf(body).trim()){setError('Enter sticky text.');return}
  onQueue({...fresh('note',owner.id,name.trim()||derivedTitle(body)),label:STICKY_LABEL,trick:stickyNoteMarker(noteId),html:body,color:colour})
 }
 return <section aria-label="Queue linked sticky" className="sticky-linked-dialog-fields">
  <p className="muted">This sticky is a draft until you Save the note.</p>
  <StickyLinkPicker kind="stickies" currentFolder={currentFolder} notesOwnerId={notesOwnerId} name="destination" value={destination} required disabled={false} onChange={setDestination}/>
  <label>Title (optional)<input aria-label="Queued sticky title" value={name} maxLength={160} onChange={e=>setName(e.target.value)}/></label>
  <label>Colour<select value={colour} onChange={e=>setColour(e.target.value as typeof colours[number])}>{colours.map(c=><option key={c}>{c}</option>)}</select></label>
  <StickyFormat initial="<p></p>" disabled={false} onChange={value=>{html.current=value}}/>
  <div className="row"><B label="Cancel queued sticky" on={onCancel}>Cancel sticky</B><B label="Queue sticky" cls="primary" on={queue}>Add to draft</B></div>
  {error&&<p role="alert">{error}</p>}
 </section>
}
