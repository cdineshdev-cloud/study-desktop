/** Existing standalone legacy documents: explicit manual edits, no new records,
 * no autosave, no storage migration. Collection item editors remain unchanged. */
import React,{lazy,Suspense,useEffect,useRef,useState} from 'react'
import {prepareStagedAttachment} from '../../shared/common'
import {get,markManualDraftPending,markDraftSaved,saveLegacyItemManual,toast,type Entry,type Asset} from '../../storage/store'
import {useEntrySnapshot} from '../../storage/entry-subscription'
import {displayFileName,registerCollectionGuard,registerCollectionDraftActions,notifyCollectionDraftActions} from '../../desktop/collection-routing'
import LazyOutletBoundary from '../../shared/lazy-outlet-boundary'
const Editor=lazy(()=>import('../../shared/editor/editor'))
type Fields=Pick<Entry,'name'|'answer'|'label'|'trick'|'html'>
export function useLegacyManual(id:string,rich:boolean){
 const current=useEntrySnapshot(id)!,base=useRef(current),draft=useRef<Fields>(current),[value,setValue]=useState<Fields>(current),[generation,setGeneration]=useState(0)
 const [dirty,setDirty]=useState(false),[saving,setSaving]=useState(false),[attachmentBusy,setAttachmentBusy]=useState(false),[ready,setReady]=useState(!rich),[error,setError]=useState('')
 const revision=useRef(0),pending=useRef(false),busy=useRef(false),attBusy=useRef(false),mounted=useRef(true),readyRef=useRef(!rich),assets=useRef(new Map<string,Asset>())
 const readHtml=useRef<(()=>string)|undefined>(undefined),normalizedInitial=useRef<string|undefined>(undefined),htmlEdited=useRef(false),saveRef=useRef<()=>Promise<boolean>>(async()=>false)
 const clean=(entry:Entry,resetEditor:boolean)=>{base.current=entry;draft.current=entry;pending.current=false;assets.current.clear();markDraftSaved(id);setDirty(false);setValue(entry);setError('');notifyCollectionDraftActions(id);if(resetEditor){readyRef.current=!rich;setReady(!rich);readHtml.current=undefined;normalizedInitial.current=undefined;htmlEdited.current=false;setGeneration(n=>n+1)}}
 function update(fields:Partial<Fields>){
  if(Object.entries(fields).every(([k,v])=>Object.is(draft.current[k as keyof Fields],v)))return
  revision.current++;draft.current={...draft.current,...fields};setValue(draft.current);if(!pending.current){pending.current=true;setDirty(true);markManualDraftPending(id)}notifyCollectionDraftActions(id)
 }
 function canDiscard(){if(busy.current||attBusy.current){toast('Wait for the current operation to finish.');return false}if(!pending.current)return true;if(!window.confirm('Discard unsaved changes to this file?'))return false;clean(get(id)??base.current,true);return true}
 function cancel(){canDiscard()}
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;if(!pending.current)assets.current.clear()}},[])
 useEffect(()=>{if(current&&current!==base.current&&!pending.current&&!busy.current){clean(current,current.html!==base.current.html)}},[current])
 useEffect(()=>registerCollectionGuard(id,{canLeave:canDiscard,handleBack:()=>false}),[id])
 useEffect(()=>registerCollectionDraftActions(id,{getDraft:()=>pending.current?{name:displayFileName({...base.current,name:draft.current.name})}:undefined,save:()=>saveRef.current()}),[id])
 async function save():Promise<boolean>{
  if(!pending.current)return true
  if(busy.current||attBusy.current||!readyRef.current){setError('Wait for the editor or attachment to finish before saving.');return false}
  if(!draft.current.name.trim()){setError('Title is required.');return false}
  const version=revision.current;busy.current=true;setSaving(true);setError('')
  try{
   const editorHtml=readHtml.current?.(),latest=editorHtml!==undefined&&(htmlEdited.current||editorHtml!==normalizedInitial.current)?editorHtml:draft.current.html
   const next={...base.current,...draft.current,html:latest,updated:Date.now()}
   // Avoid adding undefined optional fields to the persistent document.
   if(next.html===undefined)delete next.html
   const committed=await saveLegacyItemManual(next,Array.from(assets.current.values()),base.current)
   if(revision.current!==version){base.current=committed;const t=document.createElement('template');t.innerHTML=committed.html??'';for(const figure of t.content.querySelectorAll('figure[data-asset]'))assets.current.delete(figure.getAttribute('data-asset')!);setError('Saved the earlier version. Newer changes are still unsaved.');return false}
   clean(committed,false);htmlEdited.current=false;normalizedInitial.current=readHtml.current?.();return true
  }catch(e){if(mounted.current)setError(e instanceof Error?e.message:'Save failed. Your draft is still here.');return false}
  finally{busy.current=false;if(mounted.current)setSaving(false)}
 }
 saveRef.current=save
 const editorProps={initial:base.current.html??'',onChange:(html:string)=>{htmlEdited.current=true;update({html})},onReadHtml:(reader:(()=>string)|undefined)=>{readHtml.current=reader;if(reader&&normalizedInitial.current===undefined)normalizedInitial.current=reader()},onReady:(v:boolean)=>{readyRef.current=v;setReady(v)},onAttachmentBusy:(v:boolean)=>{attBusy.current=v;setAttachmentBusy(v);if(v)markManualDraftPending(id);else if(!pending.current&&!busy.current)markDraftSaved(id)},storeAttachment:async(f:File,image:boolean)=>{const a=await prepareStagedAttachment(f,image);if(!mounted.current)throw Error('Editor closed. Attachment was not saved.');assets.current.set(a.id,a);revision.current++;if(!pending.current){pending.current=true;setDirty(true);markManualDraftPending(id);notifyCollectionDraftActions(id)}return a.id},resolveAttachment:async(id:string)=>assets.current.get(id)}
 return {value,dirty,saving,attachmentBusy,ready,error,save,cancel,update,generation,editorProps}
}
export function LegacyManualActions({edit}:{edit:ReturnType<typeof useLegacyManual>}){
 return <div className="row legacy-manual-actions" aria-label="Manual file editing"><span role="status">{edit.saving?'Saving…':edit.attachmentBusy?'Preparing attachment…':edit.dirty?'Unsaved changes':'Saved · This browser only'}</span>{edit.error&&<p role="alert" className="delete">{edit.error}</p>}<button type="button" disabled={!edit.dirty||edit.saving||edit.attachmentBusy} onClick={edit.cancel}>Cancel</button><button type="button" className="primary" disabled={!edit.dirty||!edit.ready||edit.saving||edit.attachmentBusy} onClick={()=>void edit.save()}>Save</button></div>
}
export function LegacyRichEditor({edit,label='Editor'}:{edit:ReturnType<typeof useLegacyManual>,label?:string}){
 return <div inert={edit.saving}><LazyOutletBoundary key={edit.generation} label={label}><Suspense fallback={<p className="muted">Opening editor…</p>}><Editor {...edit.editorProps}/></Suspense></LazyOutletBoundary></div>
}
export function LegacyDocument({id}:{id:string}){
 const x=get(id)!,isCard=x.type==='card',edit=useLegacyManual(id,true),{value,update}=edit
 return <article className="scroll document" key={id}>
 <label className="doc-title-label">{isCard?'Title (required for study)':'Note title'}<input className="document-title" aria-label={isCard?'Card title':'Note title'} placeholder={isCard?'Enter question or term':'Untitled note'} value={value.name} disabled={edit.saving} onChange={e=>update({name:e.target.value})}/></label>
 {isCard&&<div className="doc-fields"><label>Meaning / Answer<textarea rows={3} value={value.answer??''} disabled={edit.saving} onChange={e=>update({answer:e.target.value})}/></label><label>Memory Trick<textarea rows={2} value={value.trick??''} disabled={edit.saving} onChange={e=>update({trick:e.target.value})}/></label><h3>Extra</h3></div>}
 <LegacyRichEditor edit={edit}/><LegacyManualActions edit={edit}/></article>
}
