import {CloudSyncPanel} from '../cloud/cloud-sync-panel'
import {VersionHistoryPanel} from '../desktop/version-history-panel'
import {mergeSavedWorkspacesIntoActive} from '../cloud/google-drive-sync'
import {beginOperationProgress,reportPortableProgress,type OperationKind} from '../shared/operation-progress'
import {PORTABLE_IMPORT_ACCEPT} from './portable-name'
import React,{useEffect,useRef,useState} from 'react'
import {Download,Upload,HardDrive,Clock3,FolderOpen,Archive,ShieldCheck,Trash2,Database,CheckCircle2,AlertCircle,Eye,GitMerge,FileText,Layers,type LucideIcon} from 'lucide-react'
import {B,pick,modal} from '../shared/common'
import {choosePortableDestination,exportPortable,preparePortableImport,confirmPortableReplace,supportsDirectSave,readLastPortableBackup,type LastPortableBackup,type BackupProgress,type PreparedPortable,verifyPortableClearFile,clearAfterPortableExport,invalidatePortableClearReceipt,type PortableClearReceipt,type VerifiedPortableClear} from './portable-backup'
import {discoverRetainedLibraries,currentSelection,selectionRaw,describeLibrary,DEFAULT_LIBRARY,type LibraryDescription} from '../storage/library-pointer'
import {openRetainedLibrary,recoverLibraryAtStartup,deleteRetainedLibrary,deleteRetainedLibraryAtStartup,toast} from '../storage/store'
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
 return waiting?<p role="status">Waiting for another open Study Desktop tab to close. Please close other Study Desktop tabs and do not reopen this workspace while deletion is in progress.</p>:null
}
function GroupHeading({icon,tone,children}:{icon:LucideIcon;tone:string;children:React.ReactNode}){
 return <header className="backup-group-heading"><SettingIcon icon={icon} tone={tone}/><h3>{children}</h3></header>
}
function useLibraryChoices(startup:boolean,refresh=0){
 const [list,setList]=useState<LibraryDescription[]>([]),[loading,setLoading]=useState(true),[selection,setSelection]=useState<{raw:string|null}|null>(null),[failure,setFailure]=useState(''),[descriptionFailures,setDescriptionFailures]=useState(0)
 useEffect(()=>{let alive=true;setLoading(true);setSelection(null);setFailure('');setDescriptionFailures(0)
  void (async()=>{
   let active:string|undefined,expected:{raw:string|null}|null=null
   if(!startup)try{const raw=selectionRaw();active=currentSelection().active.name;if(selectionRaw()===raw)expected={raw}}catch{/* recovery mode: selection unreadable */}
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
export function workspaceDisplayName(x:LibraryDescription,i:number){
 return x.ref.name===DEFAULT_LIBRARY?'Main Browser Data':'Saved Workspace '+(i+1)
}
export function workspaceHintLine(x:LibraryDescription){
 const ts=x.lastUpdatedAt??x.createdAt
 const timePart=ts?' · '+new Date(ts).toLocaleString():''
 if(x.entries===0)return 'Empty workspace (0 items) · Safe to delete'+timePart
 if(x.folderNames.length>0){
  const shown=x.folderNames.slice(0,3).join(', ')
  const extra=x.folderNames.length>3?' (+'+(x.folderNames.length-3)+' more)':''
  return 'Folders: '+shown+extra+' · '+x.entries+' items'+timePart
 }
 if(x.sampleTitles.length>0){
  const shown=x.sampleTitles.slice(0,3).join(', ')
  const extra=x.sampleTitles.length>3?' (+'+(x.sampleTitles.length-3)+' more)':''
  return 'Items: '+shown+extra+' · '+x.entries+' items'+timePart
 }
 return x.entries+' items'+timePart
}
function choiceLabel(x:LibraryDescription,i:number){
 return workspaceDisplayName(x,i)+' · '+workspaceHintLine(x)
}
export function LibraryRecovery({startup=false,disabled=false,refresh=0,onBusy,onChange}:{startup?:boolean;disabled?:boolean;refresh?:number;onBusy?:(busy:boolean)=>void;onChange?:()=>void}){
 const [revision,setRevision]=useState(0),{list,loading,selection,failure,descriptionFailures}=useLibraryChoices(startup,refresh+revision),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[error,setError]=useState(''),[previewKey,setPreviewKey]=useState<string|null>(null)
 const busyRef=useRef(false)
 const markBusy=(value:boolean)=>{busyRef.current=value;setBusy(value);onBusy?.(value)}
 const nonEmptyWorkspaces=list.filter(x=>x.entries>0)
 const emptyWorkspaces=list.filter(x=>x.entries===0)
 const recover=(chosen:LibraryDescription,index:number)=>{
  if(busyRef.current||disabled)return
  const label=workspaceDisplayName(chosen,index)
  modal('Open saved workspace?',<p>Open <strong>{choiceLabel(chosen,index)}</strong>. Your other saved workspaces will stay safe — nothing will be deleted.</p>,'Open workspace',async()=>{
   markBusy(true);setMessage('');setError('')
   try{
    if(startup)await recoverLibraryAtStartup(chosen.ref.name)
    else {await flushAll();await openRetainedLibrary(chosen.ref.name)}
    try{sessionStorage.setItem('study-desktop-auto-unlock-v1','1')}catch{}
    location.reload()
   }catch(e){const msg=textError(e);setError(msg);throw Error(msg)}finally{markBusy(false)}
  })
 }
 const remove=(chosen:LibraryDescription,index:number)=>{
  if(busyRef.current||disabled)return
  if(!startup&&!selection)return
  const target=Object.freeze({...chosen.ref}),expected=selection?.raw??null,label=workspaceDisplayName(chosen,index)
  let waitingNotice=()=>{}
  const subscribe=(callback:()=>void)=>{waitingNotice=callback}
  modal('Delete saved workspace permanently?',<>
   <p><strong>{choiceLabel(chosen,index)}</strong></p>
   {chosen.entries===0
    ?<p>This saved workspace is empty (0 items) and can be deleted safely.</p>
    :<p>This permanently deletes this old workspace and its saved data. Export an offline backup (.dc) first if you might need it later.</p>}
   <p>Your current active workspace and other saved workspaces will not be touched.</p>
   <DeleteWaitingNotice subscribe={subscribe}/>
  </>,'Delete workspace',async()=>{
   markBusy(true);setError('');setMessage('Deleting '+label+'…')
   try{
    if(startup)await deleteRetainedLibraryAtStartup(target,()=>waitingNotice())
    else await deleteRetainedLibrary(target,expected,()=>waitingNotice())
    setPreviewKey(k=>k===chosen.ref.name?null:k)
    setRevision(v=>v+1);onChange?.()
    setMessage(label+' deleted. Your current workspace was not changed.')
   }catch(e){setError(textError(e));setMessage('');throw e}finally{markBusy(false)}
  },true)
 }
 const mergeAll=()=>{
  if(startup||busyRef.current||disabled||!nonEmptyWorkspaces.length)return
  modal('Merge all saved workspaces?',<>
   <p>This will combine all folders, notes, flashcards, images, and progress from <strong>{nonEmptyWorkspaces.length} saved {nonEmptyWorkspaces.length===1?'workspace':'workspaces'}</strong> into your current desktop.</p>
   <p>Nothing will be deleted or overwritten. If a folder or note has the same name, both versions are kept safely (marked with <code>(Browser)</code>).</p>
   <p>Your old workspaces will stay listed below until you choose to delete them.</p>
  </>,'Merge All Data',async()=>{
   markBusy(true);setError('');setMessage('Merging saved workspaces…')
   try{
    const summary=await mergeSavedWorkspacesIntoActive(nonEmptyWorkspaces.map(x=>x.ref.name),msg=>setMessage(msg))
    const added=summary.insertedEntries+summary.conflictCopies
    setMessage(`Merged ${added} item${added===1?'':'s'} (${summary.conflictCopies} conflict ${summary.conflictCopies===1?'copy':'copies'}, ${summary.insertedAssets} attachment${summary.insertedAssets===1?'':'s'}) into your current workspace. Reloading…`)
    onChange?.()
    try{sessionStorage.setItem('study-desktop-auto-unlock-v1','1')}catch{}
    setTimeout(()=>location.reload(),700)
   }catch(e){setError(textError(e));setMessage('');throw e}finally{markBusy(false)}
  })
 }
 const cleanEmpty=()=>{
  if(busyRef.current||disabled||!emptyWorkspaces.length)return
  if(!startup&&!selection)return
  const targets=emptyWorkspaces.map(x=>Object.freeze({...x.ref})),expected=selection?.raw??null
  let waitingNotice=()=>{}
  const subscribe=(callback:()=>void)=>{waitingNotice=callback}
  modal('Clean empty saved workspaces?',<>
   <p>Permanently remove <strong>{targets.length} empty saved {targets.length===1?'workspace':'workspaces'}</strong> (0 items each)?</p>
   <p>Your current active workspace and all non-empty saved workspaces will not be touched.</p>
   <DeleteWaitingNotice subscribe={subscribe}/>
  </>,'Clean Empty',async()=>{
   markBusy(true);setError('');setMessage('Cleaning empty saved workspaces…')
   try{
    let deleted=0
    for(const target of targets){
     if(startup)await deleteRetainedLibraryAtStartup(target,()=>waitingNotice())
     else await deleteRetainedLibrary(target,expected,()=>waitingNotice())
     deleted++
    }
    setPreviewKey(k=>targets.some(t=>t.name===k)?null:k)
    setRevision(v=>v+1);onChange?.()
    setMessage(`Removed ${deleted} empty saved ${deleted===1?'workspace':'workspaces'}. Your current workspace was not changed.`)
   }catch(e){setError(textError(e));setMessage('');throw e}finally{markBusy(false)}
  },true)
 }
 return <section className="backup-receipt backup-settings-card backup-retained" aria-label="Saved Workspaces (Old Data)">
 <div className="backup-heading-row">
  <GroupHeading icon={Database} tone="library">Saved Workspaces (Old Data)</GroupHeading>
  <div className="backup-heading-actions">
   {(startup||Boolean(selection))&&emptyWorkspaces.length>0&&<B label="Clean empty saved workspaces" cls="backup-delete-action" disabled={disabled||busy} on={cleanEmpty}><Trash2/> Clean Empty ({emptyWorkspaces.length})</B>}
   {!startup&&nonEmptyWorkspaces.length>0&&<B label="Merge all saved workspaces into current desktop" cls="primary" disabled={disabled||busy} on={mergeAll}><GitMerge/> Merge All Data</B>}
  </div>
 </div>
 <p className="muted">Your older saved data stays safely stored here until you delete it. Check the folder names below to see what is inside, preview items, open a workspace, or merge everything into your current desktop.</p>
 {loading?<p role="status">Checking your saved workspaces…</p>:<>
 {(failure||descriptionFailures>0)&&<><p role="alert">{failure?'Could not load saved workspaces. '+failure:descriptionFailures+' saved '+(descriptionFailures===1?'workspace is':'workspaces are')+' temporarily unavailable. '+(list.length?'Available saved workspaces are shown below.':'Unable to read their details right now.')}</p><B label="Retry saved workspace listing" disabled={disabled||busy} on={()=>setRevision(v=>v+1)}>Retry</B></>}
 {!list.length?(failure||descriptionFailures>0?null:<p className="backup-empty">No old saved workspaces.</p>):<div className="backup-list">
 {list.map((chosen,index)=>{
  const label=workspaceDisplayName(chosen,index)
  const isPreviewOpen=previewKey===chosen.ref.name
  const canDelete=startup||Boolean(selection)
  return <div className="backup-workspace-item" key={chosen.ref.name} data-library-key={chosen.ref.name}>
   <div className="backup-list-row">
    <SettingIcon icon={FolderOpen} tone="library"/>
    <div className="backup-row-copy">
     <strong>{label}</strong>
     <small>{workspaceHintLine(chosen)}</small>
    </div>
    <div className="backup-row-actions">
     <B label={(isPreviewOpen?'Hide preview for ':'Preview ')+label} disabled={disabled||busy} on={()=>setPreviewKey(isPreviewOpen?null:chosen.ref.name)}><Eye/> {isPreviewOpen?'Hide':'Preview'}</B>
     <B label={'Open '+label} disabled={disabled||busy} on={()=>recover(chosen,index)}>Open</B>
     {canDelete&&<B label={'Delete '+label} cls="backup-delete-action" disabled={disabled||busy} on={()=>remove(chosen,index)}><Trash2/> Delete</B>}
    </div>
   </div>
   {isPreviewOpen&&<div className="backup-workspace-preview" role="region" aria-label={'Preview of '+label}>
    {chosen.entries===0
     ?<p className="muted">This workspace has 0 items. You can safely delete it to keep things clean.</p>
     :<>
      <div className="backup-preview-stats">
       <span><FolderOpen size={13}/> {chosen.folderCount} {chosen.folderCount===1?'folder':'folders'}</span>
       <span><FileText size={13}/> {chosen.noteCount} {chosen.noteCount===1?'note':'notes'}</span>
       <span><Layers size={13}/> {chosen.cardCount} {chosen.cardCount===1?'card':'cards'}</span>
      </div>
      {chosen.previewItems.length>0&&<ul className="backup-preview-list">
       {chosen.previewItems.map(item=><li key={item.id}><span className="backup-preview-badge">{item.type==='folder'?'Folder':'Item'}</span> {item.name}</li>)}
      </ul>}
     </>}
   </div>}
  </div>
 })}</div>}</>}
 {list.length>0&&<p className="muted">Individual workspace size isn’t shown by this browser. Total storage includes all saved workspaces and offline files.</p>}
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
  try{await offerTemporaryDownload(item.id);setMessage('Download started again. The temporary copy is still saved here.')}catch(e){setError(textError(e))}finally{setBusy(false)}
 }
 const remove=(item:TemporaryBackup)=>{
  const ready=item.ready
  modal(ready?'Remove temporary backup copy?':'Remove incomplete temporary backup?',<p>{ready?'Only this device’s temporary copy will be removed. Your current workspace and any separately saved download will stay safe. Make sure your downloaded file is saved first.':'This incomplete temporary file cannot be used as a backup. Your current workspace is not affected.'}</p>,'Remove temporary copy',async()=>{
   setBusy(true);setError('');setMessage('')
   try{await removeTemporaryBackup(item.id);onChange();setMessage('Temporary copy removed. Your workspace data was not changed.')}catch(e){setError(textError(e));throw e}finally{setBusy(false)}
  },true)
 }
 return <section className="backup-receipt backup-settings-card">
  <GroupHeading icon={Archive} tone="download">Temporary backup downloads</GroupHeading>
  <p className="muted">Large temporary backup files stay in this browser until you remove them. Save and check your downloaded file first.</p>
  {loading?<p role="status">Checking temporary backups…</p>:listError?<><p role="alert">Temporary backup list unavailable. {listError}</p><B label="Retry temporary backup listing" disabled={busy||disabled} on={()=>setRetryRevision(v=>v+1)}>Retry</B></>:!items.length?<p className="backup-empty">No temporary backup copies.</p>:<div className="backup-list">{items.map(item=><div className="backup-list-row" key={item.id} aria-label={item.displayName}>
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
 const persist=async()=>{setBusy(true);setMessage('');try{const result=await requestPersistentStorage();setMessage(result===true?'Persistent storage is granted by your browser. Keep regular backups as well.':result===false?'Persistent storage was not granted. Please keep downloaded backups.':'Persistent storage requests are unavailable in this browser.');setInfo(await storageOverview())}catch(e){setMessage(textError(e))}finally{setBusy(false)}}
 const known=info?.quota!==undefined&&info.usage!==undefined&&info.quota>0&&info.usage>=0
 const used=known?info!.usage!:0,quota=known?info!.quota!:0,available=known?Math.max(0,quota-used):undefined
 return <section className="backup-receipt backup-settings-card backup-storage" aria-label="Device storage and last backup">
  <GroupHeading icon={HardDrive} tone="storage">Device storage</GroupHeading>
  {known?<div className="backup-storage-meter">
   <div className="backup-storage-total"><strong>{formatBytes(used)}</strong><span>of {formatBytes(quota)} used</span></div>
   <progress aria-label="Estimated site storage usage" max={quota} value={Math.min(used,quota)}/>
   <div className="backup-storage-labels"><span><i/> Estimated site storage</span><span>{formatBytes(available!)} available</span></div>
   <small>Browser estimate for this site, including offline app files and saved workspaces.</small>
  </div>:<p className="muted">{!info?'Checking device storage…':'Device storage estimate unavailable.'}</p>}
  <div className="backup-list-row backup-persistence"><SettingIcon icon={ShieldCheck} tone="shield"/><div className="backup-row-copy"><strong>Persistent storage</strong><small>{info?.persistent===true?'Granted by browser.':info?.persistent===false?'Not granted. Keep downloaded backups.':'Status unavailable.'}</small></div>
   {persistentRequestAvailable()&&info?.persistent!==true&&<div className="backup-row-actions"><B label="Request persistent storage" disabled={busy} on={()=>void persist()}>Request</B></div>}</div>
  {message&&<p role="status">{message}</p>}
  <div className="backup-list-row"><SettingIcon icon={Clock3} tone="history"/><div className="backup-row-copy"><strong>Last offline backup saved</strong>
   {last?<><span>{last.name}</span><small>{formatBytes(last.bytes)} · {new Date(last.preparedAt).toLocaleString()} · {last.mode==='direct'?'Direct file saved':last.mode==='opfs'?(last.downloadOffered?'Temporary file ready; download started':'Temporary file ready; download not confirmed'):'Download started (save not confirmed)'}</small>
   {last.rawBytes?<><small>Original data size: {last.rawBytes.toLocaleString()} bytes</small><small>Saved backup file: {last.bytes.toLocaleString()} bytes · {compressionReceipt(last)}.</small></>:<small>Original data size not recorded for this older backup.</small>}</>:<small>No offline backup saved yet.</small>}</div></div>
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
  try{await action(c.signal,report,name=>island?.setFileName(name))}catch(e){if(mounted.current){if(!(e instanceof AggregateError)&&(c.signal.aborted||(e instanceof DOMException&&e.name==='AbortError')))setSuccess('Backup cancelled. Existing data was not changed.');else setError(textError(e))}}
  finally{
   island?.end()
   if(controller.current===c)controller.current=null
   if(mounted.current){setWorking(false);setStatus(null);block.current(!!candidateRef.current)}
  }
 }
 const startExport=()=>{if(candidateRef.current||disabled||working)return;resetClear();const requested=offerClear;void run('export',async (signal,report,name)=>{
  const destination=await choosePortableDestination();name(destination.name)
  const result=await exportPortable(destination,signal,report,requested)
  if(mounted.current){
   setLastBackup(result.last);setRefresh(v=>v+1)
   if(result.clearReceipt){receiptRef.current=result.clearReceipt;setClearReceipt(result.clearReceipt)}
   if(result.mode==='opfs')setSuccess('Temporary backup ready. '+(result.downloadOffered?'Download started; keep the temporary copy until your saved file is confirmed.':'Use Download again to save the copy.')+' '+result.name+' · '+formatBytes(result.report.archiveBytes))
   else setSuccess((result.direct?'Backup saved: ':'Backup ready. Save the downloaded file: ')+result.name+' · '+formatBytes(result.report.archiveBytes))
   if(result.offerError)setError(result.offerError+' The completed temporary file is still available below.')
  }
 })}
 const verifyClear=()=>{const receipt=receiptRef.current;if(!receipt||working||disabled)return;setClearProof(undefined);setClearConfirm('');pick(PORTABLE_IMPORT_ACCEPT,file=>run('import',async(signal,report,name)=>{
  name(file.name);const proof=await verifyPortableClearFile(file,receipt,signal,report)
  if(mounted.current&&!signal.aborted)setClearProof(proof)
 }))}
 const confirmClear=()=>{if(!clearProof||clearConfirm!=='CLEAR'||working||disabled)return;const proof=clearProof;void run('import',async(signal,report,name)=>{
  name(proof.name)
  try{await clearAfterPortableExport(proof,clearConfirm,signal,report);resetClear();setSuccess('Backup file verified; active local workspace cleared. Reopening…');location.reload()}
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
  setSuccess(prepared.stage.retainedForRecovery?'Verified backup saved in Old Data below. Your current workspace was not changed.':'Backup preview discarded. Your current workspace was not changed.')
 })}
 const replace=()=>{const prepared=candidateRef.current;if(!prepared||confirm!=='REPLACE')return;void run('import',async (signal,report)=>{
  report({phase:'Opening verified backup; keeping your previous data safe'})
  await confirmPortableReplace(prepared,signal)
  candidateRef.current=null;setCandidate(null);setSuccess('Backup opened. Your previous workspace is safely kept in Saved Workspaces. Reopening…')
  try{sessionStorage.setItem('study-desktop-auto-unlock-v1','1')}catch{}
  location.reload()
 })}
 const stats=status?.stats,records=stats?Object.values(stats.counts).reduce((a,b)=>a+b,0):0
 const blocked=disabled||working||candidate!==null||libraryBusy
 const measured=status?.totalBytes&&status.totalBytes>0&&stats?{label:'Backup file read progress',phase:'File read',value:Math.min(stats.archiveBytes,status.totalBytes),max:status.totalBytes}:status?.totalMediaBytes&&status.totalMediaBytes>0&&stats&&stats.mediaBytes>0?{label:'Backup media progress',phase:'Media',value:Math.min(stats.mediaBytes,status.totalMediaBytes),max:status.totalMediaBytes}:status?.totalRecords&&status.totalRecords>0&&stats?{label:'Backup item progress',phase:'Records',value:Math.min(records,status.totalRecords),max:status.totalRecords}:null
 return <section className="backup-receipt portable-backup-settings">
  <CloudSyncPanel defaultClientId={(globalThis as {__STUDY_DESKTOP_GOOGLE_CLIENT_ID__?:string}).__STUDY_DESKTOP_GOOGLE_CLIENT_ID__??''}/>
  <PortableStorageStatus refresh={refresh} last={lastBackup}/>
  <section className="backup-settings-card" aria-label="Offline Backup (.dc)">
   <GroupHeading icon={Archive} tone="download">Offline Backup (.dc)</GroupHeading>
   <p className="muted">.dc files save all your study folders, notes, flashcards, theme, wallpaper, and images. Device display settings stay local.</p>
   <div className="backup-list">
    <div className="backup-list-row"><SettingIcon icon={Download} tone="download"/><div className="backup-row-copy"><strong>Export backup</strong><small>Save a full copy of your current study data (.dc file).</small></div><div className="backup-row-actions"><B label="Export Study Desktop backup" cls="primary" disabled={blocked} on={startExport}>Export .dc</B></div></div>
    <div className="backup-list-row"><SettingIcon icon={Upload} tone="restore"/><div className="backup-row-copy"><strong>Restore backup</strong><small>Verify the file first before opening. Restores your study data, theme, and wallpaper.</small></div><div className="backup-row-actions"><B label="Import Study Desktop backup" disabled={blocked} on={startImport}>Import .dc</B></div></div>
   </div>
   <small className="backup-capability">{supportsDirectSave()?'Direct file save is available. Large backups stream directly to a single file.':!opfsPotentiallyAvailable()?'This browser uses memory download mode (up to 64 MiB). Use Chrome/Edge for larger backups.':'This browser uses temporary storage for large backups. If unavailable, memory downloads support up to 64 MiB.'}</small>
   {working&&<div className="backup-operation-status" role="status" aria-live="polite">
    <div className="backup-operation-title"><strong>{status?.phase??'Working…'}</strong>{measured&&<span>{measured.phase} {Math.floor(measured.value/measured.max*100)}%</span>}</div>
    {measured?<progress aria-label={measured.label} value={measured.value} max={measured.max}/>:<progress aria-label="Backup operation progress"/>}
    {stats&&<small>{formatBytes(stats.archiveBytes)} {status?.totalBytes?'of '+formatBytes(status.totalBytes)+' read':'processed'} · {records}{status?.totalRecords!==undefined?' / '+status.totalRecords:''} items and files · {formatBytes(stats.mediaBytes)} media</small>}
    <B label="Cancel backup operation" on={()=>controller.current?.abort()}>Cancel operation</B>
   </div>}
   {candidate&&<div className="backup-confirmation">
    <div className="backup-inline-heading"><CheckCircle2/><strong>Backup file verified.</strong></div><p>{candidate.report.counts.entries} items, {candidate.report.counts.assets} attachments ({formatBytes(candidate.report.mediaBytes)}). Nothing in your current workspace has been changed yet.</p>
    <p>Opening this backup switches your workspace and restores its theme and wallpaper. Your previous workspace stays safe in Saved Workspaces below.</p>
    <label>Type REPLACE to confirm<input aria-label="Confirm verified backup replacement" value={confirm} onChange={e=>setConfirm(e.target.value)} placeholder="REPLACE" autoComplete="off" disabled={working}/></label>
    <div className="row flex-wrap"><B label="Replace with verified backup" cls="danger" disabled={working||confirm!=='REPLACE'} on={replace}>Replace with verified backup</B><B label="Discard verified backup" disabled={working} on={discard}>Discard staging</B></div>
   </div>}
   {error&&<p className="backup-error" role="alert">{error}</p>}{success&&<p className="backup-success" role="status">{success}</p>}
  </section>
  <VersionHistoryPanel/>
  <LibraryRecovery disabled={disabled||working||candidate!==null} refresh={refresh} onBusy={onLibraryBusy} onChange={()=>setRefresh(v=>v+1)}/>
  <TemporaryBackupDownloads disabled={blocked} refresh={refresh} onChange={()=>setRefresh(v=>v+1)}/>
  <section className="backup-settings-card backup-optional-clear" aria-label="Optional local data clearing">
   <GroupHeading icon={AlertCircle} tone="warning">Optional local data clearing</GroupHeading>
   <p className="muted">No automatic deletion. Clearing is only allowed after your exported .dc backup file is independently verified.</p>
   <label className="row backup-clear-choice"><input type="checkbox" checked={offerClear} disabled={blocked} onChange={e=>{setOfferClear(e.target.checked);if(!e.target.checked)resetClear()}}/> Offer to clear active local data after a verified export</label>
   {clearReceipt&&<div className="backup-confirmation">
    <p><strong>Optional clearing is not automatic.</strong> Save the exported .dc file outside this app, then select that saved file to verify before clearing your active workspace. Your other saved workspaces will not be touched.</p>
    {!clearProof?<B label="Verify saved backup file for clearing" disabled={blocked} on={verifyClear}>Verify saved .dc file</B>:<>
     <p>Saved file verified: {clearProof.entries} items and {clearProof.assets} attachments. Clearing removes your active workspace contents. Keep your saved .dc file to restore them later.</p>
     <label>Type CLEAR to confirm<input aria-label="Confirm backup clearing" value={clearConfirm} onChange={e=>setClearConfirm(e.target.value)} autoComplete="off" disabled={working}/></label>
     <B label="Clear verified active workspace" cls="danger" disabled={blocked||clearConfirm!=='CLEAR'} on={confirmClear}>Clear active workspace</B>
    </>}
    <B label="Cancel optional clearing" disabled={working} on={resetClear}>Keep local data</B>
   </div>}
  </section>
 </section>
}
