import CollectionSearch from '../shared/collection-search'
import React,{useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react'
import {createPortal} from 'react-dom'
import SystemAppIcon from './system-app-icon'
import {clampSystemIconPos,loadSystemIconPositions,saveSystemIconPositions,type SystemIconPosMap} from './system-icon-positions'
import AppGroups,{createAppGroup} from './app-groups'
import {appGroupEvent,readGroupLayout,moveFilesIntoAppGroup,moveSystemIntoAppGroup,autoGroupEligible,createAutoDesktopGroup,ensureDefaultSystemGroup,hydrateAppGroupsFromBackup,appGroupScope,type GroupShortcut} from './app-groups-state'
import {APP_GROUP_HOVER_MS,groupHoverReady,type GroupHover,type GroupProjection} from './app-group-membership'
import {openTrackerWizard,openTrackerEditor,copyTrackerCode,openTrackerAbout} from '../features/tracker/tracker-wizard'
import {TrackerDesktopWidgets} from '../features/tracker/tracker-widget'
import {scanFinderChunk} from './finder-scan'
import {InstallAppButton,requestAppInstall,useInstallAvailability} from '../pwa/install-app'
import {initialOverlayStyle,placeFixedOverlay,overlayBounds,currentSafeInsets} from './safe-area'
import {desktopSlotPlan,movedDesktopSlots,desktopGridShape,desktopSlotAt,createTrailingClickGate,sparseDesktopTarget,adjacentDesktopSlot,type DesktopStep} from './desktop-grid'
import {Image as ImageIcon,ArrowLeft,ArrowRight,ChevronRight,Grid2X2,List,Search,Plus,MoreHorizontal,FolderPlus,FileText,Layers3,Check,Star,Trash2,Palette,Download,Copy,Clipboard,Scissors,Info,Folder,Edit3,Move,Settings,ArrowUpDown,X,StickyNote,Lightbulb,GitBranch,Keyboard,Flame} from 'lucide-react'
import {Icon,B,modal,field} from '../shared/common'
import {clipboard as sessionClipboard,copyFiles,pasteFiles} from './clipboard'
import {flushAll} from '../shared/editor/drafts'
import StickyBoard,{isSticky} from '../features/sticky/sticky'
import {displayFileName,displayPath,collectionInputName,displayKindName} from './collection-routing'
import {fileNameParts,FileNameParts} from './file-name-label'
import {type Entry,type Kind,type StudyChange,names,isCollection,collectionExtensions,nameTaken,items,prefs,get,kids,chain,path,tree,topIds,trashed,transfer,validParent,fresh,norm,title,uniqueName,put,createFinderEntry,renameEntryManual,editEntryMetadataManual,arrangeFinderEntriesManual,positionDesktopSlotsManual,setFinderRootSettingManual,toast,changed,match} from '../storage/store'

export type FinderProps={id:string,onOpen:(id:string)=>void,onOpenTab?:(id:string)=>void,folderTabPanel?:string,onBack?:()=>void,onForward?:()=>void,canBack?:boolean,canForward?:boolean,onNavigate:(id:string)=>void,desktop?:boolean,onTrash?:()=>void,onFavourites?:()=>void,onPod?:()=>void,onSettings?:()=>void,onShortcuts?:()=>void,onFlowDocumentation?:()=>void,onAppearance?:()=>void,onSoftwareUpdate?:()=>void,onThemes?:()=>void,onWallpapers?:()=>void,onBackup?:()=>void,onSpotlight?:()=>void}
type Action={label:string,run?:()=>unknown,submenu?:Action[],icon?:React.ReactNode,disabled?:boolean,danger?:boolean,group?:string}
type DesktopTouchDrag={pointer:number;entry:string;x:number;y:number;lastX:number;lastY:number;timer:number;armed:boolean;moving:boolean;scrolling:boolean;groupHover?:(GroupHover&{timer:number})}
let dragged:string[]=[]
let dragCancelled=false
// Opening on stationary touch pointerup can move a new window underneath
// the browser's trailing compatibility click. Guard that one trusted touch
// click at document capture, including if the original Finder is unmounted.
// Any fresh pointer gesture or timeout clears the token. An actual mouse
// gesture has its own pointerdown, but WebKit's trailing compatibility click
// can report pointerType='mouse' without a new pointerdown. Keyboard clicks
// (detail=0) and nonmatching coordinates remain untouched.
let directTouchClickCleanup:(()=>void)|undefined
export function suppressDirectTouchClick(e:React.PointerEvent<HTMLButtonElement>){
 if(!e.nativeEvent.isTrusted||e.pointerType!=='touch')return
 directTouchClickCleanup?.()
 const x=e.clientX,y=e.clientY,deadline=performance.now()+800
 let timer:number
 const clear=()=>{window.clearTimeout(timer);document.removeEventListener('pointerdown',clear,true);document.removeEventListener('pointercancel',clear,true);document.removeEventListener('click',click,true);if(directTouchClickCleanup===clear)directTouchClickCleanup=undefined}
 const click=(c:MouseEvent)=>{
  if(!c.isTrusted||c.detail===0)return
  if(performance.now()>deadline){clear();return}
  // A trusted primary click at the completed touch coordinate with no fresh
  // pointerdown is the compatibility click, even when reported as a mouse.
  if(c.button!==0||Math.hypot(c.clientX-x,c.clientY-y)>12)return
  clear();c.preventDefault();c.stopImmediatePropagation()
 }
 directTouchClickCleanup=clear;document.addEventListener('pointerdown',clear,true);document.addEventListener('pointercancel',clear,true);document.addEventListener('click',click,true);timer=window.setTimeout(clear,800)
}
const mime='application/x-study-desktop-entries'
const FinderIcon=React.memo(Icon)
const pageSize=144
const sameEntries=(a:Entry[],b:Entry[])=>a.length===b.length&&a.every((x,i)=>x===b[i])
const nameCollator=new Intl.Collator(undefined,{numeric:true,sensitivity:'base'})
const orderNames=['Manual','Name','Kind','Date modified'] as const
type Sort=typeof orderNames[number]
const error=(e:unknown)=>toast(e instanceof Error?e.message:'Unable to complete the operation.')
const asyncAction=(f:()=>unknown)=>{try{void Promise.resolve(f()).catch(error)}catch(e){error(e)}}
const flush=()=>flushAll()
const now=()=>Date.now()
const canWrite=(parent:string)=>parent===''||get(parent)?.type==='folder'&&!trashed(parent)
function ordered(entries:Entry[],sort:Sort,desktop=false){
 const result=entries.slice(),name=(a:Entry,b:Entry)=>nameCollator.compare(displayFileName(a),displayFileName(b))||a.id.localeCompare(b.id)
 return result.sort((a,b)=>{
  if(sort==='Name')return name(a,b)
  if(sort==='Kind')return a.type.localeCompare(b.type)||name(a,b)
  if(sort==='Date modified')return b.updated-a.updated||name(a,b)
  return (desktop?(a.slot??a.order)-(b.slot??b.order):a.order-b.order)||name(a,b)
 })
}
// A path copied from the breadcrumb or displayed destination can use
// slash or arrow separators. Preserve the original name search as well.
const destinationPathQuery=(value:string)=>norm(value.replace(/\s*(?:\/|→|›)\s*/g,' / '))
function DestinationPicker({choices}:{choices:string[]}){
 const [selected,setSelected]=useState(choices[0]??''),[query,setQuery]=useState(''),[page,setPage]=useState(0),[revision,setRevision]=useState(0)
 useEffect(()=>{const refresh=(event:Event)=>{const detail=(event as CustomEvent<StudyChange>).detail;if(!detail||detail.kind==='entries')setRevision(r=>r+1)};window.addEventListener('study-change',refresh);return()=>window.removeEventListener('study-change',refresh)},[])
 // Keep live labels, not dereferences of stale IDs captured by the menu.
 // The displayed selection is never silently switched to Desktop.
 const rows=useMemo(()=>choices.flatMap(id=>{if(!id)return [{id,label:'Desktop'}];const entry=get(id);return entry?.type==='folder'&&!trashed(id)?[{id,label:title(entry)}]:[]}),[choices,revision])
 const q=norm(query),pathQ=destinationPathQuery(query),pathSearch=/[\/→›]/.test(query)
 const filtered=useMemo(()=>rows.filter(row=>!q||norm(row.label).includes(q)||pathSearch&&destinationPathQuery(path(row.id)).includes(pathQ)),[rows,q,pathQ,pathSearch])
 const maxPage=Math.max(0,Math.ceil(filtered.length/72)-1),p=Math.min(page,maxPage),pageRows=filtered.slice(p*72,(p+1)*72),selectedAvailable=rows.some(row=>row.id===selected)
 return <><label>Search destination<input aria-label="Search destination folders" value={query} onChange={e=>{setQuery(e.target.value);setPage(0)}} placeholder="Folder name or path"/></label><input type="hidden" name="destination" value={selected}/><div className="finder-destination-list" role="group" aria-label="Destination folders">{pageRows.map(row=><button type="button" key={row.id} className={'match '+(selected===row.id?'pressed':'')} aria-pressed={selected===row.id} onClick={()=>setSelected(row.id)}><Folder/><span className="truncate">{row.label}<small>{row.id?path(row.id):'Root'}</small></span>{selected===row.id&&<Check/>}</button>)}</div>{!pageRows.length&&<p className="muted">No matching destinations.</p>}{maxPage>0&&<div className="row"><B label="Previous destinations" disabled={!p} on={()=>setPage(p-1)}><ArrowLeft/></B><span>{p+1}/{maxPage+1}</span><B label="Next destinations" disabled={p===maxPage} on={()=>setPage(p+1)}><ArrowRight/></B></div>}<p className="muted" aria-live="polite">{selectedAvailable?'Selected: '+(selected?path(selected):'Desktop'):'Selected destination unavailable. Choose another folder.'}</p></>
}

export function createItem(parent:string,kind:Exclude<Kind,'card'>,onCreate?:(entry:Entry)=>void){
 if(!canWrite(parent)){toast('Choose an existing folder.');return}
 if(kind!=='folder'&&!isCollection(kind)){toast('Choose a collection file type.');return}
 modal('New '+displayKindName(kind),<><label>Name<input name="name" required placeholder={kind==='folder'?'Folder name':displayKindName(kind)+' title'} maxLength={160} autoComplete="off"/>{isCollection(kind)&&<small>File extension: {collectionExtensions[kind]}</small>}</label></>,'Create',async f=>{
  if(!canWrite(parent))throw Error('The destination is no longer available.')
  const n=collectionInputName(field(f,'name'),kind)
  if(!n)throw Error('Enter a name.')
  const e=fresh(kind,parent,uniqueName(n,parent,'',kind))
  if(kind==='folder')e.symbol=''
  if(parent===''){e.slot=kids('').reduce((max,x)=>Math.max(max,Number.isFinite(x.slot)?x.slot!:-1),-1)+1}
  const created=await createFinderEntry(e);onCreate?.(created)
 })
}

export function ShortcutsContent(){
  return <div className="finder-shortcuts"><p className="muted">Finder keyboard commands work when a file or folder is focused, not while typing in an editor.</p><h3>Keyboard</h3><dl>
   <dt>Search everywhere</dt><dd><kbd>Ctrl / ⌘</kbd> + <kbd>K</kbd> or <kbd>Space</kbd></dd>
   <dt>New folder</dt><dd><kbd>Ctrl / ⌘</kbd> + <kbd>Shift</kbd> + <kbd>N</kbd></dd>
   <dt>Open actions</dt><dd><kbd>Shift</kbd> + <kbd>F10</kbd> or <kbd>Context menu</kbd></dd>
   <dt>Navigate focused files</dt><dd><kbd>Arrow keys</kbd> or <kbd>Home</kbd> / <kbd>End</kbd></dd>
   <dt>Position focused desktop icon (Manual sort)</dt><dd><kbd>Ctrl / ⌘</kbd> + <kbd>Shift</kbd> + <kbd>Arrow keys</kbd> — moves one cell; occupied cell swaps positions.</dd>
   <dt>Extend selection</dt><dd><kbd>Shift</kbd> + <kbd>Arrow keys</kbd></dd>
   <dt>Open focused file</dt><dd><kbd>Enter</kbd></dd>
   <dt>Toggle selection</dt><dd><kbd>Space</kbd></dd>
   <dt>Select all</dt><dd><kbd>Ctrl / ⌘</kbd> + <kbd>A</kbd></dd>
   <dt>Copy / Cut / Paste</dt><dd><kbd>Ctrl / ⌘</kbd> + <kbd>C</kbd> / <kbd>X</kbd> / <kbd>V</kbd></dd>
   <dt>Rename selected file</dt><dd><kbd>F2</kbd></dd>
   <dt>Move selection to Trash</dt><dd><kbd>Delete</kbd> (confirmation)</dd>
   <dt>Clear selection / dismiss menu</dt><dd><kbd>Esc</kbd></dd>
  </dl><h3>Touch &amp; pointer</h3><dl>
   <dt>Desktop or file actions</dt><dd>Right-click or touch and hold</dd>
   <dt>Open a file</dt><dd>Double-click or tap on mobile</dd>
   <dt>Show open windows</dt><dd>Tap or swipe up on the bottom handle</dd>
   <dt>Switch windows</dt><dd>Swipe left or right on the bottom handle</dd>
  </dl></div>
 }

/** Display only help for the active device's primary input. The pointer
 * media queries react to input changes (e.g. a tablet mouse), rather than
 * guessing from a browser brand or user agent string. */
function DesktopCreationHint({empty}:{empty:boolean}){
 const detect=()=>window.matchMedia('(pointer: coarse)').matches||(!window.matchMedia('(pointer: fine)').matches&&window.innerWidth<=650)
 const [touch,setTouch]=useState(detect)
 useEffect(()=>{
  const coarse=window.matchMedia('(pointer: coarse)'),fine=window.matchMedia('(pointer: fine)')
  const update=()=>setTouch(detect())
  coarse.addEventListener?.('change',update);fine.addEventListener?.('change',update);window.addEventListener('resize',update)
  return()=>{coarse.removeEventListener?.('change',update);fine.removeEventListener?.('change',update);window.removeEventListener('resize',update)}
 },[])
 return <p id="desktop-creation-help" className={empty?'desktop-creation-hint':'sr-only'}>{touch?'Touch and hold the desktop to create files or search.':<>Right-click the desktop to create files or search.<span>Keyboard: Shift+F10 for actions; Ctrl or Command+K to search; Ctrl or Command+Shift+N for a folder.</span></>}</p>
}
function Finder({id,onOpen,onOpenTab,folderTabPanel,onBack,onForward,canBack,canForward,onNavigate,desktop=false,onTrash,onFavourites,onPod,onSettings,onShortcuts,onFlowDocumentation,onAppearance,onSoftwareUpdate,onThemes,onWallpapers,onBackup,onSpotlight}:FinderProps){
 const installAvailability=useInstallAvailability()
 const groupLaunchers={onOpen,systems:{Settings:onSettings,Trash:onTrash,Shortcuts:onShortcuts,'Flowchart Documentation':onFlowDocumentation,Favourites:onFavourites,Pod:onPod}}
 const [rev,setRev]=useState(0),[,setClipboardRev]=useState(0),[groupRev,setGroupRev]=useState(0)
 useEffect(()=>{
  if(!desktop)return
  try{
   const scope=appGroupScope()
   void hydrateAppGroupsFromBackup(scope).then(()=>{
    if(localStorage.getItem(scope)===null)ensureDefaultSystemGroup(scope)
    setGroupRev(n=>n+1)
   })
  }catch{/* ignore */}
 },[desktop])
 useEffect(()=>{const refresh=()=>setGroupRev(n=>n+1);for(const event of [appGroupEvent,'study-change','storage'])window.addEventListener(event,refresh);return()=>{for(const event of [appGroupEvent,'study-change','storage'])window.removeEventListener(event,refresh)}},[])
 const groupLayout=useMemo<GroupProjection>(()=>{try{return readGroupLayout(name=>!!groupLaunchers.systems[name as keyof typeof groupLaunchers.systems])}catch{return {groups:[],owners:new Map()}}},[groupRev,onSettings,onTrash,onShortcuts,onFlowDocumentation,onFavourites,onPod])
 const systemIconVisible=(name:string)=>!groupLayout.owners.has(`system:${name}` as GroupShortcut)
 useEffect(()=>{const update=(event:Event)=>{
  const detail=(event as CustomEvent<StudyChange>).detail
  // Preferences/global restore retain the broad invalidation. Entry mutations
  // affect this folder's children, its own settings or its breadcrumb ancestry.
  if(!detail||detail.kind==='entries'&&(detail.parents.includes(id)||detail.ids.includes(id)||id&&chain(id).some(x=>detail.ids.includes(x.id))))setRev(n=>n+1)
 },clipboardUpdate=()=>setClipboardRev(n=>n+1);window.addEventListener('study-change',update);window.addEventListener('study-clipboard',clipboardUpdate);return()=>{window.removeEventListener('study-change',update);window.removeEventListener('study-clipboard',clipboardUpdate)}},[id])
 const [selection,setSelection]=useState<Set<string>>(new Set()),anchor=useRef('')
 const [focusedId,setFocusedId]=useState('')
 const [renaming,setRenaming]=useState<{entry:Entry,value:string,error:string,busy:boolean}|null>(null)
 const renameInput=useRef<HTMLInputElement>(null),renameLock=useRef(false),renameLive=useRef(true)
 useEffect(()=>{renameLive.current=true;return()=>{renameLive.current=false}},[])
 useLayoutEffect(()=>{if(!renaming)return;renameInput.current?.focus({preventScroll:true});renameInput.current?.select()},[renaming?.entry.id])
 const [q,setQ]=useState(''),[page,setPage]=useState(0),[selecting,setSelecting]=useState(false),[favorites,setFavorites]=useState(false)
 const [searchOpen,setSearchOpen]=useState(false)

 const folder=get(id)
 const rawSort=(desktop?prefs.sort:folder?.sort??prefs.sort) as Sort|undefined
 const sort=rawSort&&orderNames.includes(rawSort)?rawSort:'Manual'
 const view=(desktop?'grid':folder?.view??prefs.view)==='list'?'list':'grid'
 const [menu,setMenu]=useState<{x:number,y:number,actions:Action[],label?:string,parent?:{actions:Action[],label?:string},side?:boolean,focusLabel?:string}|null>(null)
 const menuGeneration=useRef(0)
 const actionTouch=useRef<{pointer:number,entry:string,x:number,y:number,moved:boolean}|null>(null)
 const menuRef=useRef<HTMLDivElement>(null),submenuRef=useRef<HTMLDivElement>(null),menuReturn=useRef<HTMLElement|null>(null),menuDismissArmed=useRef(false), hold=useRef<{timer:number,x:number,y:number}|null>(null), contextSuppressUntil=useRef(0), container=useRef<HTMLDivElement>(null)
 const [dropTarget,setDropTarget]=useState<string|null>(null)
 const trailingClick=useMemo(()=>createTrailingClickGate(),[])
 const touchDrag=useRef<DesktopTouchDrag|null>(null),ghostRef=useRef<HTMLDivElement>(null)
 const [touchGhost,setTouchGhost]=useState<{entry:Entry;x:number;y:number}|null>(null)
 const [columns,setColumns]=useState(1)
 const keyboardSlotBusy=useRef(false)
 const clipboard=sessionClipboard.currentFile(),cutIds=useMemo(()=>new Set(clipboard?.cut?clipboard.ids:[]),[clipboard])
 const scrollRef=useRef<HTMLDivElement>(null)
 const stickies=useMemo(()=>desktop?ordered(kids('').filter(x=>isSticky(x)&&!trashed(x.id)&&!groupLayout.owners.has(`file:${x.id}`)),'Manual',true):[],[desktop,rev,groupLayout])
 // Storage still owns the in-memory source. Avoid re-sorting an unchanged folder
 // on unrelated document saves and do not rescan content on selection/clipboard.
 const orderCache=useRef<{folder:string,sort:Sort,desktop:boolean,source:Entry[],ordered:Entry[]}|null>(null)
 const entries=useMemo(()=>{
  const source=kids(id).filter(x=>x.type!=='card'&&(!desktop||!isSticky(x))&&!groupLayout.owners.has(`file:${x.id}`))
  const cached=orderCache.current
  if(cached&&cached.folder===id&&cached.sort===sort&&cached.desktop===desktop&&sameEntries(cached.source,source))return cached.ordered
  const list=ordered(source,orderNames.includes(sort)?sort:'Manual',desktop)
  orderCache.current={folder:id,sort,desktop,source,ordered:list};return list
 },[id,rev,sort,desktop,groupLayout])
 const positions=useMemo(()=>new Map(entries.map((x,i)=>[x.id,i])),[entries])
 const candidates=useMemo(()=>favorites?entries.filter(x=>x.star):entries,[entries,favorites])
 const query=norm(q)
 const visibleGroups=groupLayout.groups.filter(g=>g.parentId===id&&!favorites&&(!query||norm(g.name).includes(query)||g.shortcuts.some(key=>key.startsWith('system:')?norm(key.slice(7)).includes(query):!!get(key.slice(5))&&norm(displayFileName(get(key.slice(5))!)).includes(query))))
 const [result,setResult]=useState<{source:Entry[],query:string,matches:Entry[]}|null>(null)
 // Bounded, cancellable per-tick scan. Never present old-query results as new ones.
 useEffect(()=>{
  if(!query){setResult(null);return}
  let offset=0,timer=0,stopped=false;const matches:Entry[]=[]
  const step=()=>{
   if(stopped)return
   offset=scanFinderChunk(candidates,offset,matches,entry=>match(entry,query)||norm(displayFileName(entry)).includes(query))
   if(offset>=candidates.length)setResult({source:candidates,query,matches})
   else timer=window.setTimeout(step,0)
  }
  timer=window.setTimeout(step,80)
  return()=>{stopped=true;window.clearTimeout(timer)}
 },[candidates,query])
 const searching=!!query&&!(result?.source===candidates&&result.query===query)
 const filtered=query?(searching?[]:result!.matches):candidates
 const lastPage=Math.max(0,Math.ceil(filtered.length/pageSize)-1)
 const pageIndex=Math.min(page,lastPage),visible=useMemo(()=>filtered.slice(pageIndex*pageSize,(pageIndex+1)*pageSize),[filtered,pageIndex])
 // Selection spans pages, but never includes results hidden by a query/filter.
 const visibleSelection=useMemo(()=>{const allowed=(query||favorites)?new Set(filtered.map(x=>x.id)):null;return new Set([...selection].filter(id=>positions.has(id)&&(!allowed||allowed.has(id))))},[selection,positions,query,favorites,filtered])
 const selected=useMemo(()=>[...visibleSelection].map(id=>positions.get(id)!).sort((a,b)=>a-b).map(i=>entries[i]),[entries,positions,visibleSelection])
 const focusId=visible.some(x=>x.id===focusedId)?focusedId:visible[0]?.id
 const desktopTouchMode=desktop&&view==='grid'&&!query&&!favorites&&entries.length<=pageSize
 const slotMode=desktopTouchMode&&sort==='Manual'
 const slots=useMemo(()=>slotMode?desktopSlotPlan(entries):new Map<string,number>(),[entries,slotMode])
 useLayoutEffect(()=>{
  const el=scrollRef.current;if(!slotMode||!el)return
  const measure=()=>{const shape=desktopGridShape(el);if(shape)setColumns(shape.widths.length)}
  measure();if(typeof ResizeObserver!=='undefined'){const ob=new ResizeObserver(measure);ob.observe(el);return()=>ob.disconnect()}
  window.addEventListener('resize',measure);return()=>window.removeEventListener('resize',measure)
 },[slotMode,rev,view])

 // Use the same compact Home inset as the system shortcuts on wide pointer
 // desktops, reserving the former top strip only if a real tile would meet
 // the collapsed Island or update control. This is presentation only: saved
 // grid slot identities, ordering, drag targets and mobile spacing stay intact.
 useLayoutEffect(()=>{
  const workspace=container.current?.closest<HTMLElement>('#desktop'),grid=scrollRef.current
  if(!desktop||!workspace||!grid)return
  const media=window.matchMedia('(min-width:651px) and (pointer:fine)')
  let frame=0,disposed=false
  const measure=()=>{
   if(disposed)return
   if(!media.matches||view!=='grid'||workspace.inert||container.current?.classList.contains('has-stickies')||selecting||visibleSelection.size>1){delete workspace.dataset.compactHomeTop;return}
   const island=document.querySelector<HTMLElement>('.dynamic-island')
   if(island?.classList.contains('expanded'))return
   const top=currentSafeInsets().top+10,delta=parseFloat(getComputedStyle(workspace).paddingTop)-top
   const controls=[workspace.querySelector<HTMLElement>('.desktop-actions'),island?.querySelector<HTMLElement>('.island-pill')].filter((e):e is HTMLElement=>!!e&&e.getClientRects().length>0&&e.getBoundingClientRect().width>0).map(e=>e.getBoundingClientRect())
   const overlaps=Array.from(grid.querySelectorAll<HTMLElement>(':scope > .finder-item > .file-tile')).some(tile=>{
    const r=tile.getBoundingClientRect(),y=r.top-delta,bottom=r.bottom-delta
    return controls.some(c=>r.left<c.right+4&&r.right>c.left-4&&y<c.bottom+4&&bottom>c.top-4)
   })
   const value=overlaps?'reserved':'compact'
   if(workspace.dataset.compactHomeTop!==value)workspace.dataset.compactHomeTop=value
  }
  const schedule=()=>{if(!frame)frame=requestAnimationFrame(()=>{frame=0;measure()})}
  const resize=typeof ResizeObserver!=='undefined'?new ResizeObserver(schedule):undefined
  const controls=()=>[workspace,grid,workspace.querySelector('.desktop-actions'),document.querySelector('.dynamic-island .island-pill')].filter((e):e is Element=>!!e)
  const observe=()=>{resize?.disconnect();controls().forEach(e=>resize?.observe(e));schedule()}
  const changes=typeof MutationObserver!=='undefined'?new MutationObserver(observe):undefined
  const actions=workspace.querySelector('.desktop-actions'),island=document.querySelector('.dynamic-island')
  if(actions)changes?.observe(actions,{childList:true,subtree:true,attributes:true,attributeFilter:['hidden','class']})
  if(island)changes?.observe(island,{attributes:true,attributeFilter:['class']})
  changes?.observe(workspace,{attributes:true,attributeFilter:['inert']})
  observe();measure();window.addEventListener('resize',schedule);media.addEventListener?.('change',schedule)
  return()=>{disposed=true;if(frame)cancelAnimationFrame(frame);resize?.disconnect();changes?.disconnect();window.removeEventListener('resize',schedule);media.removeEventListener?.('change',schedule);delete workspace.dataset.compactHomeTop}
 },[desktop,view,columns,visible,stickies.length,selecting,visibleSelection.size])

 // Clear immediately after changing filters, so clearing the search cannot revive stale selections.
 useLayoutEffect(()=>{setSelection(new Set());anchor.current='';setFocusedId('');setMenu(null)},[query,favorites])
 useEffect(()=>{if(scrollRef.current)scrollRef.current.scrollTop=0},[id,pageIndex,view,query,favorites,sort])
 useLayoutEffect(()=>{setSelection(new Set());anchor.current='';setQ('');setSearchOpen(false);setPage(0);setFavorites(false);setSelecting(false);setMenu(null);setRenaming(null)},[id])
 useLayoutEffect(()=>{setPage(0)},[q,favorites,sort])
 useEffect(()=>{
  const clearVisual=()=>{setDropTarget(null)}
  const cancel=()=>{dragged=[];dragCancelled=true;clearVisual();clearHold();const g=touchDrag.current;if(g){touchDrag.current=null;window.clearTimeout(g.timer);clearGroupHover(g);setTouchGhost(null);armTrailingClick()}}
  const leave=(e:DragEvent)=>{if(!e.relatedTarget)clearVisual()}
  // Native HTML dragstart itself cancels the initiating mouse PointerEvent.
  // That is not a drag cancellation: only an actual captured touch gesture
  // (or a separate non-drag pointer sequence) should clear on pointercancel.
  const pointerCancel=(e:PointerEvent)=>{if(touchDrag.current&&touchDrag.current.pointer===e.pointerId)cancel();else if(!dragged.length)clearVisual()}
  const escape=(e:KeyboardEvent)=>{if(e.key==='Escape')cancel()}
  // Capture drop only clears the cue; the target still reads drag IDs before
  // dragend. Blur/cancel/escape abort the gesture across every Finder surface.
  document.addEventListener('drop',clearVisual,true);document.addEventListener('dragend',cancel,true);document.addEventListener('dragleave',leave,true)
  document.addEventListener('pointercancel',pointerCancel,true);document.addEventListener('keydown',escape,true);window.addEventListener('blur',cancel)
  return()=>{document.removeEventListener('drop',clearVisual,true);document.removeEventListener('dragend',cancel,true);document.removeEventListener('dragleave',leave,true);document.removeEventListener('pointercancel',pointerCancel,true);document.removeEventListener('keydown',escape,true);window.removeEventListener('blur',cancel);if(hold.current)window.clearTimeout(hold.current.timer);if(touchDrag.current){window.clearTimeout(touchDrag.current.timer);clearGroupHover(touchDrag.current)}}
 },[])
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
 async function changeSetting(key:'sort'|'view',value:string){
  await flush();if(!id||desktop){await setFinderRootSettingManual(key,value)}else {const x=get(id);if(!x||trashed(id))throw Error('This folder is no longer available.');await editEntryMetadataManual(x,{[key]:value},x.updated)}
 }
 function rename(entry:Entry){
  if(renameLock.current)return
  setFocusedId(entry.id);setSelection(new Set([entry.id]));setRenaming({entry,value:title(entry),error:'',busy:false})
 }
 function finishRename(entryId:string){
  const previous=document.activeElement
  setRenaming(null)
  requestAnimationFrame(()=>{
   if(!renameLive.current||document.activeElement!==document.body&&document.activeElement!==previous)return
   const tile=Array.from(container.current?.querySelectorAll<HTMLElement>('[data-file-id] .file-tile')??[]).find(el=>el.closest<HTMLElement>('[data-file-id]')?.dataset.fileId===entryId)
   tile?.focus({preventScroll:true})
  })
 }
 async function commitRename(){
  const current=renaming
  if(!current||renameLock.current)return
  renameLock.current=true;setRenaming({...current,busy:true,error:''})
  try{
   await flush();const x=get(current.entry.id)
   if(!x||trashed(x.id))throw Error('This item no longer exists.')
   if(x.name!==current.entry.name||x.parentId!==current.entry.parentId)throw Error('This item changed. Cancel and rename the current item again.')
   const raw=current.value.trim(),name=raw===x.name?raw:collectionInputName(raw,x.type)
   if(!name)throw Error('Enter a name.')
   if(nameTaken(name,x.parentId,x.id,x.type))throw Error('This name is already used here.')
   if(name!==x.name)await renameEntryManual(current.entry,name,now())
   if(renameLive.current)finishRename(x.id)
  }catch(e){if(renameLive.current)setRenaming(old=>old?.entry.id===current.entry.id?{...old,busy:false,error:e instanceof Error?e.message:'Could not rename this item.'}:old)}
  finally{renameLock.current=false}
 }
 function properties(entry:Entry){
  if(entry.type==='tracker'){openTrackerEditor(entry);return}
  const isFolder=entry.type==='folder'
  modal('Properties',<><label>Name<input name="name" required maxLength={160} defaultValue={title(entry)}/>{isCollection(entry.type)&&<small>File extension: {fileNameParts(displayFileName(entry),entry.type).suffix}</small>}</label><dl className="finder-properties"><dt>Type</dt><dd>{isSticky(entry)?'Sticky Note':displayKindName(entry.type)}</dd><dt>Location</dt><dd>{displayPath(entry.parentId)}</dd><dt>Modified</dt><dd>{Number.isFinite(new Date(entry.updated).getTime())?new Date(entry.updated).toLocaleString():'—'}</dd>{(isFolder||isCollection(entry.type))&&<><dt>Contains</dt><dd>{kids(entry.id).length} items</dd>{isFolder&&<><dt>Descendants</dt><dd>{tree([entry.id]).length-1}</dd></>}</>}</dl><label className="row"><input type="checkbox" name="favorite" defaultChecked={entry.star}/>Favourite</label></>,'Apply',async f=>{
   await flush();const x=get(entry.id);if(!x||trashed(x.id))throw Error('This item no longer exists.')
   const raw=field(f,'name'),name=raw===x.name?raw:collectionInputName(raw,x.type);if(!name)throw Error('Enter a name.')
   if(nameTaken(name,x.parentId,x.id,x.type))throw Error('This name is already used here.')
   await editEntryMetadataManual(entry,{name,star:f.has('favorite')},now())
  })
 }
 function folderAppearance(entry:Entry){
  modal('Folder appearance',<><label>Colour<select name="color" defaultValue={entry.color??'0'}>{[['0','Blue'],['-70','Green'],['-130','Yellow'],['-170','Orange'],['125','Pink'],['60','Purple'],['180','Red'],['270','Teal']].map(([n,label])=><option key={n} value={n}>{label}</option>)}</select></label><label>Icon / emoji (optional)<input name="symbol" defaultValue={entry.symbol??''} placeholder="📚" maxLength={16}/></label><p className="muted">Leave the icon blank to use the plain folder.</p></>,'Apply',async f=>{
   await flush();const x=get(entry.id);if(!x||x.type!=='folder'||trashed(x.id))throw Error('Folder not found.')
   await editEntryMetadataManual(entry,{color:field(f,'color'),symbol:field(f,'symbol')},now())
  })
 }
 function mark(ids:string[],value:boolean){
  asyncAction(async()=>{await flush();const entries=ids.map(get).filter((x):x is Entry=>!!x&&!trashed(x.id));await put(...entries.map(x=>({...x,star:value})))})
 }
 function copy(ids:string[],cut=false){
  if(ids.some(k=>get(k)?.type==='tracker')){toast('Tracker apps live only on the Desktop.');return}
  if(!copyFiles(ids,cut)){toast('Select up to 128 available files.');return}toast((cut?'Cut ':'Copied ')+sessionClipboard.currentFile()!.ids.length+' item(s)')
 }
 async function paste(to=id){
  const c=sessionClipboard.currentFile();if(!c?.ids.length){toast('Nothing to paste.');return}
  const source=container.current
  const moved=await pasteFiles(c.id,to,()=>!!source?.isConnected&&source===container.current&&!source.closest('[hidden],[inert]')&&source.dataset.finderId===id)
  if(!moved.length){toast('Nothing to paste.');return}
  if(to===id)setSelection(new Set(moved.filter(x=>x.parentId===id).map(x=>x.id)))
  toast(c.cut?'Moved':'Pasted')
 }
 function move(ids:string[]){
  if(ids.some(k=>get(k)?.type==='tracker')){toast('Tracker apps live only on the Desktop.');return}
  const roots=topIds(ids),excluded=new Set(tree(roots)), choices=['',...Array.from(items.values()).filter(x=>x.type==='folder'&&!excluded.has(x.id)&&!trashed(x.id)).map(x=>x.id)]
  if(!roots.length||!choices.length){toast('No valid destination.');return}
  modal('Move '+roots.length+' item(s)',<DestinationPicker choices={choices}/>,'Move',async f=>{
   const to=field(f,'destination')
   const validate=()=>{if(!canWrite(to)||roots.some(key=>{const entry=get(key);return !entry||trashed(key)||!validParent(entry,to)}))throw Error('The source or destination changed. Choose an available folder.')}
   await flush();validate();await transfer(roots,to,false,validate);setSelection(new Set());toast('Moved')
  })
 }
 function duplicate(ids:string[]){
  if(ids.some(k=>get(k)?.type==='tracker')){toast('Tracker apps live only on the Desktop.');return}
  asyncAction(async()=>{await flush();const copied=await transfer(ids,id,true);setSelection(new Set(copied.filter(e=>e.parentId===id).map(e=>e.id)));toast('Duplicated')})
 }
 function trash(ids:string[]){
  const roots=topIds(ids),total=tree(roots).length
  modal('Move to Trash?',<p>{roots.length} selected item(s){total>roots.length?' and '+(total-roots.length)+' descendant(s)':''} will move to Trash. You can restore them later.</p>,'Move to Trash',async()=>{
   await flush();const current=roots.map(get).filter((x):x is Entry=>!!x&&!trashed(x.id));if(!current.length)throw Error('The selection is no longer available.')
   await put(...current.map(x=>({...x,trash:now()})));setSelection(new Set());toast('Moved to Trash')
  },true)
 }
 async function arrange(mode:Sort){
  await flush();const list=ordered(kids(id).filter(x=>x.type!=='card'&&!trashed(x.id)),mode,desktop);if(!list.length){toast('No items to arrange');return}await arrangeFinderEntriesManual(list,id,desktop);toast('Arranged')
 }
 function itemActions(entry:Entry,ids:string[]):Action[]{
  const single=ids.length===1,anyUnstarred=ids.some(k=>!get(k)?.star)
  if(single&&entry.type==='tracker'){
   return [
    {label:'Edit',icon:<Edit3/>,run:()=>openTrackerEditor(entry)},
    {label:'Delete',icon:<Trash2/>,run:()=>trash(ids),danger:true},
    {label:'Copy code',icon:<Copy/>,run:()=>void copyTrackerCode(entry)},
    {label:'About',icon:<Info/>,run:()=>openTrackerAbout(entry)}
   ]
  }
  const hasTracker=ids.some(k=>get(k)?.type==='tracker')
  return [
   ...(!selecting?[{label:'Select',icon:<Check/>,run:()=>{setSelecting(true);setSelection(new Set([...ids,entry.id]));anchor.current=entry.id;setFocusedId(entry.id);requestAnimationFrame(()=>Array.from(container.current?.querySelectorAll<HTMLButtonElement>('.file-tile')??[]).find(b=>b.closest<HTMLElement>('[data-file-id]')?.dataset.fileId===entry.id)?.focus({preventScroll:true}))}}]:[]),
   ...(single?[{label:'Open',icon:<Folder/>,run:()=>open(entry)},{label:'Open in New Window',icon:<Grid2X2/>,run:()=>open(entry,true)},...(entry.type==='folder'&&onOpenTab?[{label:'Open in New Tab',icon:<Plus/>,run:()=>onOpenTab(entry.id)}]:[]),{label:'Rename',icon:<Edit3/>,run:()=>rename(entry)}]:[]),
   ...(!hasTracker?[{label:'Copy',icon:<Copy/>,run:()=>copy(ids)},{label:'Cut',icon:<Scissors/>,run:()=>copy(ids,true)}]:[]),
   ...(single&&entry.type==='folder'?[{label:'Paste into folder',icon:<Clipboard/>,run:()=>paste(entry.id),disabled:!clipboard?.ids.length}]:[]),
   ...(!hasTracker?[{label:'Duplicate',icon:<Copy/>,run:()=>duplicate(ids)},{label:'Move to…',icon:<Move/>,run:()=>move(ids)}]:[]),
   {label:anyUnstarred?'Add to favourites':'Remove from favourites',icon:<Star/>,run:()=>mark(ids,anyUnstarred)},
   ...(single&&entry.type==='folder'?[{label:'Folder appearance',icon:<Palette/>,run:()=>folderAppearance(entry)}]:[]),
   ...(single?[{label:'Properties',icon:<Info/>,run:()=>properties(entry)}]:[]),
   {label:'Move to Trash',icon:<Trash2/>,run:()=>trash(ids),danger:true}
  ]
 }
 function newFileActions():Action[]{
  return [
   {label:'Terms .terms',icon:<Layers3/>,run:()=>newItem('deck')},
   {label:'Notes .notes',icon:<FileText/>,run:()=>newItem('notes')},
   {label:'Concept .concept',icon:<Lightbulb/>,run:()=>newItem('concepts')},
   {label:'Flowchart .flowchart',icon:<GitBranch/>,run:()=>newItem('flowcharts')},
   {label:'Sticky .sticky',icon:<StickyNote/>,run:()=>newItem('stickies')},
   ...(desktop?[{label:'Tracker .tracker',icon:<Flame/>,run:()=>openTrackerWizard('',created=>{onOpen(created.id)})}]:[])
  ]
 }
 // Both the Finder + and background menus use the same compact creation
 // group. Keep folder creation distinct from the authored file submenu.
 function creationActions():Action[]{return [
   {label:'New Folder',icon:<FolderPlus/>,run:()=>newItem('folder'),group:'Files'},
   {label:'New File',icon:<FileText/>,submenu:newFileActions(),group:'Files'},
   {label:'Create App Group',icon:<Grid2X2/>,run:()=>createAppGroup(id,groupLaunchers),group:'Files'}
 ]}
 function backgroundActions():Action[]{
  return [
   ...creationActions(),
   {label:'Paste',icon:<Clipboard/>,run:()=>paste(),disabled:!clipboard?.ids.length,group:'Files'},
   {label:selecting?'Exit selection':'Select multiple',icon:<Check/>,group:'Selection',run:()=>{setSelecting(s=>!s);setSelection(new Set())}},
   ...(desktop&&onFavourites?[{label:'Favourites',icon:<Star/>,group:'Selection',run:onFavourites}]:[{label:favorites?'Show all items':'Show favourites',icon:<Star/>,group:'Selection',run:()=>setFavorites(s=>!s)}]),
   ...(onSpotlight?[{label:'Search all',icon:<Search/>,group:'Search',run:onSpotlight}]:[]),
   {label:'Arrange by',icon:<Grid2X2/>,group:'Settings',submenu:orderNames.map(mode=>({label:mode,icon:<Grid2X2/>,run:()=>arrange(mode)}))},
   {label:'Sort by',icon:<ArrowUpDown/>,group:'Settings',submenu:orderNames.map(mode=>({label:mode,icon:mode===sort?<Check/>:<ArrowUpDown/>,run:()=>changeSetting('sort',mode)}))},
   ...(onSettings?[{label:'Settings',icon:<Settings/>,run:onSettings,group:'Settings'}]:[]),
   ...(desktop&&installAvailability!=='hidden'?[{label:'Install App',icon:<Download/>,run:requestAppInstall,group:'Settings'}]:[]),
   ...(!desktop&&onTrash?[{label:'Trash',icon:<Trash2/>,group:'Settings',run:onTrash}]:[]),
   {label:'Properties',icon:<Info/>,group:'Settings',run:()=>folder?properties(folder):modal('Desktop properties',<><p>{kids('').length} items on Desktop</p><p className="muted">Stored locally in this browser. No cloud sync. Use Backup &amp; Restore to create a copy.</p></>)}
  ]
 }
 function showMenu(x:number,y:number,actions:Action[],label?:string){
  menuGeneration.current++
  menuReturn.current=document.activeElement instanceof HTMLElement?document.activeElement:null
  menuDismissArmed.current=false
  setMenu({x,y,actions,label})
 }
 function closeMenu(restore=true){
  const generation=++menuGeneration.current,target=menuReturn.current
  setMenu(null)
  if(restore)requestAnimationFrame(()=>{if(menuGeneration.current===generation&&target?.isConnected)target.focus({preventScroll:true})})
 }
 function canSideMenu(){
  const root=menuRef.current?.getBoundingClientRect(),bounds=overlayBounds()
  return !!root&&root.width>0&&!mobile()&&(bounds.right-root.right>=root.width+4||root.left-bounds.left>=root.width+4)
 }
 function openSubmenu(action:Action){
  if(!menu||!action.submenu?.length||menu.side&&menu.label===action.label)return
  const side=canSideMenu()
  menuDismissArmed.current=false
  setMenu({...menu,actions:action.submenu,label:action.label,parent:menu.parent??{actions:menu.actions,label:menu.label},side,focusLabel:action.submenu[0].label})
 }
 function backMenu(){
  if(!menu?.parent)return
  menuDismissArmed.current=false
  setMenu({...menu,actions:menu.parent.actions,label:menu.parent.label,parent:undefined,side:false,focusLabel:menu.label})
 }
 useLayoutEffect(()=>{
  if(!menu)return
  const el=menuRef.current;if(!el)return
  const place=()=>{
   placeFixedOverlay(el,()=>({x:menu.x,y:menu.y}))
   if(menu.side&&submenuRef.current){
    const r=el.getBoundingClientRect(),launcher=Array.from(el.querySelectorAll('button')).find(b=>b.dataset.menuLabel===menu.label)
    const bounds=overlayBounds()
    if(mobile()||bounds.right-r.right<r.width+4&&r.left-bounds.left<r.width+4){setMenu(m=>m?{...m,side:false}:m);return}
    placeFixedOverlay(submenuRef.current,(rect,b)=>({x:b.right-r.right>=rect.width+4?r.right+4:r.left-rect.width-4,y:(launcher?.getBoundingClientRect().top??r.top)-6}))
   }
  }
  place()
  const focus=menu.side?submenuRef.current:el
  const preferred=Array.from(focus?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')??[]).find(b=>b.dataset.menuLabel===menu.focusLabel)
  ;(preferred??focus?.querySelector<HTMLButtonElement>('button:not(:disabled)'))?.focus({preventScroll:true})
  const outside=(e:PointerEvent)=>{if(!el.contains(e.target as Node)&&!submenuRef.current?.contains(e.target as Node))closeMenu(false)}
  const escape=(e:KeyboardEvent)=>{if(e.key==='Escape'){e.stopPropagation();if(menu.parent)backMenu();else closeMenu()}}
  window.addEventListener('pointerdown',outside);window.addEventListener('keydown',escape);window.addEventListener('resize',place)
  return()=>{window.removeEventListener('pointerdown',outside);window.removeEventListener('keydown',escape);window.removeEventListener('resize',place)}
 },[menu])
 function itemMenu(e:React.MouseEvent|undefined,entry:Entry,x?:number,y?:number,exactItem=false){
  e?.preventDefault();e?.stopPropagation()
  const ids=!exactItem&&visibleSelection.has(entry.id)?selected.map(z=>z.id):[entry.id]
  if(exactItem||!visibleSelection.has(entry.id)){setSelection(new Set(ids));anchor.current=entry.id}
  showMenu(x??e?.clientX??40,y??e?.clientY??40,itemActions(entry,ids))
 }
 function actionAtButton(button:HTMLButtonElement,entry:Entry){
  button.focus({preventScroll:true})
  const r=button.getBoundingClientRect();itemMenu(undefined,entry,r.left,r.bottom,true)
 }
 function actionTouchStart(e:React.PointerEvent<HTMLButtonElement>,entry:Entry){
  if(e.pointerType!=='touch'||e.button!==0||!e.isPrimary)return
  freshPointer();actionTouch.current={pointer:e.pointerId,entry:entry.id,x:e.clientX,y:e.clientY,moved:false}
 }
 function actionTouchMove(e:React.PointerEvent<HTMLButtonElement>){
  const g=actionTouch.current
  if(g?.pointer===e.pointerId&&Math.hypot(e.clientX-g.x,e.clientY-g.y)>10)g.moved=true
 }
 function actionTouchEnd(e:React.PointerEvent<HTMLButtonElement>,entry:Entry,cancelled=false){
  const g=actionTouch.current;if(!g||g.pointer!==e.pointerId||g.entry!==entry.id)return
  actionTouch.current=null
  if(cancelled)return
  // A fresh stationary touch activates even when Chromium omits the
  // compatibility click after dismissing a touch overlay. That trailing
  // event must not reach the new menu (or another control beneath it).
  suppressDirectTouchClick(e)
  const hit=document.elementFromPoint(e.clientX,e.clientY)
  if(!g.moved&&Math.hypot(e.clientX-g.x,e.clientY-g.y)<=10&&hit&&e.currentTarget.contains(hit))actionAtButton(e.currentTarget,entry)
 }
 function viaButton(e:React.MouseEvent,actions:Action[]){e.stopPropagation();const r=e.currentTarget.getBoundingClientRect();showMenu(r.left,r.bottom+5,actions)}
 function freshPointer(){trailingClick.reset();contextSuppressUntil.current=0}
 function armTrailingClick(){const now=performance.now();trailingClick.arm(now);contextSuppressUntil.current=now+1000}
 function startHold(e:React.PointerEvent,entry?:Entry){
  if(!touchDrag.current)freshPointer()
  if(e.pointerType!=='touch'||(e.target as HTMLElement).closest('.file-actions,.desktop-actions,button:not(.file-tile),input,select'))return
  clearHold();const x=e.clientX,y=e.clientY
  hold.current={x,y,timer:window.setTimeout(()=>{armTrailingClick();if(entry)itemMenu(undefined,entry,x,y);else showMenu(x,y,backgroundActions());hold.current=null},480)}
 }
 function clearHold(){if(hold.current){window.clearTimeout(hold.current.timer);hold.current=null}}
 function moveHold(e:React.PointerEvent){if(hold.current&&(Math.abs(e.clientX-hold.current.x)>10||Math.abs(e.clientY-hold.current.y)>10))clearHold()}
 /** The grid has an actual bounded slot, not a compact list index. The
  * transaction re-reads committed entries after the legacy draft flush. */
 async function positionDesktopIcon(idToMove:string,slot:number,keyboard?:{columns:number;visible:ReadonlyMap<string,number>;origin:number}){
  await flush();const x=get(idToMove)
  if(!x||x.parentId!==''||trashed(x.id)||isSticky(x))throw Error('The desktop item is no longer available.')
  const current=ordered(kids('').filter(y=>!isSticky(y)&&y.type!=='card'),'Manual',true)
  if(current.length>pageSize||orderNames.includes(prefs.sort as Sort)&&prefs.sort!=='Manual')throw Error('Choose Sort by → Manual on Desktop to move icons.')
  if(keyboard){
   const shape=scrollRef.current&&desktopGridShape(scrollRef.current)
   const owners=readGroupLayout(name=>!!groupLaunchers.systems[name as keyof typeof groupLaunchers.systems]).owners
   const fresh=desktopSlotPlan(current.filter(y=>!owners.has(`file:${y.id}`))),durablePlan=desktopSlotPlan(current)
   const occupant=(plan:ReadonlyMap<string,number>)=>[...plan].find(([,cell])=>cell===slot)?.[0]
   // A grouped legacy row can make the hidden storage plan differ from
   // the visible projection. Never move/swap an invisible peer by keyboard.
   const changed=fresh.size!==keyboard.visible.size||[...fresh].some(([k,v])=>keyboard.visible.get(k)!==v)
   if(changed||shape?.widths.length!==keyboard.columns||durablePlan.get(x.id)!==keyboard.origin||occupant(fresh)!==occupant(durablePlan))
    throw Error('Desktop icons changed while moving. Nothing was moved. Try again.')
  }
  const plan=movedDesktopSlots(current,x.id,slot);if(!plan){if(keyboard)toast('Icon is already at that cell.');return}
  const updates=current.filter(y=>y.slot!==plan.get(y.id))
  if(!updates.length){if(keyboard)toast('Icon is already at that cell.');return}
  await positionDesktopSlotsManual(current,plan);toast(keyboard?'Icon moved to row '+(Math.floor(slot/keyboard.columns)+1)+', column '+(slot%keyboard.columns+1)+'.':'Icon moved')
 }
 function nearestDesktopSlot(shape:NonNullable<ReturnType<typeof desktopGridShape>>,x:number,y:number){
  const direct=desktopSlotAt(shape,x,y)
  if(direct!==null)return direct
  if(x<shape.rect.left||x>=shape.rect.right||y<shape.rect.top||y>=shape.rect.bottom)return null
  const clampedX=Math.min(Math.max(x,shape.left),Math.max(shape.left,shape.right-1))
  const clampedY=Math.min(Math.max(y,shape.top),Math.max(shape.top,shape.rect.bottom-1))
  return desktopSlotAt(shape,clampedX,clampedY)
 }
 function desktopDropAt(x:number,y:number,entryId:string):{group:string}|{folder:string}|{slot:number}|null{
  const surface=scrollRef.current,hit=document.elementFromPoint(x,y)
  if(!hit)return null
  const tile=hit.closest<HTMLElement>('[data-app-group-id]')
  if(tile&&container.current?.contains(tile)&&tile.dataset.appGroupId&&visibleGroups.some(g=>g.id===tile.dataset.appGroupId)&&get(entryId)?.parentId===id)return {group:tile.dataset.appGroupId}
  if(!surface||!surface.contains(hit))return null
  const targetId=hit.closest<HTMLElement>('[data-file-id]')?.dataset.fileId,target=targetId?get(targetId):undefined,entry=get(entryId)
  if(target?.type==='folder'&&target.id!==entryId&&entry&&validParent(entry,target.id))return {folder:target.id}
  // The source icon itself can be dropped on its own cell; that is a no-op.
  const shape=desktopGridShape(surface),slot=shape?nearestDesktopSlot(shape,x,y):null
  return slotMode&&slot!==null?{slot}:null
 }
 // Grouping is a deliberate touch-only hover over a second direct
 // collection icon in the manual Home grid, never a mouse drop or a folder.
 function autoGroupTargetAt(source:string,x:number,y:number){
  if(!desktop||!slotMode||!autoGroupEligible(source))return undefined
  const hit=document.elementFromPoint(x,y)?.closest<HTMLElement>('.file-tile')
  if(!hit||!scrollRef.current?.contains(hit))return undefined
  const target=hit.closest<HTMLElement>('[data-file-id]')?.dataset.fileId
  return target&&target!==source&&autoGroupEligible(target)?target:undefined
 }
 function clearGroupHover(g:DesktopTouchDrag){
  if(g.groupHover){window.clearTimeout(g.groupHover.timer);g.groupHover=undefined}
 }
 function updateGroupHover(g:DesktopTouchDrag,target:string|undefined){
  if(g.groupHover?.target===target)return
  clearGroupHover(g);if(!target)return
  const hover:GroupHover&{timer:number}={target,since:performance.now(),ready:false,timer:0}
  g.groupHover=hover;hover.timer=window.setTimeout(()=>{
   if(touchDrag.current!==g||g.groupHover!==hover||!g.moving||g.scrolling||autoGroupTargetAt(g.entry,g.lastX,g.lastY)!==target)return
   hover.ready=true;setDropTarget('$auto:'+target)
  },APP_GROUP_HOVER_MS)
 }
 function touchStart(e:React.PointerEvent<HTMLButtonElement>,entry:Entry){
  if(!touchDrag.current)freshPointer()
  if(selecting||!desktopTouchMode||e.pointerType!=='touch'){startHold(e,entry);return}
  if(e.button!==0||touchDrag.current)return
  clearHold();const pointer=e.pointerId,x=e.clientX,y=e.clientY
  const gesture:DesktopTouchDrag={pointer,entry:entry.id,x,y,lastX:x,lastY:y,timer:0,armed:false,moving:false,scrolling:false}
  gesture.timer=window.setTimeout(()=>{if(touchDrag.current===gesture&&!gesture.scrolling)gesture.armed=true},330)
  touchDrag.current=gesture;e.currentTarget.setPointerCapture?.(pointer)
 }
 function touchMove(e:React.PointerEvent<HTMLButtonElement>){
  const g=touchDrag.current;if(!g||g.pointer!==e.pointerId){moveHold(e);return}
  const delta=Math.hypot(e.clientX-g.x,e.clientY-g.y),dy=e.clientY-g.lastY;g.lastX=e.clientX;g.lastY=e.clientY
  if(!g.armed&&delta>10){window.clearTimeout(g.timer);g.scrolling=true}
  if(g.scrolling){const desktopEl=document.getElementById('desktop');if(desktopEl)desktopEl.scrollTop-=dy;e.preventDefault();return}
  if(!g.armed||delta<7&&!g.moving)return
  e.preventDefault()
  if(!g.moving){const x=get(g.entry);if(!x)return;g.moving=true;setSelection(new Set([g.entry]));setTouchGhost({entry:x,x:e.clientX,y:e.clientY})}
  else if(ghostRef.current)ghostRef.current.style.transform='translate3d('+e.clientX+'px,'+e.clientY+'px,0)'
  const candidate=autoGroupTargetAt(g.entry,e.clientX,e.clientY);updateGroupHover(g,candidate)
  const destination=desktopDropAt(e.clientX,e.clientY,g.entry)
  setDropTarget(groupHoverReady(g.groupHover,candidate,performance.now())?'$auto:'+candidate:destination&&'group' in destination?'$group:'+destination.group:destination&&'folder' in destination?destination.folder:null)
 }
 function activateTile(entry:Entry,e:{shiftKey:boolean;metaKey:boolean;ctrlKey:boolean},touchOrKeyboard:boolean){
  if(selecting||e.metaKey||e.ctrlKey||e.shiftKey){select(entry,e.shiftKey,e.metaKey||e.ctrlKey);return}
  if(touchOrKeyboard)open(entry);else select(entry)
 }
 function touchEnd(e:React.PointerEvent<HTMLButtonElement>,cancelled=false){
  const g=touchDrag.current;if(!g||g.pointer!==e.pointerId){clearHold();return}
  const candidate=autoGroupTargetAt(g.entry,e.clientX,e.clientY),autoCreate=groupHoverReady(g.groupHover,candidate,performance.now())
  touchDrag.current=null;window.clearTimeout(g.timer);clearGroupHover(g);setTouchGhost(null);setDropTarget(null)
  if(g.moving||g.scrolling||g.armed)armTrailingClick();else trailingClick.arm(performance.now())
  if(cancelled||g.scrolling)return
  if(g.moving){
   if(autoCreate&&candidate){asyncAction(()=>{createAutoDesktopGroup(g.entry,candidate);setSelection(new Set());toast('App Group created')});return}
   const destination=desktopDropAt(e.clientX,e.clientY,g.entry);if(!destination){const hit=document.elementFromPoint(e.clientX,e.clientY);if(hit&&scrollRef.current?.contains(hit))toast(sort!=='Manual'?'Choose Sort by → Manual on Desktop to move icons.':'No available desktop cell here. Move to a visible empty cell.');return}
   if('group' in destination)asyncAction(()=>moveIntoGroup(destination.group,[g.entry]))
   else if('folder' in destination)asyncAction(async()=>{await flush();const x=get(g.entry);if(x?.type==='tracker'){toast('Tracker apps live only on the Desktop.');return}if(!x||x.parentId!==''||trashed(x.id)||!validParent(x,destination.folder))throw Error('Choose another destination.');await transfer([g.entry],destination.folder);setSelection(new Set());toast('Moved')})
   else asyncAction(()=>positionDesktopIcon(g.entry,destination.slot))
   return
  }
  if(g.armed){const x=get(g.entry);if(x&&!trashed(x.id))itemMenu(undefined,x,e.clientX,e.clientY);return}
  // Chromium may omit the compatibility click on a new touch immediately
  // after a drag. A completed, stationary touch on its original tile is
  // already an activation. Do not double-activate if a click does follow.
  const hit=document.elementFromPoint(e.clientX,e.clientY)
  if(Math.hypot(e.clientX-g.x,e.clientY-g.y)<=10&&hit&&e.currentTarget.contains(hit)){
   const x=get(g.entry);if(x&&!trashed(x.id)){if(!selecting&&!e.metaKey&&!e.ctrlKey&&!e.shiftKey)suppressDirectTouchClick(e);activateTile(x,e,true)}
  }
 }
 function dragStart(e:React.DragEvent,entry:Entry){
  if(touchDrag.current){e.preventDefault();return}
  const ids=visibleSelection.has(entry.id)?selected.map(x=>x.id):[entry.id]
  dragCancelled=false;dragged=topIds(ids);e.dataTransfer.setData(mime,JSON.stringify(dragged));e.dataTransfer.effectAllowed='copyMove'
  if(!visibleSelection.has(entry.id))setSelection(new Set([entry.id]))
 }
 function dragIds(e:React.DragEvent){try{const raw=e.dataTransfer.getData(mime);if(raw){const v:unknown=JSON.parse(raw);if(Array.isArray(v)&&v.every(x=>typeof x==='string'))return topIds(v)}}catch{}return dragged}
 const isLocalDrag=(e:React.DragEvent)=>!dragCancelled&&e.dataTransfer.types.includes(mime)
 function moveIntoGroup(groupId:string,ids:string[]){
  moveFilesIntoAppGroup(id,groupId,ids);setSelection(new Set());toast('Moved icons to App Group')
 }
 function groupDragOver(e:React.DragEvent,groupId:string){
  if(!isLocalDrag(e)||!dragged.length)return
  e.preventDefault();e.stopPropagation()
  const accepted=!e.altKey&&dragged.every(key=>get(key)?.parentId===id&&!trashed(key))
  e.dataTransfer.dropEffect=accepted?'move':'none';setDropTarget(accepted?'$group:'+groupId:null)
 }
 function groupDragLeave(e:React.DragEvent,groupId:string){
  if(e.relatedTarget instanceof Node&&e.currentTarget.contains(e.relatedTarget))return
  setDropTarget(current=>current==='$group:'+groupId?null:current)
 }
 function groupDrop(e:React.DragEvent,groupId:string){
  if(!isLocalDrag(e)||!dragged.length)return
  e.preventDefault();e.stopPropagation();setDropTarget(null)
  const ids=dragIds(e),local=dragged;dragged=[]
  if(e.altKey||ids.length!==local.length||ids.some(key=>!local.includes(key)))return
  asyncAction(()=>moveIntoGroup(groupId,ids))
 }
 function dragOver(e:React.DragEvent,target:string){if(!isLocalDrag(e))return;e.preventDefault();e.stopPropagation();e.dataTransfer.dropEffect=e.altKey?'copy':'move';setDropTarget(desktop&&target==='$background'?null:target)}
 async function drop(e:React.DragEvent,target?:Entry){
  if(!isLocalDrag(e))return
  e.preventDefault();e.stopPropagation();setDropTarget(null)
  const ids=dragIds(e);dragged=[];if(!ids.length)return
  const copy=e.altKey,cx=e.clientX,cy=e.clientY,destination=target?.type==='folder'?target.id:id
  // Free placement on Desktop always uses a concrete sparse cell, never
  // the generic Finder list reorder fallback (which rewrites every order).
  // Dropping onto another folder remains a real move, even when sorted.
  const desktopPlacement=desktop&&!copy&&ids.every(k=>get(k)?.parentId==='')&&(!target||target.type!=='folder'||ids.includes(target.id))
  if(desktopPlacement){
   if(ids.length!==1)throw Error('Move one desktop icon at a time.')
   if(sort!=='Manual')throw Error('Choose Sort by → Manual on Desktop to move icons.')
   if(!slotMode)throw Error('Show all desktop items to position icons.')
   const shape=scrollRef.current&&desktopGridShape(scrollRef.current),slot=shape?nearestDesktopSlot(shape,cx,cy):null
   if(slot===null)throw Error('No available desktop cell here. Move to a visible empty cell.')
   await positionDesktopIcon(ids[0],slot);return
  }
  await flush()
  if(target&&target.type!=='folder'&&!copy&&ids.every(k=>get(k)?.parentId===id)){
   if(ids.includes(target.id))return
   const list=entries.filter(x=>!ids.includes(x.id)),index=list.findIndex(x=>x.id===target.id),moving=entries.filter(x=>ids.includes(x.id))
   list.splice(Math.max(0,index),0,...moving)
   if(list.length===entries.length&&list.every((x,i)=>x.id===entries[i].id))return
   await put(...list.map((x,i)=>({...x,order:i,...(desktop?{slot:i}:{})})));await changeSetting('sort','Manual');toast('Reordered');return
  }
  if(!copy&&ids.every(k=>get(k)?.parentId===destination)){
   if(!target&&destination===id){
    const moving=entries.filter(x=>ids.includes(x.id)),rest=entries.filter(x=>!ids.includes(x.id))
    let index=rest.length
    // Blank space after a page means after that page, not after hidden later files.
    const nextVisible=filtered.slice((pageIndex+1)*pageSize).find(x=>!ids.includes(x.id))
    if(nextVisible){const nextIndex=rest.findIndex(x=>x.id===nextVisible.id);if(nextIndex>=0)index=nextIndex}
    // Find the closest visible grid slot.
    const nodes=Array.from(container.current?.querySelectorAll<HTMLElement>('.finder-item[data-file-id]')??[])
    for(const node of nodes){const r=node.getBoundingClientRect();if(cy<r.top+r.height/2||(cy<r.bottom&&cx<r.left+r.width/2)){const n=rest.findIndex(x=>x.id===node.dataset.fileId);if(n>=0){index=n;break}}}
    rest.splice(index,0,...moving)
    if(rest.length===entries.length&&rest.every((x,i)=>x.id===entries[i].id))return
    await put(...rest.map((x,i)=>({...x,order:i,...(desktop?{slot:i}:{})})))
    await changeSetting('sort','Manual');toast('Arranged');return
   }
   toast('Already here');return
  }
  if(!copy&&target?.type==='folder'&&ids.includes(target.id))return
  if(ids.some(k=>get(k)?.type==='tracker')&&(copy||destination!=='')){toast('Tracker apps live only on the Desktop.');return}
  const moved=await transfer(ids,destination,copy)
  if(destination===id)setSelection(new Set(moved.filter(x=>x.parentId===id).map(x=>x.id)))
  toast(copy?'Copied':'Moved')
 }
 function keydown(e:React.KeyboardEvent){
  const target=e.target as HTMLElement
  if(!container.current?.contains(target)||target.closest('input,textarea,select,[contenteditable]:not([contenteditable=false])'))return
  const tile=target.closest<HTMLElement>('.file-tile'),entryId=tile?.closest<HTMLElement>('[data-file-id]')?.dataset.fileId,focused=visible.find(x=>x.id===entryId)
  const focusTile=(next:Entry)=>{setFocusedId(next.id);const node=Array.from(container.current!.querySelectorAll<HTMLButtonElement>('.file-tile')).find(el=>el.closest<HTMLElement>('[data-file-id]')?.dataset.fileId===next.id);node?.focus();node?.scrollIntoView({block:'nearest',inline:'nearest'})}
  if(desktop&&focused&&!e.nativeEvent.isComposing&&e.shiftKey&&(e.ctrlKey||e.metaKey)&&!e.altKey&&['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key)){
   e.preventDefault();e.stopPropagation();if(e.repeat||keyboardSlotBusy.current)return
   if(selecting||visibleSelection.size>1){toast('Choose one desktop icon to position.');return}
   if(sort!=='Manual'){toast('Choose Sort by → Manual on Desktop to move icons.');return}
   if(!slotMode){toast('Show all desktop items to position icons.');return}
   const shape=scrollRef.current&&desktopGridShape(scrollRef.current),origin=slots.get(focused.id)
   if(!shape||origin===undefined){toast('No available desktop cell here.');return}
   const cols=shape.widths.length,destination=adjacentDesktopSlot(origin,cols,e.key as DesktopStep)
   if(destination===null){toast('Icon is at the desktop grid boundary.');return}
   const tileAtStart=tile,expected=new Map(slots)
   keyboardSlotBusy.current=true
   asyncAction(async()=>{try{
    await positionDesktopIcon(focused.id,destination,{columns:cols,visible:expected,origin})
    requestAnimationFrame(()=>{if(tileAtStart?.isConnected&&document.activeElement===tileAtStart)tileAtStart.scrollIntoView({block:'nearest',inline:'nearest'})})
   }finally{keyboardSlotBusy.current=false}});return
  }
  if(focused&&!e.ctrlKey&&!e.metaKey&&!e.altKey){
   const i=visible.indexOf(focused)
   if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End'].includes(e.key)){
    e.preventDefault();e.stopPropagation()
    let next:Entry
    if(slotMode&&slots.has(focused.id)){
     const key=e.key as 'ArrowLeft'|'ArrowRight'|'ArrowUp'|'ArrowDown'|'Home'|'End'
     const targetId=sparseDesktopTarget(slots,focused.id,columns,key);next=visible.find(x=>x.id===targetId)??focused
    }else{
     const nodes=Array.from(container.current!.querySelectorAll<HTMLButtonElement>('.file-tile')),first=nodes[0]?.getBoundingClientRect(),cols=view==='grid'&&first&&first.width>0?Math.max(1,nodes.filter(n=>Math.abs(n.getBoundingClientRect().top-first.top)<2).length):1
     next=visible[Math.max(0,Math.min(visible.length-1,e.key==='Home'?0:e.key==='End'?visible.length-1:i+(e.key==='ArrowLeft'?-1:e.key==='ArrowRight'?1:e.key==='ArrowUp'?-cols:cols)))]
    }
    if(e.shiftKey){if(!anchor.current)anchor.current=focused.id;select(next,true)}focusTile(next);return
   }
   if(e.key==='Enter'){e.preventDefault();e.stopPropagation();if(selecting)select(focused,false,true);else open(focused);return}
   if(e.key===' '){e.preventDefault();e.stopPropagation();select(focused,e.shiftKey,true);return}
  }
  if(e.key==='Escape'){setSelection(new Set());setSelecting(false);return}
  // The shell owns shortcuts for global search, settings and closing windows.
  const meta=e.ctrlKey||e.metaKey,k=e.key.toLowerCase(),ids=selected.map(x=>x.id)
  if(meta&&k==='a'){e.preventDefault();e.stopPropagation();if(!searching)setSelection(new Set(filtered.map(x=>x.id)))}
  else if(meta&&k==='c'&&ids.length){e.preventDefault();e.stopPropagation();copy(ids)}
  else if(meta&&k==='x'&&ids.length){e.preventDefault();e.stopPropagation();copy(ids,true)}
  else if(meta&&k==='v'){e.preventDefault();e.stopPropagation();asyncAction(()=>paste())}
  else if((e.key==='Delete'||(meta&&e.key==='Backspace'))&&ids.length){e.preventDefault();e.stopPropagation();trash(ids)}
  else if(meta&&k==='d'&&ids.length){e.preventDefault();e.stopPropagation();duplicate(ids)}
  else if(meta&&k==='i'&&selected.length===1){e.preventDefault();e.stopPropagation();properties(selected[0])}
  else if(e.key==='F2'&&selected.length===1){e.preventDefault();e.stopPropagation();rename(selected[0])}
  else if((e.shiftKey&&e.key==='F10')||e.key==='ContextMenu'){
   e.preventDefault();e.stopPropagation()
   // The overflow is its own exact-file command even if some other rows
   // are selected. Match Enter/click/right-click on that same control.
   const action=target.closest<HTMLButtonElement>('.file-actions'),actionId=action?.closest<HTMLElement>('[data-file-id]')?.dataset.fileId,actionEntry=action&&visible.find(x=>x.id===actionId)
   if(action&&actionEntry){actionAtButton(action,actionEntry);return}
   const r=target.getBoundingClientRect();if(focused)itemMenu(undefined,focused,r.left,r.bottom);else showMenu(r.left,r.bottom,desktop&&target===container.current?backgroundActions():selected.length?itemActions(selected[0],ids):backgroundActions())
  }
  else if(meta&&e.shiftKey&&k==='n'){e.preventDefault();e.stopPropagation();newItem('folder')}
 }
 const ids=selected.map(x=>x.id)
 const selectionUI=(selecting||visibleSelection.size>1||!desktop&&ids.length===1)&&<div className={"finder-selection finder-selection-actions row"+(!selecting&&visibleSelection.size===1?" single-selection":"")}><span>{ids.length} selected</span><B label="Select all" disabled={searching} on={()=>setSelection(new Set(filtered.map(x=>x.id)))}><Check/>All</B><B label="Selected item actions" disabled={!ids.length} on={e=>viaButton(e,itemActions(selected[0],ids))}><MoreHorizontal/>{!desktop&&<>Actions</>}</B><B label="Clear selection" on={()=>{setSelection(new Set());setSelecting(false)}}><X/></B></div>
 function menuPanel(actions:Action[],label:string|undefined,ref:React.RefObject<HTMLDivElement|null>,child=false){
  return <div ref={ref} className="finder-menu" role="menu" aria-label={label||'File actions'} style={{...initialOverlayStyle,position:'fixed',zIndex:child&&menu?.side?20001:20000}} onPointerDown={()=>freshPointer()} onKeyDown={e=>{
   e.stopPropagation();if(e.key==='Escape'||e.key==='Tab'||e.key==='ArrowLeft'&&menu?.parent){e.preventDefault();if(menu?.parent&&e.key!=='Tab')backMenu();else closeMenu();return}
   if(e.key==='ArrowRight'&&document.activeElement?.matches('button[aria-haspopup=menu]')){e.preventDefault();(document.activeElement as HTMLElement).click();return}
   if(['ArrowDown','ArrowUp','Home','End'].includes(e.key)){e.preventDefault();const controls=Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')),i=controls.indexOf(document.activeElement as HTMLButtonElement),n=controls.length;if(n)controls[e.key==='Home'?0:e.key==='End'?n-1:e.key==='ArrowDown'?(i+1+n)%n:(i+n-1)%n]?.focus()}
  }}>{child&&!menu?.side&&<button type="button" role="menuitem" tabIndex={-1} onClick={e=>{if(!trailingClick.consume(e.detail,performance.now()))backMenu()}}><ArrowLeft aria-hidden="true"/><span>Back</span></button>}{actions.reduce<{group?:string,actions:Action[]}[]>((runs,action)=>{const last=runs.at(-1);if(last&&last.group===action.group)last.actions.push(action);else runs.push({group:action.group,actions:[action]});return runs},[]).map(({group,actions},i)=>{
   const controls=actions.map(a=><button key={a.label} type="button" role="menuitem" tabIndex={-1} data-menu-label={a.label} aria-haspopup={a.submenu?'menu':undefined} aria-expanded={a.submenu?!!menu?.side&&menu.label===a.label:undefined} className={a.danger?'delete':''} disabled={a.disabled} onPointerEnter={e=>{if(e.pointerType==='mouse'&&a.submenu&&canSideMenu())openSubmenu(a)}} onClick={e=>{if(trailingClick.consume(e.detail,performance.now()))return;if(a.submenu){openSubmenu(a);return}closeMenu(false);menuReturn.current?.focus({preventScroll:true});if(a.run)asyncAction(a.run)}}>{a.icon}<span>{a.label}</span>{a.submenu&&<ChevronRight aria-hidden="true" style={{marginLeft:'auto'}}/>}</button>)
   return group?<div key={i} role="group" aria-label={group} className="finder-menu-group"><div aria-hidden="true" className="finder-menu-heading">{group}</div>{controls}</div>:<React.Fragment key={i}>{controls}</React.Fragment>
  })}</div>
 }
 const [sysIconPos,setSysIconPos]=useState<SystemIconPosMap>(()=>desktop?loadSystemIconPositions():{})
 const sysDrag=useRef<{name:string;pointerId:number;startX:number;startY:number;origX:number;origY:number;w:number;h:number;moved:boolean}|null>(null)
 const sysSuppressClick=useRef(0)
 const startSysDrag=(e:React.PointerEvent<HTMLButtonElement>,name:string)=>{
  if(e.button!==0||e.isPrimary===false)return
  e.stopPropagation()
  const rect=e.currentTarget.getBoundingClientRect()
  sysDrag.current={name,pointerId:e.pointerId,startX:e.clientX,startY:e.clientY,origX:rect.left,origY:rect.top,w:rect.width||72,h:rect.height||74,moved:false}
  try{e.currentTarget.setPointerCapture(e.pointerId)}catch{/* ignore */}
 }
 const findDropGroupId=(clientX:number,clientY:number)=>{
  if(typeof document.elementsFromPoint!=='function')return null
  for(const el of document.elementsFromPoint(clientX,clientY)){
   const tile=el.closest?.('.app-group-tile[data-app-group-id]') as HTMLElement|null
   if(tile?.dataset.appGroupId)return tile.dataset.appGroupId
  }
  return null
 }
 const moveSysDrag=(e:React.PointerEvent<HTMLButtonElement>)=>{
  const d=sysDrag.current;if(!d||d.pointerId!==e.pointerId)return
  const dx=e.clientX-d.startX,dy=e.clientY-d.startY
  if(!d.moved&&Math.hypot(dx,dy)<6)return
  d.moved=true
  const next=clampSystemIconPos({x:d.origX+dx,y:d.origY+dy},d.w,d.h)
  setSysIconPos(old=>({...old,[d.name]:next}))
  const targetGroup=findDropGroupId(e.clientX,e.clientY)
  setDropTarget(targetGroup?'$group:'+targetGroup:null)
 }
 const endSysDrag=(e:React.PointerEvent<HTMLButtonElement>,cancelled=false)=>{
  const d=sysDrag.current;if(!d||d.pointerId!==e.pointerId)return
  sysDrag.current=null
  setDropTarget(null)
  try{if(e.currentTarget.hasPointerCapture(e.pointerId))e.currentTarget.releasePointerCapture(e.pointerId)}catch{/* ignore */}
  if(d.moved&&!cancelled){
   sysSuppressClick.current=performance.now()+400
   const targetGroup=findDropGroupId(e.clientX,e.clientY)
   if(targetGroup){
    asyncAction(()=>{
     moveSystemIntoAppGroup(id,targetGroup,d.name)
     setSysIconPos(old=>{const updated={...old};delete updated[d.name];saveSystemIconPositions(updated);return updated})
     toast(`Moved ${d.name} into App Group`)
    })
    return
   }
   const next=clampSystemIconPos({x:d.origX+(e.clientX-d.startX),y:d.origY+(e.clientY-d.startY)},d.w,d.h)
   setSysIconPos(old=>{const updated={...old,[d.name]:next};saveSystemIconPositions(updated);return updated})
  }
 }
 const sysButtonProps=(name:string,openFn:()=>void)=>({
  draggable:false as const,
  'data-system-icon':name,
  'data-moved':sysIconPos[name]?'true':undefined,
  style:sysIconPos[name]?{position:'fixed' as const,left:`${clampSystemIconPos(sysIconPos[name]).x}px`,top:`${clampSystemIconPos(sysIconPos[name]).y}px`,zIndex:4}:undefined,
  onPointerDown:(e:React.PointerEvent<HTMLButtonElement>)=>startSysDrag(e,name),
  onPointerMove:moveSysDrag,
  onPointerUp:(e:React.PointerEvent<HTMLButtonElement>)=>endSysDrag(e,false),
  onPointerCancel:(e:React.PointerEvent<HTMLButtonElement>)=>endSysDrag(e,true),
  onContextMenu:(e:React.MouseEvent<HTMLButtonElement>)=>{
   e.preventDefault();e.stopPropagation()
   const acts:Action[]=[{label:'Open '+name,run:openFn}]
   if(sysIconPos[name])acts.push({label:'Reset icon position',run:()=>{setSysIconPos(old=>{const next={...old};delete next[name];saveSystemIconPositions(next);return next})}})
   if(Object.keys(sysIconPos).length>0)acts.push({label:'Reset all built-in icons',run:()=>{setSysIconPos({});saveSystemIconPositions({})}})
   showMenu(e.clientX,e.clientY,acts)
  },
  onClick:(e:React.MouseEvent<HTMLButtonElement>)=>{e.stopPropagation();if(performance.now()<sysSuppressClick.current)return;openFn()}
 })
 const menuUI=menu&&createPortal(<><div className="finder-menu-dismiss-shield" aria-hidden="true" onPointerDown={e=>{
  e.stopPropagation();menuDismissArmed.current=true;freshPointer()
 }} onPointerUp={e=>e.stopPropagation()} onPointerCancel={e=>{e.stopPropagation();if(menuDismissArmed.current)closeMenu(false)}} onContextMenu={e=>{e.preventDefault();e.stopPropagation()}} onClick={e=>{
  e.preventDefault();e.stopPropagation();if(menuDismissArmed.current){menuDismissArmed.current=false;closeMenu()}
 }}/>{menu.side&&menu.parent?<>{menuPanel(menu.parent.actions,menu.parent.label,menuRef)}{menuPanel(menu.actions,menu.label,submenuRef,true)}</>:menuPanel(menu.actions,menu.label,menuRef,!!menu.parent)}</>,document.body)
 return <div ref={container} data-finder-id={id} data-sort={sort} className={'finder '+(desktop?'finder-desktop'+(stickies.length?' has-stickies':''):'finder-window panel'+(searchOpen?' finder-search-expanded':''))} tabIndex={0} id={folderTabPanel?'finder-tabpanel-'+folderTabPanel:undefined} role={desktop?'region':folderTabPanel?'tabpanel':undefined} aria-labelledby={folderTabPanel?'finder-tab-'+folderTabPanel:undefined} aria-label={desktop?'Desktop':folder?title(folder):'Desktop'} aria-describedby={desktop?'desktop-creation-help':undefined} aria-keyshortcuts={desktop?'Shift+F10 ContextMenu Control+Shift+N Meta+Shift+N Control+K Meta+K Control+Space Meta+Space':undefined} onKeyDown={keydown}>
  {desktop?<><DesktopCreationHint empty={!entries.length&&!stickies.length&&!visibleGroups.length}/><InstallAppButton availability={installAvailability}/><div className="desktop-actions"/></>:<>
   <div className="path finder-breadcrumb finder-history-bar" role="group" aria-label="Folder history">
    {onBack&&<B label="Back" on={onBack} disabled={!canBack}><ArrowLeft/></B>}{onForward&&<B label="Forward" on={onForward} disabled={!canForward}><ArrowRight/></B>}
   </div>
   <div className="bar finder-toolbar">
    <h2 className="sr-only">{folder?title(folder):'Desktop'}</h2><div className="grow"/>
    <B label="Create item" cls="finder-new" on={e=>viaButton(e,creationActions())}><Plus aria-hidden="true"/></B>
    <B label={view==='grid'?'Switch to list view':'Switch to grid view'} on={()=>asyncAction(()=>changeSetting('view',view==='grid'?'list':'grid'))}>{view==='grid'?<List/>:<Grid2X2/>}</B>
    <B label="Folder actions" on={e=>viaButton(e,backgroundActions())}><MoreHorizontal/></B>
   </div>
   <CollectionSearch key={id} className="finder-search row" size="medium" label="Search this folder" placeholder="Search" openLabel="Search folder" clearLabel="Clear search" closeLabel="Close search" clearAndClose textInput value={q} onChange={setQ} onExpandedChange={setSearchOpen}/>
  </>}
  {desktop&&selectionUI}
  {renaming&&<form className="finder-inline-rename" data-rename-id={renaming.entry.id} aria-label={'Rename '+(isSticky(renaming.entry)?'Sticky Note':displayKindName(renaming.entry.type))} onSubmit={e=>{e.preventDefault();e.stopPropagation();void commitRename()}} onKeyDown={e=>{e.stopPropagation();if(e.key==='Escape'&&!renaming.busy){e.preventDefault();finishRename(renaming.entry.id)}}}>
   <label>Name<input ref={renameInput} aria-label="Name" name="name" required maxLength={160} autoComplete="off" value={renaming.value} disabled={renaming.busy} onChange={e=>setRenaming(old=>old?{...old,value:e.target.value,error:''}:old)}/>{isCollection(renaming.entry.type)&&<small>File extension: {fileNameParts(displayFileName(renaming.entry),renaming.entry.type).suffix}</small>}</label>
   <div className="row finder-inline-rename-actions"><button type="button" disabled={renaming.busy} onClick={()=>finishRename(renaming.entry.id)}>Cancel</button><button type="submit" className="primary" disabled={renaming.busy}>{renaming.busy?'Renaming…':'Rename'}</button></div>
   {renaming.error&&<p className="delete" role="alert">{renaming.error}</p>}
  </form>}
  {favorites&&<div className="finder-selection finder-favourites row"><span>Favourites</span><B label="Show all items" on={()=>setFavorites(false)}><X/></B></div>}
  {desktop&&<StickyBoard entries={stickies} onOpen={onOpen} focusId=""/>}
  {desktop&&<TrackerDesktopWidgets onOpen={onOpen}/>}
  <div ref={scrollRef} id={desktop?'files':undefined} aria-busy={searching} className={(desktop?'':'scroll ')+(view==='list'?'finder-list list':'finder-grid grid')+(slotMode?' desktop-slot-grid':'')+(desktopTouchMode?' desktop-touch-grid':'')+(!desktop&&dropTarget==='$background'?' finder-drop-background':'')} onClick={e=>{if(e.target===e.currentTarget){if(trailingClick.consume(e.detail,performance.now()))return;setSelection(new Set())}}} onContextMenu={e=>{e.preventDefault();e.stopPropagation();if(touchDrag.current||performance.now()<contextSuppressUntil.current)return;showMenu(e.clientX,e.clientY,backgroundActions())}} onPointerDown={e=>{if(!(e.target as HTMLElement).closest('.finder-item'))startHold(e)}} onPointerMove={moveHold} onPointerUp={clearHold} onPointerCancel={clearHold} onDragOver={e=>dragOver(e,'$background')} onDragLeave={e=>{if(!(e.relatedTarget instanceof Node)||!e.currentTarget.contains(e.relatedTarget))setDropTarget(null)}} onDrop={e=>asyncAction(()=>drop(e))}>
   {visible.map(entry=><div key={entry.id} data-file-id={entry.id} data-auto-group-ready={dropTarget==='$auto:'+entry.id?'true':undefined} style={slotMode&&slots.has(entry.id)?{gridColumnStart:slots.get(entry.id)!%columns+1,gridRowStart:Math.floor(slots.get(entry.id)!/columns)+1}:undefined} className={'item finder-item'+(visibleSelection.has(entry.id)?' selected':'')+(cutIds.has(entry.id)?' finder-cut':'')+(dropTarget===entry.id||dropTarget==='$auto:'+entry.id?' finder-drop-target':'')} onContextMenu={e=>{if(touchDrag.current||performance.now()<contextSuppressUntil.current){e.preventDefault();e.stopPropagation()}else itemMenu(e,entry)}} onDragOver={e=>dragOver(e,entry.id)} onDrop={e=>asyncAction(()=>drop(e,entry))}>
    <button type="button" className="tile file-tile" tabIndex={entry.id===focusId?0:-1} onFocus={()=>setFocusedId(entry.id)} aria-keyshortcuts={desktop&&!selecting?'Control+Shift+ArrowLeft Control+Shift+ArrowRight Control+Shift+ArrowUp Control+Shift+ArrowDown Meta+Shift+ArrowLeft Meta+Shift+ArrowRight Meta+Shift+ArrowUp Meta+Shift+ArrowDown':undefined} aria-label={displayFileName(entry)+' — '+(isSticky(entry)?'Sticky Note':displayKindName(entry.type))} title={dropTarget==='$auto:'+entry.id?'Release to create App Group':displayFileName(entry)} role={selecting?'checkbox':undefined} aria-checked={selecting?visibleSelection.has(entry.id):undefined} aria-pressed={selecting?undefined:visibleSelection.has(entry.id)} draggable={!selecting} onDragStart={e=>dragStart(e,entry)} onDragEnd={()=>{dragged=[];dragCancelled=true;setDropTarget(null)}} onPointerDown={e=>touchStart(e,entry)} onPointerMove={touchMove} onPointerUp={e=>touchEnd(e)} onPointerCancel={e=>touchEnd(e,true)} onLostPointerCapture={e=>{if(touchDrag.current?.pointer===e.pointerId)touchEnd(e,true)}} onClick={e=>{
     e.stopPropagation();if(trailingClick.consume(e.detail,performance.now()))return
     activateTile(entry,e,mobile()||e.detail===0)
    }} onDoubleClick={e=>{e.preventDefault();if(!selecting&&!mobile())open(entry)}}><FinderIcon x={entry}/><span className={'file-name'+(isCollection(entry.type)?' file-name-with-extension':'')}>{isCollection(entry.type)?<FileNameParts name={displayFileName(entry)} kind={entry.type}/>:displayFileName(entry)}</span>{view==='list'&&<small>{isSticky(entry)?'Sticky Note':entry.type==='concept'?names.concept+(entry.label?' · '+entry.label:''):entry.type==='folder'?displayKindName(entry.type):entry.label||displayKindName(entry.type)}</small>}{selecting&&<span className={'finder-check'+(visibleSelection.has(entry.id)?' checked':'')} aria-hidden="true">{visibleSelection.has(entry.id)&&<Check/>}</span>}</button>{dropTarget==='$auto:'+entry.id&&<span className="sr-only" role="status">Release to create an App Group.</span>}
    <button type="button" className="more file-actions" tabIndex={entry.id===focusId?0:-1} onFocus={()=>setFocusedId(entry.id)} title={'Actions for '+displayFileName(entry)} aria-label={'Actions for '+displayFileName(entry)} aria-haspopup="menu" onPointerDown={e=>actionTouchStart(e,entry)} onPointerMove={actionTouchMove} onPointerUp={e=>actionTouchEnd(e,entry)} onPointerCancel={e=>actionTouchEnd(e,entry,true)} onLostPointerCapture={e=>actionTouchEnd(e,entry,true)} onContextMenu={e=>itemMenu(e,entry,undefined,undefined,true)} onClick={e=>{e.stopPropagation();actionAtButton(e.currentTarget,entry)}}><MoreHorizontal/></button>
   </div>)}
   {searching&&<div className="finder-empty empty finder-searching" role="status"><Search/><b>Searching this folder…</b><p>Results appear when the search is complete.</p></div>}
   {!searching&&!filtered.length&&!visibleGroups.length&&!desktop&&<div className="finder-empty empty"><Folder/><b>{q?'No matching items':favorites?'No favourites':'This folder is empty'}</b><p>{q?'Try a different search.':favorites?'Star an item from its menu.':'Create a folder or a .terms, .notes, .concept, .flowchart or .sticky file.'}</p>{!q&&!favorites&&<B label="Create an item" cls="finder-empty-create" on={e=>viaButton(e,creationActions())}><Plus aria-hidden="true"/></B>}</div>}
  </div>
  <AppGroups groups={visibleGroups} desktop={desktop} launchers={groupLaunchers} suppressTouchClick={suppressDirectTouchClick} dropTarget={dropTarget?.startsWith('$group:')?dropTarget.slice(7):null} onDragOver={groupDragOver} onDragLeave={groupDragLeave} onDrop={groupDrop}/>
  {!desktop&&selectionUI}
  {lastPage>0&&<div className="finder-pagination row"><B label="Previous page" disabled={pageIndex===0} on={()=>setPage(p=>Math.max(0,p-1))}><ArrowLeft/></B><span role="status">Page {pageIndex+1} of {lastPage+1} <small>({pageIndex*pageSize+1}–{Math.min(filtered.length,(pageIndex+1)*pageSize)} of {filtered.length})</small></span><B label="Next page" disabled={pageIndex===lastPage} on={()=>setPage(p=>Math.min(lastPage,p+1))}><ArrowRight/></B></div>}
  {!desktop&&<>
   <nav className="path finder-path-bar" aria-label="Folder path">{id?<button type="button" onClick={()=>onNavigate('')}>Desktop</button>:<span className="finder-path-current" aria-current="page">Desktop</span>}{chain(id).map(x=><React.Fragment key={x.id}><ChevronRight aria-hidden="true"/>{x.id===id?<span className="finder-path-current" aria-current="page" title={title(x)}>{title(x)}</span>:<button type="button" title={title(x)} onClick={()=>onNavigate(x.id)}>{title(x)}</button>}</React.Fragment>)}</nav>
   <footer>{searching?'Searching…':(filtered.length+visibleGroups.length)+' '+(filtered.length+visibleGroups.length===1?'item':'items')}{ids.length>0?' · '+ids.length+' selected':''}</footer>
  </>}
  {touchGhost&&createPortal(<div ref={ghostRef} className="desktop-icon-drag-ghost" aria-hidden style={{transform:'translate3d('+touchGhost.x+'px,'+touchGhost.y+'px,0)'}}><Icon x={touchGhost.entry}/><span>{displayFileName(touchGhost.entry)}</span></div>,document.body)}
  {desktop&&Object.entries(groupLaunchers.systems).some(([name,open])=>!!open&&systemIconVisible(name))&&<div className="desktop-system-shortcuts" role="group" aria-label="System applications">
   {onTrash&&systemIconVisible('Trash')&&<button className="desktop-trash-shortcut" type="button" aria-label="Trash" title="Open Trash (drag to move)" {...sysButtonProps('Trash',onTrash)}><span className="desktop-trash-art" aria-hidden="true"><SystemAppIcon kind="Trash"/></span><span>Trash</span></button>}
   {onSettings&&systemIconVisible('Settings')&&<button className="desktop-settings-shortcut" type="button" aria-label="Settings" title="Open Settings (drag to move)" {...sysButtonProps('Settings',onSettings)}><span className="desktop-settings-art" aria-hidden="true"><SystemAppIcon kind="Settings"/></span><span>Settings</span></button>}
   {onShortcuts&&systemIconVisible('Shortcuts')&&<button className="desktop-shortcuts-shortcut" type="button" aria-label="Shortcuts" title="Open Shortcuts (drag to move)" {...sysButtonProps('Shortcuts',onShortcuts)}><span className="desktop-shortcuts-art" aria-hidden="true"><SystemAppIcon kind="Shortcuts"/></span><span>Shortcuts</span></button>}
   {onFlowDocumentation&&systemIconVisible('Flowchart Documentation')&&<button className="desktop-flowchart-documentation-shortcut" type="button" aria-label="Flowchart Documentation" title="Open Flowchart Documentation (drag to move)" {...sysButtonProps('Flowchart Documentation',onFlowDocumentation)}><span className="desktop-flowchart-documentation-art" aria-hidden="true"><SystemAppIcon kind="Flowchart Documentation"/></span><span className="desktop-flowchart-shortcut-label">Flowchart<br/>Docs</span></button>}
   {onFavourites&&systemIconVisible('Favourites')&&<button className="desktop-favourites-shortcut" type="button" aria-label="Favourites" title="Open Favourites (drag to move)" {...sysButtonProps('Favourites',onFavourites)}><span className="desktop-favourites-art" aria-hidden="true"><SystemAppIcon kind="Favourites"/></span><span>Favourites</span></button>}
   {onPod&&systemIconVisible('Pod')&&<button className="desktop-pod-shortcut" type="button" aria-label="Pod" title="Open Pod (drag to move)" {...sysButtonProps('Pod',onPod)}><span className="desktop-pod-art" aria-hidden="true"><SystemAppIcon kind="Pod"/></span><span>Pod</span></button>}
  </div>}
  {menuUI}
 </div>
}

export default React.memo(Finder)
