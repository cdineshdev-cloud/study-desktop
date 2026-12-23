import {beginOperationProgress,reportPortableProgress,type OperationKind} from '../shared/operation-progress'
import {PORTABLE_IMPORT_ACCEPT} from './portable-name'
import React,{useEffect,useRef,useState} from 'react'
import {Download,Upload} from 'lucide-react'
import {B,pick,modal} from '../shared/common'
import {choosePortableDestination,exportPortable,preparePortableImport,confirmPortableReplace,supportsDirectSave,readLastPortableBackup,type LastPortableBackup,type BackupProgress,type PreparedPortable,verifyPortableClearFile,clearAfterPortableExport,invalidatePortableClearReceipt,type PortableClearReceipt,type VerifiedPortableClear} from './portable-backup'
import {discoverRetainedLibraries,currentSelection,describeLibrary,DEFAULT_LIBRARY,type LibraryDescription} from '../storage/library-pointer'
import {openRetainedLibrary,recoverLibraryAtStartup,toast} from '../storage/store'
import {flushAll} from '../shared/editor/drafts'
import {opfsPotentiallyAvailable,listTemporaryBackups,offerTemporaryDownload,removeTemporaryBackup,storageOverview,persistentRequestAvailable,requestPersistentStorage,type TemporaryBackup,type StorageOverview} from './opfs-download'
const formatBytes=(n:number)=>n<1024?Math.round(n)+' bytes':n<1024**2?(n/1024).toFixed(1)+' KiB':n<1024**3?(n/1024**2).toFixed(1)+' MiB':(n/1024**3).toFixed(2)+' GiB'
const textError=(e:unknown)=>e instanceof Error?e.message:'Unable to complete backup operation.'
function useLibraryChoices(startup:boolean,refresh=0){
 const [list,setList]=useState<LibraryDescription[]>([]),[loading,setLoading]=useState(true)
 useEffect(()=>{let alive=true;setLoading(true)
  void discoverRetainedLibraries().then(async refs=>{
   let active:string|undefined
   if(!startup)try{active=currentSelection().active.name}catch{/* recovery mode */}
   const choices=await Promise.all(refs.filter(r=>r.name!==active).map(r=>describeLibrary(r).catch(()=>null)))
   if(alive)setList(choices.filter((r):r is LibraryDescription=>r!==null))
  }).catch(()=>{if(alive)setList([])}).finally(()=>{if(alive)setLoading(false)})
  return()=>{alive=false}
 },[startup,refresh])
 return {list,loading}
}
function choiceLabel(x:LibraryDescription,i:number){return (x.ref.name===DEFAULT_LIBRARY?'Original local library':'Verified retained library '+(i+1))+' · '+x.entries+' items'+(x.createdAt?' · '+new Date(x.createdAt).toLocaleString():'')}
export function LibraryRecovery({startup=false,disabled=false,refresh=0}:{startup?:boolean;disabled?:boolean;refresh?:number}){
 const {list,loading}=useLibraryChoices(startup,refresh),[selected,setSelected]=useState(''),[busy,setBusy]=useState(false),[message,setMessage]=useState('')
 const chosen=list.find(x=>x.ref.name===selected)
 if(!startup&&!list.length&&!loading)return null
 const recover=()=>{
  if(!chosen||busy)return
  modal('Open retained library?',<p>Open {choiceLabel(chosen,list.indexOf(chosen))}. Your other libraries remain stored; no library is erased.</p>,'Open library',async()=>{
   setBusy(true);setMessage('')
   try{
    if(startup)await recoverLibraryAtStartup(chosen.ref.name)
    else {await flushAll();await openRetainedLibrary(chosen.ref.name)}
    location.reload()
   }catch(e){const msg=textError(e);setMessage(msg);throw Error(msg)}finally{setBusy(false)}
  })
 }
 return <section className="backup-receipt">
 <h3>Retained libraries</h3>
 <p className="muted">Verified libraries can be reopened without deleting your current data. Keeping previous libraries uses device storage.</p>
 {loading?<p role="status">Looking for retained local libraries…</p>:!list.length?<p>No verified retained library was found. Keep your existing data and restore from a backup if available.</p>:<>
 <label>Choose library<select aria-label="Choose retained library" value={selected} onChange={e=>setSelected(e.target.value)} disabled={disabled||busy}><option value="">Select a verified library</option>{list.map((x,i)=><option key={x.ref.name} value={x.ref.name}>{choiceLabel(x,i)}</option>)}</select></label>
 <B label="Open retained library" disabled={!chosen||busy||disabled} on={recover}>Open retained library</B></>}
 {message&&<p role="alert">{message}</p>}
 </section>
}
function TemporaryBackupDownloads({disabled,refresh,onChange}:{disabled:boolean;refresh:number;onChange:()=>void}){
 const [items,setItems]=useState<TemporaryBackup[]>([]),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[error,setError]=useState('')
 useEffect(()=>{let alive=true;setLoading(true)
  void listTemporaryBackups().then(value=>{if(alive){setItems(value);setError('')}}).catch(e=>{if(alive)setError(textError(e))}).finally(()=>{if(alive)setLoading(false)})
  return()=>{alive=false}
 },[refresh])
 if(!opfsPotentiallyAvailable()&&!items.length&&!error)return null
 const offer=async(item:TemporaryBackup)=>{
  if(busy||disabled)return
  setBusy(true);setMessage('');setError('')
  try{await offerTemporaryDownload(item.id);setMessage('Download offered again. The temporary copy is still retained.')}catch(e){setError(textError(e))}finally{setBusy(false)}
 }
 const remove=(item:TemporaryBackup)=>{
  const ready=item.ready
  modal(ready?'Remove temporary backup copy?':'Remove incomplete temporary backup?',<p>{ready?'Only this device’s temporary copy will be removed. Your current library and any separately saved download are not removed. Make sure your saved backup is confirmed before removing this copy.':'This incomplete temporary file cannot be downloaded as a complete backup. Your current library is not affected.'}</p>,'Remove temporary copy',async()=>{
   setBusy(true);setError('');setMessage('')
   try{await removeTemporaryBackup(item.id);onChange();setMessage('Temporary copy removed. Your library has not changed.')}catch(e){setError(textError(e));throw e}finally{setBusy(false)}
  },true)
 }
 return <section className="backup-receipt">
  <h3>Temporary backup downloads</h3>
  <p className="muted">Large temporary files are kept in this browser until you explicitly remove them. Save and confirm your downloaded file first.</p>
  {loading?<p role="status">Checking temporary backups…</p>:!items.length?<p>No temporary backup copies.</p>:items.map(item=><div className="backup-receipt" key={item.id} aria-label={item.displayName}>
   <strong>{item.ready?item.displayName:'Incomplete temporary backup'}</strong>
   <p className="muted">{formatBytes(item.bytes)}{item.createdAt?' · '+new Date(item.createdAt).toLocaleString():''}{item.ready?' · Ready to download':' · Not a completed backup'}</p>
   <div className="row flex-wrap">{item.ready&&<B label="Download temporary backup again" disabled={busy||disabled} on={()=>void offer(item)}><Download/> Download again</B>}
    <B label={item.ready?'Remove temporary backup':'Remove incomplete temporary backup'} disabled={busy||disabled} on={()=>remove(item)}>Remove temporary copy</B></div>
  </div>)}
  {error&&<p role="alert">{error}</p>}{message&&<p role="status">{message}</p>}
 </section>
}
function PortableStorageStatus({refresh,last}:{refresh:number;last:LastPortableBackup|null}){
 const [info,setInfo]=useState<StorageOverview|null>(null),[message,setMessage]=useState(''),[busy,setBusy]=useState(false)
 useEffect(()=>{let alive=true;void storageOverview().then(value=>{if(alive)setInfo(value)});return()=>{alive=false}},[refresh])
 const persist=async()=>{setBusy(true);setMessage('');try{const result=await requestPersistentStorage();setMessage(result===true?'Browser reports persistent storage is granted. Backups are still important.':result===false?'Persistent storage was not granted. Keep downloaded backups.':'Persistent storage requests are unavailable here.');setInfo(await storageOverview())}catch(e){setMessage(textError(e))}finally{setBusy(false)}}
 const available=info?.quota!==undefined&&info.usage!==undefined?Math.max(0,info.quota-info.usage):undefined
 return <section className="backup-receipt">
  <h3>Device storage and last backup</h3>
  <p className="muted">{info?.quota!==undefined&&info.usage!==undefined?'Estimated site storage: '+formatBytes(info.usage)+' used of '+formatBytes(info.quota)+' ('+formatBytes(available!)+' available).':'Device storage estimate unavailable.'}</p>
  <p className="muted">{info?.persistent===true?'Persistent storage: granted by browser.':info?.persistent===false?'Persistent storage: not granted. Browser eviction or clearing data may remove local files.':'Persistent storage status unavailable.'}</p>
  {persistentRequestAvailable()&&info?.persistent!==true&&<B label="Request persistent storage" disabled={busy} on={()=>void persist()}>Request persistent storage</B>}
  {message&&<p role="status">{message}</p>}
  {last?<p><strong>Last portable backup prepared</strong><br/>{last.name}<br/><small>{formatBytes(last.bytes)} · {new Date(last.preparedAt).toLocaleString()} · {last.mode==='direct'?'Direct file saved':last.mode==='opfs'?(last.downloadOffered?'Temporary file prepared; download offered':'Temporary file prepared; download not confirmed'):'Download offered (save not confirmed)'}</small></p>:<p className="muted">No portable backup preparation recorded yet.</p>}
 </section>
}
export function PortableBackupPanel({disabled,onBlockLegacy}:{disabled:boolean;onBlockLegacy:(blocked:boolean)=>void}){
 const mounted=useRef(true),controller=useRef<AbortController|null>(null),candidateRef=useRef<PreparedPortable|null>(null),block=useRef(onBlockLegacy);block.current=onBlockLegacy
 const [candidate,setCandidate]=useState<PreparedPortable|null>(null),[working,setWorking]=useState(false),[confirm,setConfirm]=useState(''),[status,setStatus]=useState<BackupProgress|null>(null),[error,setError]=useState(''),[success,setSuccess]=useState(''),[refresh,setRefresh]=useState(0),[lastBackup,setLastBackup]=useState<LastPortableBackup|null>(()=>readLastPortableBackup())
 const [offerClear,setOfferClear]=useState(false),[clearReceipt,setClearReceipt]=useState<PortableClearReceipt|undefined>(),[clearProof,setClearProof]=useState<VerifiedPortableClear|undefined>(),[clearConfirm,setClearConfirm]=useState('')
 const receiptRef=useRef<PortableClearReceipt|undefined>(undefined)
 const resetClear=()=>{invalidatePortableClearReceipt(receiptRef.current);receiptRef.current=undefined;setClearReceipt(undefined);setClearProof(undefined);setClearConfirm('')}
 useEffect(()=>()=>invalidatePortableClearReceipt(receiptRef.current),[])
 const last=useRef({time:0,phase:''})
 const notify=(p:BackupProgress)=>{const now=performance.now();if(mounted.current&&(p.phase!==last.current.phase||now-last.current.time>100)){last.current={time:now,phase:p.phase};setStatus(p)}}
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;controller.current?.abort();const prepared=candidateRef.current;candidateRef.current=null;if(prepared)void prepared.stage.dispose().catch(e=>toast(textError(e))) }},[])
 const run=async(kind:Extract<OperationKind,'import'|'export'>|null,action:(signal:AbortSignal,report:(p:BackupProgress)=>void,name:(value:string)=>void)=>Promise<void>,initial='Preparing backup operation')=>{
  if(controller.current||disabled)return
  const c=new AbortController();controller.current=c;setWorking(true);setError('');setSuccess('');setStatus({phase:initial});block.current(true)
  const island=kind?beginOperationProgress(kind,initial):null
  const report=(p:BackupProgress)=>{notify(p);if(island&&kind)reportPortableProgress(island,kind,p)}
  try{await action(c.signal,report,name=>island?.setFileName(name))}catch(e){if(mounted.current){if(!(e instanceof AggregateError)&&(c.signal.aborted||(e instanceof DOMException&&e.name==='AbortError')))setSuccess('Backup operation cancelled. Existing data was not changed.');else setError(textError(e))}}
  finally{
   island?.end()
   if(controller.current===c)controller.current=null
   if(mounted.current){setWorking(false);setStatus(null);block.current(!!candidateRef.current)}
  }
 }
 const startExport=()=>{if(candidateRef.current||disabled||working)return;resetClear();const requested=offerClear;void run('export',async (signal,report,name)=>{
  // This call begins in the click event before any awaited work.
  const destination=await choosePortableDestination();name(destination.name)
  const result=await exportPortable(destination,signal,report,requested)
  if(mounted.current){
   setLastBackup(result.last);setRefresh(v=>v+1)
   if(result.clearReceipt){receiptRef.current=result.clearReceipt;setClearReceipt(result.clearReceipt)}
   if(result.mode==='opfs')setSuccess('Temporary backup prepared. '+(result.downloadOffered?'Download offered; keep the temporary copy until your saved file is confirmed.':'Use Download again to save the retained copy.')+' '+result.name+' · '+formatBytes(result.report.archiveBytes))
   else setSuccess((result.direct?'Backup saved: ':'Backup prepared. Save the downloaded file: ')+result.name+' · '+formatBytes(result.report.archiveBytes))
   if(result.offerError)setError(result.offerError+' The completed temporary file is still available below.')
  }
 })}
 const verifyClear=()=>{const receipt=receiptRef.current;if(!receipt||working||disabled)return;setClearProof(undefined);setClearConfirm('');pick(PORTABLE_IMPORT_ACCEPT,file=>run('import',async(signal,report,name)=>{
  name(file.name);const proof=await verifyPortableClearFile(file,receipt,signal,report)
  if(mounted.current&&!signal.aborted)setClearProof(proof)
 }))}
 const confirmClear=()=>{if(!clearProof||clearConfirm!=='CLEAR'||working||disabled)return;const proof=clearProof;void run('import',async(signal,report,name)=>{
  name(proof.name)
  try{await clearAfterPortableExport(proof,clearConfirm,signal,report);resetClear();setSuccess('Verified backup confirmed; active local library cleared. Reopening…');location.reload()}
  catch(e){resetClear();throw e}
 })}
 const startImport=()=>{if(candidateRef.current||disabled||working)return;resetClear();pick(PORTABLE_IMPORT_ACCEPT,file=>run('import',async (signal,report,name)=>{
  name(file.name)
  const prepared=await preparePortableImport(file,signal,report)
  if(signal.aborted||!mounted.current){await prepared.stage.dispose();return}
  candidateRef.current=prepared;setCandidate(prepared);setConfirm('')
 }))}
 const discard=()=>{const prepared=candidateRef.current;if(!prepared)return;void run(null,async()=>{
  await prepared.stage.dispose();candidateRef.current=null;setCandidate(null);setConfirm('');setRefresh(v=>v+1)
  setSuccess(prepared.stage.retainedForRecovery?'Verified library retained for recovery. Your current library was not changed.':'Verified staging discarded. Your current library was not changed.')
 })}
 const replace=()=>{const prepared=candidateRef.current;if(!prepared||confirm!=='REPLACE')return;void run('import',async (signal,report)=>{
  report({phase:'Activating verified library; keeping your previous data'})
  await confirmPortableReplace(prepared,signal)
  candidateRef.current=null;setCandidate(null);setSuccess('Verified library selected. Your previous library remains stored. Reopening…')
  location.reload()
 })}
 const stats=status?.stats,records=stats?Object.values(stats.counts).reduce((a,b)=>a+b,0):0
 const blocked=disabled||working||candidate!==null
 return <section className="backup-receipt">
  <h3>Portable Study Desktop backup (.dc)</h3>
  <p>One file with compressed records, exact stored attachment bytes and integrity checks. Imports verify a separate local library before you choose to open it.</p>
  <p className="muted">{supportsDirectSave()?'Direct file save is available. Large backups stream to a single file.':!opfsPotentiallyAvailable()?'This browser uses a memory download compatibility mode limited to 64 MiB. Use a browser with direct or temporary file writing for larger backups.':'This browser may use temporary device storage for large backups. If a writable temporary file is unavailable, memory downloads are limited to 64 MiB.'}</p>
  <div className="row flex-wrap"><B label="Export Study Desktop backup" cls="primary" disabled={blocked} on={startExport}><Download/> Export .dc</B>
   <B label="Import Study Desktop backup" disabled={blocked} on={startImport}><Upload/> Import .dc / .sdesk</B></div>
  <label className="row"><input type="checkbox" checked={offerClear} disabled={blocked} onChange={e=>{setOfferClear(e.target.checked);if(!e.target.checked)resetClear()}}/> Offer to clear active local data after a verified export</label>
  {clearReceipt&&<div className="backup-receipt">
   <p><strong>Optional clearing is not automatic.</strong> Save the exported .dc file outside this app, then reselect that saved file to verify before clearing this active library. Retained other libraries remain unchanged.</p>
   {!clearProof?<B label="Verify saved portable backup for clearing" disabled={blocked} on={verifyClear}>Verify saved .dc file</B>:<>
    <p>Saved file verified: {clearProof.entries} items and {clearProof.assets} attachments. Clearing removes the active local library contents. Keep your saved file to restore them. Changes since export prevent clearing.</p>
    <label>Type CLEAR to confirm<input aria-label="Confirm portable backup clearing" value={clearConfirm} onChange={e=>setClearConfirm(e.target.value)} autoComplete="off" disabled={working}/></label>
    <B label="Clear verified active local library" cls="danger" disabled={blocked||clearConfirm!=='CLEAR'} on={confirmClear}>Clear active local library</B>
   </>}
   <B label="Cancel optional portable clearing" disabled={working} on={resetClear}>Keep local data</B>
  </div>}
  {working&&<div role="status" aria-live="polite"><p>{status?.phase??'Working…'}</p>
   {stats&&<><p>{formatBytes(stats.archiveBytes)} {status?.totalBytes?'of '+formatBytes(status.totalBytes)+' read':'processed'} · {records}{status?.totalRecords!==undefined?' / '+status.totalRecords:''} records and assets · {formatBytes(stats.mediaBytes)} media</p>
    {status?.totalBytes!==undefined?<progress aria-label="Backup file read progress" value={Math.min(stats.archiveBytes,status.totalBytes)} max={Math.max(1,status.totalBytes)}/>:status?.totalMediaBytes?<progress aria-label="Backup media progress" value={Math.min(stats.mediaBytes,status.totalMediaBytes)} max={status.totalMediaBytes}/>:status?.totalRecords!==undefined?<progress aria-label="Backup item progress" value={Math.min(records,status.totalRecords)} max={Math.max(1,status.totalRecords)}/>:null}</>}
   <B label="Cancel backup operation" on={()=>controller.current?.abort()}>Cancel operation</B>
  </div>}
  {candidate&&<div className="backup-receipt">
   <p><strong>Backup verified.</strong> {candidate.report.counts.entries} items, {candidate.report.counts.assets} attachments ({formatBytes(candidate.report.mediaBytes)}). Nothing in your current library has been replaced.</p>
   <p>Opening this verified library switches your workspace. The previous library remains stored and can be reopened below.</p>
   <label>Type REPLACE to confirm<input aria-label="Confirm verified backup replacement" value={confirm} onChange={e=>setConfirm(e.target.value)} placeholder="REPLACE" autoComplete="off" disabled={working}/></label>
   <div className="row flex-wrap"><B label="Replace with verified backup" cls="danger" disabled={working||confirm!=='REPLACE'} on={replace}>Replace with verified backup</B><B label="Discard verified backup" disabled={working} on={discard}>Discard staging</B></div>
  </div>}
  {error&&<p role="alert">{error}</p>}{success&&<p role="status">{success}</p>}
  <TemporaryBackupDownloads disabled={blocked} refresh={refresh} onChange={()=>setRefresh(v=>v+1)}/>
  <PortableStorageStatus refresh={refresh} last={lastBackup}/>
  <LibraryRecovery disabled={blocked} refresh={refresh}/>
 </section>
}
