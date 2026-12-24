import React,{useEffect,useState} from 'react'
import {db,types,type Kind} from '../storage/store'

type StorageEstimate={usage?:number;quota?:number}
type LibraryStats={records:number;counts:Record<Kind,number>;assets:number;assetBytes:number;estimate:StorageEstimate|null}
const labels:Record<Kind,string>={folder:'Folders',deck:'Terms files',notes:'Notes files',concepts:'Concept files',flowcharts:'Flowchart files',stickies:'Sticky files',note:'Note and sticky entries',card:'Terms entries',concept:'Concept entries',flowchart:'Flowchart entries'}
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

export default function SystemInfo(){
 const [state,setState]=useState<LibraryStats|null>(null),[error,setError]=useState(''),[refresh,setRefresh]=useState(0)
 useEffect(()=>{
  const controller=new AbortController();setState(null);setError('')
  readSystemInfo(controller.signal).then(value=>{if(!controller.signal.aborted)setState(value)},reason=>{if(!controller.signal.aborted)setError(reason instanceof Error?reason.message:'Could not inspect local storage.')})
  return()=>controller.abort()
 },[refresh])
 return <section aria-label="Study Desktop information" className="system-info" style={{display:'grid',gap:14,padding:4}}>
  <div><h2 style={{fontSize:'1.15rem',margin:'0 0 4px'}}>About Study Desktop</h2><p className="muted">Your offline personal learning workspace. Saved data lives on this device.</p></div>
  <div className="row"><button type="button" onClick={()=>setRefresh(n=>n+1)} disabled={!state&&!error}>Refresh</button></div>
  {error?<p role="alert">{error}</p>:!state?<p role="status">Reading local storage information…</p>:<>
   <div style={{border:'1px solid var(--line)',borderRadius:12,padding:12}}>
    <h3>Your saved learning data</h3>
    <p><strong data-info="record-count">{count(state.records)}</strong> saved records · <strong data-info="asset-count">{count(state.assets)}</strong> stored image assets</p>
    <p>Image bytes: <strong data-info="asset-bytes">{bytes(state.assetBytes)}</strong> <small className="muted">({count(state.assetBytes)} bytes)</small></p>
    <p className="muted">Counts include saved items in Trash, not unsaved drafts. Image bytes measure only stored image files (including your uploaded wallpaper), not the size of your notes, database or built-in wallpapers.</p>
   </div>
   <div style={{border:'1px solid var(--line)',borderRadius:12,padding:12}}>
    <h3>Saved records by type</h3>
    <dl style={{display:'grid',gridTemplateColumns:'minmax(0,1fr) auto',gap:'7px 12px'}}>
     {types.map(kind=><React.Fragment key={kind}><dt>{labels[kind]}</dt><dd style={{margin:0,textAlign:'right'}} data-info-type={kind}>{count(state.counts[kind])}</dd></React.Fragment>)}
    </dl>
   </div>
   <div style={{border:'1px solid var(--line)',borderRadius:12,padding:12}}>
    <h3>Total website storage (browser estimate)</h3>
    {state.estimate?<><p>Estimated total used: <strong data-info="usage">{state.estimate.usage===undefined?'Unavailable':bytes(state.estimate.usage)}</strong></p><p>Quota: <strong data-info="quota">{state.estimate.quota===undefined?'Unavailable':bytes(state.estimate.quota)}</strong></p>{state.estimate.usage!==undefined&&state.estimate.quota!==undefined&&state.estimate.quota>0&&<progress aria-label="Estimated browser storage used" max={state.estimate.quota} value={Math.min(state.estimate.usage,state.estimate.quota)} style={{width:'100%'}}/>}</>:<p>Unavailable in this browser.</p>}
    <p className="muted">This includes saved data, offline app files (built-in wallpapers, fonts and code), browser caches and retained libraries. It can be several MB even when you have 0 saved images. The browser cannot provide an exact breakdown here.</p>
    <p className="muted">Your compressed .dc backup has a separate file size, shown after export in Backup &amp; Restore.</p>
   </div>
  </>}
 </section>
}
