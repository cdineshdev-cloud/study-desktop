import {createStudyRecoveryJournal,studyRecoveryOffer,restoreStudyRecovery,discardStudyRecovery,releaseRecoveryReservation,type RecoveryEdit,type RecoveryOffer} from '../../recovery/notes-recovery'
import React,{lazy,Suspense,useEffect,useRef,useState} from 'react'
import {prepareLegacyStagedAttachment} from '../../shared/common'
import {get,STICKY_LABEL,markManualDraftPending,markDraftSaved,saveLegacyItemManual,toast,type Entry,type Asset} from '../../storage/store'
import {useEntrySnapshot} from '../../storage/entry-subscription'
import {displayFileName,registerCollectionGuard,registerCollectionDraftActions,notifyCollectionDraftActions} from '../../desktop/collection-routing'
import LazyOutletBoundary from '../../shared/lazy-outlet-boundary'
const Editor=lazy(()=>import('../../shared/editor/editor'))
type Fields=Pick<Entry,'name'|'answer'|'label'|'trick'|'html'>
export function useLegacyManual(id:string,rich:boolean){
 const current=useEntrySnapshot(id)!,base=useRef(current),draft=useRef<Fields>(current),[value,setValue]=useState<Fields>(current),[generation,setGeneration]=useState(0)
 const [dirty,setDirty]=useState(false),[saving,setSaving]=useState(false),[attachmentBusy,setAttachmentBusy]=useState(false),[ready,setReady]=useState(!rich),[error,setError]=useState('')
 const revision=useRef(0),pending=useRef(false),busy=useRef(false),attBusy=useRef(false),mounted=useRef(true),readyRef=useRef(!rich),assets=useRef(new Map<string,Asset>())
 const journal=useRef<ReturnType<typeof createStudyRecoveryJournal>|null>(null),offerRef=useRef<RecoveryOffer|undefined>(undefined),checking=useRef(true)
 const [offer,setOffer]=useState<RecoveryOffer>(),[recoveryReady,setRecoveryReady]=useState(false),[recoveryBusy,setRecoveryBusy]=useState(false),[recoveryStatus,setRecoveryStatus]=useState('')
 const setOfferState=(value:RecoveryOffer|undefined)=>{offerRef.current=value;setOffer(value)}
 const refreshRecovery=()=>{checking.current=true;setRecoveryReady(false);void studyRecoveryOffer(id).then(value=>{if(mounted.current&&!pending.current){setOfferState(value);checking.current=false;setRecoveryReady(true)}},()=>{if(mounted.current)setRecoveryStatus('Recovery could not be inspected. Retry before editing this file.')})}
 const currentHtml=()=>{const html=readHtml.current?.();return html!==undefined&&(htmlEdited.current||html!==normalizedInitial.current)?html:draft.current.html}
 const recoverySnapshot=():RecoveryEdit|null=>{if(!pending.current)return null;const html=currentHtml()??'',row={...base.current,...draft.current};if(rich)row.html=html;return {base:base.current,row,html,assets:new Map(assets.current),queued:[],queueOpen:attBusy.current}}
 const beginJournal=(expectedRevision?:number,reservation?:RecoveryEdit['reservation'])=>{if(journal.current)return true;try{journal.current=createStudyRecoveryJournal(id,base.current,recoverySnapshot,msg=>{if(mounted.current)setRecoveryStatus(msg)},expectedRevision,reservation);return true}catch(e){setRecoveryStatus('Recovery unavailable. Keep this tab open and Save.');return false}}
 const finishJournal=async()=>{if(!journal.current)return;await journal.current.finish();journal.current=null;setRecoveryStatus('')}
 const readHtml=useRef<(()=>string)|undefined>(undefined),normalizedInitial=useRef<string|undefined>(undefined),htmlEdited=useRef(false),saveRef=useRef<()=>Promise<boolean>>(async()=>false)
 const clean=(entry:Entry,resetEditor:boolean)=>{base.current=entry;draft.current=entry;pending.current=false;assets.current.clear();markDraftSaved(id);setDirty(false);setValue(entry);setError('');notifyCollectionDraftActions(id);if(resetEditor){readyRef.current=!rich;setReady(!rich);readHtml.current=undefined;normalizedInitial.current=undefined;htmlEdited.current=false;setGeneration(n=>n+1)}}
 function update(fields:Partial<Fields>){
  if(checking.current||offerRef.current||Object.entries(fields).every(([k,v])=>Object.is(draft.current[k as keyof Fields],v)))return
  revision.current++;draft.current={...draft.current,...fields};setValue(draft.current);if(!pending.current){pending.current=true;setDirty(true);markManualDraftPending(id);beginJournal()}journal.current?.schedule();notifyCollectionDraftActions(id)
 }
 async function canDiscard(confirmDiscard=true){
  if(busy.current||attBusy.current||recoveryBusy){toast('Wait for the current operation to finish.');return false}
  if(!pending.current)return true
  if(confirmDiscard&&!window.confirm('Discard unsaved changes to this file?'))return false
  busy.current=true;setRecoveryBusy(true)
  try{await finishJournal();clean(get(id)??base.current,true);return true}catch(e){setError('Recovery could not be discarded. Retry or Save; your draft is still here.');return false}
  finally{busy.current=false;setRecoveryBusy(false)}
 }
 function cancel(){void canDiscard()}
 useEffect(()=>{mounted.current=true;refreshRecovery();return()=>{mounted.current=false;journal.current?.abandon();journal.current=null;if(!pending.current)assets.current.clear()}},[id])
 useEffect(()=>{if(current&&current!==base.current&&!pending.current&&!busy.current){clean(current,current.html!==base.current.html)}},[current])
 useEffect(()=>registerCollectionGuard(id,{canLeave:()=>canDiscard(),handleBack:()=>false}),[id])
 useEffect(()=>registerCollectionDraftActions(id,{getDraft:()=>pending.current?{name:displayFileName({...base.current,name:draft.current.name})}:undefined,save:()=>saveRef.current(),discard:()=>canDiscard(false)}),[id])
 async function save():Promise<boolean>{
  if(!pending.current)return true
  if(busy.current||attBusy.current||!readyRef.current){setError('Wait for the editor or attachment to finish before saving.');return false}
  if(!draft.current.name.trim()){setError('Title is required.');return false}
  const version=revision.current;busy.current=true;setSaving(true);setError('')
  try{
   const latest=currentHtml(),next={...base.current,...draft.current,html:latest,updated:Date.now()}
   if(next.html===undefined)delete next.html
   const committed=await saveLegacyItemManual(next,Array.from(assets.current.values()),base.current)
   let cleanupFailed=false
   try{await finishJournal()}catch(e){journal.current?.abandon();journal.current=null;cleanupFailed=true;setRecoveryStatus('Saved. Old recovery cleanup failed; it cannot overwrite the saved file.')}
   if(revision.current!==version){base.current=committed;const t=document.createElement('template');t.innerHTML=committed.html??'';for(const figure of t.content.querySelectorAll('figure[data-asset]'))assets.current.delete(figure.getAttribute('data-asset')!);if(!cleanupFailed){beginJournal();journal.current?.schedule()}setError('Saved the earlier version. Newer changes are still unsaved.');return false}
   clean(committed,false);htmlEdited.current=false;normalizedInitial.current=readHtml.current?.();if(cleanupFailed)refreshRecovery();return true
  }catch(e){if(mounted.current)setError(e instanceof Error?e.message:'Save failed. Your draft is still here.');return false}
  finally{busy.current=false;if(mounted.current)setSaving(false)}
 }
 async function restoreRecovery(){
  const choice=offerRef.current;if(!choice||busy.current||pending.current||recoveryBusy)return;busy.current=true;setRecoveryBusy(true)
  try{
   const edit=await restoreStudyRecovery(choice);if(!mounted.current||offerRef.current!==choice||pending.current){releaseRecoveryReservation(edit);return}
   if(!edit.base){releaseRecoveryReservation(edit);throw Error('The standalone recovery is missing its saved base.')}
   base.current=edit.base
   if(!beginJournal(choice.summary.revision,edit.reservation)){releaseRecoveryReservation(edit);throw Error('Recovery could not be opened.')}
   draft.current=rich?{...edit.row,html:edit.html}:edit.row;assets.current=new Map(edit.assets);setValue(draft.current);revision.current++;pending.current=true;markManualDraftPending(id);setDirty(true);setOfferState(undefined);notifyCollectionDraftActions(id)
   readyRef.current=!rich;setReady(!rich);readHtml.current=undefined;normalizedInitial.current=undefined;htmlEdited.current=true;setGeneration(n=>n+1);setRecoveryStatus('Recovery restored into an unsaved draft. Choose Save to commit it.')
  }catch(e){setRecoveryStatus(e instanceof Error?e.message:'Recovery could not be restored.');refreshRecovery()}
  finally{busy.current=false;setRecoveryBusy(false)}
 }
 async function discardRecovery(){
  const choice=offerRef.current;if(!choice||recoveryBusy||pending.current)return
  if(!window.confirm('Discard this local recovery checkpoint? Saved content will not change.'))return
  busy.current=true;setRecoveryBusy(true);try{await discardStudyRecovery(choice.summary);setOfferState(undefined);setRecoveryStatus('Recovery discarded; saved content unchanged.')}catch(e){setRecoveryStatus(e instanceof Error?e.message:'Recovery could not be discarded.')}finally{busy.current=false;setRecoveryBusy(false)}
 }
 saveRef.current=save
 const editorProps={allowHd:true,initial:draft.current.html??'',onChange:(html:string)=>{htmlEdited.current=true;update({html})},onReadHtml:(reader:(()=>string)|undefined)=>{readHtml.current=reader;if(reader&&normalizedInitial.current===undefined)normalizedInitial.current=reader()},onReady:(v:boolean)=>{readyRef.current=v;setReady(v)},onAttachmentBusy:(v:boolean)=>{attBusy.current=v;setAttachmentBusy(v);if(!v&&pending.current)journal.current?.schedule()},storeAttachment:async(f:File,image:boolean,quality?:'compressed'|'hd')=>{if(checking.current||offerRef.current)throw Error('Review recovery before editing.');const a=await prepareLegacyStagedAttachment(f,image,assets.current,quality);if(!mounted.current)throw Error('Editor closed. Attachment was not saved.');assets.current.set(a.id,a);revision.current++;if(!pending.current){pending.current=true;setDirty(true);markManualDraftPending(id);beginJournal();notifyCollectionDraftActions(id)}journal.current?.schedule();return a.id},resolveAttachment:async(id:string)=>assets.current.get(id)}
 return {value,dirty,saving,attachmentBusy,ready,error,save,cancel,update,generation,editorProps,offer,recoveryReady,recoveryBusy,recoveryStatus,restoreRecovery,discardRecovery,refreshRecovery,blocked:!recoveryReady||!!offer||recoveryBusy}
}
export function LegacyManualActions({edit}:{edit:ReturnType<typeof useLegacyManual>}){
 return <>{(edit.offer||!edit.recoveryReady||edit.recoveryStatus)&&<div className="notes-recovery" aria-label="Recovery draft">{edit.offer?<><strong>Local recovery · {edit.offer.summary.title}</strong><p>{edit.offer.restorable?'Restore opens an unsaved draft; Save is required.':edit.offer.reason}</p>{edit.offer.restorable&&<button type="button" disabled={edit.recoveryBusy} onClick={()=>void edit.restoreRecovery()}>Restore recovery draft</button>}<button type="button" disabled={edit.recoveryBusy} onClick={()=>void edit.discardRecovery()}>Discard recovery draft</button></>:!edit.recoveryReady?<button type="button" onClick={edit.refreshRecovery}>Retry recovery inspection</button>:null}{edit.recoveryStatus&&<p role="status">{edit.recoveryStatus}</p>}</div>}<div className="row legacy-manual-actions" aria-label="Manual file editing"><span role="status">{edit.saving?'Saving…':edit.attachmentBusy?'Preparing attachment…':edit.dirty?'Unsaved changes':'Saved · This browser only'}</span>{edit.error&&<p role="alert" className="delete">{edit.error}</p>}<button type="button" disabled={!edit.dirty||edit.saving||edit.attachmentBusy} onClick={edit.cancel}>Cancel</button><button type="button" className="primary" disabled={!edit.dirty||!edit.ready||edit.saving||edit.attachmentBusy} onClick={()=>void edit.save()}>Save</button></div></>
}
export function LegacyRichEditor({edit,label='Editor',toolbarMode='full'}:{edit:ReturnType<typeof useLegacyManual>,label?:string,toolbarMode?:'full'|'basic'|'notes'}){
 return <div inert={edit.saving||edit.blocked}><LazyOutletBoundary key={edit.generation} label={label}><Suspense fallback={<p className="muted">Opening editor…</p>}><Editor {...edit.editorProps} toolbarMode={toolbarMode}/></Suspense></LazyOutletBoundary></div>
}
export function LegacyDocument({id}:{id:string}){
 const x=get(id)!,isCard=x.type==='card',edit=useLegacyManual(id,true),{value,update}=edit
 return <article className="scroll document" key={id}>
 {x.label!==STICKY_LABEL&&<label className="doc-title-label">{isCard?'Title (required for study)':'Note title'}<input className="document-title" aria-label={isCard?'Card title':'Note title'} placeholder={isCard?'Enter question or term':'Untitled note'} value={value.name} disabled={edit.saving||edit.blocked} onChange={e=>update({name:e.target.value})}/></label>}
 {isCard&&<div className="doc-fields"><label>Meaning / Answer<textarea rows={3} value={value.answer??''} disabled={edit.saving||edit.blocked} onChange={e=>update({answer:e.target.value})}/></label><label>Memory Trick<textarea rows={2} value={value.trick??''} disabled={edit.saving||edit.blocked} onChange={e=>update({trick:e.target.value})}/></label><h3>Extra</h3></div>}
 <LegacyRichEditor edit={edit} toolbarMode={x.label===STICKY_LABEL||isCard?'basic':'notes'}/><LegacyManualActions edit={edit}/></article>
}

