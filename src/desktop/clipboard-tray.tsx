import React,{useEffect,useId,useRef,useState,useSyncExternalStore} from 'react'
import {createPortal} from 'react-dom'
import {Clipboard,Copy,Image as ImageIcon,X} from 'lucide-react'
import {displayPath} from './collection-routing'
import {get,trashed} from '../storage/store'
import {clipboard,clearClipboard,currentClipboardDialog,currentFileDestination,currentPasteTarget,pasteFiles,pasteIntoEditor} from './clipboard'
import type {Clip} from './clipboard-session'
export default function ClipboardTray({activeKey}:{activeKey:string}){
 const rows=useSyncExternalStore(clipboard.subscribe,clipboard.snapshot,clipboard.snapshot)
 const [open,setOpen]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[,refresh]=useState(0)
 const panelId=useId(),trigger=useRef<HTMLButtonElement>(null),lock=useRef(false),live=useRef(true)
 useEffect(()=>{live.current=true;return()=>{live.current=false}},[])
 useEffect(()=>{if(!rows.length){setOpen(false);setMessage('');return}
  const update=()=>refresh(x=>x+1)
  window.addEventListener('study-clipboard-target',update);document.addEventListener('focusin',update)
  if(open)window.addEventListener('study-change',update)
  return()=>{window.removeEventListener('study-clipboard-target',update);document.removeEventListener('focusin',update);window.removeEventListener('study-change',update)}
 },[!!rows.length,open])
 useEffect(()=>{if(!rows.length)return;const token=requestAnimationFrame(()=>refresh(x=>x+1));return()=>cancelAnimationFrame(token)},[activeKey,!!rows.length])
 if(!rows.length)return null
 const dialog=currentClipboardDialog(),target=currentPasteTarget(),destination=currentFileDestination()
 // Native Term editor occupies the top layer. Put the same independent tray
 // inside that modal only, never into a blocked underlying window/dialog.
 if(dialog&&!target)return null
 const close=()=>{setOpen(false);trigger.current?.focus({preventScroll:true})}
 async function paste(clip:Clip){
  if(lock.current)return
  lock.current=true;setBusy(true);setMessage('')
  try{
   if(clip.kind==='files'){
    if(destination===undefined)throw Error('Open a destination folder.')
    await pasteFiles(clip.id,destination,()=>currentFileDestination()===destination)
    if(live.current)setMessage(clip.cut?'Moved.':'Pasted.')
   }else{
    if(!target)throw Error('Open an editable study file.')
    await pasteIntoEditor(clip.id,target)
    if(live.current)setMessage('Inserted into draft. Choose Save to keep it.')
   }
  }catch(e){if(live.current)setMessage(e instanceof Error?e.message:'Could not paste.')}
  finally{lock.current=false;if(live.current)setBusy(false)}
 }
 const view=<div className={'study-clipboard'+(dialog?' clipboard-in-dialog':'')} onKeyDown={e=>{if(e.key==='Escape'&&open){e.preventDefault();e.stopPropagation();close()}}}>
  <button ref={trigger} type="button" className="clipboard-trigger" aria-label="Study Clipboard" aria-expanded={open} aria-controls={panelId} title="Temporary clipboard" onClick={()=>setOpen(o=>!o)}><Clipboard aria-hidden="true"/><span>{rows.length}</span></button>
  {open&&<aside id={panelId} className="clipboard-tray" aria-label="Temporary clipboard">
   <header className="row"><strong>Clipboard</strong><div className="grow"/><button type="button" disabled={busy} onClick={()=>{clearClipboard();setOpen(false)}}>Clear all</button><button type="button" aria-label="Close clipboard" onClick={close}><X/></button></header>
   <p className="muted">Temporary · cleared when this page closes.</p>
   <div role="status" aria-live="polite">{message}</div>
   <ul>{rows.map(clip=>{
    const compatible=clip.kind==='files'||!target?.accepts||target.accepts.includes(clip.kind)
    const dest=clip.kind==='files'?destination!==undefined?destination?displayPath(destination):'Desktop':undefined:compatible?target?.label():undefined
    return <li key={clip.id}><div className="row"><span className="clipboard-kind">{clip.kind==='files'?<Copy/>:clip.kind==='image'?<ImageIcon/>:<Clipboard/>} {clip.kind==='files'?(clip.cut?'Cut':'Copied')+' '+clip.ids.length+' file(s)':clip.kind==='image'?'Image':'Text'}</span><div className="grow"/><button type="button" disabled={busy} aria-label="Remove clipboard item" onClick={()=>clipboard.remove(clip.id)}><X/></button></div>
    {clip.kind==='text'?<p className="clipboard-preview">{clip.text.slice(0,120)}{clip.text.length>120?'…':''}</p>:clip.kind==='image'?<p className="clipboard-preview">{clip.name}</p>:<details><summary>Source files ({clip.ids.length})</summary><ul>{clip.ids.map(id=><li key={id}>{get(id)&&!trashed(id)?displayPath(id):'Unavailable file'}</li>)}</ul></details>}
    <button type="button" className="clipboard-paste" disabled={busy||dest===undefined} onClick={()=>void paste(clip)}>{dest!==undefined?'Paste into '+dest:clip.kind==='files'?'Open destination folder':!compatible?'This editor accepts text only':'Open manual editor'}</button></li>
   })}</ul>
  </aside>}
 </div>
 return dialog?createPortal(view,dialog):view
}
