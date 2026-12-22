import React,{useEffect,useMemo,useRef,useState} from 'react'
import {createPortal} from 'react-dom'
import {ArrowLeft,ArrowRight,ChevronRight,Grid2X2,List,Search,Plus,MoreHorizontal,FolderPlus,FileText,Layers3,Check,Star,Trash2,Palette,Download,Copy,Clipboard,Scissors,Info,Folder,Edit3,Move,Settings,ArrowUpDown,X,StickyNote,Lightbulb,GitBranch} from 'lucide-react'
import {Icon,B,modal,field} from './common'
import {flushAll} from './drafts'
import StickyBoard,{createSticky,isSticky} from './sticky'
import {DEFAULT_FLOW} from './flowchart'
import {type Entry,type Kind,names,items,prefs,get,kids,chain,path,tree,topIds,trashed,transfer,validParent,fresh,norm,title,uniqueName,put,setPrefs,toast,changed,match} from './store'

export type FinderProps={id:string,onOpen:(id:string)=>void,onBack?:()=>void,onForward?:()=>void,canBack?:boolean,canForward?:boolean,onNavigate:(id:string)=>void,desktop?:boolean,onTrash?:()=>void,onAppearance?:()=>void,onBackup?:()=>void,onSpotlight?:()=>void}
type Action={label:string,run:()=>unknown,icon?:React.ReactNode,disabled?:boolean,danger?:boolean}
type ClipboardState={ids:string[],cut:boolean}
let fileClipboard:ClipboardState|undefined
let dragged:string[]=[]
const mime='application/x-study-desktop-entries'
const pageSize=144
const nameCollator=new Intl.Collator(undefined,{numeric:true,sensitivity:'base'})
const orderNames=['Manual','Name','Kind','Date modified'] as const
type Sort=typeof orderNames[number]
const error=(e:unknown)=>toast(e instanceof Error?e.message:'Unable to complete the operation.')
const asyncAction=(f:()=>unknown)=>{try{void Promise.resolve(f()).catch(error)}catch(e){error(e)}}
const flush=()=>flushAll()
const now=()=>Date.now()
const canWrite=(parent:string)=>parent===''||get(parent)?.type==='folder'&&!trashed(parent)
function ordered(entries:Entry[],sort:Sort,desktop=false){
 const result=entries.slice(),name=(a:Entry,b:Entry)=>nameCollator.compare(title(a),title(b))||a.id.localeCompare(b.id)
 return result.sort((a,b)=>{
  if(sort==='Name')return name(a,b)
  if(sort==='Kind')return a.type.localeCompare(b.type)||name(a,b)
  if(sort==='Date modified')return b.updated-a.updated||name(a,b)
  return (desktop?(a.slot??a.order)-(b.slot??b.order):a.order-b.order)||name(a,b)
 })
}
function DestinationPicker({choices}:{choices:string[]}){
 const [selected,setSelected]=useState(choices[0]??''),[query,setQuery]=useState(''),[page,setPage]=useState(0)
 const q=norm(query),filtered=useMemo(()=>choices.filter(id=>!q||norm(id?title(get(id)!):'Desktop').includes(q)),[choices,q])
 const maxPage=Math.max(0,Math.ceil(filtered.length/72)-1),p=Math.min(page,maxPage),pageIds=filtered.slice(p*72,(p+1)*72)
 return <><label>Search destination<input aria-label="Search destination folders" value={query} onChange={e=>{setQuery(e.target.value);setPage(0)}} placeholder="Folder name"/></label><input type="hidden" name="destination" value={selected}/><div className="finder-destination-list" role="group" aria-label="Destination folders">{pageIds.map(id=><button type="button" key={id} className={'match '+(selected===id?'pressed':'')} aria-pressed={selected===id} onClick={()=>setSelected(id)}><Folder/><span className="truncate">{id?title(get(id)!):'Desktop'}<small>{id?path(id):'Root'}</small></span>{selected===id&&<Check/>}</button>)}</div>{!pageIds.length&&<p className="muted">No matching destinations.</p>}{maxPage>0&&<div className="row"><B label="Previous destinations" disabled={!p} on={()=>setPage(p-1)}><ArrowLeft/></B><span>{p+1}/{maxPage+1}</span><B label="Next destinations" disabled={p===maxPage} on={()=>setPage(p+1)}><ArrowRight/></B></div>}<p className="muted">Selected: {selected?path(selected):'Desktop'}</p></>
}
export function createItem(parent:string,kind:Exclude<Kind,'card'>,onCreate?:(entry:Entry)=>void){
 if(!canWrite(parent)){toast('Choose an existing folder.');return}
 modal('New '+names[kind],<><label>Name<input name="name" required placeholder={kind==='folder'?'Folder name':names[kind]+' title'} maxLength={160} autoComplete="off"/></label>{kind==='folder'&&<label>Label (optional)<select name="label"><option value="">None</option>{['Subject','Chapter','Module','Concept','Topic','Project','Category','Collection'].map(x=><option key={x}>{x}</option>)}</select></label>}</>,'Create',async f=>{
  if(!canWrite(parent))throw Error('The destination is no longer available.')
  const n=field(f,'name')
  if(!n)throw Error('Enter a name.')
  const e=fresh(kind,parent,uniqueName(n,parent))
  if(kind==='folder'){e.label=field(f,'label');e.symbol=''}
  if(kind==='note'||kind==='concept')e.html=''
  if(kind==='concept')e.label=''
  if(kind==='flowchart')e.answer=DEFAULT_FLOW
  if(parent===''){e.slot=kids('').reduce((max,x)=>Math.max(max,Number.isFinite(x.slot)?x.slot!:-1),-1)+1}
  await put(e);onCreate?.(e)
 })
}

export default function Finder({id,onOpen,onBack,onForward,canBack,canForward,onNavigate,desktop=false,onTrash,onAppearance,onBackup,onSpotlight}:FinderProps){
 const [rev,setRev]=useState(0)
 useEffect(()=>{const update=()=>setRev(n=>n+1);window.addEventListener('study-change',update);window.addEventListener('study-clipboard',update);return()=>{window.removeEventListener('study-change',update);window.removeEventListener('study-clipboard',update)}},[])
 const [focusSticky,setFocusSticky]=useState('')
 const [selection,setSelection]=useState<Set<string>>(new Set()),anchor=useRef('')
 const [q,setQ]=useState(''),[page,setPage]=useState(0),[selecting,setSelecting]=useState(false),[favorites,setFavorites]=useState(false)
 const folder=get(id)
 const sort=((desktop?prefs.sort:folder?.sort??prefs.sort)||'Manual') as Sort
 const view=(desktop?'grid':folder?.view??prefs.view)==='list'?'list':'grid'
 const [menu,setMenu]=useState<{x:number,y:number,actions:Action[]}|null>(null)
 const menuRef=useRef<HTMLDivElement>(null),menuReturn=useRef<HTMLElement|null>(null), hold=useRef<{timer:number,x:number,y:number}|null>(null), suppressClick=useRef(0), container=useRef<HTMLDivElement>(null)
 const [dropTarget,setDropTarget]=useState<string|null>(null)
 const clipboard=fileClipboard
 const stickies=useMemo(()=>desktop?ordered(kids('').filter(x=>isSticky(x)&&!trashed(x.id)),'Manual',true):[],[desktop,rev])
 const addSticky=async()=>{const x=await createSticky(id);if(desktop)setFocusSticky(x.id);else onOpen(x.id)}
 const entries=useMemo(()=>ordered(kids(id).filter(x=>x.type!=='card'&&!trashed(x.id)&&(!desktop||!isSticky(x))),orderNames.includes(sort)?sort:'Manual',desktop),[id,rev,sort,desktop])
 const filtered=useMemo(()=>entries.filter(x=>(!favorites||x.star)&&(!q||match(x,norm(q)))),[entries,q,favorites])
 const lastPage=Math.max(0,Math.ceil(filtered.length/pageSize)-1)
 const pageIndex=Math.min(page,lastPage),visible=filtered.slice(pageIndex*pageSize,(pageIndex+1)*pageSize)
 const selected=useMemo(()=>entries.filter(x=>selection.has(x.id)),[entries,selection])
 useEffect(()=>{setSelection(new Set());anchor.current='';setQ('');setPage(0);setFavorites(false);setSelecting(false);setMenu(null)},[id])
 useEffect(()=>{setPage(0)},[q,favorites,sort])
 useEffect(()=>{return()=>{if(hold.current)window.clearTimeout(hold.current.timer)}},[])
 const mobile=()=>window.matchMedia('(pointer:coarse)').matches||window.innerWidth<=650
 function select(e:Entry,extend=false,toggle=false){
  if(extend&&anchor.current){const a=filtered.findIndex(x=>x.id===anchor.current),b=filtered.findIndex(x=>x.id===e.id);if(a>=0&&b>=0){setSelection(new Set(filtered.slice(Math.min(a,b),Math.max(a,b)+1).map(x=>x.id)));return}}
  if(toggle||selecting){setSelection(old=>{const next=new Set(old);if(next.has(e.id))next.delete(e.id);else next.add(e.id);return next});anchor.current=e.id;return}
  setSelection(new Set([e.id]));anchor.current=e.id
 }
 function open(e:Entry,newWindow=false){
  if(trashed(e.id)){toast('Restore this item from Trash first.');return}
  setMenu(null);setSelecting(false)
  if(e.type==='folder'&&!desktop&&!newWindow)onNavigate(e.id);else onOpen(e.id)
 }
 function newItem(kind:Exclude<Kind,'card'>){createItem(id,kind,e=>{setSelection(new Set([e.id]));anchor.current=e.id;if(e.type!=='folder')onOpen(e.id)})}
 function changeSetting(key:'sort'|'view',value:string){
  asyncAction(async()=>{await flush();if(!id||desktop){const old=prefs[key];prefs[key]=value;try{await setPrefs()}catch(e){prefs[key]=old;throw e}changed()}else {const x=get(id);if(x)await put({...x,[key]:value})}})
 }
 function rename(entry:Entry){
  modal('Rename '+(isSticky(entry)?'Sticky Note':names[entry.type]),<label>Name<input name="name" required maxLength={160} defaultValue={title(entry)} autoComplete="off"/></label>,'Rename',async f=>{
   await flush();const x=get(entry.id);if(!x||trashed(x.id))throw Error('This item no longer exists.')
   const name=field(f,'name');if(!name)throw Error('Enter a name.')
   if(kids(x.parentId).some(s=>s.id!==x.id&&norm(s.name)===norm(name)))throw Error('This name is already used here.')
   await put({...x,name,updated:now()})
  })
 }
 function properties(entry:Entry){
  const isFolder=entry.type==='folder'
  modal('Properties',<><dl className="finder-properties"><dt>Type</dt><dd>{isSticky(entry)?'Sticky Note':names[entry.type]}</dd><dt>Location</dt><dd>{path(entry.parentId)}</dd><dt>Modified</dt><dd>{new Date(entry.updated).toLocaleString()}</dd>{isFolder&&<><dt>Contains</dt><dd>{kids(entry.id).length} items</dd><dt>Descendants</dt><dd>{tree([entry.id]).length-1}</dd></>}</dl><label>Name<input name="name" required maxLength={160} defaultValue={title(entry)}/></label>{isFolder&&<label>Label (optional)<input name="label" defaultValue={entry.label??''} maxLength={80} placeholder="e.g. Subject"/></label>}<label className="row"><input type="checkbox" name="favorite" defaultChecked={entry.star}/>Favourite</label></>,'Apply',async f=>{
   await flush();const x=get(entry.id);if(!x||trashed(x.id))throw Error('This item no longer exists.')
   const name=field(f,'name');if(!name)throw Error('Enter a name.')
   if(kids(x.parentId).some(s=>s.id!==x.id&&norm(s.name)===norm(name)))throw Error('This name is already used here.')
   await put({...x,name,star:f.has('favorite'),label:isFolder?field(f,'label'):x.label,updated:now()})
  })
 }
 function folderAppearance(entry:Entry){
  modal('Folder appearance',<><label>Colour<select name="color" defaultValue={entry.color??'0'}>{[['0','Blue'],['-70','Green'],['-130','Yellow'],['-170','Orange'],['125','Pink'],['60','Purple'],['180','Red'],['270','Teal']].map(([n,label])=><option key={n} value={n}>{label}</option>)}</select></label><label>Icon / emoji (optional)<input name="symbol" defaultValue={entry.symbol??''} placeholder="📚" maxLength={16}/></label><p className="muted">Leave the icon blank to use the plain folder.</p></>,'Apply',async f=>{
   await flush();const x=get(entry.id);if(!x||x.type!=='folder'||trashed(x.id))throw Error('Folder not found.')
   await put({...x,color:field(f,'color'),symbol:field(f,'symbol'),updated:now()})
  })
 }
 function mark(ids:string[],value:boolean){
  asyncAction(async()=>{await flush();const entries=ids.map(get).filter((x):x is Entry=>!!x&&!trashed(x.id));await put(...entries.map(x=>({...x,star:value})))})
 }
 function copy(ids:string[],cut=false){
  fileClipboard={ids:topIds(ids),cut};window.dispatchEvent(new Event('study-clipboard'));toast((cut?'Cut ':'Copied ')+fileClipboard.ids.length+' item(s)')
 }
 async function paste(to=id){
  if(!fileClipboard?.ids.length){toast('Nothing to paste.');return}
  await flush();const c=fileClipboard
  if(c.ids.some(x=>!get(x)||trashed(x)))throw Error('The clipboard includes an unavailable item. Copy it again.')
  const moved=await transfer(c.ids,to,!c.cut)
  if(c.cut){fileClipboard=undefined;window.dispatchEvent(new Event('study-clipboard'))}
  if(to===id)setSelection(new Set(moved.filter(x=>x.parentId===id).map(x=>x.id)))
  toast(c.cut?'Moved':'Pasted')
 }
 function move(ids:string[]){
  const roots=topIds(ids),excluded=new Set(tree(roots)), choices=['',...Array.from(items.values()).filter(x=>x.type==='folder'&&!excluded.has(x.id)&&!trashed(x.id)).map(x=>x.id)]
  if(!roots.length||!choices.length){toast('No valid destination.');return}
  modal('Move '+roots.length+' item(s)',<DestinationPicker choices={choices}/>,'Move',async f=>{
   await flush();await transfer(roots,field(f,'destination'));setSelection(new Set());toast('Moved')
  })
 }
 function duplicate(ids:string[]){
  asyncAction(async()=>{await flush();const copied=await transfer(ids,id,true);setSelection(new Set(copied.filter(e=>e.parentId===id).map(e=>e.id)));toast('Duplicated')})
 }
 function trash(ids:string[]){
  const roots=topIds(ids),total=tree(roots).length
  modal('Move to Trash?',<p>{roots.length} selected item(s){total>roots.length?' and '+(total-roots.length)+' descendant(s)':''} will move to Trash. You can restore them later.</p>,'Move to Trash',async()=>{
   await flush();const current=roots.map(get).filter((x):x is Entry=>!!x&&!trashed(x.id));if(!current.length)throw Error('The selection is no longer available.')
   await put(...current.map(x=>({...x,trash:now()})));setSelection(new Set());toast('Moved to Trash')
  },true)
 }
 function arrange(mode:Sort){
  asyncAction(async()=>{await flush();const list=ordered(kids(id).filter(x=>x.type!=='card'&&!trashed(x.id)),mode,desktop);await put(...list.map((x,index)=>({...x,order:index,...(desktop?{slot:index}:{})})));changeSetting('sort','Manual');toast('Arranged')})
 }
 function itemActions(entry:Entry,ids:string[]):Action[]{
  const single=ids.length===1,anyUnstarred=ids.some(k=>!get(k)?.star)
  return [
   ...(single?[{label:'Open',icon:<Folder/>,run:()=>open(entry)},...(entry.type==='folder'?[{label:'Open in New Window',icon:<Grid2X2/>,run:()=>open(entry,true)}]:[]),{label:'Rename',icon:<Edit3/>,run:()=>rename(entry)}]:[]),
   {label:'Copy',icon:<Copy/>,run:()=>copy(ids)},
   {label:'Cut',icon:<Scissors/>,run:()=>copy(ids,true)},
   ...(single&&entry.type==='folder'?[{label:'Paste into folder',icon:<Clipboard/>,run:()=>paste(entry.id),disabled:!clipboard?.ids.length}]:[]),
   {label:'Duplicate',icon:<Copy/>,run:()=>duplicate(ids)},
   {label:'Move to…',icon:<Move/>,run:()=>move(ids)},
   {label:anyUnstarred?'Add to favourites':'Remove from favourites',icon:<Star/>,run:()=>mark(ids,anyUnstarred)},
   ...(single&&entry.type==='folder'?[{label:'Folder appearance',icon:<Palette/>,run:()=>folderAppearance(entry)}]:[]),
   ...(single?[{label:'Properties',icon:<Info/>,run:()=>properties(entry)}]:[]),
   {label:'Move to Trash',icon:<Trash2/>,run:()=>trash(ids),danger:true}
  ]
 }
 function backgroundActions():Action[]{
  return [
   {label:'New Folder',icon:<FolderPlus/>,run:()=>newItem('folder')},
   {label:'New Note',icon:<FileText/>,run:()=>newItem('note')},
   {label:'New Flashcard File',icon:<Layers3/>,run:()=>newItem('deck')},
   {label:'New Concept',icon:<Lightbulb/>,run:()=>newItem('concept')},
   {label:'New Flowchart',icon:<GitBranch/>,run:()=>newItem('flowchart')},
   {label:'New Sticky Note',icon:<StickyNote/>,run:addSticky},
   {label:'Paste',icon:<Clipboard/>,run:()=>paste(),disabled:!clipboard?.ids.length},
   {label:'Arrange by…',icon:<Grid2X2/>,run:()=>modal('Arrange by',<label>Arrange<select name="arrange"><option>Name</option><option>Kind</option><option>Date modified</option></select></label>,'Arrange',f=>arrange(field(f,'arrange') as Sort))},
   {label:'Sort by…',icon:<ArrowUpDown/>,run:()=>modal('Sort by',<label>Sort<select name="sort" defaultValue={sort}>{orderNames.map(s=><option key={s}>{s}</option>)}</select></label>,'Apply',f=>changeSetting('sort',field(f,'sort')))},
   {label:selecting?'Exit selection':'Select multiple',icon:<Check/>,run:()=>{setSelecting(s=>!s);setSelection(new Set())}},
   {label:favorites?'Show all items':'Show favourites',icon:<Star/>,run:()=>setFavorites(s=>!s)},
   ...(onSpotlight?[{label:'Search all',icon:<Search/>,run:onSpotlight}]:[]),
   ...(onAppearance?[{label:desktop?'Change Wallpaper / Appearance':'Appearance',icon:<Palette/>,run:onAppearance}]:[]),
   ...(onTrash?[{label:'Trash',icon:<Trash2/>,run:onTrash}]:[]),
   ...(onBackup?[{label:'Backup & Restore',icon:<Download/>,run:onBackup}]:[]),
   {label:'Properties',icon:<Info/>,run:()=>folder?properties(folder):modal('Desktop properties',<><p>{kids('').length} items on Desktop</p><p className="muted">Stored locally in this browser. No cloud sync. Use Backup & Restore to create a copy.</p></>)}
  ]
 }
 function showMenu(x:number,y:number,actions:Action[]){
  menuReturn.current=document.activeElement instanceof HTMLElement?document.activeElement:null
  setMenu({x,y,actions})
 }
 function closeMenu(restore=true){setMenu(null);if(restore)requestAnimationFrame(()=>menuReturn.current?.focus({preventScroll:true}))}
 useEffect(()=>{
  if(!menu)return
  const el=menuRef.current;if(!el)return
  el.style.left=Math.max(8,Math.min(menu.x,window.innerWidth-el.offsetWidth-8))+'px'
  el.style.top=Math.max(8,Math.min(menu.y,window.innerHeight-el.offsetHeight-8))+'px'
  el.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus({preventScroll:true})
  const outside=(e:PointerEvent)=>{if(!el.contains(e.target as Node))closeMenu(false)}
  const escape=(e:KeyboardEvent)=>{if(e.key==='Escape'){e.stopPropagation();closeMenu()}}
  window.addEventListener('pointerdown',outside);window.addEventListener('keydown',escape)
  return()=>{window.removeEventListener('pointerdown',outside);window.removeEventListener('keydown',escape)}
 },[menu])
 function itemMenu(e:React.MouseEvent|undefined,entry:Entry,x?:number,y?:number){
  e?.preventDefault();e?.stopPropagation()
  const ids=selection.has(entry.id)?selected.map(z=>z.id):[entry.id]
  if(!selection.has(entry.id)){setSelection(new Set(ids));anchor.current=entry.id}
  showMenu(x??e?.clientX??40,y??e?.clientY??40,itemActions(entry,ids))
 }
 function viaButton(e:React.MouseEvent,actions:Action[]){e.stopPropagation();const r=e.currentTarget.getBoundingClientRect();showMenu(r.left,r.bottom+5,actions)}
 function startHold(e:React.PointerEvent,entry?:Entry){
  if(e.pointerType!=='touch'||(e.target as HTMLElement).closest('.file-actions,.desktop-actions,button:not(.file-tile),input,select'))return
  clearHold();const x=e.clientX,y=e.clientY
  hold.current={x,y,timer:window.setTimeout(()=>{suppressClick.current=performance.now()+1000;if(entry)itemMenu(undefined,entry,x,y);else showMenu(x,y,backgroundActions());hold.current=null},480)}
 }
 function clearHold(){if(hold.current){window.clearTimeout(hold.current.timer);hold.current=null}}
 function moveHold(e:React.PointerEvent){if(hold.current&&(Math.abs(e.clientX-hold.current.x)>10||Math.abs(e.clientY-hold.current.y)>10))clearHold()}
 function dragStart(e:React.DragEvent,entry:Entry){
  const ids=selection.has(entry.id)?selected.map(x=>x.id):[entry.id]
  dragged=topIds(ids);e.dataTransfer.setData(mime,JSON.stringify(dragged));e.dataTransfer.effectAllowed='copyMove'
  if(!selection.has(entry.id))setSelection(new Set([entry.id]))
 }
 function dragIds(e:React.DragEvent){try{const raw=e.dataTransfer.getData(mime);if(raw){const v:unknown=JSON.parse(raw);if(Array.isArray(v)&&v.every(x=>typeof x==='string'))return topIds(v)}}catch{}return dragged}
 const isLocalDrag=(e:React.DragEvent)=>e.dataTransfer.types.includes(mime)
 function dragOver(e:React.DragEvent,target:string){if(!isLocalDrag(e))return;e.preventDefault();e.stopPropagation();e.dataTransfer.dropEffect=e.altKey?'copy':'move';setDropTarget(target)}
 async function drop(e:React.DragEvent,target?:Entry){
  if(!isLocalDrag(e))return
  e.preventDefault();e.stopPropagation();setDropTarget(null)
  const ids=dragIds(e);dragged=[];if(!ids.length)return
  const copy=e.altKey,cx=e.clientX,cy=e.clientY,destination=target?.type==='folder'?target.id:id
  await flush()
  if(target&&target.type!=='folder'&&!copy&&ids.every(k=>get(k)?.parentId===id)){
   if(ids.includes(target.id))return
   const list=entries.filter(x=>!ids.includes(x.id)),index=list.findIndex(x=>x.id===target.id),moving=entries.filter(x=>ids.includes(x.id))
   list.splice(Math.max(0,index),0,...moving)
   await put(...list.map((x,i)=>({...x,order:i,...(desktop?{slot:i}:{})})));changeSetting('sort','Manual');toast('Reordered');return
  }
  if(!copy&&ids.every(k=>get(k)?.parentId===destination)){
   if(!target&&destination===id){
    const moving=entries.filter(x=>ids.includes(x.id)),rest=entries.filter(x=>!ids.includes(x.id))
    let index=rest.length
    // Find the closest visible grid slot; blank area below the files appends.
    const nodes=Array.from(container.current?.querySelectorAll<HTMLElement>('.finder-item[data-file-id]')??[])
    for(const node of nodes){const r=node.getBoundingClientRect();if(cy<r.top+r.height/2||(cy<r.bottom&&cx<r.left+r.width/2)){const n=rest.findIndex(x=>x.id===node.dataset.fileId);if(n>=0){index=n;break}}}
    rest.splice(index,0,...moving)
    await put(...rest.map((x,i)=>({...x,order:i,...(desktop?{slot:i}:{})})))
    changeSetting('sort','Manual');toast('Arranged');return
   }
   toast('Already here');return
  }
  const moved=await transfer(ids,destination,copy)
  if(destination===id)setSelection(new Set(moved.filter(x=>x.parentId===id).map(x=>x.id)))
  toast(copy?'Copied':'Moved')
 }
 function keydown(e:React.KeyboardEvent){
  if((e.target as HTMLElement).closest('input,textarea,select,[contenteditable=true]'))return
  if(e.key==='Escape'){setSelection(new Set());setSelecting(false);return}
  // The shell owns shortcuts for global search, settings and closing windows.
  const meta=e.ctrlKey||e.metaKey,k=e.key.toLowerCase(),ids=selected.map(x=>x.id)
  if(meta&&k==='a'){e.preventDefault();e.stopPropagation();setSelection(new Set(filtered.map(x=>x.id)))}
  else if(meta&&k==='c'&&ids.length){e.preventDefault();e.stopPropagation();copy(ids)}
  else if(meta&&k==='x'&&ids.length){e.preventDefault();e.stopPropagation();copy(ids,true)}
  else if(meta&&k==='v'){e.preventDefault();e.stopPropagation();asyncAction(()=>paste())}
  else if(e.key==='Delete'&&ids.length){e.preventDefault();e.stopPropagation();trash(ids)}
  else if(e.key==='F2'&&selected.length===1){e.preventDefault();e.stopPropagation();rename(selected[0])}
  else if(e.key==='Enter'&&selected.length===1&&(e.target as HTMLElement).closest('.file-tile')){e.preventDefault();open(selected[0])}
  else if((e.shiftKey&&e.key==='F10')||e.key==='ContextMenu'){e.preventDefault();e.stopPropagation();const r=(e.target as HTMLElement).getBoundingClientRect();showMenu(r.left,r.bottom,selected.length?itemActions(selected[0],ids):backgroundActions())}
  else if(e.shiftKey&&k==='n'){e.preventDefault();e.stopPropagation();newItem('folder')}
 }
 const ids=selected.map(x=>x.id)
 const menuUI=menu&&createPortal(<div ref={menuRef} className="finder-menu" role="menu" aria-label="File actions" style={{left:menu.x,top:menu.y,position:'fixed',zIndex:20000}} onKeyDown={e=>{
  if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();const controls=Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')),i=controls.indexOf(document.activeElement as HTMLButtonElement);controls[(i+(e.key==='ArrowDown'?1:controls.length-1))%controls.length]?.focus()}
 }}>{menu.actions.map((a,i)=><button key={i} type="button" role="menuitem" className={a.danger?'delete':''} disabled={a.disabled} onClick={()=>{closeMenu(false);asyncAction(a.run)}}>{a.icon}<span>{a.label}</span></button>)}</div>,document.body)
 return <div ref={container} className={'finder '+(desktop?'finder-desktop'+(stickies.length?' has-stickies':''):'finder-window panel')} tabIndex={0} aria-label={desktop?'Desktop':folder?title(folder):'Desktop'} onKeyDown={keydown}>
  {desktop?<div className="desktop-actions"><B label="Create or manage desktop" on={e=>viaButton(e,backgroundActions())}><Plus/></B><B label="New sticky note" on={()=>asyncAction(addSticky)}><StickyNote/></B>{onSpotlight&&<B label="Spotlight search" on={onSpotlight}><Search/></B>}</div>:<>
   <div className="path finder-breadcrumb">
    {onBack&&<B label="Back" on={onBack} disabled={!canBack}><ArrowLeft/></B>}{onForward&&<B label="Forward" on={onForward} disabled={!canForward}><ArrowRight/></B>}
    <button type="button" onClick={()=>onNavigate('')}>Desktop</button>{chain(id).map(x=><React.Fragment key={x.id}><ChevronRight/><button type="button" aria-current={x.id===id?'page':undefined} onClick={()=>onNavigate(x.id)}>{title(x)}</button></React.Fragment>)}
   </div>
   <div className="bar finder-toolbar">
    <h2>{folder?title(folder):'Desktop'}</h2><div className="grow"/>
    <B label="Create item" cls="primary" on={e=>viaButton(e,backgroundActions().filter(a=>a.label.startsWith('New ')))}><Plus/>New</B>
    <B label={view==='grid'?'Switch to list view':'Switch to grid view'} on={()=>changeSetting('view',view==='grid'?'list':'grid')}>{view==='grid'?<List/>:<Grid2X2/>}</B>
    <B label="Folder actions" on={e=>viaButton(e,backgroundActions())}><MoreHorizontal/></B>
   </div>
   <div className="finder-search row"><Search/><input aria-label="Search this folder" value={q} onChange={e=>setQ(e.target.value)} placeholder="Search this folder"/>{q&&<B label="Clear search" on={()=>setQ('')}><X/></B>}</div>
  </>}
  {(selecting||selection.size>1)&&<div className="finder-selection row"><span>{ids.length} selected</span><B label="Select all" on={()=>setSelection(new Set(filtered.map(x=>x.id)))}><Check/>All</B><B label="Selected item actions" disabled={!ids.length} on={e=>viaButton(e,itemActions(selected[0],ids))}><MoreHorizontal/></B><B label="Clear selection" on={()=>{setSelection(new Set());setSelecting(false)}}><X/></B></div>}
  {favorites&&<div className="finder-selection row"><span>Favourites</span><B label="Show all items" on={()=>setFavorites(false)}><X/></B></div>}
  {desktop&&<StickyBoard entries={stickies} onOpen={onOpen} focusId={focusSticky}/>}
  <div id={desktop?'files':undefined} className={(desktop?'':'scroll ')+(view==='list'?'finder-list list':'finder-grid grid')+(dropTarget==='$background'?' finder-drop-target':'')} onClick={e=>{if(e.target===e.currentTarget){setSelection(new Set());if(desktop)suppressClick.current=0}}} onContextMenu={e=>{e.preventDefault();e.stopPropagation();showMenu(e.clientX,e.clientY,backgroundActions())}} onPointerDown={e=>{if(!(e.target as HTMLElement).closest('.finder-item'))startHold(e)}} onPointerMove={moveHold} onPointerUp={clearHold} onPointerCancel={clearHold} onDragOver={e=>dragOver(e,'$background')} onDragLeave={e=>{if(!e.currentTarget.contains(e.relatedTarget as Node))setDropTarget(null)}} onDrop={e=>asyncAction(()=>drop(e))}>
   {visible.map(entry=><div key={entry.id} data-file-id={entry.id} className={'item finder-item'+(selection.has(entry.id)?' selected':'')+(fileClipboard?.cut&&fileClipboard.ids.includes(entry.id)?' finder-cut':'')+(dropTarget===entry.id?' finder-drop-target':'')} onContextMenu={e=>itemMenu(e,entry)} onDragOver={e=>dragOver(e,entry.id)} onDrop={e=>asyncAction(()=>drop(e,entry))}>
    <button type="button" className="tile file-tile" aria-label={title(entry)+' — '+(isSticky(entry)?'Sticky Note':names[entry.type])} aria-pressed={selection.has(entry.id)} draggable onDragStart={e=>dragStart(e,entry)} onDragEnd={()=>{dragged=[];setDropTarget(null)}} onPointerDown={e=>startHold(e,entry)} onPointerMove={moveHold} onPointerUp={clearHold} onPointerCancel={clearHold} onClick={e=>{
     e.stopPropagation();if(performance.now()<suppressClick.current)return
     if(selecting||e.metaKey||e.ctrlKey||e.shiftKey){select(entry,e.shiftKey,e.metaKey||e.ctrlKey);return}
     if(mobile()||e.detail===0){open(entry)}else select(entry)
    }} onDoubleClick={e=>{e.preventDefault();if(!selecting&&!mobile())open(entry)}}><Icon x={entry}/><span className="file-name">{title(entry)}</span>{view==='list'&&<small>{isSticky(entry)?'Sticky Note':entry.type==='concept'?names.concept+(entry.label?' · '+entry.label:''):entry.label||names[entry.type]}</small>}{selecting&&selection.has(entry.id)&&<span className="finder-check"><Check/></span>}</button>
    <button type="button" className="more file-actions" title={'Actions for '+title(entry)} aria-label={'Actions for '+title(entry)} onClick={e=>{e.stopPropagation();const r=e.currentTarget.getBoundingClientRect();itemMenu(undefined,entry,r.left,r.bottom)}}><MoreHorizontal/></button>
   </div>)}
   {!filtered.length&&!desktop&&<div className="finder-empty empty"><Folder/><b>{q?'No matching items':favorites?'No favourites':'This folder is empty'}</b><p>{q?'Try a different search.':favorites?'Star an item from its menu.':'Create a folder, note, flashcard file, concept, flowchart or sticky note.'}</p>{!q&&!favorites&&<B label="Create an item" cls="primary" on={e=>viaButton(e,backgroundActions().filter(a=>a.label.startsWith('New ')))}><Plus/>New</B>}</div>}
  </div>
  {lastPage>0&&<div className="finder-pagination row"><B label="Previous page" disabled={pageIndex===0} on={()=>setPage(p=>Math.max(0,p-1))}><ArrowLeft/></B><span>Page {pageIndex+1} of {lastPage+1}</span><B label="Next page" disabled={pageIndex===lastPage} on={()=>setPage(p=>Math.min(lastPage,p+1))}><ArrowRight/></B></div>}
  {!desktop&&<footer>{filtered.length} {filtered.length===1?'item':'items'}{selection.size>0?' · '+ids.length+' selected':''}</footer>}
  {menuUI}
 </div>
}
