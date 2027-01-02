import React,{useEffect,useState} from 'react'
import {HardDrive,Database,Image,Folder,BookOpen,FileText,Network,GitBranch,StickyNote,Layers3,RefreshCw,Clock3,Flame,type LucideIcon} from 'lucide-react'
import {db,types,type Kind} from '../storage/store'

type StorageEstimate={usage?:number;quota?:number}
type LibraryStats={records:number;counts:Record<Kind,number>;assets:number;assetBytes:number;estimate:StorageEstimate|null}
const labels:Record<Kind,string>={folder:'Folders',deck:'Terms files',notes:'Notes files',concepts:'Concept files',flowcharts:'Flowchart files',stickies:'Sticky files',tracker:'Tracker files',note:'Note and sticky entries',card:'Terms entries',concept:'Concept entries',flowchart:'Flowchart entries'}
const validSize=(n:unknown):n is number=>typeof n==='number'&&Number.isFinite(n)&&n>=0

/** Active library only; no collection payload body scans or Blob byte reads.
 * Indexed counts plus bounded pages of asset metadata run only on opening Info.
 * Read-only transaction preserves a coherent snapshot even during queued saves. */
export async function readSystemInfo(signal:AbortSignal):Promise<LibraryStats>{
 const active=db
 const snapshot=await active.transaction('r',[active.entries,active.assets],async()=>{
  signal.throwIfAborted()
  const records=await active.entries.count()
  const counts=Object.fromEntries(await Promise.all(types.map(async kind=>[kind,await active.entries.where('type').equals(kind).count()]))) as Record<Kind,number>
  let assets=0,assetBytes=0,after:string|undefined
  for(;;){
   signal.throwIfAborted()
   const page=await (after===undefined?active.assets.orderBy('id'):active.assets.where('id').above(after)).limit(64).toArray()
   for(const row of page){if(!validSize(row.blob?.size))throw Error('An image record could not be measured.');assets++;assetBytes+=row.blob.size}
   if(page.length<64)break
   after=page[page.length-1].id
  }
  return {records,counts,assets,assetBytes}
 })
 signal.throwIfAborted()
 let estimate:StorageEstimate|null=null
 try{const value=await navigator.storage?.estimate?.();if(value&&(validSize(value.usage)||validSize(value.quota)))estimate={usage:validSize(value.usage)?value.usage:undefined,quota:validSize(value.quota)?value.quota:undefined}}catch{}
 signal.throwIfAborted()
 return {...snapshot,estimate}
}
const count=(n:number)=>n.toLocaleString('en-IN')
function bytes(n:number){const units=['B','KB','MB','GB','TB'];let value=n,i=0;while(value>=1000&&i<units.length-1){value/=1000;i++}return value.toLocaleString('en-IN',{maximumFractionDigits:2})+' '+units[i]}

const kindIcons:Record<Kind,{icon:LucideIcon,tone:string}>={
 folder:{icon:Folder,tone:'blue'},deck:{icon:BookOpen,tone:'violet'},notes:{icon:FileText,tone:'gold'},
 concepts:{icon:Network,tone:'green'},flowcharts:{icon:GitBranch,tone:'teal'},stickies:{icon:StickyNote,tone:'gold'},tracker:{icon:Flame,tone:'green'},
 note:{icon:FileText,tone:'gold'},card:{icon:Layers3,tone:'violet'},concept:{icon:Network,tone:'green'},flowchart:{icon:GitBranch,tone:'teal'}
}
const fileKinds:readonly Kind[]=['folder','deck','notes','concepts','flowcharts','stickies','tracker']
const entryKinds:readonly Kind[]=['note','card','concept','flowchart']
function InfoIcon({icon:Icon,tone}:{icon:LucideIcon;tone:string}){
 return <span aria-hidden="true" className={'system-info-art info-tone-'+tone}><Icon focusable="false"/></span>
}
function InfoHeading({icon,tone,children}:{icon:LucideIcon;tone:string;children:React.ReactNode}){
 return <header className="system-info-group-heading"><InfoIcon icon={icon} tone={tone}/><h3>{children}</h3></header>
}
function RecordKinds({title,kinds,state}:{title:string;kinds:readonly Kind[];state:LibraryStats}){
 return <section className="system-info-kind-group" aria-label={title}><h4>{title}</h4>
  <dl className="system-info-rows">{kinds.map(kind=><div key={kind} className="system-info-row">
   <dt><InfoIcon {...kindIcons[kind]}/><span>{labels[kind]}</span></dt><dd data-info-type={kind}>{count(state.counts[kind])}</dd>
  </div>)}</dl></section>
}
export default function SystemInfo(){
 const [state,setState]=useState<LibraryStats|null>(null),[error,setError]=useState(''),[refresh,setRefresh]=useState(0)
 useEffect(()=>{
  const controller=new AbortController();setState(null);setError('')
  readSystemInfo(controller.signal).then(value=>{if(!controller.signal.aborted)setState(value)},reason=>{if(!controller.signal.aborted)setError(reason instanceof Error?reason.message:'Could not inspect local storage.')})
  return()=>controller.abort()
 },[refresh])
 const storage=state?.estimate,usage=storage?.usage,quota=storage?.quota,measured=usage!==undefined&&quota!==undefined&&quota>0
 return <section aria-label="Study Desktop information" className="system-info">
  <header className="system-info-about">
   <img src="app-icon-192.png" alt="" className="system-info-app-icon" width={48} height={48}/>
   <div className="system-info-about-copy"><h2>About Study Desktop</h2><p className="muted">Your offline learning workspace. Saved data lives on this device.</p></div>
   <button className="system-info-refresh" type="button" onClick={()=>setRefresh(n=>n+1)} disabled={!state&&!error}><RefreshCw aria-hidden="true"/>Refresh</button>
  </header>
  {error?<p role="alert" className="system-info-state">{error}</p>:!state?<p role="status" className="system-info-state">Reading local storage information…</p>:<>
   <section className="system-info-card" aria-label="Total website storage (browser estimate)">
    <InfoHeading icon={HardDrive} tone="gray">Total website storage (browser estimate)</InfoHeading>
    {storage?<div className="system-info-storage">
     <div className="system-info-storage-values"><div><span>Estimated total used</span><strong data-info="usage">{usage===undefined?'Unavailable':bytes(usage)}</strong></div><div><span>Browser quota</span><strong data-info="quota">{quota===undefined?'Unavailable':bytes(quota)}</strong></div></div>
     {measured&&<><progress aria-label="Estimated browser storage used" max={quota} value={Math.min(usage,quota)}/><div className="system-info-meter-labels"><span><i/> Site storage used</span><span>{bytes(Math.max(0,quota-usage))} estimated available</span></div></>}
    </div>:<p className="muted">Unavailable in this browser.</p>}
    <p className="system-info-caption">Includes saved data, offline app files (built-in wallpapers, fonts and code), caches and saved workspaces. May be several MB even when you have 0 saved images; exact breakdown unavailable.</p>
    <div className="system-info-note"><InfoIcon icon={Clock3} tone="blue"/><p>Your compressed .dc backup has a separate file size, shown after export in Backup &amp; Restore.</p></div>
   </section>
   <section className="system-info-card" aria-label="Your saved learning data">
    <InfoHeading icon={Database} tone="violet">Your saved learning data</InfoHeading>
    <dl className="system-info-rows system-info-summary">
     <div className="system-info-row"><dt><InfoIcon icon={Layers3} tone="blue"/><span>Saved records</span></dt><dd data-info="record-count">{count(state.records)}</dd></div>
     <div className="system-info-row"><dt><InfoIcon icon={Image} tone="green"/><span>Stored image assets</span></dt><dd data-info="asset-count">{count(state.assets)}</dd></div>
     <div className="system-info-row"><dt><InfoIcon icon={HardDrive} tone="gray"/><span>Image bytes</span></dt><dd><strong data-info="asset-bytes">{bytes(state.assetBytes)}</strong><small>({count(state.assetBytes)} bytes)</small></dd></div>
    </dl>
    <p className="system-info-caption">Counts include saved items in Trash, not unsaved drafts. Image bytes include stored images and your uploaded wallpaper, not notes, database or built-in wallpapers.</p>
   </section>
   <section className="system-info-card" aria-label="Saved records by type">
    <InfoHeading icon={Folder} tone="blue">Saved records by type</InfoHeading>
    <div className="system-info-kind-grid"><RecordKinds title="Files and folders" kinds={fileKinds} state={state}/><RecordKinds title="Entries inside files" kinds={entryKinds} state={state}/></div>
   </section>
  </>}
 </section>
}
