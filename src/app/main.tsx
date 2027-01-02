import { MacLoginGate, useAccountMenu } from '../cloud/mac-login-gate'
 import CollectionSearch from '../shared/collection-search'
import React,{useEffect,useLayoutEffect,useState,useRef,useMemo,useCallback,useSyncExternalStore,lazy,Suspense} from 'react'
import {createRoot} from 'react-dom/client'
import {ArrowLeft,ChevronLeft,ChevronRight,Settings,Trash2,FileText,Layers3,Folder,Plus,X,Maximize2,Minus,Copy,Monitor,Keyboard,GitBranch,Play,Pause} from 'lucide-react'
import {type Entry,type Position,type StudyChange,isCollection,items,groups,positions,prefs,db,init,get,kids,title,path,chain,searchTitlePreview,searchSelectiveCommittedPage,norm,type SearchCursor,put,fresh,pos,unsaved,toast,warning,changed,trashed,patch,setPrefs,beginAttachmentIngestion,purge,purgeTrash,topIds,tree,link,restoreLocation,restoreNameTaken,restoreTrash,restoreSuggestedName} from '../storage/store'
import {readRememberedProfileSync} from '../storage/version-history'
import {B,Icon,modal,field,pick,storeFile,wallpaper} from '../shared/common'
import Finder,{ShortcutsContent} from '../desktop/finder'
import SystemSettings from '../desktop/system-settings'
import {openWorkspaceHtmlExport} from '../shared/html-export-action'
import DisplayOfflinePanel from '../desktop/display-offline-panel'
import {setFlashcardMotionOverride,syncFlashcardMotionPreference} from '../shared/flashcard-motion-preference'
import {applyGlassVariables,saveGlassPreferences} from '../shared/glass-preference'
import {setPronunciationOnlineAllowed} from '../shared/pronunciation-preference'
import SystemInfo from '../desktop/system-info'
import SystemAppIcon from '../desktop/system-app-icon'
import {isInlineStickyDraftOwner} from '../features/sticky/sticky'
import {useEntrySnapshot} from '../storage/entry-subscription'
import {COLLECTION_NEW_ITEM,displayFileName,displayPath,resolveWindowTarget,availableCollectionRoute,canLeaveCollection,handleCollectionBack,type CollectionViewProps} from '../desktop/collection-routing'
import Deck from '../features/terms/deck'
import ClipboardTray from '../desktop/clipboard-tray'
import DynamicIsland from '../desktop/dynamic-island'
import FullscreenStatusBand from '../desktop/fullscreen-status-band'
import {currentSafeInsets} from '../desktop/safe-area'
import AppContextFallback from '../desktop/app-context-fallback'
import '../desktop/native-clipboard-capture'
import SelectionTerms from '../desktop/selection-terms'
import TermPreview from '../desktop/term-preview'
import {ConceptDocument,FlowchartDocument} from '../features/legacy/study-files'
import {draft,saveDraft,flushAll} from '../shared/editor/drafts'
import {LegacyDocument} from '../features/legacy/manual-document'
import LazyOutletBoundary from '../shared/lazy-outlet-boundary'
import {prepareOffline} from '../pwa/pwa'
import {applyThemeChrome,normalizeChromeTheme,readThemePaintHint,type ChromeTheme} from '../pwa/theme-chrome'
import OfflinePreparationStatus,{OfflineUpdateAnnouncement} from '../pwa/offline-status'
import {openRestartPrompt} from '../pwa/restart-review'
import {fitPosition,transformPosition,displayPosition,fitSplitBoundary,splitBoundaryBounds,snapTarget,snappedPosition,floatingPosition,resizeEdges,type ResizeEdge,type SnapTarget} from '../desktop/window-geometry'
import {DockWindowButton,DockDesktopButton,DockContextMenu,type DockMenuRequest,type DockAction} from '../desktop/dock-menu'
import {getPodPlayback,subscribePodPlayback,sendPodCommand} from '../desktop/pod-playback'
const PodWindow=lazy(()=>import('../desktop/pod-window'))
const NotesCollection=lazy(()=>import('../features/notes/notes-collection'))
const StandaloneNoteWindow=lazy(()=>import('../features/notes/notes-collection').then(m=>({default:m.StandaloneNoteWindow})))
const ConceptsCollection=lazy(()=>import('../features/concepts/concepts-collection'))
const FlowchartDocumentation=lazy(()=>import('../features/flowcharts/flowchart-documentation'))
const TrackerView=lazy(()=>import('../features/tracker/tracker-view'))
const FlowchartsCollection=lazy(()=>import('../features/flowcharts/flowcharts-collection'))
const StickyCollection=lazy(()=>import('../features/sticky/sticky-collection'))
const PortableBackupPanel=lazy(()=>import('../backup/portable-backup-panel').then(m=>({default:m.PortableBackupPanel})))
const StartupLibraryRecovery=lazy(()=>import('../backup/portable-backup-panel').then(m=>({default:m.LibraryRecovery})))
const mobile=()=>matchMedia('(max-width:650px), (max-height:480px) and (pointer:coarse)').matches
// The fullscreen status band owns vertical space. Desktop floating and
// snapped rectangles remain relative to the usable window workspace, and
// the saved geometry is never mutated merely by entering/leaving fullscreen.
function windowViewport(){const top=!mobile()&&document.fullscreenElement===document.documentElement?currentSafeInsets().top:0;return {width:innerWidth,height:Math.max(1,innerHeight-top),top}}
type SystemWindow="Settings"|"Trash"|"Shortcuts"|"Flowchart Documentation"|"Favourites"|"Pod"
const systemSlug=(system:SystemWindow)=>system.toLowerCase().replaceAll(' ','-')
type FlowDocumentationOrigin={ownerId:string,childId?:string,mode:'collection'|'editor',token:string}
type FlowDocumentationRoute={detail:FlowDocumentationOrigin,windowKey:string}
type FolderTab={key:string,id:string,back:string[],forward:string[]}
type Win={key:string,id:string,system?:SystemWindow,standaloneNote?:boolean,noteEditRequest?:string,childId?:string,termPrefill?:string,back:string[],forward:string[],min:boolean,p:Position,z:number,tabs?:FolderTab[],activeTab?:string}
type SplitPair={left:string,right:string}
type SplitLayout=SplitPair&{fraction:number}
const sameSplit=(a:SplitPair|undefined,b:SplitPair|undefined)=>!!a&&!!b&&a.left===b.left&&a.right===b.right
function snappedPair(wins:Win[]):SplitPair|undefined{
 const visible=wins.filter(w=>!w.min&&!!w.p.snap).sort((a,b)=>b.z-a.z),left=visible.find(w=>w.p.snap==='left'),right=visible.find(w=>w.p.snap==='right')
 return left&&right?{left:left.key,right:right.key}:undefined
}
function splitStillSnapped(wins:Win[],pair:SplitPair){return wins.some(w=>w.key===pair.left&&w.p.snap==='left')&&wins.some(w=>w.key===pair.right&&w.p.snap==='right')}
function shownSplitBoundary(wins:Win[],layout:SplitLayout|undefined,width:number){
 if(!layout||!splitStillSnapped(wins,layout))return undefined
 const pair=snappedPair(wins)
 return !pair||sameSplit(pair,layout)?fitSplitBoundary(width,layout.fraction*width):undefined
}
let serial=10,cascade=0
function initialPos(key:string,_i?:number,system?:SystemWindow):Position{
 const old=system?undefined:positions.get(key)
 if(old)return {...old}
 // Settings has six compact app tiles, unlike the large content windows.
 // Size only its first floating launch; saved session geometry, max, snap
 // and phone fullscreen continue through the shared window manager.
 const step=cascade++,compact=system==='Settings',viewport=windowViewport()
 const w=compact?Math.min(innerWidth-24,540):Math.min(innerWidth-24,Math.max(340,Math.min(880,innerWidth*.72)))
 const h=compact?Math.min(viewport.height-90,400):Math.min(viewport.height-90,Math.max(310,viewport.height*.76))
 return fitPosition({id:key,x:Math.max(8,(innerWidth-w)/2+(step%5)*18),y:Math.max(8,(viewport.height-h)/2-20+(step%5)*12),w,h,max:false},viewport.width,viewport.height)
}
const availableFolder=(id:string)=>id===''||(get(id)?.type==='folder'&&!trashed(id))
// The active tab is the existing window navigation state. Only inactive tabs
// carry snapshots; no synthetic rows or persisted folder metadata are created.
function folderTabs(w:Win):FolderTab[]{
 if(w.system||!w.tabs&&!availableFolder(w.id))return []
 const active={key:w.activeTab??w.key+'-folder',id:w.id,back:w.back,forward:w.forward}
 return w.tabs?.map(t=>t.key===active.key?active:t)??[active]
}
function activateFolderTab(w:Win,tabs:FolderTab[],key:string):Win{
 const tab=tabs.find(t=>t.key===key);if(!tab)return w
 return {...w,id:tab.id,back:tab.back,forward:tab.forward,childId:undefined,termPrefill:undefined,tabs,activeTab:key}
}
function findOpenOwner(wins:Win[],id:string,excludeActiveWindow?:string){
 for(const w of wins){if(w.system)continue
  if(w.key!==excludeActiveWindow&&w.id===id)return {w,tab:undefined}
  // Navigating a Finder's active route does not exclude its inactive tabs.
  // Every folder has one logical owner across all windows and tabs.
  const active=w.activeTab??w.key+'-folder'
  const tab=folderTabs(w).find(t=>t.id===id&&(w.key!==excludeActiveWindow||t.key!==active));if(tab)return {w,tab:tab.key}
 }
 return undefined
}
function FinderTabs({tabs,active,onSwitch,onClose}:{tabs:FolderTab[],active:string,onSwitch:(key:string,keyboard?:boolean)=>void,onClose:(key:string)=>void}){
 const tablist=useRef<HTMLDivElement>(null)
 useLayoutEffect(()=>{const selected=tablist.current?.querySelector<HTMLElement>('[aria-selected=true]');selected?.scrollIntoView?.({block:'nearest',inline:'nearest'})},[active])
 return <div className="finder-tabs" ref={tablist} role="tablist" aria-label="Open folder tabs" onKeyDown={e=>{
  if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return
  const i=tabs.findIndex(t=>t.key===active),n=tabs.length,next=tabs[e.key==='Home'?0:e.key==='End'?n-1:(i+(e.key==='ArrowLeft'?-1:1)+n)%n]
  if(!next)return;e.preventDefault();onSwitch(next.key,true)
 }}>{tabs.map(t=>{const entry=get(t.id),name=t.id?(entry?displayFileName(entry):'Unavailable folder'):'Desktop'
 return <div key={t.key} className={'finder-tab'+(active===t.key?' active':'')}><button type="button" id={'finder-tab-'+t.key} role="tab" aria-selected={active===t.key} aria-controls={'finder-tabpanel-'+active} tabIndex={active===t.key?0:-1} title={name} onClick={()=>onSwitch(t.key)}><Folder aria-hidden="true"/><span>{name}</span></button><button type="button" className="finder-tab-close" aria-label={'Close tab '+name} title={'Close tab '+name} onClick={()=>onClose(t.key)}><X aria-hidden="true"/></button></div>})}</div>
}

function historyIndex(ids:string[]){for(let i=ids.length-1;i>=0;i--)if(availableFolder(ids[i]))return i;return -1}
function historyTarget(ids:string[]){const index=historyIndex(ids);return index<0?undefined:ids[index]}
const WALLPAPER_PRESETS={Lake:'url("lake.svg")',Midnight:'linear-gradient(145deg,#111a38,#30365d 50%,#151825)',Ocean:'linear-gradient(155deg,#0b3460,#237aab 60%,#40c7bf)','Blue Glass':'url("blue-glass.svg")','Flower Meadow':'url("flower-meadow.svg")',Sand:'linear-gradient(155deg,#9a7862,#b8997e 45%,#d5c1a0)',Paper:'linear-gradient(155deg,#bcc2ca,#e9edf2)'} as const
let wallpaperUrl='',wallpaperAssetId='',wallpaperGeneration=0,wallpaperUploadInProgress=false
let committedChromeTheme:ChromeTheme|undefined,podChromeActive=false
const refreshSystemChrome=()=>applyThemeChrome(committedChromeTheme??readThemePaintHint(),false,podChromeActive)
function appearance(){
 const root=document.documentElement
 committedChromeTheme=applyThemeChrome(prefs.theme,true,podChromeActive);root.classList.toggle('reduce-motion',prefs.reduce);syncFlashcardMotionPreference()
 root.style.setProperty('--icon-size',prefs.size+'px');root.style.setProperty('--grid-gap',prefs.gap+'px');root.style.setProperty('--window-opacity',String(prefs.opacity/100));applyGlassVariables()
 const custom=prefs.wall==='Custom'?prefs.custom:'',generation=++wallpaperGeneration
 // Theme/spacing changes and resize do not manufacture another URL for the
 // same rendered asset. Only the latest asynchronous read may set the screen.
 if(custom&&wallpaperUrl&&wallpaperAssetId===custom){document.body.style.backgroundImage='url("'+wallpaperUrl+'")';return}
 document.body.style.backgroundImage=WALLPAPER_PRESETS[prefs.wall as keyof typeof WALLPAPER_PRESETS]??WALLPAPER_PRESETS.Lake
 if(wallpaperUrl)URL.revokeObjectURL(wallpaperUrl)
 wallpaperUrl='';wallpaperAssetId=''
 if(custom)void wallpaper(custom).then(url=>{
  if(generation!==wallpaperGeneration||prefs.wall!=='Custom'||prefs.custom!==custom){if(url)URL.revokeObjectURL(url);return}
  if(url){wallpaperUrl=url;wallpaperAssetId=custom;document.body.style.backgroundImage='url("'+url+'")'}
 })
}
async function uploadWallpaper(file:File,close:()=>void){
 if(wallpaperUploadInProgress)throw Error('Wait for the current wallpaper to finish saving.')
 const end=beginAttachmentIngestion();wallpaperUploadInProgress=true
 try{
  // Keep the entire asset+preference operation busy (storeFile uses its own
  // nested guard). Backup/restore and the unload guard cannot overtake it.
  const id=await storeFile(file,true),previous={wall:prefs.wall,custom:prefs.custom}
  Object.assign(prefs,{wall:'Custom',custom:id})
  try{await setPrefs(['wall','custom'])}catch(error){
   Object.assign(prefs,previous)
   // If storage recovers, clear the dirty preference flag by restoring the
   // previous settings before reporting the original failure. Never delete an
   // uploaded binary, which might also be referenced by a note.
   await Promise.resolve().then(()=>setPrefs(['wall','custom'])).catch(()=>{});throw error
  }
  appearance();changed();close();toast('Custom wallpaper saved')
 }finally{wallpaperUploadInProgress=false;end()}
}
function WallpaperUploadButton({close}:{close:()=>void}){
 const [busy,setBusy]=useState(false),alive=useRef(true)
 useEffect(()=>{alive.current=true;return()=>{alive.current=false}},[])
 const label=busy?'Saving wallpaper…':'Upload & apply image'
 return <B label={label} disabled={busy} on={()=>{
  if(wallpaperUploadInProgress){toast('Wait for the current wallpaper to finish saving.');return}
  pick('image/*',async f=>{if(alive.current)setBusy(true);try{await uploadWallpaper(f,close)}finally{if(alive.current)setBusy(false)}})
 }}>{label}</B>
}
/** The gallery is a transient form, never a preference write until Apply.
 * Preview reuses the live custom URL if possible; otherwise owns exactly its
 * own short-lived URL to the existing stored BLOB. */
function SvgWallpaperButton({close}:{close:()=>void}){
 return <B label="Paste SVG code" on={()=>{
  if(wallpaperUploadInProgress){toast('Wait for the current wallpaper to finish saving.');return}
  if(document.querySelector('dialog[aria-label="Paste SVG wallpaper"]'))return
  modal('Paste SVG wallpaper',<><label>SVG code<textarea name="svg" aria-label="SVG code" required maxLength={65536} rows={8} spellCheck={false} autoCapitalize="off" placeholder={'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 720">…</svg>'}/></label><p className="muted">Static shapes and solid colors only. Gradients, filters, scripts, images, animation and URLs are unavailable. The wallpaper is rasterized and saved locally as compressed WebP.</p></>,'Save wallpaper',async form=>{
   if(wallpaperUploadInProgress)throw Error('Wait for the current wallpaper to finish saving.')
   const end=beginAttachmentIngestion()
   try{const {rasterizeSvgWallpaper}=await import('../features/media/svg-wallpaper');const image=await rasterizeSvgWallpaper(String(form.get('svg')??''));await uploadWallpaper(image,close)}finally{end()}
  },false,'svg-wallpaper-dialog')
 }}>Paste SVG code</B>
}
function WallpaperGallery(){
 const custom=prefs.custom
 const [preview,setPreview]=useState(()=>custom&&wallpaperAssetId===custom&&wallpaperUrl?wallpaperUrl:'')
 const [loading,setLoading]=useState(()=>!!custom&&!(wallpaperAssetId===custom&&wallpaperUrl))
 useEffect(()=>{
  if(!custom||wallpaperAssetId===custom&&wallpaperUrl)return
  let live=true,owned=''
  void wallpaper(custom).then(url=>{
   if(!live){if(url)URL.revokeObjectURL(url);return}
   owned=url;setPreview(url);setLoading(false)
  })
  return()=>{live=false;if(owned)URL.revokeObjectURL(owned)}
 },[custom])
 const choices=[...Object.keys(WALLPAPER_PRESETS),...(custom?['Custom']:[])]
 const chosen=choices.includes(prefs.wall)?prefs.wall:'Lake'
 return <fieldset className="wallpaper-gallery"><legend>Wallpapers</legend>
  <div className="wallpaper-tiles">{choices.map(name=><label key={name} className="wallpaper-choice">
   <input type="radio" name="wall" value={name} aria-label={name==='Custom'?'Custom wallpaper':name+' wallpaper'} defaultChecked={chosen===name}/>
   <span className="wallpaper-thumb" aria-hidden="true" data-preview={name==='Custom'?(loading?'loading':preview?'ready':'unavailable'):undefined} style={{backgroundImage:name==='Custom'?(preview?'url("'+preview+'")':WALLPAPER_PRESETS.Lake):WALLPAPER_PRESETS[name as keyof typeof WALLPAPER_PRESETS]}}/>
   <span className="wallpaper-name">{name==='Custom'?'Custom image':name}<span className="wallpaper-tick" aria-hidden="true">✓</span></span>
  </label>)}</div>
  {custom&&!loading&&!preview&&<small role="status">Custom image unavailable; the Lake background is used until a supported image is selected.</small>}
 </fieldset>
}
const themeChoices=['System','Light','Dark','Focus','Retro','Sketch','Notebook','Index Cards','Glassmorphism Light','Glassmorphism Dark','Bubble Glass','Sepia'] as const
function ThemeGallery(){
 return <fieldset className="wallpaper-gallery appearance-themes"><legend>Themes</legend>
  <div className="wallpaper-tiles">{themeChoices.map(name=><label key={name} className="wallpaper-choice">
   <input type="radio" name="theme" value={name} aria-label={name+' theme'} defaultChecked={normalizeChromeTheme(prefs.theme)===name}/>
   <span className="theme-thumb" data-theme-preview={name} aria-hidden="true"><span className="theme-mini-card"><i/><i/><i/></span><span className="theme-mini-accent"/></span>
   <span className="wallpaper-name">{name}<span className="wallpaper-tick" aria-hidden="true">✓</span></span>
  </label>)}</div>
 </fieldset>
}
/** Each Settings destination applies only its own controls. This avoids
 * changing a wallpaper when switching themes (or the converse) and retains
 * existing preference and custom-asset storage unchanged. */
function settingsAvailable(){
 if(wallpaperUploadInProgress){toast('Wait for the current wallpaper to finish saving.');return false}
 return true
}
async function applySettings(next:Partial<typeof prefs>){
 if(wallpaperUploadInProgress)throw Error('Wait for the wallpaper to finish saving.')
 const previousTheme=prefs.theme
 Object.assign(prefs,next)
 try{await setPrefs(Object.keys(next) as Array<keyof typeof prefs>)}catch(error){if(next.theme!==undefined&&prefs.theme===next.theme)prefs.theme=previousTheme;throw error}
 appearance();changed()
}
function themes(){
 if(!settingsAvailable())return
 modal('Themes',<ThemeGallery/>,'Apply',f=>applySettings({theme:field(f,'theme')}),false,'wallpaper-dialog')
}
function wallpapers(){
 if(!settingsAvailable())return
 modal('Wallpapers',close=><><WallpaperGallery/><div className="appearance-wallpaper-buttons"><WallpaperUploadButton close={close}/><SvgWallpaperButton close={close}/></div></>,'Apply',f=>applySettings({wall:field(f,'wall')}),false,'wallpaper-dialog')
}
function softwareUpdate(){modal('Software Update',close=><OfflinePreparationStatus softwareUpdate onRestart={()=>{close();setTimeout(openRestartPrompt,0)}}/>,undefined,undefined,false,'software-update-dialog')}
function preferences(){
 if(!settingsAvailable())return
 modal('Display & Offline',close=><DisplayOfflinePanel onSoftwareUpdate={()=>{close();setTimeout(softwareUpdate,0)}}/>,'Apply',async f=>{await applySettings({size:Number(f.get('size')),gap:Number(f.get('gap')),opacity:Number(f.get('opacity')),reduce:f.has('reduce')});saveGlassPreferences(Number(f.get('glassIntensity')),Number(f.get('glassBlur')));if(!setFlashcardMotionOverride(f.has('flashcardMotion')))toast('Flashcard rotation applies for this session; your browser blocked saving the setting.');if(!setPronunciationOnlineAllowed(f.has('onlineVoices')))toast('Voice setting applies for this session; your browser blocked saving the setting.')},false,'wallpaper-dialog display-offline-dialog')
}

function RecoveryStartup({onOpen}:{onOpen:(id:string)=>void}){
 const openRef=useRef(onOpen);openRef.current=onOpen
 useEffect(()=>{let live=true;void import('../recovery/recovery-review').then(mod=>{if(live)void mod.showRecoveryReview(id=>openRef.current(id),true)}).catch(()=>{});return()=>{live=false}},[])
 return null
}
function BackupPanel({close}:{close:()=>void}){
 const [portableBusy,setPortableBusy]=useState(false)
 const blocked=portableBusy
 return <><LazyOutletBoundary label="Backup & Restore tools"><Suspense fallback={<p role="status">Opening Backup & Restore tools…</p>}><PortableBackupPanel disabled={false} onBusy={setPortableBusy}/></Suspense></LazyOutletBoundary>
 <section className="backup-settings-card backup-settings-other" aria-label="Other backup options">
  <header className="backup-group-heading"><span aria-hidden="true" className="backup-setting-icon backup-icon-history"><Settings/></span><h3>Other backup options</h3></header>
  <div className="backup-list-row"><span aria-hidden="true" className="backup-setting-icon backup-icon-history"><FileText/></span><div className="backup-row-copy"><strong>Recovery drafts</strong><small>Review unsaved work recovered after an interruption.</small></div><div className="backup-row-actions"><B label="Review recovery drafts" disabled={blocked} on={()=>{close();void import('../recovery/recovery-review').then(mod=>mod.showRecoveryReview()).catch(e=>toast((e as Error).message))}}>Review drafts</B></div></div>
  <div className="backup-list-row"><span aria-hidden="true" className="backup-setting-icon backup-icon-download"><FileText/></span><div className="backup-row-copy"><strong>Export study content</strong><small>PDF, PNG or offline HTML of saved study content. Separate from .dc backup.</small></div><div className="backup-row-actions"><B label="Export study content" disabled={blocked} on={()=>{close();setTimeout(openWorkspaceHtmlExport,0)}}>Export study content</B></div></div>
  <small>Your folders, notes, cards and attachments stay in this browser. Keep a .dc backup before clearing browser data or switching devices.</small>
 </section></>
}
function backups(){
 if(document.querySelector('[data-attachment-busy]')){toast('Wait for the attachment to finish.');return}
 modal('Backups & storage',close=><BackupPanel close={close}/>)
}
function TrashWindow(){
 const [v,setV]=useState(0);useEffect(()=>{const f=(event:Event)=>{const detail=(event as CustomEvent<StudyChange>).detail;if(!detail||(detail.kind==='entries'&&detail.structure))setV(n=>n+1)};window.addEventListener('study-change',f);return()=>window.removeEventListener('study-change',f)},[])
 const rows=useMemo(()=>[...items.values()].filter(x=>x.trash&&!chain(x.parentId).some(p=>p.trash)).sort((a,b)=>(b.trash??0)-(a.trash??0)),[v])
 async function restore(id:string){
  await flushAll();const x=get(id);if(!x?.trash)throw Error('This item is no longer in Trash.')
  const status=restoreLocation(x)
  if(status==='trashed')throw Error('Restore the original parent folder or flashcard file from Trash first.')
  const complete=async(choice:{name?:string;destination?:string}={})=>{await flushAll();const y=await restoreTrash(id,choice);toast('Restored '+title(y)+' to '+path(y.parentId))}
  if(status==='missing'){
   if(x.type==='card'){
    const decks=[...items.values()].filter(y=>y.type==='deck'&&restoreLocation(x,y.id)==='available').sort((a,b)=>path(a.id).localeCompare(path(b.id)))
    if(!decks.length)throw Error('The original flashcard file is missing. Create or restore a flashcard file first; this card stays in Trash.')
    modal('Restore to flashcard file',<><p>The original flashcard file is missing. Choose a destination and name. Existing cards will not be replaced.</p><label>Flashcard file<select name="destination" required defaultValue=""><option value="" disabled>Choose a flashcard file</option>{decks.map(y=><option key={y.id} value={y.id}>{path(y.id)}</option>)}</select></label><label>Card title<input name="name" required maxLength={160} defaultValue={title(x).slice(0,160)}/></label></>,'Restore',f=>complete({destination:field(f,'destination'),name:field(f,'name')}))
   }else{
    modal('Restore to Desktop',<><p>The original folder is missing. Restore this item to Desktop under the name below. Existing files will not be replaced.</p><label>Name<input name="name" required maxLength={160} defaultValue={restoreSuggestedName(x,'')}/></label></>,'Restore to Desktop',f=>complete({destination:'',name:field(f,'name')}))
   }
   return
  }
  if(restoreNameTaken(x)){
   modal('Keep both items',<><p>An item named “{title(x)}” already exists in {path(x.parentId)}. Restore this item with a different name to keep both. The existing item will not be changed.</p><label>Restore as<input name="name" required maxLength={160} defaultValue={restoreSuggestedName(x)}/></label></>,'Keep both',f=>complete({name:field(f,'name')}))
   return
  }
  await complete()
 }
 function confirmDelete(x:Entry,opener:HTMLButtonElement){
  const focusAfterDelete=opener.closest('.window')?.querySelector<HTMLButtonElement>(mobile()?'header .phone[aria-label="Close window"]':'header .lights [aria-label="Close window"]')??undefined
  modal('Permanently delete?',<p>{title(x)} and {tree([x.id]).length-1} nested items will be removed permanently.</p>,'Delete permanently',async()=>{await flushAll();await purge(x.id)},true,'',undefined,focusAfterDelete)
 }
 function confirmEmpty(opener:HTMLButtonElement){
  const ids=rows.map(x=>x.id),total=tree(ids).length
  if(!ids.length)return
  const focusAfterDelete=opener.closest('.window')?.querySelector<HTMLButtonElement>(mobile()?'header .phone[aria-label="Close window"]':'header .lights [aria-label="Close window"]')??undefined
  modal('Empty Trash?',<p>Permanently delete {ids.length} {ids.length===1?'item':'items'}{total>ids.length?' and '+(total-ids.length)+' nested '+(total-ids.length===1?'item':'items'):''}? This cannot be undone.</p>,'Empty Trash',async()=>{await flushAll();await purgeTrash(ids);toast('Confirmed Trash items permanently deleted.')},true,'',undefined,focusAfterDelete)
 }
 return <div className="system-trash"><div className="system-trash-description"><span>Deleted files and folders</span><div className="trash-summary-actions"><span>{rows.length} {rows.length===1?'item':'items'}</span><B label="Empty Trash" disabled={!rows.length} on={e=>confirmEmpty(e.currentTarget)}>Empty Trash</B></div></div><p className="muted">Trash stays here until you permanently delete it. Restoring a folder restores its contents, except items separately placed in Trash.</p>{!rows.length?<div className="system-trash-empty"><Trash2 aria-hidden="true"/><p>No items in Trash.</p></div>:rows.map(x=><div className="trash-row row" key={x.id}><Icon x={x}/><div className="grow"><strong>{displayFileName(x)}</strong><small>{restoreLocation(x)==='missing'?'Original location unavailable':displayPath(x.parentId)}</small></div><B label={'Restore '+title(x)} on={()=>void restore(x.id).catch(e=>toast(e.message))}>Restore</B><B label={'Permanently delete '+title(x)} on={e=>confirmDelete(x,e.currentTarget)}>Delete</B></div>)}</div>
}
/** Real system-wide favourites view. Entries and paths are always live
 * references to saved files, never copies or fabricated DB records. */
function FavouritesWindow({onOpen}:{onOpen:(id:string)=>void}){
 const [revision,setRevision]=useState(0),[query,setQuery]=useState(''),[page,setPage]=useState(0)
 useEffect(()=>{const update=(event:Event)=>{const detail=(event as CustomEvent<StudyChange>).detail;if(!detail||detail.kind==='entries')setRevision(n=>n+1)};window.addEventListener('study-change',update);return()=>window.removeEventListener('study-change',update)},[])
 const rows=useMemo(()=>{const result:Entry[]=[];for(const row of items.values())if(row.star&&!trashed(row.id))result.push(row);return result.sort((a,b)=>displayFileName(a).localeCompare(displayFileName(b))||a.id.localeCompare(b.id))},[revision])
 const needle=norm(query),filtered=useMemo(()=>needle?rows.filter(x=>norm(displayFileName(x)+' '+displayPath(x.parentId)).includes(needle)):rows,[rows,needle])
 const pageSize=80,last=Math.max(0,Math.ceil(filtered.length/pageSize)-1),current=Math.min(page,last)
 function open(id:string,location=false){const entry=get(id);if(!entry?.star||trashed(id)){toast('This favourite is no longer available.');return}onOpen(location?entry.parentId:entry.id)}
 async function remove(id:string,opener:HTMLButtonElement){
  const search=opener.closest('.system-favourites')?.querySelector<HTMLElement>('input[type="search"],[aria-label="Open search favourites"]')
  try{await flushAll();const entry=get(id);if(!entry?.star||trashed(id))throw Error('This favourite is no longer available.');await patch(id,{star:false});if(!opener.isConnected&&document.activeElement===document.body)search?.focus();else if(document.activeElement===opener)search?.focus()}catch(e){toast((e as Error).message)}
 }

 return <div className="system-favourites"><div className="system-trash-description"><span>Starred files and folders</span><span>{rows.length} {rows.length===1?'item':'items'}</span></div>
 <CollectionSearch label="Search favourites" value={query} onChange={value=>{setQuery(value);setPage(0)}}/>
 {!filtered.length?<p className="system-trash-empty">{rows.length?'No matching favourites.':'No favourites yet. Add a file or folder to favourites to see it here.'}</p>:filtered.slice(current*pageSize,(current+1)*pageSize).map(x=><div className="trash-row row favourite-row" key={x.id}><Icon x={x}/><div className="grow"><strong>{displayFileName(x)}</strong><small>{displayPath(x.parentId)}</small></div><B label={'Open '+displayFileName(x)} on={()=>open(x.id)}>Open</B><B label={'Open File Location: '+displayFileName(x)} on={()=>open(x.id,true)}>Open File Location</B><B label={'Remove from Favourites: '+displayFileName(x)} on={e=>void remove(x.id,e.currentTarget)}>Remove from Favourites</B></div>)}
 {last>0&&<div className="finder-pagination row"><B label="Previous favourites page" disabled={!current} on={()=>setPage(current-1)}>Previous</B><span role="status">Page {current+1} of {last+1}</span><B label="Next favourites page" disabled={current===last} on={()=>setPage(current+1)}>Next</B></div>}
 </div>
}
function spotlight(open:(id:string)=>void){
 function Results({close}:{close:()=>void}){
  const [q,setQ]=useState(''),[revision,setRevision]=useState(0),[cursor,setCursor]=useState<SearchCursor|null>(null),[result,setResult]=useState<{query:string,revision:number,cursor:SearchCursor|null,rows:Entry[],pinned:Entry[],next:SearchCursor|null,error:string,done:boolean}|null>(null)
  const query=norm(q)
  useEffect(()=>{const change=(event:Event)=>{if((event as CustomEvent).detail?.kind==='progress')return;setRevision(n=>n+1);setCursor(null)};window.addEventListener('study-change',change);return()=>window.removeEventListener('study-change',change)},[])
  useEffect(()=>{
   if(!query){setResult(null);return}
   const controller=new AbortController(),rows:Entry[]=[],started=performance.now()
   const timer=window.setTimeout(async()=>{
    let next=cursor,pinned:Entry[]=[],lastPublishedRows=0,lastPublishAt=0,lastYieldAt=performance.now(),usedFallback=false
    const publish=(done:boolean,error='')=>{if(!controller.signal.aborted)setResult({query,revision,cursor,rows:rows.slice(),pinned:cursor?[]:pinned,next:done?next:null,error,done})}
    try{
     pinned=await searchTitlePreview(query,controller.signal);if(controller.signal.aborted)return
     const omit=new Set(pinned.map(x=>x.id)),capacity=100-(cursor?0:pinned.length)
     if(pinned.length&&!cursor)publish(false)
     const waitForFallback=async()=>{usedFallback=true;const delay=110-(performance.now()-started);if(delay<=0||controller.signal.aborted)return
      await new Promise<void>(resolve=>{const done=()=>{clearTimeout(timer);controller.signal.removeEventListener('abort',done);resolve()};const timer=window.setTimeout(done,delay);controller.signal.addEventListener('abort',done,{once:true})})}
     do{usedFallback=false;let published=false;const page=await searchSelectiveCommittedPage(query,next,capacity-rows.length,96,controller.signal,waitForFallback,256);rows.push(...page.rows.filter(x=>!omit.has(x.id)));next=page.next
      if(controller.signal.aborted)return
      if(rows.length>lastPublishedRows&&next&&rows.length<capacity&&(lastPublishedRows===0||performance.now()-lastPublishAt>=80)){lastPublishedRows=rows.length;lastPublishAt=performance.now();published=true;publish(false)}
      // Keep existing warm-index scheduling. Cold IndexedDB already yields between
      // transactions; give React and input another turn on publication or after 8ms.
      if(next&&rows.length<capacity&&(!usedFallback||published||performance.now()-lastYieldAt>=8)){await new Promise(r=>setTimeout(r,0));lastYieldAt=performance.now()}
     }while(next&&rows.length<capacity)
     publish(true)
    }catch(e){if(!controller.signal.aborted){next=null;publish(true,e instanceof Error?e.message:'Search unavailable')}}
   },25)
   return()=>{window.clearTimeout(timer);controller.abort()}
  },[query,revision,cursor])
  const shown=result?.query===query&&result.revision===revision&&result.cursor===cursor?result:null
  const render=(x:Entry)=><B key={x.id} cls="match" label={'Open '+displayFileName(x)} on={()=>{if(!get(x.id)||trashed(x.id)){toast('This item is no longer available.');return}close();open(x.id)}}><Icon x={x}/><span><strong>{displayFileName(x)}</strong><small>{displayPath(x.parentId)}</small></span></B>
  return <><CollectionSearch initiallyExpanded size="large" label="Search Study Desktop" placeholder="Search folders and study files" value={q} onChange={value=>{setQ(value);setCursor(null)}}/><div id="results" data-search-complete={shown?.done?"true":"false"} data-search-query={shown?.query}>{shown?.pinned.map(render)}{shown?.rows.map(render)}
   {query&&(!shown||!shown.done)&&<p className="muted" role="status">{shown?.pinned.length||shown?.rows.length?'Searching other records…':'Searching…'}</p>}{shown?.error&&<p role="alert">{shown.error} <button type="button" onClick={()=>setRevision(n=>n+1)}>Retry</button></p>}
   {shown?.done&&!shown.error&&!shown.rows.length&&!shown.pinned.length&&<p className="muted">{cursor?'No further matching items.':'No matching items.'}</p>}
   {shown?.done&&shown.next&&<B label="More search results" on={()=>setCursor(shown.next)}>More results</B>}{cursor&&shown?.done&&<B label="First search results" on={()=>setCursor(null)}>First results</B>}
  </div></>
 }

 modal('Spotlight',close=><Results close={close}/>,undefined,undefined,false,'spotlight')
}
type NavKind='direct'|'back'|'forward'
type WindowContentProps={id:string,standaloneNote?:boolean,noteEditRequest?:string,onOpenNoteWindow:(id:string)=>void,onEditNote:(id:string)=>void,childId?:string,termPrefill?:string,windowKey:string,flowActive:boolean,collectionActive:boolean,back:string|undefined,forward:string|undefined,onOpen:(id:string)=>void,onOpenFolderTab:(id:string,key?:string)=>void,folderTabPanel?:string,onNav:(key:string,to:string,kind?:NavKind)=>void,onChild:(key:string,childId?:string)=>void,onMinimize:(key:string)=>void,onTrash:()=>void,onFavourites:()=>void,onPod:()=>void,onSettings:()=>void,onShortcuts:()=>void,onFlowDocumentation:()=>void,onAppearance:()=>void,onThemes:()=>void,onWallpapers:()=>void,onBackup:()=>void,onSpotlight:()=>void}
const WindowContent=React.memo(function WindowContent({id,standaloneNote,noteEditRequest,onOpenNoteWindow,onEditNote,childId,termPrefill,windowKey,flowActive,collectionActive,back,forward,onOpen,onOpenFolderTab,folderTabPanel,onNav,onChild,onMinimize,onTrash,onFavourites,onPod,onSettings,onShortcuts,onFlowDocumentation,onAppearance,onThemes,onWallpapers,onBackup,onSpotlight}:WindowContentProps){
 const x=useEntrySnapshot(id)
 const openTab=useCallback((to:string)=>onOpenFolderTab(to,windowKey),[windowKey,onOpenFolderTab])
 const navigate=useCallback((to:string)=>onNav(windowKey,to),[windowKey,onNav])
 const goBack=useCallback(()=>{if(back!==undefined)onNav(windowKey,back,'back')},[windowKey,onNav,back])
 const goForward=useCallback(()=>{if(forward!==undefined)onNav(windowKey,forward,'forward')},[windowKey,onNav,forward])
 const onOpenChild=useCallback((target?:string)=>onChild(windowKey,target),[windowKey,onChild])
 const minimizeOwner=useCallback(()=>onMinimize(windowKey),[windowKey,onMinimize])
 if(id&&!x)return null
 if(!x||x.type==='folder')return <Finder key={id} id={id} onOpen={onOpen} onOpenTab={openTab} folderTabPanel={folderTabPanel} onNavigate={navigate} onBack={goBack} onForward={goForward} canBack={back!==undefined} canForward={forward!==undefined} onTrash={onTrash} onFavourites={onFavourites} onPod={onPod} onSettings={onSettings} onShortcuts={onShortcuts} onFlowDocumentation={onFlowDocumentation} onAppearance={onAppearance} onThemes={onThemes} onWallpapers={onWallpapers} onBackup={onBackup} onSpotlight={onSpotlight}/>
 if(standaloneNote&&x.type==='note')return <LazyOutletBoundary label={title(x)}><Suspense fallback={<p role="status">Opening note…</p>}><StandaloneNoteWindow id={id} onOpenFile={onOpen} onOpenCollection={()=>onOpen(id)} onEdit={()=>onEditNote(id)}/></Suspense></LazyOutletBoundary>
 if(isCollection(x.type)){
  const props:CollectionViewProps={id,childId,onOpenChild,active:collectionActive,onMinimize:minimizeOwner,onOpenFile:onOpen}
  if(x.type==='deck')return <Deck key={id} {...props} termPrefill={termPrefill}/>
  if(x.type==='notes')return <LazyOutletBoundary label={displayFileName(x)}><Suspense fallback={<p role="status">Opening file…</p>}><NotesCollection key={id} {...props} onOpenNoteWindow={onOpenNoteWindow} noteEditRequest={noteEditRequest}/></Suspense></LazyOutletBoundary>
  const Collection=x.type==='concepts'?ConceptsCollection:x.type==='flowcharts'?FlowchartsCollection:StickyCollection
  return <LazyOutletBoundary label={displayFileName(x)}><Suspense fallback={<p className="muted" role="status">Opening file…</p>}><Collection key={id} {...props}/></Suspense></LazyOutletBoundary>
 }
 if(x.type==='tracker')return <LazyOutletBoundary label={displayFileName(x)}><Suspense fallback={<p className="muted" role="status">Opening tracker…</p>}><TrackerView key={id} entry={x}/></Suspense></LazyOutletBoundary>
 if(x.type==='concept')return <ConceptDocument key={id} id={id}/>
 if(x.type==='flowchart')return <FlowchartDocument key={id} id={id} active={flowActive}/>
 return <LegacyDocument key={id} id={id}/>
})
// Only fields consumed by shell labels/icons/navigation/availability are part
// of shell identity. Body, answer, session and progress are not.
function iconVersion(x:Entry|undefined){return x?JSON.stringify([x.type,x.color,x.symbol,x.type==='note'&&x.label==='Study Desktop Sticky Note v1',!!x.star]):''}
function shellSignature(wins:Win[],menuOpen:boolean){
 const labels=new Map<string,number>();for(const w of wins){const x=get(w.id),label=w.system??(x?displayFileName(x):'Desktop folder');labels.set(label,(labels.get(label)??0)+1)}
 return JSON.stringify(wins.map(w=>{const x=get(w.id);return [w.key,w.id,!!x,x?displayFileName(x):'',iconVersion(x),!!w.id&&trashed(w.id),w.childId!==undefined?availableCollectionRoute(w.id,w.childId):null,historyTarget(w.back),historyTarget(w.forward),menuOpen||(x&&(labels.get(displayFileName(x))??0)>1)?displayPath(w.id):'',menuOpen?x?.parentId:undefined,folderTabs(w).map(t=>[t.key,t.id,availableFolder(t.id),t.id?get(t.id)?.name:'Desktop'])]}))
}
const DockHome=React.memo(function DockHome({mobile,onShow}:{mobile:boolean,onShow:(keyboard:boolean)=>void}){
 return <DockDesktopButton mobile={mobile} onShow={onShow}><span className="dock-system-icon"><Monitor/></span><span className="dock-label">Desktop</span></DockDesktopButton>
})
const DockItem=React.memo(function DockItem({windowKey,entryId,system,label,location,iconKey:_,active,minimized,expanded,mobile,onRaise,onFocus,onMenu}:{windowKey:string,entryId:string,system?:SystemWindow,label:string,location?:string,iconKey:string,active:boolean,minimized:boolean,expanded:boolean,mobile:boolean,onRaise:(key:string)=>void,onFocus:()=>void,onMenu:(request:DockMenuRequest)=>void}){
 const x=get(entryId)
 return <DockWindowButton windowKey={windowKey} label={label} location={location} active={active} minimized={minimized} expanded={expanded} mobile={mobile} onShow={keyboard=>{onRaise(windowKey);if(keyboard)onFocus()}} onMenu={onMenu}>{system?<span className={'desktop-'+systemSlug(system)+'-art'} aria-hidden="true"><SystemAppIcon kind={system}/></span>:x?<Icon x={x}/>:<span className="dock-system-icon"><Folder/></span>}<span className="dock-label">{label}</span><span className="dock-state" aria-hidden="true">{active?'Active':minimized?'Minimized':'Open'}</span></DockWindowButton>
})

function App(){
 const [splitLayout,setSplitLayout]=useState<SplitLayout>()
 const splitLayoutRef=useRef(splitLayout);splitLayoutRef.current=splitLayout
 const [wins,setWins]=useState<Win[]>([]),[tick,setTick]=useState(0),[phone,setPhone]=useState(mobile),[error,setError]=useState(''),[ready,setReady]=useState(false),[dockOpen,setDockOpen]=useState(false),[viewport,setViewport]=useState(windowViewport)
 const [flowOrigin,setFlowOrigin]=useState<FlowDocumentationRoute|null>(null)
 const [dockMenu,setDockMenu]=useState<DockMenuRequest|null>(null)
 const accountMenu=useAccountMenu()
 const [profileMenuOpen,setProfileMenuOpen]=useState(false)
 const [profileMenuAnchor,setProfileMenuAnchor]=useState<{left:number,bottom:number}|null>(null)
 const dockGesture=useRef<{id:number,x:number,y:number,center:boolean,moved:boolean}|null>(null),suppressDockPointerClick=useRef(false)
 const dockDismissTouch=useRef<{id:number,x:number,y:number,moved:boolean}|null>(null)
 // Opening the Dock unmounts its handle before the browser's compatibility
 // click. Consume that click even if it retargets to a newly exposed control.
 // A fresh physical press always starts a new sequence; keyboard clicks stay usable.
 const dockHandleRef=useCallback((element:HTMLButtonElement|null)=>{if(!element)dockGesture.current=null},[])
 useEffect(()=>{
  const freshPress=()=>{suppressDockPointerClick.current=false}
  const trailingClick=(e:MouseEvent)=>{if(e.detail!==0&&suppressDockPointerClick.current){suppressDockPointerClick.current=false;e.preventDefault();e.stopImmediatePropagation()}}
  window.addEventListener('pointerdown',freshPress,true);window.addEventListener('click',trailingClick,true)
  return()=>{window.removeEventListener('pointerdown',freshPress,true);window.removeEventListener('click',trailingClick,true)}
 },[])
 const systemPositions=useRef(new Map<SystemWindow,Position>())
 const systemOpeners=useRef(new Map<SystemWindow,HTMLElement>())
 const openingSystemFocus=useRef<{system:SystemWindow,previous:Element|null}|null>(null)
 const openingNoteFocus=useRef<{id:string,previous:Element|null}|null>(null)
 const closingSystemFocus=useRef<{key:string,system:SystemWindow,previous:Element|null}|null>(null)
 const latest=useRef(wins);latest.current=wins
 // Restore focus in the React commit that removes the window. A native
 // keyboard user can act immediately on detach, before requestAnimationFrame.
 // If another deliberate focus target was acquired before commit, keep it.
 useLayoutEffect(()=>{
  const closing=closingSystemFocus.current
  if(!closing||wins.some(w=>w.key===closing.key))return
  closingSystemFocus.current=null
  const opener=systemOpeners.current.get(closing.system)
  systemOpeners.current.delete(closing.system)
  const current=document.activeElement
  if(current&&current!==document.body&&current!==closing.previous&&current.isConnected)return
  const available=(el:HTMLElement|null|undefined)=>!!el?.isConnected&&!el.closest('[hidden],[inert]')&&getComputedStyle(el).display!=='none'&&getComputedStyle(el).visibility!=='hidden'&&!el.matches(':disabled')
  const shortcut=document.querySelector<HTMLElement>('#desktop .desktop-'+systemSlug(closing.system)+'-shortcut')
  const header=document.querySelector<HTMLElement>('.window.active:not([hidden])>header')
  // Return to the original desktop shortcut or Settings/Finder control
  // whenever it remains usable, even with a visible background window.
  const target=available(opener)?opener:available(header)?header:available(shortcut)?shortcut:null
  target?.focus({preventScroll:true})
 },[wins])
 // Opening a system window commits its initial header focus with the DOM,
 // just like closing it. A deferred frame could otherwise steal focus from
 // a Delete/Restore button that the keyboard user already reached.
 useLayoutEffect(()=>{
  const opening=openingSystemFocus.current
  if(!opening)return
  openingSystemFocus.current=null
  const active=document.querySelector<HTMLElement>('.window.active:not([hidden])')
  if(active?.dataset.systemWindow!==opening.system)return
  const current=document.activeElement
  if(current&&current!==document.body&&current!==opening.previous&&current.isConnected)return
  active.querySelector<HTMLElement>(':scope > header')?.focus({preventScroll:true})
 },[wins])
 // A standalone reader is a real window. Commit initial focus without a
 // deferred frame that could steal it from a newer keyboard/pointer target.
 useLayoutEffect(()=>{
  const opening=openingNoteFocus.current;if(!opening)return
  openingNoteFocus.current=null
  const active=document.querySelector<HTMLElement>('.window.active:not([hidden])')
  if(active?.dataset.entryId!==opening.id||active.dataset.standaloneNote!=='true')return
  const current=document.activeElement
  if(current&&current!==document.body&&current!==opening.previous&&current.isConnected)return
  active.querySelector<HTMLElement>(':scope > header')?.focus({preventScroll:true})
 },[wins])
 const shellRef=useRef(''),menuOpenRef=useRef(false);menuOpenRef.current=!!dockMenu;shellRef.current=shellSignature(wins,menuOpenRef.current)
 useEffect(()=>{const cleanupOffline=prepareOffline(),refresh=(event:Event)=>{const detail=(event as CustomEvent<StudyChange>).detail;if(detail?.kind==='progress')return;const signature=shellSignature(latest.current,menuOpenRef.current);if(!detail||signature!==shellRef.current){shellRef.current=signature;setTick(n=>n+1)}},resize=()=>{setPhone(mobile());const next=windowViewport();setViewport(v=>v.width===next.width&&v.height===next.height&&v.top===next.top?v:next)};window.addEventListener('study-change',refresh);window.addEventListener('resize',resize);document.addEventListener('fullscreenchange',resize);const dark=matchMedia('(prefers-color-scheme:dark)');dark.addEventListener('change',refreshSystemChrome)
  init().then(()=>{appearance();setReady(true)}).catch(e=>setError(e.message||'Unable to open local workspace'))
  return()=>{cleanupOffline();window.removeEventListener('study-change',refresh);window.removeEventListener('resize',resize);document.removeEventListener('fullscreenchange',resize);dark.removeEventListener('change',refreshSystemChrome)}
 },[])
 // A hardware inset can settle after fullscreenchange (without another
 // window resize). Observe only the actual desktop fullscreen workspace.
 useLayoutEffect(()=>{
  if(!ready||typeof ResizeObserver!=='function')return
  const windows=document.getElementById('windows');if(!windows)return
  const observer=new ResizeObserver(()=>{if(mobile()||document.fullscreenElement!==document.documentElement)return;pointerGesture.current?.();const next=windowViewport();setViewport(v=>v.width===next.width&&v.height===next.height&&v.top===next.top?v:next)})
  observer.observe(windows);return()=>observer.disconnect()
 },[ready])
 const raise=useCallback((key:string)=>{setDockOpen(false);setWins(a=>{const ordered=[...a].sort((x,y)=>x.z-y.z).filter(w=>w.key!==key);const zByKey=new Map<string,number>();ordered.forEach((w,idx)=>zByKey.set(w.key,10+idx));zByKey.set(key,10+ordered.length);serial=10+ordered.length;return a.map(w=>w.key===key?{...w,min:false,z:zByKey.get(w.key)!}:{...w,z:zByKey.get(w.key)??w.z})})},[])
 const showDesktop=useCallback(()=>{void flushAll().catch(()=>{});setDockOpen(phone);setWins(a=>a.map(w=>w.min?w:{...w,min:true}))},[phone])
 const showDesktopFromDock=useCallback((keyboard:boolean)=>{showDesktop();if(keyboard)requestAnimationFrame(()=>document.querySelector<HTMLElement>('#dock .dock-window')?.focus({preventScroll:true}))},[showDesktop])
 // Commit requested keyboard/window focus with the window DOM. A deferred
 // animation frame can steal focus after the user deliberately returns to
 // the Dock (even to the same button) for their next keyboard command.
 const pendingWindowFocus=useRef<{previous:Element|null}|null>(null)
 const [focusRequest,setFocusRequest]=useState(0)
 const focusActiveWindow=useCallback(()=>{pendingWindowFocus.current={previous:document.activeElement};setFocusRequest(n=>n+1)},[])
 useLayoutEffect(()=>{
  const request=pendingWindowFocus.current;if(!request)return
  pendingWindowFocus.current=null
  const current=document.activeElement
  if(current&&current!==document.body&&current!==request.previous&&current.isConnected)return
  document.querySelector<HTMLElement>('.window.active:not([hidden])>header')?.focus({preventScroll:true})
 },[focusRequest])
 // Tab focus belongs to the exact committed Finder owner/route, not to a
 // later animation frame or whatever window happens to be active then.
 // A newer real focus target acquired during the commit takes precedence.
 type FinderFocusRequest={windowKey?:string,entryId?:string,tabKey?:string,removedTabKey?:string}
 const pendingFinderFocus=useRef<(FinderFocusRequest&{previous:Element|null})|null>(null)
 const [finderFocusRequest,setFinderFocusRequest]=useState(0)
 const queueFinderFocus=useCallback((request:FinderFocusRequest)=>{
  pendingFinderFocus.current={...request,previous:document.activeElement};setFinderFocusRequest(n=>n+1)
 },[])
 useLayoutEffect(()=>{
  const request=pendingFinderFocus.current;if(!request)return
  pendingFinderFocus.current=null
  const element=document.querySelector<HTMLElement>('.window.active:not([hidden])')
  const owner=element&&wins.find(w=>w.key===element.dataset.win)
  if(!element||!owner||owner.system||!availableFolder(owner.id)||request.windowKey!==undefined&&owner.key!==request.windowKey||request.entryId!==undefined&&owner.id!==request.entryId)return
  const tabs=folderTabs(owner),selected=owner.activeTab??owner.key+'-folder'
  if(request.tabKey!==undefined&&selected!==request.tabKey||request.removedTabKey!==undefined&&tabs.some(t=>t.key===request.removedTabKey))return
  const current=document.activeElement
  if(current&&current!==document.body&&current!==request.previous&&current.isConnected)return
  const target=element.querySelector<HTMLElement>('.finder-tabs [aria-selected=true]')??element.querySelector<HTMLElement>(':scope > header')
  if(target?.isConnected&&!target.closest('[hidden],[inert]')&&!target.matches(':disabled'))target.focus({preventScroll:true})
 },[wins,finderFocusRequest])
 const inlineStickyFocus=useRef<string|null>(null)
 const revealInlineSticky=useCallback((ownerId:string)=>{inlineStickyFocus.current=ownerId;setDockOpen(false);setWins(a=>a.map(w=>w.min?w:{...w,min:true}))},[])
 useLayoutEffect(()=>{const ownerId=inlineStickyFocus.current;if(!ownerId||wins.some(w=>!w.min))return;inlineStickyFocus.current=null;if(isInlineStickyDraftOwner(ownerId))window.dispatchEvent(new CustomEvent('study-focus-inline-sticky',{detail:{ownerId}}))},[wins])
 useEffect(()=>{const focus=(event:Event)=>{const id=(event as CustomEvent<{ownerId?:string}>).detail?.ownerId;if(typeof id!=='string')return;const win=latest.current.find(w=>w.id===id);if(win){raise(win.key);focusActiveWindow()}else if(isInlineStickyDraftOwner(id))revealInlineSticky(id)}
  window.addEventListener('study-focus-collection-draft',focus);return()=>window.removeEventListener('study-focus-collection-draft',focus)
 },[raise,focusActiveWindow,revealInlineSticky])
 
 // A manual form belongs to one owning file. Routes never create a
 // child window, and changing a child cannot discard an unsaved manual form.
 const routeLocks=useRef(new Set<string>())
 const sameWindow=(w:Win)=>latest.current.find(x=>x.key===w.key&&x.id===w.id&&x.childId===w.childId&&x.activeTab===w.activeTab)
 const flushWindow=async(w:Win)=>{
  if(w.system)return true
  if(!await canLeaveCollection(w.id))return false
  // Do not block closing a clean window because another collection holds a
  // manual unsaved form. Legacy autosave fields in this window still drain.
  for(const id of [w.id,w.childId])if(id&&get(id)){
   do{await saveDraft(id)}while(draft.has(id))
  }
  return true
 }
 const onChild=useCallback((key:string,childId?:string,editNote=false)=>{
  const w=latest.current.find(x=>x.key===key)
  if(!w||routeLocks.current.has(key))return
  if(w.childId===childId){if(editNote&&childId&&availableCollectionRoute(w.id,childId))setWins(a=>a.map(x=>x.key===key?{...x,noteEditRequest:crypto.randomUUID()}:x));return}
  if(!availableCollectionRoute(w.id,childId)){toast('This item is no longer available.');return}
  routeLocks.current.add(key)
  void (async()=>{
   try{
    if(!await flushWindow(w)||!sameWindow(w))return
    if(!availableCollectionRoute(w.id,childId)){toast('This item is no longer available.');return}
    setWins(a=>a.map(x=>x.key===key&&x.id===w.id&&x.childId===w.childId?{...x,childId,termPrefill:undefined,noteEditRequest:editNote?crypto.randomUUID():undefined}:x))
   }catch(e){toast(e instanceof Error?e.message:'Keep the draft open and retry.')}
   finally{routeLocks.current.delete(key)}
  })()
 },[])
 const switchFolderTab=useCallback((windowKey:string,tabKey:string,keyboard=false)=>{
  if(routeLocks.current.has(windowKey))return
  if(keyboard)queueFinderFocus({windowKey,tabKey})
  setWins(a=>a.map(w=>{if(w.key!==windowKey)return w;const tabs=folderTabs(w),target=tabs.find(t=>t.key===tabKey);return target&&availableFolder(target.id)?activateFolderTab(w,tabs,tabKey):w}))
 },[queueFinderFocus])
 const closeFolderTab=useCallback((windowKey:string,tabKey:string)=>{
  if(routeLocks.current.has(windowKey))return
  const owner=latest.current.find(w=>w.key===windowKey),tabs=owner?folderTabs(owner):[],index=tabs.findIndex(t=>t.key===tabKey)
  if(!owner||index<0||tabs.length<2)return
  const remaining=tabs.filter(t=>t.key!==tabKey),active=owner.activeTab??tabs[0].key
  queueFinderFocus({windowKey,tabKey:active===tabKey?remaining[Math.min(index,remaining.length-1)].key:active,removedTabKey:tabKey})
  setWins(a=>a.map(w=>{if(w.key!==windowKey)return w;const tabs=folderTabs(w),index=tabs.findIndex(t=>t.key===tabKey);if(index<0||tabs.length<2)return w;const remaining=tabs.filter(t=>t.key!==tabKey),active=w.activeTab??tabs[0].key;return activateFolderTab(w,remaining,active===tabKey?remaining[Math.min(index,remaining.length-1)].key:active)}))
 },[queueFinderFocus])
 const openFolderTab=useCallback((id:string,key?:string)=>{
  if(!availableFolder(id)){toast('This folder is no longer available.');return}
  queueFinderFocus({entryId:id});setDockOpen(false)
  setWins(a=>{
   const host=key?a.find(w=>w.key===key&&!w.system&&availableFolder(w.id)):a.find(w=>!w.system&&folderTabs(w).some(t=>t.id===''))
   if(key&&!host){toast('This Finder window is no longer available.');return a}
   if(host&&routeLocks.current.has(host.key))return a
   // A new-tab request is still an open request. Reuse an existing owner
   // even when that folder lives in a different Finder window or tab.
   const existing=findOpenOwner(a,id)
   if(existing){if(routeLocks.current.has(existing.w.key))return a;return a.map(w=>w.key===existing.w.key?{...(existing.tab?activateFolderTab(w,folderTabs(w),existing.tab):w),min:false,z:++serial}:w)}
   if(host){const tabs=folderTabs(host),added={key:crypto.randomUUID(),id,back:[],forward:[]};return a.map(w=>w.key===host.key?{...activateFolderTab(w,[...tabs,added],added.key),min:false,z:++serial}:w)}
   const windowKey=crypto.randomUUID(),desktop={key:windowKey+'-folder',id:'',back:[],forward:[]},added={key:crypto.randomUUID(),id,back:[],forward:[]}
   return [...a,{key:windowKey,id,back:[],forward:[],min:false,z:++serial,p:initialPos('desktop',a.length),...(id?{tabs:[desktop,added],activeTab:added.key}:{})}]
  })
 },[queueFinderFocus])
 const open=useCallback((id:string)=>{
  const target=resolveWindowTarget(id);if(!target){toast('This item is no longer available.');return}
  const owner=target.ownerId,childId=target.childId
  setDockOpen(false)
  const existing=findOpenOwner(latest.current,owner)
  if(existing){
   if(existing.tab)switchFolderTab(existing.w.key,existing.tab)
   raise(existing.w.key)
   if(childId!==undefined&&existing.w.childId!==childId)onChild(existing.w.key,childId)
   return
  }
  const openFresh=()=>{void flushAll().catch(()=>{});setWins(a=>{
   const found=findOpenOwner(a,owner)
   if(found)return a.map(w=>w.key===found.w.key?{...(found.tab?activateFolderTab(w,folderTabs(w),found.tab):w),min:false,z:++serial}:w)
   return [...a,{key:crypto.randomUUID(),id:owner,childId,back:[],forward:[],min:false,z:++serial,p:initialPos(owner||'desktop',a.length)}]
  })}
  if(isInlineStickyDraftOwner(owner)){void canLeaveCollection(owner).then(allowed=>{if(!allowed){revealInlineSticky(owner);return}
   const current=resolveWindowTarget(id);if(!current||current.ownerId!==owner||current.childId!==childId){toast('This item is no longer available.');return}openFresh()
  }).catch(e=>toast(e instanceof Error?e.message:'Save or cancel the open sticky draft.'));return}
  openFresh()
 },[raise,onChild,revealInlineSticky,switchFolderTab])
 // Standalone saved-note readers use the actual child ID, never a duplicate
 // owning collection or a second editable recovery journal.
 const openNoteWindow=useCallback((id:string)=>{
  const entry=get(id),parent=entry&&get(entry.parentId)
  if(!entry||entry.type!=='note'||parent?.type!=='notes'||!availableCollectionRoute(parent.id,id)){toast('This note is no longer available.');return}
  openingNoteFocus.current={id,previous:document.activeElement}
  const existing=latest.current.find(w=>w.id===id&&w.standaloneNote)
  if(existing){raise(existing.key);return}
  setDockOpen(false);setWins(a=>{const found=a.find(w=>w.id===id&&w.standaloneNote);return found?a.map(w=>w.key===found.key?{...w,min:false,z:++serial}:w):[...a,{key:crypto.randomUUID(),id,standaloneNote:true,back:[],forward:[],min:false,z:++serial,p:initialPos(id,a.length)}]})
 },[raise])
 const editNoteInCollection=useCallback((id:string)=>{
  const entry=get(id),parent=entry&&get(entry.parentId)
  if(!entry||entry.type!=='note'||parent?.type!=='notes'||!availableCollectionRoute(parent.id,id)){toast('This note is no longer available.');return}
  const existing=latest.current.find(w=>!w.system&&w.id===parent.id)
  if(existing){raise(existing.key);onChild(existing.key,id,true);return}
  setDockOpen(false);setWins(a=>{const found=a.find(w=>!w.system&&w.id===parent.id);if(found)return a.map(w=>w.key===found.key?{...w,min:false,z:++serial}:w);return [...a,{key:crypto.randomUUID(),id:parent.id,childId:id,noteEditRequest:crypto.randomUUID(),back:[],forward:[],min:false,z:++serial,p:initialPos(parent.id,a.length)}]})
 },[raise,onChild])
 const openSelectedTerm=useCallback((id:string,text:string)=>{
  const target=get(id);if(!target||target.type!=='deck'||trashed(id))throw Error('Choose an available Terms file.')
  const existing=latest.current.find(w=>w.id===id)
  if(existing&&(existing.childId!==undefined||routeLocks.current.has(existing.key)))throw Error('Finish or cancel the open term in that file first. Your selected text is unchanged.')
  // Let the destination chooser close and restore prior focus first. Do not
  // flush or close the source editor: its draft remains open.
  setTimeout(()=>{if(get(id)?.type!=='deck'||trashed(id)){toast('Terms file no longer available.');return}
   setDockOpen(false);setWins(a=>{const found=a.find(w=>w.id===id);if(found){if(found.childId!==undefined||routeLocks.current.has(found.key))return a;return a.map(w=>w.key===found.key?{...w,min:false,z:++serial,childId:COLLECTION_NEW_ITEM,termPrefill:text}:w)}
    return [...a,{key:crypto.randomUUID(),id,childId:COLLECTION_NEW_ITEM,termPrefill:text,back:[],forward:[],min:false,z:++serial,p:initialPos(id,a.length)}]
   })
  },0)
 },[])
 const nav=useCallback((key:string,to:string,kind:NavKind='direct')=>{
  if(document.querySelector('[data-win="'+key+'"] [data-attachment-busy]')){toast('Wait for the attachment to finish.');return}
  const current=latest.current.find(w=>w.key===key)
  if(!current)return
  const destination=kind==='back'?historyTarget(current.back):kind==='forward'?historyTarget(current.forward):to
  if(destination===undefined){if(kind==='back'&&phone)showDesktop();return}
  if(!availableFolder(destination)){toast('This folder is no longer available.');return}
  void flushWindow(current).then(allowed=>{if(!allowed||!sameWindow(current))return;setDockOpen(false)
  const existing=findOpenOwner(latest.current,destination,key)
  // One logical owner across windows and tabs. A history/direct
  // destination already open switches to that owner and preserves the
  // originating route and the destination tab's history.
  if(existing){if(existing.tab)switchFolderTab(existing.w.key,existing.tab);raise(existing.w.key);focusActiveWindow();return}
  setWins(a=>{
   const source=a.find(w=>w.key===key)
   if(!source||source.id!==current.id||source.activeTab!==current.activeTab||source.childId!==current.childId||!availableFolder(destination))return a
   // React may have queued another open after the ref lookup above.
   // Recheck within the same state update before claiming a folder.
   const owner=findOpenOwner(a,destination,key)
   if(owner){if(routeLocks.current.has(owner.w.key))return a;return a.map(w=>w.key===owner.w.key?{...(owner.tab?activateFolderTab(w,folderTabs(w),owner.tab):w),min:false,z:++serial}:w)}
   return a.map(w=>{
    if(w.key!==key||w.id===destination)return w
    const backIndex=historyIndex(w.back),forwardIndex=historyIndex(w.forward)
    return {...w,id:destination,childId:undefined,back:kind==='back'?w.back.slice(0,backIndex):[...w.back,w.id],forward:kind==='forward'?w.forward.slice(0,forwardIndex):kind==='back'?[...w.forward,w.id]:[]}
   })
  })}).catch(()=>toast('Save failed. Retry before changing files.'))
 },[phone,showDesktop,raise,focusActiveWindow,switchFolderTab])
 const close=(key:string)=>{
  if(document.querySelector('[data-win="'+key+'"] [data-attachment-busy]')){toast('Wait for the attachment to finish.');return}
  const w=latest.current.find(x=>x.key===key);if(!w||routeLocks.current.has(key))return
  if(w.system){
   closingSystemFocus.current={key,system:w.system,previous:document.activeElement}
   setWins(a=>a.filter(x=>x.key!==key));return
  }
  routeLocks.current.add(key)
  void flushWindow(w).then(allowed=>{if(allowed&&sameWindow(w))setWins(a=>a.filter(x=>x.key!==key))}).catch(()=>toast('Save failed. Keep the window open and retry.')).finally(()=>routeLocks.current.delete(key))
 }
 const backFromWindow=(w:Win,back:string|undefined)=>{
  if(isCollection(get(w.id)?.type)){
   void handleCollectionBack(w.id).then(handled=>{if(handled||!sameWindow(w))return;if(w.childId!==undefined)onChild(w.key,undefined);else if(back!==undefined)nav(w.key,back,'back');else showDesktop()}).catch(e=>toast(e instanceof Error?e.message:'Keep the draft open and retry.'))
   return
  }
  if(back!==undefined)nav(w.key,back,'back');else showDesktop()
 }
 const toggleMax=(key:string)=>{setDockOpen(false);setWins(a=>a.map(w=>{if(w.key!==key)return w;const p=w.p.max||w.p.snap?floatingPosition(w.p):snappedPosition(w.p,'max');if(w.system)systemPositions.current.set(w.system,p);else pos({...p,id:w.id||'desktop'});return {...w,p}}))}
 const minimize=useCallback((key:string)=>{void flushAll().catch(()=>{});if(phone)setDockOpen(true);setWins(a=>a.map(w=>w.key===key?{...w,min:true}:w))},[phone])
 const pointerGesture=useRef<(()=>void)|null>(null),splitGesture=useRef<(()=>void)|null>(null)
 // Resizing a pair never overwrites the stored floating rectangles or backup
 // position records. A session pair retains its ratio through minimization,
 // viewport resize and focus changes; a genuinely new pair starts balanced.
 useEffect(()=>{if(splitLayout&&!splitStillSnapped(wins,splitLayout))setSplitLayout(undefined)},[wins,splitLayout])
 const boundaryFor=(windows:Win[])=>shownSplitBoundary(windows,splitLayoutRef.current,innerWidth)
 const currentSplitPair=snappedPair(wins)
 const orderedVisible=wins.filter(w=>!w.min).sort((a,b)=>b.z-a.z)
 const splitVisible=!phone&&!!currentSplitPair&&orderedVisible.length>=2&&orderedVisible.slice(0,2).every(w=>w.key===currentSplitPair.left||w.key===currentSplitPair.right)
 const dividerPair=splitVisible?currentSplitPair:undefined
 const splitBoundary=shownSplitBoundary(wins,splitLayout,viewport.width)
 const dividerX=splitBoundary??Math.floor(viewport.width/2)
 const currentDividerRef=useRef(dividerPair);currentDividerRef.current=dividerPair
 const splitGesturePair=useRef<SplitPair|undefined>(undefined)
 useLayoutEffect(()=>{if(splitGesture.current&&!sameSplit(splitGesturePair.current,dividerPair))splitGesture.current()},[dividerPair?.left,dividerPair?.right])
 const changeSplit=(pair:SplitPair,x:number)=>setSplitLayout({...pair,fraction:fitSplitBoundary(innerWidth,x)/innerWidth})
 const dividerKeyboard=(event:React.KeyboardEvent)=>{
  if(!dividerPair||pointerGesture.current||phone)return
  const bounds=splitBoundaryBounds(innerWidth),step=event.shiftKey?1:16
  const x=event.key==='ArrowLeft'?dividerX-step:event.key==='ArrowRight'?dividerX+step:event.key==='Home'?bounds.min:event.key==='End'?bounds.max:undefined
  if(x===undefined)return;event.preventDefault();event.stopPropagation();changeSplit(dividerPair,x)
 }
 const resizeSplit=(event:React.PointerEvent<HTMLDivElement>)=>{
  if(!dividerPair||phone||event.button!==0||event.isPrimary===false||pointerGesture.current)return
  event.preventDefault();event.stopPropagation()
  const pair=dividerPair,node=event.currentTarget,id=event.pointerId,startX=event.clientX,originalLayout=splitLayoutRef.current,originalX=dividerX
  node.focus({preventScroll:true})
  let next=originalX,finished=false,frame=0
  const valid=()=>!mobile()&&node.isConnected&&sameSplit(pair,currentDividerRef.current)&&splitStillSnapped(latest.current,pair)
  const update=()=>{frame=0;if(valid())changeSplit(pair,next);else finish(false)}
  const move=(e:PointerEvent)=>{if(e.pointerId!==id)return;if(!valid()){finish(false);return}e.preventDefault();next=originalX+e.clientX-startX;if(!frame)frame=requestAnimationFrame(update)}
  const finish=(commit:boolean)=>{
   if(finished)return;finished=true;pointerGesture.current=null;splitGesture.current=null;splitGesturePair.current=undefined
   if(frame)cancelAnimationFrame(frame)
   window.removeEventListener('pointermove',move);window.removeEventListener('pointerup',up);window.removeEventListener('pointercancel',cancel);window.removeEventListener('blur',abort);window.removeEventListener('resize',abort);document.removeEventListener('fullscreenchange',abort);window.removeEventListener('keydown',escape)
   node.removeEventListener('lostpointercapture',cancel)
   try{if(node.hasPointerCapture?.(id))node.releasePointerCapture(id)}catch{}
   delete node.dataset.resizing
   if(commit&&valid())changeSplit(pair,next);else setSplitLayout(originalLayout)
  }
  const up=(e:PointerEvent)=>{if(e.pointerId===id){next=originalX+e.clientX-startX;finish(true)}}
  const cancel=(e:PointerEvent)=>{if(e.pointerId===id)finish(false)}
  const abort=()=>finish(false),escape=(e:KeyboardEvent)=>{if(e.key==='Escape'){e.preventDefault();finish(false)}}
  pointerGesture.current=abort;splitGesture.current=abort;splitGesturePair.current=pair;node.dataset.resizing='true'
  window.addEventListener('pointermove',move,{passive:false});window.addEventListener('pointerup',up);window.addEventListener('pointercancel',cancel);window.addEventListener('blur',abort);window.addEventListener('resize',abort);document.addEventListener('fullscreenchange',abort);window.addEventListener('keydown',escape)
  node.addEventListener('lostpointercapture',cancel)
  try{node.setPointerCapture(id)}catch{/* global listeners support older pointer implementations */}
 }

 useEffect(()=>()=>pointerGesture.current?.(),[])
 const applyGeometry=(win:Win,p:Position)=>{
  const current=latest.current.find(w=>w.key===win.key)
  if(!current||current.id!==win.id||current.p.max!==win.p.max||current.p.snap!==win.p.snap||current.min||mobile())return
  const next={...p,id:win.system||win.id||'desktop'};if(win.system)systemPositions.current.set(win.system,next);else pos(next);setWins(a=>a.map(w=>w.key===win.key?{...w,p:next}:w))
 }
 const drag=(e:React.PointerEvent,win:Win,edge:ResizeEdge|'move'='move')=>{
  if(phone||e.button!==0||e.isPrimary===false||(edge!=='move'&&(win.p.max||win.p.snap)))return
  if(edge==='move'&&e.target instanceof Element&&e.target.closest('button,input,textarea,select,a,[role=button],[contenteditable=true]'))return
  const node=e.currentTarget as HTMLElement,el=node.closest<HTMLElement>('.window')
  if(!el||el.querySelector('.deck-full')||pointerGesture.current)return
  e.preventDefault();e.stopPropagation();raise(win.key)
  const area=windowViewport(),started=displayPosition(win.p,area.width,area.height,boundaryFor(latest.current)),p=fitPosition(floatingPosition(win.p),area.width,area.height),sx=e.clientX,sy=e.clientY,id=e.pointerId,wasSnapped=!!(win.p.max||win.p.snap)
  const ratio=Math.max(.08,Math.min(.92,(sx-started.x)/started.w)),anchorY=Math.max(6,Math.min(40,sy-area.top-started.y))
  let next=p,moved=false,finished=false,target:SnapTarget|undefined,preview:HTMLDivElement|undefined
  const paint=(g:Position)=>Object.assign(el.style,{left:g.x+'px',top:g.y+'px',width:g.w+'px',height:g.h+'px'})
  const showPreview=(snap:SnapTarget|undefined)=>{
   if(!snap){preview?.remove();preview=undefined;return}
   if(!preview){preview=document.createElement('div');preview.className='window-snap-preview';preview.setAttribute('aria-hidden','true');document.body.append(preview)}
   const snapped=snappedPosition(win.p,snap),projected=latest.current.map(w=>w.key===win.key?{...w,p:snapped}:w),g=displayPosition(snapped,area.width,area.height,boundaryFor(projected));Object.assign(preview.style,{left:g.x+'px',top:(g.y+area.top)+'px',width:g.w+'px',height:g.h+'px'});preview.dataset.snapTarget=snap
  }
  const valid=(current:Win|undefined)=>current&&current.id===win.id&&current.p.max===win.p.max&&current.p.snap===win.p.snap&&!current.min&&el.isConnected&&!mobile()&&!el.querySelector('.deck-full')
  const move=(ev:PointerEvent)=>{
   if(ev.pointerId!==id)return
   if(!valid(latest.current.find(w=>w.key===win.key))){finish(false);return}
   ev.preventDefault()
   const dx=ev.clientX-sx,dy=ev.clientY-sy
   if(edge==='move'&&!moved&&Math.hypot(dx,dy)<5)return
   next=edge==='move'&&wasSnapped?fitPosition({...p,x:ev.clientX-p.w*ratio,y:ev.clientY-area.top-anchorY},area.width,area.height):transformPosition(p,edge,dx,dy,area.width,area.height)
   moved=edge==='move'?moved||Math.hypot(dx,dy)>=5:next.x!==p.x||next.y!==p.y||next.w!==p.w||next.h!==p.h
   if(edge==='move'){if(wasSnapped)el.dataset.windowDragFloated='true';target=snapTarget(ev.clientX,ev.clientY-area.top,area.width,area.height);showPreview(target)}
   paint(next)
  }
  const finish=(commit:boolean)=>{
   if(finished)return;finished=true;pointerGesture.current=null;preview?.remove()
   window.removeEventListener('pointermove',move);window.removeEventListener('pointerup',up);window.removeEventListener('pointercancel',cancel);window.removeEventListener('blur',abort);window.removeEventListener('resize',abort);document.removeEventListener('fullscreenchange',abort);window.removeEventListener('keydown',escape)
   node.removeEventListener('lostpointercapture',cancel)
   try{if(node.hasPointerCapture?.(id))node.releasePointerCapture(id)}catch{}
   delete el.dataset.windowGesture;delete el.dataset.windowDragFloated
   const current=latest.current.find(w=>w.key===win.key)
   if(commit&&moved&&valid(current)){
    const committed=target?snappedPosition(win.p,target):next
    // Pointer dragging paints inline geometry for responsiveness. React may
    // retain an equal virtual width/height when changing between snapped halves;
    // explicitly restore committed geometry so stale preview styles cannot win.
    if(committed.max)Object.assign(el.style,{left:'0px',top:'0px',width:'100%',height:'100%'})
    else paint(displayPosition(committed,area.width,area.height,boundaryFor(latest.current.map(w=>w.key===win.key?{...w,p:committed}:w))))
    applyGeometry(win,committed)
   }
   else if(current?.id===win.id&&el.isConnected){if(current.p.max)Object.assign(el.style,{left:'0px',top:'0px',width:'100%',height:'100%'});else paint(displayPosition(current.p,area.width,area.height,boundaryFor(latest.current)))}
  }
  const up=(ev:PointerEvent)=>{if(ev.pointerId===id){move(ev);finish(true)}}
  const cancel=(ev:PointerEvent)=>{if(ev.pointerId===id)finish(false)}
  const abort=()=>finish(false),escape=(ev:KeyboardEvent)=>{if(ev.key==='Escape'){ev.preventDefault();finish(false)}}
  pointerGesture.current=abort;el.dataset.windowGesture=edge
  window.addEventListener('pointermove',move,{passive:false});window.addEventListener('pointerup',up);window.addEventListener('pointercancel',cancel);window.addEventListener('blur',abort);window.addEventListener('resize',abort);document.addEventListener('fullscreenchange',abort);window.addEventListener('keydown',escape)
  node.addEventListener('lostpointercapture',cancel)
  try{node.setPointerCapture(id)}catch{/* window listeners support older mouse implementations */}
 }
 const titlebarDoubleClick=(e:React.MouseEvent,win:Win)=>{
  if(phone||e.button!==0||pointerGesture.current||e.currentTarget.closest('.window')?.querySelector('.deck-full')||e.target instanceof Element&&e.target.closest('button,input,textarea,select,a,[role=button],[contenteditable=true]'))return
  e.preventDefault();e.stopPropagation();raise(win.key);toggleMax(win.key)
 }
 const resizeWithKeyboard=(e:React.KeyboardEvent,win:Win)=>{
  if(phone||win.p.max||win.p.snap||pointerGesture.current||e.currentTarget.closest('.window')?.querySelector('.deck-full'))return
  const step=e.shiftKey?1:16,delta=({ArrowLeft:[-step,0],ArrowRight:[step,0],ArrowUp:[0,-step],ArrowDown:[0,step]} as Record<string,number[]>)[e.key]
  if(!delta)return;e.preventDefault();e.stopPropagation();raise(win.key);const area=windowViewport();applyGeometry(win,transformPosition(win.p,'se',delta[0],delta[1],area.width,area.height))
 }
 const openSystem=useCallback((system:SystemWindow)=>{
  const origin=document.activeElement
  if(origin instanceof HTMLElement&&origin!==document.body&&origin.closest('.window')?.getAttribute('data-system-window')!==system)systemOpeners.current.set(system,origin)
  openingSystemFocus.current={system,previous:origin}
  void flushAll().catch(()=>{});setDockOpen(false)
  setWins(a=>{const existing=a.find(w=>w.system===system);return existing?a.map(w=>w.key===existing.key?{...w,min:false,z:++serial}:w):[...a,{key:crypto.randomUUID(),id:'',system,back:[],forward:[],min:false,z:++serial,p:systemPositions.current.get(system)??initialPos('system-'+system,undefined,system)}]})
 },[])
 const settings=useCallback(()=>openSystem('Settings'),[openSystem]),trash=useCallback(()=>openSystem('Trash'),[openSystem]),favourites=useCallback(()=>openSystem('Favourites'),[openSystem]),pod=useCallback(()=>openSystem('Pod'),[openSystem]),shortcuts=useCallback(()=>openSystem('Shortcuts'),[openSystem]),flowDocumentation=useCallback(()=>{setFlowOrigin(null);openSystem('Flowchart Documentation')},[openSystem])
 useEffect(()=>{const openPod=()=>pod();window.addEventListener('study-open-pod',openPod);return()=>window.removeEventListener('study-open-pod',openPod)},[pod])
 useEffect(()=>{
  const launch=(event:Event)=>{
   const origin=(event as CustomEvent<FlowDocumentationOrigin>).detail
   const source=origin&&latest.current.find(w=>!w.system&&w.id===origin.ownerId&&w.childId===origin.childId)
   setFlowOrigin(source&&typeof origin.token==='string'&&(origin.mode==='collection'||origin.mode==='editor')?{detail:origin,windowKey:source.key}:null);openSystem('Flowchart Documentation')
  }
  window.addEventListener('study-open-flowchart-documentation',launch)
  return()=>window.removeEventListener('study-open-flowchart-documentation',launch)
 },[openSystem])
 const flowSource=flowOrigin&&wins.find(w=>!w.system&&w.key===flowOrigin.windowKey&&w.id===flowOrigin.detail.ownerId&&w.childId===flowOrigin.detail.childId)
 useEffect(()=>{if(flowOrigin&&!flowSource)setFlowOrigin(null)},[flowOrigin,flowSource])
 const useFlowExample=(source:string)=>{
  if(!flowOrigin)return
  const original=latest.current.find(w=>!w.system&&w.key===flowOrigin.windowKey&&w.id===flowOrigin.detail.ownerId&&w.childId===flowOrigin.detail.childId)
  if(!original){toast('The originating flowchart is no longer open. Copy the example instead.');return}
  window.dispatchEvent(new CustomEvent('study-use-flowchart-example',{detail:{...flowOrigin.detail,source}}));raise(original.key);focusActiveWindow()
 }
 const search=useCallback(()=>{void flushAll().catch(()=>{});spotlight(open)},[open])
 useEffect(()=>{const key=(e:KeyboardEvent)=>{
  // Global search is an intentional workspace shortcut, not an editor,
  // input-method or open-modal keystroke. Preserve existing K/Space aliases.
  if(!ready||e.defaultPrevented||e.repeat||e.isComposing||e.altKey||e.shiftKey||document.querySelector('dialog[open]'))return
  const target=e.target instanceof Element?e.target:document.activeElement
  if(target?.closest('input,textarea,select,[contenteditable]:not([contenteditable=false]),[role="textbox"]'))return
  if((e.ctrlKey||e.metaKey)&&(e.key.toLowerCase()==='k'||e.code==='Space')){e.preventDefault();search()}
  else if((e.ctrlKey||e.metaKey)&&e.key===','){e.preventDefault();settings()}
 };window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key)},[ready,search,settings])
 useEffect(()=>{if(!ready)return;setWins(a=>{let changed=false;const b:Win[]=[];for(const w of a){if(w.tabs){const tabs=folderTabs(w),valid=tabs.filter(t=>availableFolder(t.id));if(valid.length!==tabs.length){changed=true;if(valid.length)b.push(activateFolderTab(w,valid,valid.find(t=>t.key===w.activeTab)?.key??valid[0].key));continue}}if(w.id&&(!get(w.id)||trashed(w.id))){changed=true;continue}b.push(w)}return changed?b:a})},[tick,ready])
 const top=wins.filter(w=>!w.min).sort((a,b)=>b.z-a.z)[0]
 // Keep the existing iframe mounted and visibly presented for video-only minimization.
 // A transient child visibility/reporting event must not collapse the floating window.
 const podPlayback=useSyncExternalStore(subscribePodPlayback,getPodPlayback,()=>null); const podHasVideo=podPlayback?.source==='youtube'; const [podPip,setPodPip]=useState<{x:number;y:number;w:number;h:number}|null>(null); const defaultPodPip=useCallback(()=>{const w=Math.min(240,Math.max(204,viewport.width-24)),h=236;return {x:Math.max(8,viewport.width-w-12),y:Math.max(8,viewport.height-h-(phone?128:24)),w,h}},[viewport.width,viewport.height,phone]); const startPodPip=(e:React.PointerEvent,mode:'move'|'resize')=>{if(e.button!==0&&e.pointerType==='mouse')return;if((e.target as Element)?.closest('button'))return;e.preventDefault();e.stopPropagation();const start=podPip??defaultPodPip(),sx=e.clientX,sy=e.clientY,el=e.currentTarget as HTMLElement;try{el.setPointerCapture(e.pointerId)}catch{};const move=(ev:PointerEvent)=>{const dx=ev.clientX-sx,dy=ev.clientY-sy;if(mode==='move'){const nx=Math.max(4,Math.min(window.innerWidth-start.w-4,start.x+dx)),ny=Math.max(4,Math.min(window.innerHeight-start.h-4,start.y+dy));setPodPip({...start,x:nx,y:ny})}else{const nw=Math.max(204,Math.min(window.innerWidth-start.x-4,Math.min(520,start.w+dx))),nh=Math.max(236,Math.min(window.innerHeight-start.y-4,Math.min(420,start.h+dy)));setPodPip({...start,w:nw,h:nh})}};const up=()=>{window.removeEventListener('pointermove',move);window.removeEventListener('pointerup',up);window.removeEventListener('pointercancel',up)};window.addEventListener('pointermove',move);window.addEventListener('pointerup',up);window.addEventListener('pointercancel',up)}
 const [floatingPodKey,setFloatingPodKey]=useState<string|null>(null)
 const podWindow=wins.find(w=>w.system==='Pod')
 const podWouldHide=!!podWindow&&(podWindow.min||(phone&&top?.key!==podWindow.key))
 const floatPod=podWouldHide&&(podHasVideo||floatingPodKey===podWindow?.key)
 useLayoutEffect(()=>{const next=floatPod?podWindow!.key:null;if(next!==floatingPodKey)setFloatingPodKey(next)},[floatPod,podWindow?.key,floatingPodKey])
 const inDockTapTarget=(el:HTMLButtonElement,x:number)=>{const dash=el.querySelector('.dock-handle-dash')?.getBoundingClientRect(),box=dash?.width?dash:el.getBoundingClientRect();return Math.abs(x-(box.x+box.width/2))<=35}
 const startDockGesture=(e:React.PointerEvent<HTMLButtonElement>)=>{
  if(e.button!==0||e.isPrimary===false||dockGesture.current)return
  const center=inDockTapTarget(e.currentTarget,e.clientX)
  dockGesture.current={id:e.pointerId,x:e.clientX,y:e.clientY,center,moved:false}
  // The invisible side strips are swipe targets, not extra tap buttons;
  // an idle touch here should not blur the active editor or shift focus.
  if(!center)e.preventDefault()
  try{e.currentTarget.setPointerCapture(e.pointerId)}catch{}
 }
 const moveDockGesture=(e:React.PointerEvent<HTMLButtonElement>)=>{const g=dockGesture.current;if(g?.id===e.pointerId&&Math.hypot(e.clientX-g.x,e.clientY-g.y)>12)g.moved=true}
 const cancelDockGesture=(e:React.PointerEvent<HTMLButtonElement>)=>{if(dockGesture.current?.id===e.pointerId)dockGesture.current=null}
 const finishDockGesture=(e:React.PointerEvent<HTMLButtonElement>)=>{const g=dockGesture.current;if(!g||g.id!==e.pointerId)return;dockGesture.current=null;const dx=e.clientX-g.x,dy=g.y-e.clientY,distance=Math.hypot(dx,dy)
  if(distance<25){
   if(g.moved||distance>12||!g.center){suppressDockPointerClick.current=true;e.preventDefault();return}
   // A valid stationary central touch works even if the browser omits its
   // compatibility click. Mouse and keyboard retain ordinary activation.
   if(e.pointerType==='touch'&&distance<=1){suppressDockPointerClick.current=true;e.preventDefault();setDockOpen(true)}
   return
  }
  suppressDockPointerClick.current=true;e.preventDefault()
  if(dy>=25&&dy>Math.abs(dx)*1.2){setDockOpen(true);return}
  if(Math.abs(dx)>=28&&Math.abs(dx)>Math.abs(dy)*1.2&&wins.length){const current=top||[...wins].sort((a,b)=>b.z-a.z)[0],index=wins.findIndex(w=>w.key===current?.key),next=wins[(index+(dx>0?1:-1)+wins.length)%wins.length];if(next)raise(next.key)}
 }
 const hideDock=()=>{setDockOpen(false);requestAnimationFrame(()=>document.querySelector<HTMLElement>('#dock-trigger')?.focus({preventScroll:true}))}
 // After a real swipe, Chromium can deliver a complete fresh touch on
 // Hide without synthesizing a click. Dismiss on the button's own valid
 // stationary touch release, retaining normal click/keyboard behavior for
 // other pointers. Consume any resulting compatibility click if retargeted
 // to the newly exposed handle. Movement/cancellation never dismisses.
 const startDockDismiss=(e:React.PointerEvent<HTMLButtonElement>)=>{
  if(e.pointerType!=='touch'||e.button!==0||e.isPrimary===false)return
  dockDismissTouch.current={id:e.pointerId,x:e.clientX,y:e.clientY,moved:false}
  try{e.currentTarget.setPointerCapture(e.pointerId)}catch{}
 }
 const moveDockDismiss=(e:React.PointerEvent<HTMLButtonElement>)=>{const g=dockDismissTouch.current;if(g?.id===e.pointerId&&Math.hypot(e.clientX-g.x,e.clientY-g.y)>12)g.moved=true}
 const cancelDockDismiss=(e:React.PointerEvent<HTMLButtonElement>)=>{if(dockDismissTouch.current?.id===e.pointerId)dockDismissTouch.current=null}
 const finishDockDismiss=(e:React.PointerEvent<HTMLButtonElement>)=>{
  const g=dockDismissTouch.current;if(e.pointerType!=='touch'||!g||g.id!==e.pointerId)return
  dockDismissTouch.current=null;suppressDockPointerClick.current=true;e.preventDefault()
  if(!g.moved&&Math.hypot(e.clientX-g.x,e.clientY-g.y)<=12)hideDock()
 }
 const dockCollapsible=(phone&&!!top)||!!top?.p.max,dockShown=!dockCollapsible||dockOpen
 const dockLabels=new Map<string,number>();if(!phone)for(const w of wins){const x=get(w.id),label=w.system??(x?displayFileName(x):'Desktop folder');dockLabels.set(label,(dockLabels.get(label)??0)+1)}
 const closeDockMenu=(restoreFocus:boolean)=>{const anchor=dockMenu?.anchor;setDockMenu(null);if(restoreFocus&&anchor?.isConnected&&!anchor.closest('[hidden]'))anchor.focus({preventScroll:true})}
 const showDockMenu=useCallback((request:DockMenuRequest)=>{setDockOpen(true);setDockMenu(request)},[])
 const menuWin=dockMenu?wins.find(w=>w.key===dockMenu.key):undefined
 const menuEntry=menuWin?get(menuWin.id):undefined
 const menuLabel=menuWin?.system??(menuEntry?displayFileName(menuEntry):'Desktop folder')
 const menuActions:DockAction[]=menuWin?[
  {label:menuWin.min?'Restore window':'Show window',icon:<Copy/>,run:()=>{raise(menuWin.key);focusActiveWindow()}},
  ...(!menuWin.min?[{label:'Minimize window',icon:<Minus/>,run:()=>{minimize(menuWin.key);focusActiveWindow()}}]:[]),
  ...(!phone?[{label:menuWin.p.max||menuWin.p.snap?'Restore window size':'Maximize window',icon:<Maximize2/>,run:()=>{raise(menuWin.key);toggleMax(menuWin.key);focusActiveWindow()}}]:[]),
  ...(menuEntry&&(!menuEntry.parentId||!!get(menuEntry.parentId)&&!trashed(menuEntry.parentId))?[{label:menuEntry.type==='card'?'Open containing flashcard file':'Open containing folder',icon:<Folder/>,run:()=>{open(menuEntry.parentId);focusActiveWindow()}}]:[]),
  ...wins.filter(w=>w.key!==menuWin.key&&get(w.id)?.type===menuEntry?.type&&!!get(w.id)).map(w=>({label:'Show '+displayPath(w.id),icon:<FileText/>,run:()=>{raise(w.key);focusActiveWindow()}})),
  {label:'Close window',icon:<X/>,run:()=>close(menuWin.key)}
 ]:[]
 const podSurfaceActive=top?.system==='Pod'
 useEffect(()=>{podChromeActive=podSurfaceActive;refreshSystemChrome();return()=>{if(podChromeActive){podChromeActive=false;refreshSystemChrome()}}},[podSurfaceActive])
 useEffect(()=>{if(dockMenu&&(!dockShown||!menuWin))setDockMenu(null)},[dockMenu,dockShown,menuWin])
 useEffect(()=>{if(profileMenuOpen&&!dockShown)setProfileMenuOpen(false)},[profileMenuOpen,dockShown])
 useEffect(()=>{if(!profileMenuOpen)return;const pointer=(e:PointerEvent)=>{if(!(e.target instanceof Element)||!e.target.closest('.dock-profile-wrap,.dock-profile-menu'))setProfileMenuOpen(false)};const escape=(e:KeyboardEvent)=>{if(e.key==='Escape'&&!document.querySelector('dialog[open]')){setProfileMenuOpen(false);requestAnimationFrame(()=>document.querySelector<HTMLElement>('.dock-profile-btn')?.focus({preventScroll:true}));e.preventDefault()}};window.addEventListener('pointerdown',pointer);window.addEventListener('keydown',escape);return()=>{window.removeEventListener('pointerdown',pointer);window.removeEventListener('keydown',escape)}},[profileMenuOpen])
 useEffect(()=>{if(!dockOpen)return;const pointer=(e:PointerEvent)=>{if(!(e.target instanceof Element)||!e.target.closest('#dock-shell,.dock-context-menu'))setDockOpen(false)};const escape=(e:KeyboardEvent)=>{if(e.key==='Escape'&&!dockMenu&&!document.querySelector('dialog[open]')){setDockOpen(false);requestAnimationFrame(()=>document.querySelector<HTMLElement>('#dock-trigger')?.focus({preventScroll:true}));e.preventDefault()}};window.addEventListener('pointerdown',pointer);window.addEventListener('keydown',escape);return()=>{window.removeEventListener('pointerdown',pointer);window.removeEventListener('keydown',escape)}},[dockOpen,phone,dockMenu])
 if(error){const duplicateTab=/another tab/i.test(error);return <div className="startup"><h1>Study Desktop</h1><p>{error}</p><B label="Retry" cls="primary" on={()=>location.reload()}>Retry</B><p>Don’t worry — none of your saved data was deleted.</p>{!duplicateTab&&<LazyOutletBoundary label="Saved workspace recovery"><Suspense fallback={<p role="status">Checking your saved workspaces…</p>}><StartupLibraryRecovery startup/></Suspense></LazyOutletBoundary>}</div>}
 if(!ready)return <><h1 className="sr-only">Study Desktop</h1><div className="startup" role="status">Opening Study Desktop…</div></>
 const rememberedProfile=readRememberedProfileSync(),profileName=(accountMenu?.profileName||rememberedProfile.googleProfile?.name||rememberedProfile.browserProfile?.name||'D').trim(),profileInitial=(accountMenu?.profileInitial||profileName[0]||'D').toUpperCase()
 const callbacks={onTrash:trash,onFavourites:favourites,onPod:pod,onSettings:settings,onShortcuts:shortcuts,onFlowDocumentation:flowDocumentation,onAppearance:preferences,onSoftwareUpdate:openRestartPrompt,onThemes:themes,onWallpapers:wallpapers,onBackup:backups,onSpotlight:search}
 return <>
 <h1 className="sr-only">Study Desktop</h1>
 <div id="desktop" inert={!!top&&(phone||top.p.max)}><Finder id="" desktop onOpen={open} onOpenTab={openFolderTab} onNavigate={open} {...callbacks}/></div>
 <div id="windows">{wins.map(w=>{const x=get(w.id),active=top?.key===w.key,fitted=displayPosition(w.p,viewport.width,viewport.height,splitBoundary),back=historyTarget(w.back),forward=historyTarget(w.forward),tabs=folderTabs(w),tabKey=w.activeTab??tabs[0]?.key,podMini=Boolean(floatPod&&w.key===podWindow?.key),pipBox=podMini?(podPip??defaultPodPip()):null
  return <section key={w.key} id={'window-'+w.key} data-win={w.key} data-entry-id={w.system?undefined:w.id} data-system-window={w.system} data-child-id={w.childId} data-standalone-note={w.standaloneNote?'true':undefined} className={'window '+(active?'active':'')+(w.p.max?' maximized':'')+(w.p.snap?' snapped snapped-'+w.p.snap:'')+(podMini?' pod-floating-window':'')} aria-label={podMini?'Floating Pod video':w.system??(x?displayFileName(x):'Desktop folder')} hidden={(w.min||(phone&&!active))&&!podMini} style={{zIndex:w.z,left:pipBox?pipBox.x:(w.p.max?0:fitted.x),top:pipBox?pipBox.y:(w.p.max?0:fitted.y),width:pipBox?pipBox.w:(w.p.max?'100%':fitted.w),height:pipBox?pipBox.h:(w.p.max?'100%':fitted.h),...(pipBox ? { '--pip-x': pipBox.x + 'px', '--pip-y': pipBox.y + 'px', '--pip-w': pipBox.w + 'px', '--pip-h': pipBox.h + 'px' } as React.CSSProperties : {})}} onPointerDown={()=>{if(!active&&!podMini)raise(w.key)}} onFocusCapture={()=>{if(!active&&!phone&&!w.min&&!podMini)raise(w.key)}}>
 {podMini?<header className="pod-floating-header" onPointerDown={e=>startPodPip(e,'move')}><strong>Pod</strong><B label={podPlayback?.playing?'Pause Pod':'Play Pod'} on={()=>sendPodCommand({action:podPlayback?.playing?'pause':'play'})}>{podPlayback?.playing?<Pause size={15}/>:<Play size={15}/>}</B><B label="Restore Pod window" on={()=>{raise(w.key);focusActiveWindow()}}><Maximize2 size={15}/></B><B label="Close Pod window" on={()=>close(w.key)}><X size={15}/></B></header>:<header tabIndex={-1} onPointerDown={e=>drag(e,w)} onDoubleClick={e=>titlebarDoubleClick(e,w)}><div className="lights"><B label="Close window" on={()=>close(w.key)}><b>×</b></B><B label="Minimize window" on={phone?showDesktop:()=>minimize(w.key)}><b>−</b></B><B label="Maximize / restore window" on={()=>toggleMax(w.key)}><b>+</b></B></div>
 <B cls="phone" label="Back" on={()=>backFromWindow(w,back)}><ChevronLeft/></B>
 <strong className="truncate">{w.system??(x?displayFileName(x):'Desktop')}</strong><B cls="phone phone-minimize" label="Minimize window" on={showDesktop}><Minus/></B><B cls="phone" label="Close window" on={()=>close(w.key)}><X/></B></header>}
 <div className="panel">
 {tabs.length>1&&tabKey&&<FinderTabs tabs={tabs} active={tabKey} onSwitch={(key,keyboard)=>switchFolderTab(w.key,key,keyboard)} onClose={key=>closeFolderTab(w.key,key)}/>}
 {w.system==='Settings'?<SystemSettings onThemes={themes} onWallpapers={wallpapers} onBackup={backups} onDisplay={preferences} onInfo={()=>modal('Info',<SystemInfo/>)} onShortcuts={shortcuts} onSoftwareUpdate={softwareUpdate} onExportHtml={openWorkspaceHtmlExport}/>:w.system==='Trash'?<TrashWindow/>:w.system==='Favourites'?<FavouritesWindow onOpen={open}/>:w.system==='Pod'?<LazyOutletBoundary label="Pod"><Suspense fallback={<p role="status">Opening Pod…</p>}><PodWindow active={active||podMini} pip={podMini}/></Suspense></LazyOutletBoundary>:w.system==='Shortcuts'?<div className="system-shortcuts-window"><ShortcutsContent/></div>:w.system==='Flowchart Documentation'?<LazyOutletBoundary label="Flowchart Documentation"><Suspense fallback={<p role="status">Opening documentation…</p>}><FlowchartDocumentation active={active} onUseExample={flowSource?useFlowExample:undefined}/></Suspense></LazyOutletBoundary>:<WindowContent key={w.id} id={w.id} standaloneNote={w.standaloneNote} noteEditRequest={w.noteEditRequest} onOpenNoteWindow={openNoteWindow} onEditNote={editNoteInCollection} childId={w.childId} termPrefill={w.termPrefill} windowKey={w.key} flowActive={x?.type==='flowchart'&&active} collectionActive={isCollection(x?.type)&&active} back={back} forward={forward} onOpen={open} onOpenFolderTab={openFolderTab} folderTabPanel={tabs.length>1?tabKey:undefined} onNav={nav} onChild={onChild} onMinimize={minimize} {...callbacks}/>}</div>
 {!podMini&&!phone&&!w.p.max&&!w.p.snap&&resizeEdges.map(edge=>edge==='se'?<button key={edge} type="button" className="resize-handle resize-se" data-resize-edge={edge} aria-label="Resize window with arrow keys" aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown" title="Resize window; arrow keys, Shift for fine adjustment" onPointerDown={e=>drag(e,w,edge)} onKeyDown={e=>resizeWithKeyboard(e,w)}/>:<div key={edge} className={'resize-handle resize-'+edge} data-resize-edge={edge} aria-hidden="true" onPointerDown={e=>drag(e,w,edge)}/>)}{podMini&&<div className="pod-pip-resize" role="separator" aria-label="Resize floating Pod video" onPointerDown={e=>startPodPip(e,'resize')}/>}</section>
 })}{dividerPair&&<div className="split-window-divider" role="separator" tabIndex={0} aria-label="Resize split panes" aria-orientation="vertical" aria-controls={'window-'+dividerPair.left+' window-'+dividerPair.right} aria-valuemin={splitBoundaryBounds(viewport.width).min} aria-valuemax={splitBoundaryBounds(viewport.width).max} aria-valuenow={dividerX} aria-valuetext={dividerX+' pixels left, '+(viewport.width-dividerX)+' pixels right'} aria-keyshortcuts="ArrowLeft ArrowRight Home End" title="Drag to resize both panes; arrow keys adjust" style={{left:dividerX,zIndex:Math.max(...orderedVisible.slice(0,2).map(w=>w.z))+1}} onPointerDown={resizeSplit} onKeyDown={dividerKeyboard}/>}</div>

 <div id="dock-shell" className={(dockCollapsible?'collapsible ':'')+(phone?'mobile-dock':'')} onPointerLeave={e=>{if(dockCollapsible&&!phone&&!dockMenu&&!profileMenuOpen&&e.pointerType==='mouse'&&!e.currentTarget.contains(document.activeElement))setDockOpen(false)}}>
 {dockShown&&<div className="dock-heading dock-shell-actions" role="group" aria-label="Desktop and window controls"><div className="dock-profile-wrap"><button type="button" className="dock-profile-btn" aria-label="Account and system menu" aria-haspopup="menu" aria-expanded={profileMenuOpen} title={profileName+' — Account & System'} onClick={e=>{if(!profileMenuOpen){const r=e.currentTarget.getBoundingClientRect();setProfileMenuAnchor({left:r.left,bottom:viewport.height-r.top+12})}setProfileMenuOpen(v=>!v)}}><span className="dock-profile-avatar" aria-hidden="true">{accountMenu?.mode==='google'&&accountMenu.user?.picture?<img src={accountMenu.user.picture} alt=""/>:profileInitial}</span></button></div><button type="button" className="dock-trash-btn" aria-label="Trash" title="Open Trash" onClick={trash}><span className="desktop-trash-art" aria-hidden="true"><SystemAppIcon kind="Trash"/></span></button>{!!top&&<DockHome mobile={phone} onShow={showDesktopFromDock}/>}</div>}
 <nav id="dock" aria-label="Open windows" hidden={!dockShown||wins.length===0}>
 <div className="dock-items">
 {wins.map(w=>{const x=get(w.id),label=w.system??(x?displayFileName(x):'Desktop folder'),active=top?.key===w.key;return <DockItem key={w.key} windowKey={w.key} entryId={w.id} system={w.system} label={label} location={!phone&&x&&(dockLabels.get(label)??0)>1?displayPath(x.parentId):undefined} iconKey={iconVersion(x)} active={active} minimized={w.min} expanded={dockMenu?.key===w.key} mobile={phone} onRaise={raise} onFocus={focusActiveWindow} onMenu={showDockMenu}/>})}
 </div></nav>
 {dockCollapsible&&dockShown&&phone&&<button type="button" className="dock-dismiss" aria-label="Hide open windows" title="Hide open windows" onPointerDown={startDockDismiss} onPointerMove={moveDockDismiss} onPointerUp={finishDockDismiss} onPointerCancel={cancelDockDismiss} onLostPointerCapture={cancelDockDismiss} onClick={hideDock}><X/></button>}
 {phone&&!dockShown&&<button ref={dockHandleRef} id="dock-trigger" type="button" aria-label="Show open windows" aria-description="Swipe up anywhere along the bottom edge to open the taskbar, tap the center dash, or swipe left or right to switch windows" title="Show open windows" aria-expanded={false} aria-controls="dock" onPointerDown={startDockGesture} onPointerMove={moveDockGesture} onPointerUp={finishDockGesture} onPointerCancel={cancelDockGesture} onLostPointerCapture={cancelDockGesture} onContextMenu={e=>e.preventDefault()} onClick={e=>{if(e.detail!==0&&!inDockTapTarget(e.currentTarget,e.clientX))return;setDockOpen(true);if(e.detail===0)requestAnimationFrame(()=>document.querySelector<HTMLElement>('#dock .dock-items button')?.focus({preventScroll:true}))}}><span className="dock-handle-dash" aria-hidden="true"/></button>}
 {dockCollapsible&&!phone&&!dockShown&&<button id="dock-trigger" type="button" aria-label="Show open windows" title="Show open windows" aria-expanded={false} aria-controls="dock" onClick={e=>{setDockOpen(true);if(e.detail===0)requestAnimationFrame(()=>document.querySelector<HTMLElement>('#dock .dock-items button')?.focus({preventScroll:true}))}}><Layers3 aria-hidden="true"/><span>{wins.length}</span></button>}

 </div>
 {profileMenuOpen&&dockShown&&<div className="dock-profile-menu" role="menu" aria-label="Account and system menu" style={{position:'fixed',left:Math.max(12,Math.min((profileMenuAnchor?.left??12)-4,viewport.width-256)),bottom:profileMenuAnchor?.bottom??74}} onClick={e=>{if(e.target instanceof Element&&e.target.closest('button'))setProfileMenuOpen(false)}}>{accountMenu?accountMenu.renderMenuBody():<button type="button" role="menuitem" onClick={settings} style={{width:'100%',padding:'7px 10px',borderRadius:8,border:'none',background:'transparent',color:'#fff',textAlign:'left',cursor:'pointer'}}>Settings</button>}</div>}
 {dockMenu&&menuWin&&dockShown&&<DockContextMenu request={dockMenu} label={menuLabel} actions={menuActions} onClose={closeDockMenu} onDismissTouch={()=>{closeDockMenu(false);if(dockCollapsible)setDockOpen(false)}}/>}
 <DynamicIsland dockVisible={dockShown&&wins.length>0} onOpenUpdate={openRestartPrompt}/>
 <FullscreenStatusBand/>
 <ClipboardTray activeKey={top?top.key+'|'+top.id+'|'+(top.childId??''):''}/>
 <SelectionTerms onOpen={openSelectedTerm}/>
 <AppContextFallback/>
 <TermPreview onOpen={open}/>
 <RecoveryStartup onOpen={open}/>
 <OfflineUpdateAnnouncement/>
 </>
}
createRoot(document.getElementById('root')!).render(<MacLoginGate defaultClientId={(globalThis as {__STUDY_DESKTOP_GOOGLE_CLIENT_ID__?:string}).__STUDY_DESKTOP_GOOGLE_CLIENT_ID__??''}><App/></MacLoginGate>)
