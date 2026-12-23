import {createStudyRecoveryJournal,releaseRecoveryReservation} from '../../recovery/notes-recovery'
import type {RestoredCollectionDraft} from '../../recovery/collection-recovery'
import {saveCollectionItemWithProgress} from '../../shared/manual-save-progress'
import React,{lazy,Suspense,useEffect,useRef,useState} from 'react'
import {createPortal} from 'react-dom'
import {BookOpen,Copy,Minus,X} from 'lucide-react'
import {prepareStagedAttachment,DialogOperationPill} from '../../shared/common'
import {get,fresh,markDraftPending,markDraftSaved,toast,type Entry,type Asset} from '../../storage/store'
import {COLLECTION_NEW_ITEM,registerCollectionGuard,registerCollectionDraftActions,notifyCollectionDraftActions,displayFileName} from '../../desktop/collection-routing'

const RichEditor=lazy(()=>import('../../shared/editor/editor'))
type Lookup={query:string,definition:string,examples:string[],synonyms:string[],antonyms:string[]}
export function TermEditor({ownerId,childId,onClose,active=true,onMinimize,initialText,recovered,onEditorOpened,onEditorClosed}:{ownerId:string,childId:string,initialText?:string,recovered?:RestoredCollectionDraft,onEditorOpened?:()=>void,onEditorClosed?:()=>void,onClose:()=>void,active?:boolean,onMinimize?:()=>void}){
 const base=useRef<Entry|undefined>(recovered?.edit.base??(childId===COLLECTION_NEW_ITEM?undefined:get(childId))).current
 const draft=useRef(recovered?.edit.row??base??fresh('card',ownerId,initialText??'')).current
 const [text,setText]=useState(draft.name),[meaning,setMeaning]=useState(draft.answer??''),[trick,setTrick]=useState(draft.trick??'')
 const [ready,setReady]=useState(false),[attachmentBusy,setAttachmentBusy]=useState(false),[saving,setSaving]=useState(false),[error,setError]=useState(''),[discard,setDiscard]=useState(false),[lookup,setLookup]=useState<Lookup|null>(null),[lookupApplied,setLookupApplied]=useState(false),[lookupStatus,setLookupStatus]=useState(''),[looking,setLooking]=useState(false),[copyStatus,setCopyStatus]=useState('')
 // Tiptap emits updates synchronously, but React state may not commit before
 // a same-tick Save event. Keep latest rich HTML and a synchronous editor
 // reader; preserve untouched legacy HTML rather than normalizing on open.
 const htmlRef=useRef(recovered?.edit.html??draft.html??''),htmlEdited=useRef(false),readHtml=useRef<(()=>string)|undefined>(undefined),normalizedInitial=useRef<string|undefined>(undefined)
 const staged=useRef(new Map<string,Asset>(recovered?.edit.assets)),dirty=useRef(!!recovered),busy=useRef(false),mounted=useRef(true),dialog=useRef<HTMLDialogElement>(null),input=useRef<HTMLInputElement>(null),extra=useRef<HTMLDivElement>(null)
 const trickRef=useRef(trick)
 const lookupAbort=useRef<AbortController|null>(null),previous=useRef<HTMLElement|null>(null)
 const liveForm=useRef<HTMLFormElement>(null),draftName=useRef(text),saveAction=useRef<()=>Promise<boolean>>(async()=>false)
 const journal=useRef<ReturnType<typeof createStudyRecoveryJournal>|null>(null),[recoveryStatus,setRecoveryStatus]=useState(recovered?'Recovery restored into an unsaved draft. Save to commit.':'')
 const readRecovery=()=>{
  if(!dirty.current||!liveForm.current)return null
  const fields=new FormData(liveForm.current),latest=readHtml.current?.(),html=latest!==undefined&&(htmlEdited.current||latest!==normalizedInitial.current)?latest:htmlRef.current
  return {base,row:{...draft,name:String(fields.get('termText')??draftName.current),answer:String(fields.get('termMeaning')??''),trick:String(fields.get('termTrick')??trickRef.current)},html,assets:staged.current,queued:[]}
 }
 useEffect(()=>{
  onEditorOpened?.();const owner=get(ownerId)
  if(recovered){markDraftPending(ownerId);notifyCollectionDraftActions(ownerId)}
  if(owner){try{journal.current=createStudyRecoveryJournal(ownerId,owner,readRecovery,status=>{if(mounted.current)setRecoveryStatus(status)},recovered?.revision,recovered?.edit.reservation);if(recovered)journal.current.schedule()}catch{if(recovered)releaseRecoveryReservation(recovered.edit);setRecoveryStatus('Recovery unavailable. Keep this tab open and Save.')}}
  const checkpoint=()=>{if(journal.current)void journal.current.checkpoint()},hidden=()=>{if(document.hidden)checkpoint()}
  window.addEventListener('pagehide',checkpoint);document.addEventListener('visibilitychange',hidden)
  return()=>{window.removeEventListener('pagehide',checkpoint);document.removeEventListener('visibilitychange',hidden);journal.current?.abandon();markDraftSaved(ownerId);onEditorClosed?.()}
 },[ownerId,childId])
 async function finishRecovery(){const current=journal.current;if(!current)return;if(current.hasAttempted())await current.finish();else current.abandon();if(journal.current===current)journal.current=null}
 const cleanDraft=()=>{dirty.current=false;staged.current.clear();markDraftSaved(ownerId);notifyCollectionDraftActions(ownerId)}
 function touch(){if(!dirty.current){dirty.current=true;markDraftPending(ownerId)}notifyCollectionDraftActions(ownerId);journal.current?.schedule()}
 async function canDiscard(){
  if(busy.current){toast('Wait for the current operation to finish.');return false}
  if(dirty.current&&!window.confirm('Discard unsaved changes to this term?'))return false
  busy.current=true;setSaving(true)
  try{await finishRecovery();cleanDraft();return true}catch{setError('Recovery could not be discarded. Keep editing or retry.');return false}finally{busy.current=false;setSaving(false)}
 }
 async function closeNow(){
  if(busy.current)return;busy.current=true;setSaving(true)
  try{await finishRecovery();cleanDraft();lookupAbort.current?.abort();onClose()}catch{setError('Recovery could not be discarded. Keep editing or retry.')}finally{busy.current=false;if(mounted.current)setSaving(false)}
 }
 function requestClose(){if(busy.current)return;if(dirty.current)setDiscard(true);else void closeNow()}
 useEffect(()=>{
  mounted.current=true;previous.current=document.activeElement instanceof HTMLElement?document.activeElement:null
  return ()=>{mounted.current=false;lookupAbort.current?.abort();if(!dirty.current)staged.current.clear();if(dialog.current?.open)dialog.current.close();if(previous.current?.isConnected)previous.current.focus({preventScroll:true})}
 },[])
 // A minimized/backgrounded owning window retains the form and staged media
 // but must not leave a native top-layer modal blocking other windows.
 useEffect(()=>{const el=dialog.current;if(!el)return;if(active){if(!el.open)el.showModal();input.current?.focus()}else if(el.open)el.close()},[active])
 useEffect(()=>registerCollectionGuard(ownerId,{canLeave:canDiscard,handleBack:()=>{requestClose();return true}}),[ownerId,onClose])
 useEffect(()=>registerCollectionDraftActions(ownerId,{getDraft:()=>{const owner=get(ownerId);return dirty.current&&owner?{name:displayFileName(owner),childName:draftName.current.trim()||'Untitled term',childId}:undefined},save:()=>saveAction.current()}),[ownerId,childId])
 async function save():Promise<boolean>{
  if(busy.current||!ready||!liveForm.current){setError('Wait for the editor or attachment to finish before saving.');return false}
  const fields=new FormData(liveForm.current),currentText=String(fields.get('termText')??text),currentMeaning=String(fields.get('termMeaning')??meaning),currentTrick=String(fields.get('termTrick')??trick)
  if(!currentText.trim()||!currentTrick.trim()){setError('Text and Memory Trick are required.');if(!currentText.trim())input.current?.focus();else liveForm.current.querySelector<HTMLTextAreaElement>('[name=termTrick]')?.focus();return false}
  if(childId!==COLLECTION_NEW_ITEM&&(!base||base.type!=='card'||base.parentId!==ownerId)){setError('This term is no longer in this collection.');return false}
  busy.current=true;setSaving(true);setError('')
  try{
   const editorHtml=readHtml.current?.()
   const latestHtml=editorHtml!==undefined&&(htmlEdited.current||editorHtml!==normalizedInitial.current)?editorHtml:htmlRef.current
   await saveCollectionItemWithProgress({...draft,name:currentText.trim(),answer:currentMeaning,trick:currentTrick,html:latestHtml,updated:Date.now()},Array.from(staged.current.values()),base)
   try{await finishRecovery()}catch{journal.current?.abandon();journal.current=null;toast('Term saved. Old recovery cleanup failed; it cannot overwrite saved data.')}
   cleanDraft();onClose();return true
  }catch(e){if(mounted.current)setError(e instanceof Error?e.message:'Could not save. Your changes are still here.');return false}
  finally{busy.current=false;if(mounted.current)setSaving(false)}
 }
 saveAction.current=save
 const storeAttachment=async(f:File,image:boolean,quality:'compressed'|'hd'='compressed')=>{const asset=await prepareStagedAttachment(f,image,quality);if(!mounted.current)throw Error('Editor closed. Attachment was not saved.');staged.current.set(asset.id,asset);touch();return asset.id}
 const resolveAttachment=async(id:string)=>staged.current.get(id)
 function snippet(label:string){extra.current?.querySelector('.editor-surface')?.dispatchEvent(new CustomEvent('insert-study-snippet',{detail:label}))}
 async function lookUp(){
  const q=draftName.current.trim();if(!q||q.length>80||lookupAbort.current)return
  setLooking(true);setLookup(null);setLookupApplied(false);setLookupStatus('Looking up online…')
  const controller=new AbortController();lookupAbort.current=controller
  const current=()=>mounted.current&&lookupAbort.current===controller&&draftName.current.trim()===q
  const timer=window.setTimeout(()=>controller.abort(),8000)
  try{
   const r=await fetch('https://api.dictionaryapi.dev/api/v2/entries/en/'+encodeURIComponent(q),{signal:controller.signal,credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store'})
   if(!r.ok)throw Error(r.status===404?'No dictionary result for this text.':'Dictionary is unavailable.')
   const data=await r.json();if(!Array.isArray(data))throw Error('No result.')
   const meanings=data.flatMap((x:any)=>Array.isArray(x?.meanings)?x.meanings:[]),definitions=meanings.flatMap((m:any)=>Array.isArray(m?.definitions)?m.definitions:[])
   const strings=(values:unknown[])=>[...new Set(values.filter((s):s is string=>typeof s==='string'&&s.trim().length>0).map(s=>s.slice(0,500)))].slice(0,5)
   const value={query:q,definition:strings(definitions.map((d:any)=>d?.definition))[0]??'',examples:strings(definitions.map((d:any)=>d?.example)),synonyms:strings([...meanings,...definitions].flatMap((d:any)=>Array.isArray(d?.synonyms)?d.synonyms:[])),antonyms:strings([...meanings,...definitions].flatMap((d:any)=>Array.isArray(d?.antonyms)?d.antonyms:[]))}
   if(!value.definition)throw Error('No definition found.')
   if(current()){setLookup(value);setLookupStatus('Dictionary suggestion (English). Copy what you need into your fields. Nothing is saved yet.')}
  }catch(e){if(current())setLookupStatus(controller.signal.aborted?'Dictionary request cancelled or timed out.':'Dictionary unavailable offline or for this text. You can keep editing.')}
  finally{clearTimeout(timer);if(lookupAbort.current===controller){lookupAbort.current=null;if(mounted.current)setLooking(false)}}
 }
 function changeTermText(value:string){
  const changed=draftName.current.trim()!==value.trim();draftName.current=value;setText(value);touch()
  if(changed){const old=lookupAbort.current;lookupAbort.current=null;old?.abort();setLooking(false);setLookup(null);setLookupApplied(false);setLookupStatus('');setCopyStatus('')}
 }
 function pasteMemory(text:string){
  if(trickRef.current.trim()||text.length>100000)return
  const lines=text.split(/\r?\n/);let found=false;const content:string[]=[]
  for(const line of lines){
   const normalized=line.trim().replace(/^(?:#{1,6}\s+|[-*+]\s+|\d+\.\s+)/,'').replace(/\*\*/g,'')
   const match=normalized.match(/^(?:memory(?: trick)?)\s*:\s*(.*)$/i)
   if(match){if(found)break;found=true;if(match[1])content.push(match[1]);continue}
   if(!found)continue
   if(/^(?:tamil(?: meaning)?|தமிழ்|english(?: meaning)?|meaning|definition|examples?|synonyms?|antonyms?|pronunciation|tags|part of speech)\s*:/i.test(normalized))break
   if(normalized)content.push(normalized)
  }
  const memory=content.join('\n').trim().slice(0,1500)
  if(memory){trickRef.current=memory;setTrick(memory);touch()}
 }
 function insertDictionaryDetails(){
  if(!lookup||lookup.query!==draftName.current.trim()||!ready||lookupApplied)return
  const surface=extra.current?.querySelector('.editor-surface');if(!surface)return
  const rows=[{label:'Definition',text:lookup.definition},{label:'Examples',text:lookup.examples.join('\n')},{label:'Synonyms',text:lookup.synonyms.join(', ')},{label:'Antonyms',text:lookup.antonyms.join(', ')}].filter(row=>row.text)
  if(surface.dispatchEvent(new CustomEvent('insert-study-dictionary',{detail:rows,cancelable:true})))return
  setLookupApplied(true)
 }
 async function copyPrompt(){
  const prompt='Word: '+draftName.current.trim()+'\n\nAutomatically correct spelling mistakes and return only the following:\n\nTamil: Short Tamil meaning.\nSynonyms: 3–4 words.\nAntonyms: 2–3 words.\nExamples: One simple English sentence with its Tamil translation.\nMemory trick: One short, easy-to-remember phrase.\n\nKeep everything short, accurate, and beginner-friendly. Do not include introductions, additional explanations, extra sections, or follow-up questions. If no direct antonym exists, mention contextual opposites or N/A.'
  try{await navigator.clipboard.writeText(prompt);if(mounted.current)setCopyStatus('Prompt copied. No AI service was contacted.')}
  catch{if(mounted.current)setCopyStatus(prompt)}
 }
 return createPortal(<dialog ref={dialog} className="term-editor-dialog" data-operation-dialog="" aria-label={base?'Edit term':'Add term'} onCancel={e=>{e.preventDefault();requestClose()}}>
 <form ref={liveForm} onSubmit={e=>{e.preventDefault();void save()}} className="term-editor-form">
  <header className="term-editor-header"><h2>{base?'Edit term':'Add term'}</h2><div className="row">{onMinimize&&<button type="button" aria-label="Minimize Terms window" title="Minimize Terms window" onClick={onMinimize} disabled={saving||attachmentBusy}><Minus/></button>}<button type="button" aria-label="Close term editor" onClick={requestClose} disabled={saving||attachmentBusy}><X/></button></div><DialogOperationPill/></header>
  <div className="term-editor-scroll scroll" inert={saving}>
   <label className="term-input-label">Text <span aria-hidden="true">*</span><input ref={input} aria-label="Text" name="termText" required placeholder="Word, concept or phrase" value={text} onChange={e=>changeTermText(e.target.value)}/></label>
   <div className="term-lookup row"><button type="button" onClick={()=>void lookUp()} disabled={!text.trim()||text.trim().length>80||looking||saving}><BookOpen/> {looking?'Looking up…':'Look up (online)'}</button><button type="button" onClick={()=>void copyPrompt()} disabled={!text.trim()||saving}><Copy/> AI Prompt</button></div>
   <small className="muted">Look up sends only the Text to the English dictionary service. AI Prompt copies locally.</small>
   {lookupStatus&&<small role="status">{lookupStatus}</small>}
   {lookup&&lookup.query===text.trim()&&<div className="term-lookup-result"><strong>{lookup.definition}</strong>{lookup.examples.length>0&&<p>Examples: {lookup.examples.join(' • ')}</p>}{lookup.synonyms.length>0&&<p>Synonyms: {lookup.synonyms.join(', ')}</p>}{lookup.antonyms.length>0&&<p>Antonyms: {lookup.antonyms.join(', ')}</p>}<button type="button" onClick={()=>{if(lookup.query!==draftName.current.trim())return;setMeaning(lookup.definition);touch()}}>Use definition in Meaning</button><button type="button" disabled={!ready||lookupApplied||saving||attachmentBusy} onClick={insertDictionaryDetails}>{lookupApplied?'Details added':'Add dictionary details to Extra'}</button></div>}
   {copyStatus&&<small role="status" className="term-copy-status">{copyStatus}</small>}
   <label className="term-input-label">Meaning<textarea aria-label="Meaning" name="termMeaning" placeholder="தமிழ் / meaning in your own words" rows={2} value={meaning} onChange={e=>{setMeaning(e.target.value);touch()}}/></label>
   <div className="term-required"><label className="term-input-label">Memory Trick <span aria-hidden="true">*</span><textarea aria-label="Memory Trick" name="termTrick" required rows={3} placeholder="A short memory hook" value={trick} onChange={e=>{trickRef.current=e.target.value;setTrick(e.target.value);touch()}}/></label><small>This is the only answer on the flashcard.</small></div>
   <section ref={extra} className="term-extra"><h3>Extra</h3><div className="term-extra-chips row" aria-label="Insert into Extra">{['Meaning','Examples','Synonyms','Antonyms'].map(label=><button key={label} type="button" disabled={!ready||saving} onClick={()=>snippet(label)}>{label}</button>)}</div>
    <Suspense fallback={<p role="status">Opening editor…</p>}><RichEditor initial={recovered?.edit.html??draft.html??''} onChange={value=>{htmlRef.current=value;htmlEdited.current=true;touch()}} onReadHtml={read=>{readHtml.current=read;if(read&&normalizedInitial.current===undefined)normalizedInitial.current=read()}} onPlainTextPaste={pasteMemory} storeAttachment={storeAttachment} resolveAttachment={resolveAttachment} onReady={setReady} onAttachmentBusy={value=>{busy.current=value;setAttachmentBusy(value)}}/></Suspense>
   </section>
   {error&&<p role="alert" className="delete">{error}</p>}
   {recoveryStatus&&<small role="status" className="muted">{recoveryStatus}</small>}
  </div>
  {discard?<div className="term-editor-actions term-discard"><p>Discard unsaved changes?</p><button type="button" onClick={()=>setDiscard(false)}>Keep editing</button><button type="button" className="danger" onClick={()=>void closeNow()} disabled={saving}>Discard</button></div>:<footer className="term-editor-actions"><button type="button" onClick={requestClose} disabled={saving||attachmentBusy}>Cancel</button><button type="submit" className="primary" disabled={!ready||saving||attachmentBusy}>{saving?'Saving…':attachmentBusy?'Preparing attachment…':'Save'}</button></footer>}
 </form>
 </dialog>,document.body)
}
