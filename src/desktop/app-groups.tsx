import React,{useEffect,useRef,useState} from 'react'
import {Grid2X2,Pencil,Trash2,AlertCircle,Check,X} from 'lucide-react'
import {Icon,modal} from '../shared/common'
import {get,trashed,toast,type Entry} from '../storage/store'
import {displayFileName,displayPath,resolveWindowTarget} from './collection-routing'
import SystemAppIcon,{type SystemAppKind} from './system-app-icon'
import {
 APP_GROUP_LIMIT,
 appGroupEvent,
 appGroupScope,
 changeAppGroups,
 clampGroupPos,
 ensureDefaultSystemGroup,
 hydrateAppGroupsFromBackup,
 moveAppGroupPosition,
 readAppGroups,
 readGroupLayout,
 removeItemFromAppGroup,
 validGroupParent,
 type AppGroup,
 type GroupShortcut
} from './app-groups-state'

type Launchers={onOpen:(id:string)=>void;systems:Partial<Record<SystemAppKind,()=>void>>}
type Target={key:GroupShortcut;label:string;entry?:Entry;system?:SystemAppKind;open?:()=>void;path?:string}

function resolve(key:GroupShortcut,launchers:Launchers):Target{
 if(key.startsWith('system:')){const system=key.slice(7) as SystemAppKind;return {key,label:system==='Flowchart Documentation'?'Flowchart Docs':system,system,open:launchers.systems[system]}}
 const id=key.slice(5),entry=get(id),live=entry&&!trashed(id)&&resolveWindowTarget(id)
 return {key,label:entry?displayFileName(entry):'Unavailable item',entry:live?entry:undefined,open:live?()=>launchers.onOpen(id):undefined,path:entry?displayPath(id):undefined}
}
const systemAvailable=(launchers:Launchers)=>(name:string)=>!!launchers.systems[name as SystemAppKind]
function Artwork({target}:{target:Target}){
 return <span className="app-group-shortcut-art" aria-hidden="true">{target.entry?<Icon x={target.entry}/>:target.system?<SystemAppIcon kind={target.system}/>:<AlertCircle/>}</span>
}
function useGroupRevision(){
 const [,revision]=useState(0)
 useEffect(()=>{
  const refresh=()=>revision(n=>n+1)
  window.addEventListener(appGroupEvent,refresh)
  window.addEventListener('study-change',refresh)
  window.addEventListener('storage',refresh)
  return()=>{
   window.removeEventListener(appGroupEvent,refresh)
   window.removeEventListener('study-change',refresh)
   window.removeEventListener('storage',refresh)
  }
 },[])
}

/** Minimal empty App Group creator: asks only for a name, then drag & drop items right in. */
function EmptyGroupCreator({scope,parentId,onDone,onCancel}:{scope:string;parentId:string;onDone:()=>void;onCancel:()=>void}){
 const [name,setName]=useState(''),[error,setError]=useState('')
 const create=()=>{
  try{
   if(!validGroupParent(parentId))throw Error('This folder is no longer available.')
   const label=name.trim()
   if(!label)throw Error('Enter an App Group name.')
   const id=crypto.randomUUID()
   changeAppGroups(scope,current=>{
    if(current.length>=APP_GROUP_LIMIT)throw Error(`Create up to ${APP_GROUP_LIMIT} App Groups.`)
    if(current.some(g=>g.parentId===parentId&&g.name.normalize().toLocaleLowerCase()===label.normalize().toLocaleLowerCase()))throw Error('An App Group already has this name.')
    const count=current.filter(g=>g.parentId===parentId).length
    return [...current,{id,name:label,parentId,shortcuts:[],...(parentId===''?{pos:clampGroupPos({x:14+(count%4)*96,y:14+Math.floor(count/4)*104})}:{})}]
   })
   toast(`Created empty group "${label}" — drag apps or files inside`)
   onDone()
  }catch(e){setError(e instanceof Error?e.message:'App Group could not be created.')}
 }
 return <section className="app-group-editor" aria-label="New App Group">
  <label>Name<input aria-label="App Group name" value={name} maxLength={64} autoFocus autoComplete="off" placeholder="e.g. Study Apps" onChange={e=>setName(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();create()}}}/></label>
  <p className="muted">Creates an empty group. Drag any app or file onto it to move inside.</p>
  {error&&<p role="alert" className="delete">{error}</p>}
  <div className="actions"><button type="button" onClick={onCancel}>Cancel</button><button type="button" className="primary" onClick={create}>Create</button></div>
 </section>
}

/** Streamlined App Group popup: group name + Pencil inline rename + Trash safe delete (restores all items outside FIRST). */
function GroupContent({scope,id,launchers,close}:{scope:string;id:string;launchers:Launchers;close:()=>void}){
 const [renaming,setRenaming]=useState(false),[draftName,setDraftName]=useState(''),[confirmDelete,setConfirmDelete]=useState(false),[error,setError]=useState('')
 useGroupRevision()
 let group:AppGroup|undefined
 try{group=readAppGroups(scope).find(g=>g.id===id)}catch(e){return <p role="alert">{(e as Error).message}</p>}
 if(!group||!validGroupParent(group.parentId))return <p role="status">This App Group is no longer available.</p>
 const projected=readGroupLayout(systemAvailable(launchers),scope).groups.find(g=>g.id===id)??group

 const commitRename=()=>{
  try{
   const label=draftName.trim()
   if(!label)throw Error('Enter a name.')
   changeAppGroups(scope,groups=>{
    if(groups.some(g=>g.id!==id&&g.parentId===group!.parentId&&g.name.normalize().toLocaleLowerCase()===label.normalize().toLocaleLowerCase()))throw Error('An App Group already has this name.')
    return groups.map(g=>g.id===id?{...g,name:label}:g)
   })
   setRenaming(false);setError('')
  }catch(e){setError(e instanceof Error?e.message:'Could not rename group.')}
 }

 const safeDelete=()=>{
  try{
   // First release every owned file/app back out to Desktop/parent folder, THEN remove the group record.
   const count=projected.shortcuts.length
   changeAppGroups(scope,groups=>{
    const layout=readGroupLayout(systemAvailable(launchers),scope)
    const owned=new Set([...layout.owners].filter(([,owner])=>owner===id).map(([key])=>key))
    const released=groups.map(g=>g.id===id?{...g,shortcuts:[]}:{...g,shortcuts:g.shortcuts.filter(k=>!owned.has(k))})
    return released.filter(g=>g.id!==id)
   })
   toast(count?`Restored ${count} ${count===1?'item':'items'} back outside and deleted "${group!.name}"`:`Deleted "${group!.name}"`)
   close()
  }catch(e){setError(e instanceof Error?e.message:'Could not delete group.')}
 }

 return <section className="app-group-content" aria-label={group.name}>
  <header className="app-group-inline-header">
   {renaming?<div className="app-group-rename-form">
    <input aria-label="App Group name" value={draftName} maxLength={64} autoFocus onChange={e=>setDraftName(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();e.stopPropagation();commitRename()}else if(e.key==='Escape'){e.stopPropagation();setRenaming(false);setError('')}}}/>
    <button type="button" className="app-group-icon-btn primary" aria-label="Save name" title="Save name" onClick={commitRename}><Check size={16}/></button>
    <button type="button" className="app-group-icon-btn" aria-label="Cancel rename" title="Cancel" onClick={()=>{setRenaming(false);setError('')}}><X size={16}/></button>
   </div>:<>
    <h3 className="app-group-title">{group.name}</h3>
    <div className="app-group-head-actions">
     <button type="button" className="app-group-icon-btn" aria-label="Rename group" title="Rename" onClick={()=>{setDraftName(group!.name);setConfirmDelete(false);setRenaming(true);setError('')}}><Pencil size={15}/></button>
     <button type="button" className="app-group-icon-btn danger" aria-label="Delete group" title="Delete group" onClick={()=>{setConfirmDelete(v=>!v);setRenaming(false);setError('')}}><Trash2 size={15}/></button>
     <button type="button" className="app-group-icon-btn" aria-label="Close dialog" title="Close" onClick={close}><X size={16}/></button>
    </div>
   </>}
  </header>

  {confirmDelete?<div className="app-group-delete-confirm">
   <p>{projected.shortcuts.length?`All ${projected.shortcuts.length} items inside will move back outside first. Zero data will be lost.`:'Delete this empty group?'}</p>
   <div className="actions"><button type="button" onClick={()=>setConfirmDelete(false)}>Cancel</button><button type="button" className="danger" onClick={safeDelete}>Delete</button></div>
  </div>:<div className="app-group-launch-grid" role="group" aria-label="Grouped items">
   {!projected.shortcuts.length&&<p className="muted app-group-empty-msg">Empty — drag any app or file here to move it inside.</p>}
   {projected.shortcuts.map(key=>{
    const t=resolve(key,launchers)
    return <div key={key} className="app-group-item-cell">
     <button type="button" className="app-group-item-open" disabled={!t.open} aria-label={t.open?'Open '+t.label:'Unavailable: '+t.label} title={t.path??t.label} onClick={()=>{const current=resolve(key,launchers);if(!current.open){toast('This item is unavailable.');return}close();current.open()}}>
      <Artwork target={t}/><span>{t.label}</span>{!t.open&&<small>Unavailable</small>}
     </button>
     <button type="button" className="app-group-item-out" aria-label={`Move ${t.label} outside`} title="Move back outside" onClick={e=>{e.stopPropagation();try{removeItemFromAppGroup(scope,id,key);toast(`Moved ${t.label} outside`)}catch(err){setError(err instanceof Error?err.message:'Could not move item.')}}}><X size={12}/></button>
    </div>
   })}
  </div>}
  {error&&<p role="alert" className="delete">{error}</p>}
 </section>
}

export function createAppGroup(parentId:string,_launchers?:Launchers){
 if(document.querySelector('dialog.app-group-popover'))return
 try{
  if(!validGroupParent(parentId))throw Error('Choose an existing folder.')
  const scope=appGroupScope()
  modal('New App Group',close=><EmptyGroupCreator scope={scope} parentId={parentId} onDone={close} onCancel={close}/>,undefined,undefined,false,'app-group-popover')
 }catch(e){toast((e as Error).message)}
}

function openAppGroup(group:AppGroup,launchers:Launchers){
 if(document.querySelector('dialog.app-group-popover'))return
 try{
  const scope=appGroupScope()
  modal(group.name,close=><GroupContent scope={scope} id={group.id} launchers={launchers} close={close}/>,undefined,undefined,false,'app-group-popover app-group-clean-modal')
 }catch(e){toast((e as Error).message)}
}

type GroupDropProps={dropTarget:string|null;onDragOver:(e:React.DragEvent,id:string)=>void;onDragLeave:(e:React.DragEvent,id:string)=>void;onDrop:(e:React.DragEvent,id:string)=>void}

function GroupTile({group,desktop,index,launchers,suppressTouchClick,dropTarget,onDragOver,onDragLeave,onDrop}:{group:AppGroup;desktop:boolean;index:number;launchers:Launchers;suppressTouchClick:(e:React.PointerEvent<HTMLButtonElement>)=>void}&GroupDropProps){
 const drag=useRef<{id:number;x:number;y:number;ox:number;oy:number;t:number;moved:boolean}|null>(null)
 const lastTouch=useRef(-Infinity)
 const suppressClick=useRef(0)
 const defaultPos=group.pos??{x:14+(index%4)*96,y:14+Math.floor(index/4)*104}
 const [pos,setPos]=useState(()=>clampGroupPos(defaultPos))

 useEffect(()=>{if(!drag.current&&group.pos)setPos(clampGroupPos(group.pos))},[group.pos?.x,group.pos?.y])

 const open=()=>openAppGroup(group,launchers)
 const style=desktop?{position:'fixed' as const,left:`${pos.x}px`,top:`${pos.y}px`,zIndex:3}:undefined

 return <button
  type="button"
  style={style}
  className={'app-group-tile'+(desktop?' is-movable':'')+(dropTarget===group.id?' finder-drop-target':'')}
  data-app-group-id={group.id}
  onDragOver={e=>onDragOver(e,group.id)}
  onDragLeave={e=>onDragLeave(e,group.id)}
  onDrop={e=>onDrop(e,group.id)}
  aria-label={'Open '+group.name}
  title={group.name+' (drag to move)'}
  onClick={e=>{
   e.stopPropagation()
   if(performance.now()<suppressClick.current)return
   if(e.detail===0||performance.now()-lastTouch.current>800)open()
  }}
  onContextMenu={e=>{e.preventDefault();e.stopPropagation();if(!drag.current&&performance.now()-lastTouch.current>800)open()}}
  onPointerDown={e=>{
   if(!e.isPrimary||e.button!==0&&e.pointerType==='mouse')return
   e.stopPropagation()
   const r=e.currentTarget.getBoundingClientRect()
   drag.current={id:e.pointerId,x:e.clientX,y:e.clientY,ox:r.left,oy:r.top,t:performance.now(),moved:false}
   try{e.currentTarget.setPointerCapture(e.pointerId)}catch{/* ignore */}
  }}
  onPointerMove={e=>{
   const p=drag.current;if(!p||p.id!==e.pointerId)return
   const dx=e.clientX-p.x,dy=e.clientY-p.y
   if(!p.moved&&Math.hypot(dx,dy)<6)return
   if(!desktop){p.moved=true;return}
   p.moved=true
   setPos(clampGroupPos({x:p.ox+dx,y:p.oy+dy}))
  }}
  onPointerCancel={()=>{drag.current=null}}
  onLostPointerCapture={()=>{drag.current=null}}
  onPointerUp={e=>{
   const p=drag.current;if(!p||p.id!==e.pointerId)return
   drag.current=null
   try{if(e.currentTarget.hasPointerCapture(e.pointerId))e.currentTarget.releasePointerCapture(e.pointerId)}catch{/* ignore */}
   if(e.pointerType==='touch')lastTouch.current=performance.now()
   if(p.moved&&desktop){
    suppressClick.current=performance.now()+400
    const next=clampGroupPos({x:p.ox+(e.clientX-p.x),y:p.oy+(e.clientY-p.y)})
    setPos(next)
    try{moveAppGroupPosition(appGroupScope(),group.id,next)}catch{/* ignore */}
    return
   }
   if(!p.moved&&e.pointerType==='touch'){suppressTouchClick(e);open()}
  }}
 >
  <span className="app-group-preview" aria-hidden="true">
   {group.shortcuts.slice(0,9).map(key=><Artwork key={key} target={resolve(key,launchers)}/>)}
   {!group.shortcuts.length&&<Grid2X2/>}
  </span>
  <span className="app-group-tile-name">{group.name}</span>
 </button>
}

export default function AppGroups({groups,desktop,launchers,suppressTouchClick,...drop}:{groups:AppGroup[];desktop:boolean;launchers:Launchers;suppressTouchClick:(e:React.PointerEvent<HTMLButtonElement>)=>void}&GroupDropProps){
 const scope=useRef<string|null>(null);try{scope.current=appGroupScope()}catch{scope.current=null}
 useEffect(()=>{
  const prior=scope.current
  if(prior){
   void hydrateAppGroupsFromBackup(prior).then(()=>{
    if(localStorage.getItem(prior)===null){ensureDefaultSystemGroup(prior);window.dispatchEvent(new Event(appGroupEvent))}
   })
  }
  const replaced=()=>{try{if(prior&&appGroupScope()===prior){void hydrateAppGroupsFromBackup(prior,true)}}catch{}}
  window.addEventListener('study-library-replaced',replaced)
  return()=>window.removeEventListener('study-library-replaced',replaced)
 },[])
 if(!groups.length)return null
 return <section className={'desktop-app-groups'+(desktop?' is-floating-layer':' finder-app-groups')} aria-label="App Groups"><div className="app-groups-grid">{groups.map((group,index)=><GroupTile key={group.id} group={group} desktop={desktop} index={index} launchers={launchers} suppressTouchClick={suppressTouchClick} {...drop}/>)}</div></section>
}
