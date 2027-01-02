import React,{useEffect,useRef,useState} from 'react'
import {Grid2X2,Edit3,Trash2,AlertCircle} from 'lucide-react'
import {Icon,modal} from '../shared/common'
import {get,kids,trashed,toast,type Entry} from '../storage/store'
import {displayFileName,displayPath,resolveWindowTarget} from './collection-routing'
import SystemAppIcon,{type SystemAppKind} from './system-app-icon'
import {APP_GROUP_LIMIT,APP_GROUP_SHORTCUT_LIMIT,appGroupEvent,appGroupScope,changeAppGroups,readAppGroups,readGroupLayout,reorderAppGroup,validGroupParent,groupFileParent,type AppGroup,type GroupShortcut} from './app-groups-state'
import {updateGroupMembership} from './app-group-membership'

type Launchers={onOpen:(id:string)=>void;systems:Partial<Record<SystemAppKind,()=>void>>}
type Target={key:GroupShortcut;label:string;entry?:Entry;system?:SystemAppKind;open?:()=>void;path?:string}
function resolve(key:GroupShortcut,launchers:Launchers):Target{
 if(key.startsWith('system:')){const system=key.slice(7) as SystemAppKind;return {key,label:system,system,open:launchers.systems[system]}}
 const id=key.slice(5),entry=get(id),live=entry&&!trashed(id)&&resolveWindowTarget(id)
 return {key,label:entry?displayFileName(entry):'Unavailable shortcut',entry:live?entry:undefined,open:live?()=>launchers.onOpen(id):undefined,path:entry?displayPath(id):undefined}
}
const validParent=validGroupParent
const systemAvailable=(launchers:Launchers)=>(name:string)=>!!launchers.systems[name as SystemAppKind]
function choices(parentId:string,launchers:Launchers,selected:GroupShortcut[],query:string){
 const result=new Set<GroupShortcut>(),q=query.trim().normalize().toLowerCase(),matches=(s:string)=>!q||s.normalize().toLowerCase().includes(q)
 for(const k of selected){const target=resolve(k,launchers);if(matches(target.label+' '+(target.path??'')))result.add(k)}
 for(const kind of Object.keys(launchers.systems) as SystemAppKind[])if(launchers.systems[kind]&&matches(kind))result.add(`system:${kind}`)
 const add=(entry:Entry)=>{const parent=entry.parentId?get(entry.parentId):undefined;if(entry.type==='card'||entry.parentId&&parent?.type!=='folder'||!matches(displayFileName(entry))||trashed(entry.id))return;result.add(`file:${entry.id}`)}
 // Only direct files can become exclusive members. Previously saved links
 // from other folders remain in selected, and are never rewritten implicitly.
 for(const entry of kids(parentId))add(entry)
 return [...result]
}
function Artwork({target}:{target:Target}){return <span className="app-group-shortcut-art" aria-hidden="true">{target.entry?<Icon x={target.entry}/>:target.system?<SystemAppIcon kind={target.system}/>:<AlertCircle/>}</span>}
function useGroupRevision(){const [,revision]=useState(0);useEffect(()=>{const refresh=()=>revision(n=>n+1);window.addEventListener(appGroupEvent,refresh);window.addEventListener('study-change',refresh);window.addEventListener('storage',refresh);return()=>{window.removeEventListener(appGroupEvent,refresh);window.removeEventListener('study-change',refresh);window.removeEventListener('storage',refresh)}},[])}
function GroupEditor({scope,parentId,group,launchers,onDone,onCancel}:{scope:string;parentId:string;group?:AppGroup;launchers:Launchers;onDone:()=>void;onCancel:()=>void}){
 const [name,setName]=useState(group?.name??''),[selected,setSelected]=useState<GroupShortcut[]>(group?.shortcuts??[]),[query,setQuery]=useState(''),[page,setPage]=useState(0),[error,setError]=useState('');useGroupRevision()
 const base=useRef(group);const available=choices(parentId,launchers,selected,query),pageSize=36,last=Math.max(0,Math.ceil(available.length/pageSize)-1),index=Math.min(page,last)
 const toggle=(key:GroupShortcut)=>{setError('');setSelected(old=>old.includes(key)?old.filter(k=>k!==key):old.length<APP_GROUP_SHORTCUT_LIMIT?[...old,key]:old)}
 const save=()=>{try{
  if(!validParent(parentId))throw Error('This folder is no longer available.');const label=name.trim();if(!label)throw Error('Enter an App Group name.')
  const id=group?.id??crypto.randomUUID();changeAppGroups(scope,current=>{if(group){const latest=current.find(g=>g.id===id);if(!latest)throw Error('This App Group was removed.');if(JSON.stringify(latest)!==JSON.stringify(base.current))throw Error('This App Group changed in another tab. Close and reopen it before editing.');}if(!group&&current.length>=APP_GROUP_LIMIT)throw Error(`Create up to ${APP_GROUP_LIMIT} App Groups on this device.`)
   if(current.some(g=>g.id!==id&&g.parentId===parentId&&g.name.normalize().toLocaleLowerCase()===label.normalize().toLocaleLowerCase()))throw Error('An App Group already has this name.')
   const next={id,name:label,parentId,shortcuts:selected.filter(k=>group?.shortcuts.includes(k)||!!resolve(k,launchers).open)}
   const isMember=(k:GroupShortcut)=>k.startsWith('system:')?systemAvailable(launchers)(k.slice(7)):groupFileParent(k.slice(5))===parentId
   const previous=base.current?.shortcuts??[],owners=readGroupLayout(systemAvailable(launchers),scope).owners
   const affected=new Set([...next.shortcuts.filter(k=>!previous.includes(k)),...previous.filter(k=>!next.shortcuts.includes(k)&&owners.get(k)===id)].filter(isMember))
   return updateGroupMembership(current,next,affected)
  });onDone()
 }catch(e){setError(e instanceof Error?e.message:'App Group could not be saved.')}}
 return <section className="app-group-editor" aria-label={group?'Edit App Group':'New App Group'}><label>App Group name<input aria-label="App Group name" value={name} maxLength={64} autoComplete="off" onChange={e=>setName(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();save()}}}/></label><p className="muted">Choose files and apps to move their icons into this group. Uncheck to move an icon out. Saved files stay in their original folders. Local to this device; not included in .dc backups.</p><input type="search" aria-label="Find shortcuts" placeholder="Find shortcuts" value={query} onChange={e=>{setQuery(e.target.value);setPage(0)}}/><div role="group" aria-label="Available shortcuts" className="app-group-choices">{available.slice(index*pageSize,(index+1)*pageSize).map(k=>resolve(k,launchers)).map(t=><label key={t.key} className="app-group-choice"><input type="checkbox" aria-label={t.label+(t.open?'':' (unavailable)')} aria-description={t.path} checked={selected.includes(t.key)} disabled={!selected.includes(t.key)&&(!t.open||selected.length>=APP_GROUP_SHORTCUT_LIMIT)} onChange={()=>toggle(t.key)}/><Artwork target={t}/><span>{t.label}{t.path&&<small>{t.path}</small>}{!t.open&&<small>Unavailable · uncheck to remove</small>}</span></label>)}</div>{!available.length&&<p>No matching shortcuts.</p>}{last>0&&<div className="row"><button type="button" disabled={!index} onClick={()=>setPage(index-1)}>Previous</button><span>{index+1}/{last+1}</span><button type="button" disabled={index===last} onClick={()=>setPage(index+1)}>Next</button></div>}<small className="muted">{selected.length}/{APP_GROUP_SHORTCUT_LIMIT} shortcuts selected</small>{error&&<p role="alert" className="delete">{error}</p>}<div className="actions"><button type="button" onClick={onCancel}>Cancel</button><button type="button" className="primary" onClick={save}>{group?'Save App Group':'Create App Group'}</button></div></section>
}
function GroupContent({scope,id,launchers,close,manage}:{scope:string;id:string;launchers:Launchers;close:()=>void;manage:boolean}){
 const [mode,setMode]=useState<'view'|'edit'|'delete'>(manage?'edit':'view'),[error,setError]=useState('');useGroupRevision()
 let group:AppGroup|undefined,allGroups:AppGroup[]=[];try{allGroups=readAppGroups(scope);group=allGroups.find(g=>g.id===id)}catch(e){return <p role="alert">{(e as Error).message}</p>}
 if(!group||!validParent(group.parentId))return <p role="status">This App Group is no longer available.</p>
 if(mode==='edit')return <GroupEditor scope={scope} parentId={group.parentId} group={group} launchers={launchers} onDone={()=>setMode('view')} onCancel={()=>setMode('view')}/>
 const remove=()=>{try{changeAppGroups(scope,groups=>{const layout=readGroupLayout(systemAvailable(launchers),scope),owned=new Set([...layout.owners].filter(([,owner])=>owner===id).map(([key])=>key));return groups.filter(g=>g.id!==id).map(g=>({...g,shortcuts:g.shortcuts.filter(k=>!owned.has(k))}))});close()}catch(e){setError((e as Error).message)}}
 const projected=readGroupLayout(systemAvailable(launchers),scope).groups.find(g=>g.id===id)??group
 const siblings=allGroups.filter(g=>g.parentId===group!.parentId),position=siblings.findIndex(g=>g.id===id)
 const reorder=(direction:-1|1)=>{try{reorderAppGroup(scope,id,direction,systemAvailable(launchers));setError('')}catch(e){setError((e as Error).message)}}
 return <section className="app-group-content" aria-label="App Group shortcuts"><h3 className="app-group-title">{group.name}</h3>{mode==='delete'?<><p>Delete this App Group? All its icons will return to their original locations. All original files, folders and apps stay untouched.</p><div className="actions"><button type="button" onClick={()=>setMode('view')}>Cancel</button><button type="button" className="danger" onClick={remove}>Delete App Group</button></div></>:<><div className="app-group-launch-grid" role="group" aria-label="Grouped icons">{!projected.shortcuts.length&&<p className="muted">Empty group. Drag any app or file here to move it into this group.</p>}{projected.shortcuts.map(key=>{const t=resolve(key,launchers);return <button type="button" key={key} disabled={!t.open} aria-label={t.open?'Open '+t.label:'Unavailable shortcut: '+t.label} title={t.path??t.label} onClick={()=>{const current=resolve(key,launchers);if(!current.open){toast('This shortcut is unavailable. Restore or remove it.');return}close();current.open()}}><Artwork target={t}/><span>{t.label}</span>{!t.open&&<small>Unavailable</small>}</button>})}</div><div className="app-group-manage row"><button type="button" aria-label="Move App Group earlier" disabled={position<=0} onClick={()=>reorder(-1)}>Move earlier</button><button type="button" aria-label="Move App Group later" disabled={position<0||position>=siblings.length-1} onClick={()=>reorder(1)}>Move later</button><button type="button" onClick={()=>setMode('edit')}><Edit3 aria-hidden="true"/> Rename / edit shortcuts</button><button type="button" onClick={()=>setMode('delete')}><Trash2 aria-hidden="true"/> Delete App Group</button></div><p className="muted app-group-local">App Group · local to this device</p></>}{error&&<p role="alert">{error}</p>}</section>
}
export function createAppGroup(parentId:string,launchers:Launchers){if(document.querySelector('dialog.app-group-popover'))return;try{if(!validParent(parentId))throw Error('Choose an existing folder.');const scope=appGroupScope();modal('Create App Group',close=><GroupEditor scope={scope} parentId={parentId} launchers={launchers} onDone={close} onCancel={close}/>,undefined,undefined,false,'app-group-popover')}catch(e){toast((e as Error).message)}}
function openAppGroup(group:AppGroup,launchers:Launchers,manage=false){if(document.querySelector('dialog.app-group-popover'))return;try{const scope=appGroupScope();modal('App Groups',close=><GroupContent scope={scope} id={group.id} launchers={launchers} close={close} manage={manage}/>,undefined,undefined,false,'app-group-popover')}catch(e){toast((e as Error).message)}}
type GroupDropProps={dropTarget:string|null;onDragOver:(e:React.DragEvent,id:string)=>void;onDragLeave:(e:React.DragEvent,id:string)=>void;onDrop:(e:React.DragEvent,id:string)=>void}
function GroupTile({group,launchers,suppressTouchClick,dropTarget,onDragOver,onDragLeave,onDrop}:{group:AppGroup;launchers:Launchers;suppressTouchClick:(e:React.PointerEvent<HTMLButtonElement>)=>void}&GroupDropProps){
 const pointer=useRef<{id:number;x:number;y:number;t:number;moved:boolean}|null>(null),lastTouch=useRef(-Infinity)
 const open=(manage=false)=>openAppGroup(group,launchers,manage)
 return <button type="button" className={'app-group-tile'+(dropTarget===group.id?' finder-drop-target':'')} data-app-group-id={group.id} onDragOver={e=>onDragOver(e,group.id)} onDragLeave={e=>onDragLeave(e,group.id)} onDrop={e=>onDrop(e,group.id)} aria-label={'Open App Group '+group.name} title={group.name} onClick={e=>{e.stopPropagation();if(e.detail===0||performance.now()-lastTouch.current>800)open()}} onContextMenu={e=>{e.preventDefault();e.stopPropagation();if(!pointer.current&&performance.now()-lastTouch.current>800)open(true)}} onKeyDown={e=>{if(e.key==='ContextMenu'||e.shiftKey&&e.key==='F10'){e.preventDefault();e.stopPropagation();open(true)}}} onPointerDown={e=>{e.stopPropagation();if(e.pointerType==='touch'&&e.isPrimary){pointer.current={id:e.pointerId,x:e.clientX,y:e.clientY,t:performance.now(),moved:false};try{e.currentTarget.setPointerCapture(e.pointerId)}catch{}}}} onPointerMove={e=>{const p=pointer.current;if(p&&p.id===e.pointerId&&Math.hypot(e.clientX-p.x,e.clientY-p.y)>10)p.moved=true}} onPointerCancel={()=>{pointer.current=null}} onLostPointerCapture={()=>{pointer.current=null}} onPointerUp={e=>{const p=pointer.current;if(!p||p.id!==e.pointerId)return;pointer.current=null;lastTouch.current=performance.now();if(!p.moved&&Math.hypot(e.clientX-p.x,e.clientY-p.y)<=10){suppressTouchClick(e);open(performance.now()-p.t>=480)}}}><span className="app-group-preview" aria-hidden="true">{group.shortcuts.slice(0,9).map(key=><Artwork key={key} target={resolve(key,launchers)}/>)}{!group.shortcuts.length&&<Grid2X2/>}</span><span className="app-group-tile-name">{group.name}</span></button>
}
export default function AppGroups({groups,desktop,launchers,suppressTouchClick,...drop}:{groups:AppGroup[];desktop:boolean;launchers:Launchers;suppressTouchClick:(e:React.PointerEvent<HTMLButtonElement>)=>void}&GroupDropProps){
 // Finder owns shared membership projection and filtering for both tiles and
 // counts. This listener retains the pre-existing local-library reset behavior.
 const scope=useRef<string|null>(null);try{scope.current=appGroupScope()}catch{scope.current=null}
 useEffect(()=>{const prior=scope.current;const replaced=()=>{try{if(prior&&appGroupScope()===prior){localStorage.removeItem(prior);window.dispatchEvent(new Event(appGroupEvent))}}catch{}};window.addEventListener('study-library-replaced',replaced);return()=>window.removeEventListener('study-library-replaced',replaced)},[])
 if(!groups.length)return null
 return <section className={'desktop-app-groups'+(desktop?'':' finder-app-groups')} aria-label="App Groups"><div className="app-groups-grid">{groups.map(group=><GroupTile key={group.id} group={group} launchers={launchers} suppressTouchClick={suppressTouchClick} {...drop}/>)}</div></section>
}
