import {CloudSyncPanel} from '../cloud/cloud-sync-panel'
 import {beginOperationProgress,reportPortableProgress,type OperationKind} from '../shared/operation-progress'
import {PORTABLE_IMPORT_ACCEPT} from './portable-name'
import React,{useEffect,useRef,useState} from 'react'
import {Download,Upload,HardDrive,Clock3,FolderOpen,Archive,ShieldCheck,Trash2,Database,CheckCircle2,AlertCircle,type LucideIcon} from 'lucide-react'
import {B,pick,modal} from '../shared/common'
import {choosePortableDestination,exportPortable,preparePortableImport,confirmPortableReplace,supportsDirectSave,readLastPortableBackup,type LastPortableBackup,type BackupProgress,type PreparedPortable,verifyPortableClearFile,clearAfterPortableExport,invalidatePortableClearReceipt,type PortableClearReceipt,type VerifiedPortableClear} from './portable-backup'
import {discoverRetainedLibraries,currentSelection,selectionRaw,describeLibrary,DEFAULT_LIBRARY,type LibraryDescription} from '../storage/library-pointer'
import {openRetainedLibrary,recoverLibraryAtStartup,deleteRetainedLibrary,toast} from '../storage/store'
import {flushAll} from '../shared/editor/drafts'
import {opfsPotentiallyAvailable,listTemporaryBackups,offerTemporaryDownload,removeTemporaryBackup,storageOverview,persistentRequestAvailable,requestPersistentStorage,type TemporaryBackup,type StorageOverview} from './opfs-download'
const formatBytes=(n:number)=>n<1024?Math.round(n)+' bytes':n<1024**2?(n/1024).toFixed(1)+' KiB':n<1024**3?(n/1024**2).toFixed(1)+' MiB':(n/1024**3).toFixed(2)+' GiB'
const textError=(e:unknown)=>e instanceof Error?e.message:'Unable to complete backup operation.'
function SettingIcon({icon:Icon,tone}:{icon:LucideIcon;tone:string}){
 return <span aria-hidden="true" className={'backup-setting-icon backup-icon-'+tone}><Icon/></span>
}
function DeleteWaitingNotice({subscribe}:{subscribe:(callback:()=>void)=>void}){
 const [waiting,setWaiting]=useState(false)
 useEffect(()=>{subscribe(()=>setWaiting(true));return()=>subscribe(()=>{})},[subscribe])
 return waiting?<p role="status">Deletion is waiting for another open browser tab. Close other Study Desktop tabs and do not reopen this library while deletion is pending.</p>:null
}
function GroupHeading({icon,tone,children}:{icon:LucideIcon;tone:string;children:React.ReactNode}){
 return <header className="backup-group-heading"><SettingIcon icon={icon} tone={tone}/><h3>{children}</h3></header>
}
function useLibraryChoices(startup:boolean,refresh=0){
 const [list,setList]=useState<LibraryDescription[]>([]),[loading,setLoading]=useState(true),[selection,setSelection]=useState<{raw:string|null}|null>(null),[failure,setFailure]=useState(''),[descriptionFailures,setDescriptionFailures]=useState(0)
 useEffect(()=>{let alive=true;setLoading(true);setSelection(null);setFailure('');setDescriptionFailures(0)
  void (async()=>{
   let active:string|undefined,expected:{raw:string|null}|null=null
   if(!startup)try{const raw=selectionRaw();active=currentSelection().active.name;if(selectionRaw()===raw)expected={raw}}catch{/* recovery mode: deletion unavailable */}
   const unavailable=new Set<string>()
   const refs=await discoverRetainedLibraries(name=>{if(name!==active)unavailable.add(name)})
   const choices=await Promise.all(refs.filter(r=>r.name!==active).map(r=>describeLibrary(r).catch(()=>null)))
   if(alive){
    setList(choices.filter((r):r is LibraryDescription=>r!==null))
    setDescriptionFailures(unavailable.size+choices.filter(r=>r===null).length)
    if(expected&&selectionRaw()===expected.raw)setSelection(expected)
   }
  })().catch(e=>{if(alive){setList([]);setFailure(textError(e))}}).finally(()=>{if(alive)setLoading(false)})
  return()=>{alive=false}
 },[startup,refresh])
 return {list,loading,selection,failure,descriptionFailures}
}
function libraryName(x:LibraryDescription,i:number){return x.ref.name===DEFAULT_LIBRARY?'Original local library':'Verified retained library '+(i+1)}
function choiceLabel(x:LibraryDescription,i:number){return libraryName(x,i)+' · '+x.entries+' items'+(x.createdAt?' · '+new Date(x.createdAt).toLocaleString():'')}
export function LibraryRecovery({startup=false,disabled=false,refresh=0,onBusy,onChange}:{startup?:boolean;disabled?:boolean;refresh?:number;onBusy?:(busy:boolean)=>void;onChange?:()=>void}){
 const [revision,setRevision]=useState(0),{list,loading,selection,failure,descriptionFailures}=useLibraryChoices(startup,refresh+revision),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[error,setError]=useState('')
 const busyRef=useRef(false)
 const markBusy=(value:boolean)=>{busyRef.current=value;setBusy(value);onBusy?.(value)}
 const recover=(chosen:LibraryDescription,index:number)=>{
  if(busyRef.current||disabled)return
  modal('Open retained library?',<p>Open {choiceLabel(chosen,index)}. Your other libraries remain stored; no library is erased.</p>,'Open library',async()=>{
   markBusy(true);setMessage('');setError('')
   try{
    if(startup)await recoverLibraryAtStartup(chosen.ref.name)
    else {await flushAll();await openRetainedLibrary(chosen.ref.name)}
    location.reload()
   }catch(e){const msg=textError(e);setError(msg);throw Error(msg)}finally{markBusy(false)}
  })
 }
 const remove=(chosen:LibraryDescription,index:number)=>{
  if(startup||!selection||busyRef.current||disabled)return
  const target=Object.freeze({...chosen.ref}),expected=selection.raw,label=libraryName(chosen,index)
  let waitingNotice=()=>{}
  const subscribe=(callback:()=>void)=>{waitingNotice=callback}
  modal('Delete retained library permanently?',<>
   <p><strong>{choiceLabel(chosen,index)}</strong></p><p>This permanently deletes this inactive library and its stored data. It cannot be undone. Export a backup first if you may need it again.</p><p>Your active library and other retained libraries will not be deleted.</p><DeleteWaitingNotice subscribe={subscribe}/>
  </>,'Delete library',async()=>{
   markBusy(true);setError('');setMessage('Deleting '+label+'…')
   try{await deleteRetainedLibrary(target,expected,()=>waitingNotice());setRevision(v=>v+1);onChange?.();setMessage(label+' deleted. Your active library was not changed.')}
   catch(e){setError(textError(e));setMessage('');throw e}finally{markBusy(false)}
  },true)
 }
 return <section className="backup-receipt backup-settings-card backup-retained" aria-label="Retained libraries">
 <GroupHeading icon={Database} tone="library">Retained libraries</GroupHeading>
 <p className="muted">Previous verified libraries remain available until you explicitly remove them. Open a library to use it or export its backup.</p>
 {loading?<p role="status">Looking for retained local libraries…</p>:<>
 {(failure||descriptionFailures>0)&&<><p role="alert">{failure?'Retained library listing unavailable. '+failure:descriptionFailures+' verified retained '+(descriptionFailures===1?'library is':'libraries are')+' temporarily unavailable. '+(list.length?'Available verified libraries are shown below.':'Unable to read their details.')}</p><B label="Retry retained library listing" disabled={disabled||busy} on={()=>setRevision(v=>v+1)}>Retry</B></>}
 {!list.length?(failure||descriptionFailures>0?null:<p className="backup-empty">No retained libraries.</p>):<div className="backup-list">
 {list.map((chosen,index)=><div className="backup-list-row" key={chosen.ref.name} data-library-key={chosen.ref.name}>
  <SettingIcon icon={FolderOpen} tone="library"/><div className="backup-row-copy"><strong>{libraryName(chosen,index)}</strong><small>{chosen.entries} items{chosen.createdAt?' · '+new Date(chosen.createdAt).toLocaleString():''}</small></div>
  <div className="backup-row-actions"><B label={'Open '+libraryName(chosen,index)} disabled={disabled||busy} on={()=>recover(chosen,index)}>Open</B>
  {!startup&&selection&&<B label={'Delete '+libraryName(chosen,index)} cls="backup-delete-action" disabled={disabled||busy} on={()=>remove(chosen,index)}><Trash2/> Delete</B>}</div>
 </div>)}</div>}</>}
 {list.length>0&&<p className="muted">Per-library disk usage is unavailable in this browser. Device storage estimates include retained libraries and cached assets.</p>}
 {message&&<p role="status">{message}</p>}{error&&<p role="alert">{error}</p>}
 </section>
}
function TemporaryBackupDownloads({disabled,refresh,onChange}:{disabled:boolean;refresh:number;onChange:()=>void}){
 const [items,setItems]=useState<TemporaryBackup[]>([]),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[error,setError]=useState(''),[listError,setListError]=useState(''),[retryRevision,setRetryRevision]=useState(0)
 useEffect(()=>{let alive=true;setLoading(true);setListError('')
  void listTemporaryBackups().then(value=>{if(alive){setItems(value);setError('')}}).catch(e=>{if(alive)setListError(textError(e))}).finally(()=>{if(alive)setLoading(false)})
  return()=>{alive=false}
 },[refresh,retryRevision])
 if(!opfsPotentiallyAvailable()&&!items.length&&!error&&!listError)return null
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
 return <section className="backup-receipt backup-settings-card">
  <GroupHeading icon={Archive} tone="download">Temporary backup downloads</GroupHeading>
  <p className="muted">Large temporary files are kept in this browser until you explicitly remove them. Save and confirm your downloaded file first.</p>
  {loading?<p role="status">Checking temporary backups…</p>:listError?<><p role="alert">Temporary backup listing unavailable. {listError}</p><B label="Retry temporary backup listing" disabled={busy||disabled} on={()=>setRetryRevision(v=>v+1)}>Retry</B></>:!items.length?<p className="backup-empty">No temporary backup copies.</p>:<div className="backup-list">{items.map(item=><div className="backup-list-row" key={item.id} aria-label={item.displayName}>
   <SettingIcon icon={Archive} tone="download"/><div className="backup-row-copy"><strong>{item.ready?item.displayName:'Incomplete temporary backup'}</strong>
   <small>{formatBytes(item.bytes)}{item.createdAt?' · '+new Date(item.createdAt).toLocaleString():''}{item.ready?' · Ready to download':' · Not a completed backup'}</small></div>
   <div className="backup-row-actions">{item.ready&&<B label="Download temporary backup again" disabled={busy||disabled} on={()=>void offer(item)}><Download/> Download again</B>}
    <B label={item.ready?'Remove temporary backup':'Remove incomplete temporary backup'} disabled={busy||disabled} on={()=>remove(item)} cls="backup-delete-action"><Trash2/> Remove</B></div>
  </div>)}</div>}
  {error&&<p role="alert">{error}</p>}{message&&<p role="status">{message}</p>}
 </section>
}
function compressionReceipt(last:LastPortableBackup){
 if(!last.rawBytes)return null
 const difference=last.rawBytes-last.bytes
 if(!difference)return 'Same size as raw payload'
 const percentage=Math.abs(difference)*100/last.rawBytes
 return (percentage<.1?'<0.1':percentage.toFixed(1))+'% '+(difference>0?'smaller':'larger')+' than raw payload'
}
function PortableStorageStatus({refresh,last}:{refresh:number;last:LastPortableBackup|null}){
 const [info,setInfo]=useState<StorageOverview|null>(null),[message,setMessage]=useState(''),[busy,setBusy]=useState(false)
 useEffect(()=>{let alive=true;void storageOverview().then(value=>{if(alive)setInfo(value)});return()=>{alive=false}},[refresh])
 const persist=async()=>{setBusy(true);setMessage('');try{const result=await requestPersistentStorage();setMessage(result===true?'Browser reports persistent storage is granted. Backups are still important.':result===false?'Persistent storage was not granted. Keep downloaded backups.':'Persistent storage requests are unavailable here.');setInfo(await storageOverview())}catch(e){setMessage(textError(e))}finally{setBusy(false)}}
 const known=info?.quota!==undefined&&info.usage!==undefined&&info.quota>0&&info.usage>=0
 const used=known?info!.usage!:0,quota=known?info!.quota!:0,available=known?Math.max(0,quota-used):undefined
 return <section className="backup-receipt backup-settings-card backup-storage" aria-label="Device storage and last backup">
  <GroupHeading icon={HardDrive} tone="storage">Device storage</GroupHeading>
  {known?<div className="backup-storage-meter">
   <div className="backup-storage-total"><strong>{formatBytes(used)}</strong><span>of {formatBytes(quota)} used</span></div>
   <progress aria-label="Estimated site storage usage" max={quota} value={Math.min(used,quota)}/>
   <div className="backup-storage-labels"><span><i/> Estimated site storage</span><span>{formatBytes(available!)} available</span></div>
   <small>Browser estimate for this site, including cached assets and retained libraries.</small>
  </div>:<p className="muted">{!info?'Checking device storage…':'Device storage estimate unavailable.'}</p>}
  <div className="backup-list-row backup-persistence"><SettingIcon icon={ShieldCheck} tone="shield"/><div className="backup-row-copy"><strong>Persistent storage</strong><small>{info?.persistent===true?'Granted by browser.':info?.persistent===false?'Not granted. Keep downloaded backups.':'Status unavailable.'}</small></div>
   {persistentRequestAvailable()&&info?.persistent!==true&&<div className="backup-row-actions"><B label="Request persistent storage" disabled={busy} on={()=>void persist()}>Request</B></div>}</div>
  {message&&<p role="status">{message}</p>}
  <div className="backup-list-row"><SettingIcon icon={Clock3} tone="history"/><div className="backup-row-copy"><strong>Last portable backup prepared</strong>
   {last?<><span>{last.name}</span><small>{formatBytes(last.bytes)} · {new Date(last.preparedAt).toLocaleString()} · {last.mode==='direct'?'Direct file saved':last.mode==='opfs'?(last.downloadOffered?'Temporary file prepared; download offered':'Temporary file prepared; download not confirmed'):'Download offered (save not confirmed)'}</small>
   {last.rawBytes?<><small>Original data payload: {last.rawBytes.toLocaleString()} bytes</small><small>Prepared archive: {last.bytes.toLocaleString()} bytes · {compressionReceipt(last)}.</small><small>Archive includes format overhead; raw payload is not disk usage.</small></>:<small>Original payload size not recorded for this older backup.</small>}</>:<small>No portable backup preparation recorded yet.</small>}</div></div>
 </section>
}
export function PortableBackupPanel({disabled,onBusy}:{disabled:boolean;onBusy:(blocked:boolean)=>void}){
 const mounted=useRef(true),controller=useRef<AbortController|null>(null),candidateRef=useRef<PreparedPortable|null>(null),block=useRef(onBusy);block.current=onBusy
 const [candidate,setCandidate]=useState<PreparedPortable|null>(null),[working,setWorking]=useState(false),[confirm,setConfirm]=useState(''),[status,setStatus]=useState<BackupProgress|null>(null),[error,setError]=useState(''),[success,setSuccess]=useState(''),[refresh,setRefresh]=useState(0),[lastBackup,setLastBackup]=useState<LastPortableBackup|null>(()=>readLastPortableBackup())
 const [libraryBusy,setLibraryBusy]=useState(false)
 const onLibraryBusy=(busy:boolean)=>{setLibraryBusy(busy);block.current(busy||!!controller.current||!!candidateRef.current)}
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
 const blocked=disabled||working||candidate!==null||libraryBusy
 const measured=status?.totalBytes&&status.totalBytes>0&&stats?{label:'Backup file read progress',phase:'File read',value:Math.min(stats.archiveBytes,status.totalBytes),max:status.totalBytes}:status?.totalMediaBytes&&status.totalMediaBytes>0&&stats&&stats.mediaBytes>0?{label:'Backup media progress',phase:'Media',value:Math.min(stats.mediaBytes,status.totalMediaBytes),max:status.totalMediaBytes}:status?.totalRecords&&status.totalRecords>0&&stats?{label:'Backup item progress',phase:'Records',value:Math.min(records,status.totalRecords),max:status.totalRecords}:null
 return <section className="backup-receipt portable-backup-settings">
  <CloudSyncPanel defaultClientId={(globalThis as {__STUDY_DESKTOP_GOOGLE_CLIENT_ID__?:string}).__STUDY_DESKTOP_GOOGLE_CLIENT_ID__??''}/>
  <PortableStorageStatus refresh={refresh} last={lastBackup}/>
  <section className="backup-settings-card" aria-label="Portable backup operations">
   <GroupHeading icon={Archive} tone="download">Portable Study Desktop backup (.dc)</GroupHeading>
   <p className="muted">.dc includes saved study files, the selected theme and wallpaper, and custom images. Device display controls and window geometry stay local.</p>
   <div className="backup-list">
    <div className="backup-list-row"><SettingIcon icon={Download} tone="download"/><div className="backup-row-copy"><strong>Export backup</strong><small>Save a copy of your current learning library.</small></div><div className="backup-row-actions"><B label="Export Study Desktop backup" cls="primary" disabled={blocked} on={startExport}>Export .dc</B></div></div>
    <div className="backup-list-row"><SettingIcon icon={Upload} tone="restore"/><div className="backup-row-copy"><strong>Restore backup</strong><small>Verify before replacing. Restore the archive’s theme and wallpaper; keep this device’s controls.</small></div><div className="backup-row-actions"><B label="Import Study Desktop backup" disabled={blocked} on={startImport}>Import .dc</B></div></div>
   </div>
   <small className="backup-capability">{supportsDirectSave()?'Direct file save is available. Large backups stream to a single file.':!opfsPotentiallyAvailable()?'This browser uses a memory download compatibility mode limited to 64 MiB. Use a browser with direct or temporary file writing for larger backups.':'This browser may use temporary device storage for large backups. If a writable temporary file is unavailable, memory downloads are limited to 64 MiB.'}</small>
   {working&&<div className="backup-operation-status" role="status" aria-live="polite">
    <div className="backup-operation-title"><strong>{status?.phase??'Working…'}</strong>{measured&&<span>{measured.phase} {Math.floor(measured.value/measured.max*100)}%</span>}</div>
    {measured?<progress aria-label={measured.label} value={measured.value} max={measured.max}/>:<progress aria-label="Backup operation progress"/>}
    {stats&&<small>{formatBytes(stats.archiveBytes)} {status?.totalBytes?'of '+formatBytes(status.totalBytes)+' read':'processed'} · {records}{status?.totalRecords!==undefined?' / '+status.totalRecords:''} records and assets · {formatBytes(stats.mediaBytes)} media</small>}
    <B label="Cancel backup operation" on={()=>controller.current?.abort()}>Cancel operation</B>
   </div>}
   {candidate&&<div className="backup-confirmation">
    <div className="backup-inline-heading"><CheckCircle2/><strong>Backup verified.</strong></div><p>{candidate.report.counts.entries} items, {candidate.report.counts.assets} attachments ({formatBytes(candidate.report.mediaBytes)}). Nothing in your current library has been replaced.</p>
    <p>Opening this verified library switches your workspace and restores its theme and wallpaper, keeping this device’s controls. The previous library remains stored and can be reopened below.</p>
    <label>Type REPLACE to confirm<input aria-label="Confirm verified backup replacement" value={confirm} onChange={e=>setConfirm(e.target.value)} placeholder="REPLACE" autoComplete="off" disabled={working}/></label>
    <div className="row flex-wrap"><B label="Replace with verified backup" cls="danger" disabled={working||confirm!=='REPLACE'} on={replace}>Replace with verified backup</B><B label="Discard verified backup" disabled={working} on={discard}>Discard staging</B></div>
   </div>}
   {error&&<p className="backup-error" role="alert">{error}</p>}{success&&<p className="backup-success" role="status">{success}</p>}
  </section>
  <LibraryRecovery disabled={disabled||working||candidate!==null} refresh={refresh} onBusy={onLibraryBusy} onChange={()=>setRefresh(v=>v+1)}/>
  <TemporaryBackupDownloads disabled={blocked} refresh={refresh} onChange={()=>setRefresh(v=>v+1)}/>
  <section className="backup-settings-card backup-optional-clear" aria-label="Optional local data clearing">
   <GroupHeading icon={AlertCircle} tone="warning">Optional local data clearing</GroupHeading>
   <p className="muted">No automatic deletion. Clearing is available only after an exported backup is independently verified.</p>
   <label className="row backup-clear-choice"><input type="checkbox" checked={offerClear} disabled={blocked} onChange={e=>{setOfferClear(e.target.checked);if(!e.target.checked)resetClear()}}/> Offer to clear active local data after a verified export</label>
   {clearReceipt&&<div className="backup-confirmation">
    <p><strong>Optional clearing is not automatic.</strong> Save the exported .dc file outside this app, then reselect that saved file to verify before clearing this active library. Retained other libraries remain unchanged.</p>
    {!clearProof?<B label="Verify saved portable backup for clearing" disabled={blocked} on={verifyClear}>Verify saved .dc file</B>:<>
     <p>Saved file verified: {clearProof.entries} items and {clearProof.assets} attachments. Clearing removes the active local library contents. Keep your saved file to restore them. Changes since export prevent clearing.</p>
     <label>Type CLEAR to confirm<input aria-label="Confirm portable backup clearing" value={clearConfirm} onChange={e=>setClearConfirm(e.target.value)} autoComplete="off" disabled={working}/></label>
     <B label="Clear verified active local library" cls="danger" disabled={blocked||clearConfirm!=='CLEAR'} on={confirmClear}>Clear active local library</B>
    </>}
    <B label="Cancel optional portable clearing" disabled={working} on={resetClear}>Keep local data</B>
   </div>}
  </section>
 </section>
}
