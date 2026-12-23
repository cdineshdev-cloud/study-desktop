import {saveCollectionItemWithProgress} from '../../shared/manual-save-progress'
import React,{useEffect,useRef,useState} from 'react'
import {type Entry,clean,fresh,get,trashed,isLinkableNote,stickyNoteMarker,markDraftPending,markDraftSaved,STICKY_LABEL,toast,title} from '../../storage/store'
import {modal,field} from '../../shared/common'
import {StickyFormat,colours} from './sticky-collection'
import {textOf,derivedTitle} from './sticky-text'
import {StickyLinkPicker} from './sticky-linked-picker'
type DraftLock={locked:boolean;dirty?:boolean;set?:(value:boolean)=>void}
function LinkedDraftFields({noteId,lock}:{noteId:string;lock:DraftLock}){
 const [destination,setDestination]=useState(''),[name,setName]=useState(''),[html,setHtml]=useState('<p></p>'),[color,setColor]=useState<typeof colours[number]>('yellow')
 const dirty=useRef(false),[busy,setBusy]=useState(lock.locked)
 useEffect(()=>{lock.set=setBusy;return()=>{delete lock.set}},[lock])
 const touch=()=>{if(lock.locked)return false;if(!dirty.current){dirty.current=true;lock.dirty=true;markDraftPending(noteId)}return true}
 // This modal owns a transient draft only. Closing it discards the draft;
 // it never writes on cleanup and the saved note itself is unchanged.
 useEffect(()=>()=>{if(dirty.current)markDraftSaved(noteId)},[noteId])
 return <div className="sticky-linked-dialog-fields">
  <StickyLinkPicker kind="stickies" notesOwnerId={get(noteId)?.parentId} currentFolder={get(get(noteId)?.parentId||'')?.parentId??get(noteId)?.parentId} name="destination" value={destination} required disabled={busy} onChange={id=>{if(touch())setDestination(id)}}/>
  <label>Title (optional)<input aria-label="Linked sticky title" name="name" maxLength={160} value={name} disabled={busy} onChange={e=>{if(touch())setName(e.target.value)}}/></label>
  <label>Colour<select name="colour" value={color} disabled={busy} onChange={e=>{if(touch())setColor(e.target.value as typeof colours[number])}}>{colours.map(c=><option key={c}>{c}</option>)}</select></label>
  <StickyFormat initial="<p></p>" disabled={busy} onChange={value=>{if(touch())setHtml(value)}}/>
  <input type="hidden" name="html" value={html}/>
 </div>
}
export function addLinkedStickyToSavedNote(note:Entry){
 if(!isLinkableNote(get(note.id))||trashed(note.id))throw Error('Open a saved note outside Trash first.')
 const lock:DraftLock={locked:false}
 modal('Add linked sticky',<><p className="muted">Linked to {title(note)}. Choose an existing sticky file. No new item is saved until Save sticky.</p><LinkedDraftFields noteId={note.id} lock={lock}/></>,'Save sticky',async form=>{
  lock.locked=true;lock.set?.(true)
  try{
  const destination=field(form,'destination'),owner=get(destination),current=get(note.id)
  if(!owner||owner.type!=='stickies'||trashed(owner.id))throw Error('Choose an existing sticky file outside Trash.')
  if(!isLinkableNote(current)||trashed(note.id))throw Error('The linked note is no longer available.')
  const html=clean(String(form.get('html')||'')),name=field(form,'name'),color=field(form,'colour')
  if(!textOf(html).trim())throw Error('Enter sticky text.')
  if(name.length>160)throw Error('Enter a shorter title.')
  await saveCollectionItemWithProgress({...fresh('note',owner.id,name||derivedTitle(html)),label:STICKY_LABEL,trick:stickyNoteMarker(note.id),html,color:colours.includes(color as typeof colours[number])?color:'yellow'},[])
  toast('Linked sticky saved.')
  }finally{lock.locked=false;lock.set?.(false)}
 },false,'',()=>!lock.locked&&(!lock.dirty||window.confirm('Discard this unsaved sticky draft?')))
}
