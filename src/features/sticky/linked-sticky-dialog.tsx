import React,{useEffect,useRef} from 'react'
import {type Entry} from '../../storage/store'
import {X} from 'lucide-react'
import {B,DialogOperationPill} from '../../shared/common'
import type {NestedStickyRecovery} from '../../recovery/notes-recovery'
import QueuedStickyEditor from './queued-sticky-editor'
export default function LinkedStickyDialog({note,ownerId,folder,draft,onChange,onSave,onCancel,onRequestClose,active,busy,status,error}:{note:Entry;ownerId:string;folder?:string;draft:NestedStickyRecovery;onChange:(draft:NestedStickyRecovery)=>void;onSave:()=>void;onCancel:()=>void;onRequestClose:()=>void;active:boolean;busy:boolean;status:string;error:string}){
 const el=useRef<HTMLDialogElement>(null)
 useEffect(()=>{const dialog=el.current!;if(active&&!dialog.open){dialog.showModal();dialog.querySelector<HTMLInputElement>('input')?.focus()}else if(!active&&dialog.open)dialog.close();return()=>{if(dialog.open)dialog.close()}},[active])
 return <dialog ref={el} aria-label="Add linked sticky" className="linked-sticky-dialog" data-operation-dialog="" onCancel={e=>{e.preventDefault();if(!busy)onRequestClose()}}>
  <div className="row justify-between mb-3 operation-dialog-header"><h2>Add linked sticky</h2><B label="Close dialog" disabled={busy} on={onRequestClose} cls="linked-sticky-close"><X size={22} aria-hidden="true"/></B><DialogOperationPill/></div>
  <QueuedStickyEditor noteId={note.id} notesOwnerId={ownerId} currentFolder={folder} draft={draft} onChange={onChange} onQueue={onSave} onCancel={onCancel} linkedOnly disabled={busy}/>
  {!busy&&status&&<p role="status">{status.startsWith("Recovery checkpoint kept")?"Draft protected · Unsaved":status.startsWith("Recovery checkpoint pending")?"Unsaved":status.startsWith("Recovery restored")?"Draft restored · Unsaved":status}</p>}{error&&<p role="alert">{error}</p>}
 </dialog>
}
