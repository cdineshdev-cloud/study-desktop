import {useCollectionRecovery,CollectionRecoveryBanner,type RestoredCollectionDraft} from '../../recovery/collection-recovery'
import {createStudyRecoveryJournal,releaseRecoveryReservation} from '../../recovery/notes-recovery'
import {useChunkedCollectionFilter} from '../../shared/use-chunked-collection-filter'
import {saveCollectionItemWithProgress} from '../../shared/manual-save-progress'
import {CollectionExportButton} from '../../shared/collection-export-button'
import type {CollectionExportBuilder} from '../../shared/collection-export'
import React,{useEffect,useMemo,useRef,useState} from 'react'
import {Bold,Italic,Underline,Highlighter,Plus,Search,StickyNote,Copy,Trash2,ChevronLeft,ChevronRight,ExternalLink,Link2} from 'lucide-react'
import {Editor} from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import Highlight from '@tiptap/extension-highlight'
import {type Entry,clean,get,kids,chain,norm,title,trashed,toast,fresh,transfer,patch,markDraftPending,markDraftSaved,stickyLinkedNoteId,linkedNote,linkedStickyRows} from '../../storage/store'
import {STICKY_LABEL,isSticky} from './sticky'
import {OptionalStickyNoteLink} from './sticky-linked-picker'
import {textOf,derivedTitle,showPaperTitle} from './sticky-text'
import {B,modal} from '../../shared/common'
import {copyText,registerManualPasteTarget,notifyClipboardTarget} from '../../desktop/clipboard'
import {registerCollectionGuard,registerCollectionDraftActions,notifyCollectionDraftActions,displayFileName,displayPath} from '../../desktop/collection-routing'
export const colours=['yellow','pink','mint','blue','lavender'] as const
const colour=(v?:string)=>colours.find(c=>c===v)||'yellow'
const pageSize=48
type Props={id:string;childId?:string;onOpenChild:(id?:string)=>void;onOpenFile?:(id:string)=>void;active?:boolean}
type Form={original?:Entry;entry:Entry}
function simpleHTML(html:string){
 const t=document.createElement('template');t.innerHTML=html
 return Array.from(t.content.querySelectorAll('*')).every(el=>['P','BR','B','STRONG','I','EM','U','MARK'].includes(el.tagName)&&
  Array.from(el.attributes).every(a=>el.tagName==='MARK'&&['style','data-color'].includes(a.name)))
}
export function StickyFormat({initial,onChange,disabled,onReadHtml}:{initial:string;onChange:(html:string)=>void;disabled:boolean;onReadHtml?:(read:(()=>string)|undefined)=>void}){
 const host=useRef<HTMLDivElement>(null),editor=useRef<Editor|null>(null),change=useRef(onChange);change.current=onChange
 const [ready,setReady]=useState(false),[marks,setMarks]=useState<string[]>([])
 useEffect(()=>{
  const sync=(ed:Editor)=>setMarks(['bold','italic','underline','highlight'].filter(m=>ed.isActive(m)))
  const ed=new Editor({element:host.current!,extensions:[StarterKit.configure({heading:false,blockquote:false,bulletList:false,orderedList:false,listItem:false,listKeymap:false,codeBlock:false,code:false,horizontalRule:false,strike:false,link:false}),Highlight],content:clean(initial||'<p></p>'),parseOptions:{preserveWhitespace:'full'},
   editorProps:{attributes:{class:'sticky-collection-editor',role:'textbox','aria-label':'Sticky text','aria-multiline':'true'},handleDOMEvents:{copy(view,event){
    if(event.isTrusted&&event.target instanceof Element&&!event.target.closest('input,textarea,select,[contenteditable=false]')&&!view.state.selection.empty){const sel=view.state.selection,text=view.state.doc.textBetween(sel.from,sel.to,'\n');if(text&&!copyText(text))toast('Text is too large for the temporary Study Clipboard.')}return false
   }},handlePaste(view,event){event.preventDefault();const text=event.clipboardData?.getData('text/plain')||'';if(text)view.dispatch(view.state.tr.insertText(text.replace(/\r\n?/g,'\n')));return true},handleDrop(){return true}},
   onUpdate:({editor:ed})=>{change.current(ed.getHTML());sync(ed)},onSelectionUpdate:({editor:ed})=>sync(ed)})
  editor.current=ed;const unregister=registerManualPasteTarget({element:ed.view.dom,accepts:['text'],label:()=>ed.view.dom.closest('.window,dialog')?.getAttribute('aria-label')||'Sticky editor',available:()=>!ed.isDestroyed&&ed.isEditable,insert:async(clip,guard)=>{
   if(clip.kind!=='text')return false;guard()
   const lines=clip.text.split(/\r\n?|\n/),content=lines.length===1?{type:'text',text:clip.text}:lines.map(text=>({type:'paragraph',content:text?[{type:'text',text}]:[]}))
   return ed.commands.insertContentAt(ed.state.selection.to,content)
  }});sync(ed);onReadHtml?.(()=>ed.getHTML());setReady(true);return()=>{unregister();onReadHtml?.(undefined);editor.current=null;ed.destroy()}
 },[])
 useEffect(()=>{editor.current?.setEditable(!disabled,false);notifyClipboardTarget()},[disabled])
 const controls=[{mark:'bold',label:'Bold',Icon:Bold},{mark:'italic',label:'Italic',Icon:Italic},{mark:'underline',label:'Underline',Icon:Underline},{mark:'highlight',label:'Highlight',Icon:Highlighter}]
 return <div className="sticky-collection-format"><span className="sticky-collection-label">Sticky text</span><div role="toolbar" aria-label="Sticky formatting" className="sticky-collection-toolbar">
 {controls.map(({mark,label,Icon})=><button key={mark} type="button" disabled={!ready||disabled} aria-label={label} title={label} aria-pressed={marks.includes(mark)} onMouseDown={e=>e.preventDefault()} onClick={()=>editor.current?.chain().focus().toggleMark(mark).run()}><Icon/></button>)}</div><div ref={host}/></div>
}
function liveChild(id:string,owner:string){const x=get(id);return x&&x.parentId===owner&&isSticky(x)&&!trashed(id)?x:undefined}
const matchStickySearch=(x:Entry,q:string)=>norm(x.name+' '+textOf(x.html||'')+' '+(linkedNote(x)?.name??'')).includes(q)
const buildStickyExportRow:CollectionExportBuilder=async(row,{signal})=>{signal.throwIfAborted();const note=linkedNote(row),target=note?displayPath(note.id):stickyLinkedNoteId(row)?'Linked note unavailable':'Standalone';const date=new Date(row.updated);return {id:row.id,title:title(row),group:target,fields:[{label:'Linked note',value:target},{label:'Colour',value:row.color||'yellow'},{label:'Updated',value:Number.isFinite(date.getTime())?date.toLocaleString():'Unknown date'}],richHtml:row.html??''}}
export default function StickyCollection({id,childId,onOpenChild,onOpenFile}:Props){
 const [revision,setRevision]=useState(0),[query,setQuery]=useState(''),[page,setPage]=useState(0),[form,setForm]=useState<Form|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('')
 const running=useRef(false),route=useRef<string|undefined>(undefined),formRef=useRef<Form|null>(null),dirtyRef=useRef(false),saveRef=useRef<()=>Promise<boolean>>(async()=>false)
 const formRoot=useRef<HTMLFormElement>(null),titleInput=useRef<HTMLInputElement>(null),readHtml=useRef<(()=>string)|undefined>(undefined),normalizedInitial=useRef<string|undefined>(undefined)
 const bindEditorSnapshot=(reader:(()=>string)|undefined)=>{readHtml.current=reader;normalizedInitial.current=reader?.()}
 const recovery=useCollectionRecovery(id),blockedRecovery=!recovery.ready||!!recovery.offer||recovery.busy
 const journal=useRef<ReturnType<typeof createStudyRecoveryJournal>|null>(null),[recoveryStatus,setRecoveryStatus]=useState(''),mounted=useRef(true)
 function beginJournal(restored?:RestoredCollectionDraft){
  const owner=get(id);if(!owner)return false
  try{journal.current=createStudyRecoveryJournal(id,owner,()=>{const f=formRef.current;return f&&dirtyRef.current?{base:f.original,row:f.entry,html:f.entry.html??'',assets:new Map(),queued:[]}:null},status=>{if(mounted.current)setRecoveryStatus(status)},restored?.revision,restored?.edit.reservation);recovery.editorOpened();return true}
  catch{if(restored)releaseRecoveryReservation(restored.edit);setRecoveryStatus('Recovery unavailable. Keep this tab open and Save.');return false}
 }
 async function finishJournal(){const current=journal.current;if(!current)return;if(current.hasAttempted())await current.finish();else current.abandon();if(journal.current===current)journal.current=null}
 useEffect(()=>{mounted.current=true;const checkpoint=()=>{if(journal.current)void journal.current.checkpoint()},hidden=()=>{if(document.hidden)checkpoint()}
  window.addEventListener('pagehide',checkpoint);document.addEventListener('visibilitychange',hidden)
  return()=>{mounted.current=false;window.removeEventListener('pagehide',checkpoint);document.removeEventListener('visibilitychange',hidden);journal.current?.abandon();markDraftSaved(id)}
 },[id])
 const pathDeps=useRef<Set<string>>(new Set())
 useEffect(()=>{const listener=(e:Event)=>{const detail=(e as CustomEvent).detail;if(!detail||(detail.kind==='entries'&&(detail.parents.includes(id)||detail.ids.includes(id)||detail.ids.some((changedId:string)=>pathDeps.current.has(changedId))||detail.ids.includes(stickyLinkedNoteId(formRef.current?.entry)||'')||detail.linkedNotes?.some((noteId:string)=>stickyLinkedNoteId(formRef.current?.entry)===noteId||linkedStickyRows(noteId).some(x=>x.parentId===id))))){setRevision(n=>n+1);notifyCollectionDraftActions(id)}};window.addEventListener('study-change',listener);return()=>window.removeEventListener('study-change',listener)},[id])
 useEffect(()=>{
  if(blockedRecovery||route.current===childId)return
  route.current=childId;setError('');setRecoveryStatus('')
  const original=childId?liveChild(childId,id):undefined
  const next=original?{original,entry:{...original}}:null;formRef.current=next;dirtyRef.current=false;setForm(next);notifyCollectionDraftActions(id);if(next){beginJournal();recovery.editorOpened()}
  if(childId&&!original)setError('This sticky is unavailable. Return to the sticky list.')
 },[childId,id,blockedRecovery])
 const open=(x:Entry)=>{if(!blockedRecovery)onOpenChild(x.id)}
 const add=()=>{if(blockedRecovery||formRef.current)return;setError('');setRecoveryStatus('');const next={entry:{...fresh('note',id,''),label:STICKY_LABEL,html:'<p></p>',color:'yellow'}};formRef.current=next;dirtyRef.current=false;setForm(next);beginJournal();recovery.editorOpened();notifyCollectionDraftActions(id)}
 const update=(changes:Partial<Entry>)=>{const f=formRef.current;if(f&&Object.keys(changes).some(k=>!Object.is(f.entry[k as keyof Entry],changes[k as keyof Entry]))){markDraftPending(id);dirtyRef.current=true;const next={...f,entry:{...f.entry,...changes}};formRef.current=next;setForm(next);notifyCollectionDraftActions(id);journal.current?.schedule()}}
 const discard=()=>{const f=formRef.current;if(f&&dirtyRef.current)markDraftSaved(id);formRef.current=null;dirtyRef.current=false;setForm(null);setError('');setRecoveryStatus('');recovery.editorClosed();notifyCollectionDraftActions(id)}
 const finish=()=>{discard();route.current=childId;onOpenChild(undefined)}
 const canDiscard=async()=>{
  if(!formRef.current)return true
  if(running.current||dirtyRef.current&&!window.confirm('Discard this sticky draft?'))return false
  running.current=true;setBusy(true)
  try{await finishJournal();return true}catch{setError('Recovery could not be discarded. Keep this tab open and retry.');return false}
  finally{running.current=false;setBusy(false)}
 }
 const cancel=async()=>{if(await canDiscard())finish()}
 useEffect(()=>registerCollectionGuard(id,{canLeave:async()=>{if(!await canDiscard())return false;discard();return true},handleBack:async()=>{if(!formRef.current&&!childId)return false;await cancel();return true}}),[id,childId,onOpenChild])
 function restoreSticky(restored:RestoredCollectionDraft){
  if(formRef.current||running.current){releaseRecoveryReservation(restored.edit);recovery.editorClosed();return}
  if(!beginJournal(restored)){recovery.editorClosed();setError('Recovery could not be opened. Review it again.');return}
  route.current=childId;const next={original:restored.edit.base,entry:{...restored.edit.row,html:restored.edit.html}}
  formRef.current=next;dirtyRef.current=true;markDraftPending(id);setForm(next);recovery.acknowledgeRestore();setRecoveryStatus('Recovery restored into an unsaved draft. Save to commit.');notifyCollectionDraftActions(id)
 }
 const dirty=dirtyRef.current
 // Form and Island invoke the same explicit atomic Save. No cleanup or
 // minimize path calls this function. Always read the latest in-memory form.
 async function saveSticky():Promise<boolean>{
  if(running.current||!formRef.current)return false
  // Resolve the final local rich/field transaction before taking the durable
  // snapshot. Later edits during the transaction are still kept by the guard below.
  running.current=true;setBusy(true);setError('')
  try{
   if(document.activeElement instanceof HTMLElement&&formRoot.current?.contains(document.activeElement))document.activeElement.blur()
   const before=formRef.current;if(!before)return false
   const fields:Partial<Entry>={},name=titleInput.current?.value??before.entry.name,liveHtml=readHtml.current?.()
   if(name!==before.entry.name)fields.name=name;if(liveHtml!==undefined&&liveHtml!==normalizedInitial.current&&liveHtml!==before.entry.html)fields.html=liveHtml
   if(Object.keys(fields).length)update(fields)
   const current=formRef.current;if(!current)return false
   const html=clean(current.entry.html||'');if(!textOf(html).trim()&&simpleHTML(html)){setError('Enter sticky text.');return false}
   const entry={...current.entry,html,name:current.entry.name.trim()||textOf(html).trim().split('\n')[0].slice(0,100)||'Sticky note',updated:Date.now()}
   const committed=await saveCollectionItemWithProgress(entry,[],current.original)
   let recoveryCleared=true;try{await finishJournal()}catch{journal.current?.abandon();journal.current=null;recoveryCleared=false;toast('Sticky saved. Old recovery cleanup failed; it cannot overwrite saved data.')}
   // If an editor transaction arrives between click and disabled render,
   // preserve that newer draft rather than closing over the saved snapshot.
   const latest=formRef.current
   if(latest&&latest!==current&&latest.entry.id===committed.id){
    const next={original:committed,entry:latest.entry};formRef.current=next;dirtyRef.current=true;markDraftPending(id);setForm(next);setError('Newer changes are still unsaved. Choose Save again.');if(recoveryCleared){beginJournal();journal.current?.schedule()}else setRecoveryStatus('Recovery paused after saved checkpoint cleanup failed. Save newer changes explicitly.');notifyCollectionDraftActions(id);return false
   }
   finish();toast('Sticky saved.');return true
  }catch(e){setError(e instanceof Error?e.message:'Could not save the sticky. Your draft is still open.');return false}
  finally{running.current=false;setBusy(false)}
 }
 saveRef.current=saveSticky
 useEffect(()=>registerCollectionDraftActions(id,{
  getDraft:()=>{const current=formRef.current,owner=get(id);if(!dirtyRef.current||!current||!owner)return undefined
   return {name:displayFileName(owner),childName:current.entry.name.trim()||(current.original?title(current.original):'New sticky'),childId:route.current===current.original?.id?current.original?.id:undefined}},
  save:()=>saveRef.current()
 }),[id])
 function submit(e:React.FormEvent){e.preventDefault();void saveSticky()}

 const entries=useMemo(()=>kids(id).filter(isSticky).sort((a,b)=>b.updated-a.updated||a.id.localeCompare(b.id)),[id,revision])
 const {filtered,searching}=useChunkedCollectionFilter(entries,query,matchStickySearch)
 const last=Math.max(0,Math.ceil(filtered.length/pageSize)-1),p=Math.min(page,last)
 const groups=new Map<string,{note?:Entry;linked:boolean;entries:Entry[]}>()
 for(const x of filtered.slice(p*pageSize,(p+1)*pageSize)){const key=stickyLinkedNoteId(x)||'',group=groups.get(key)||{note:linkedNote(x),linked:!!key,entries:[]};group.entries.push(x);groups.set(key,group)}
 pathDeps.current=new Set(Array.from(groups.values()).flatMap(g=>g.note?chain(g.note.parentId).map(e=>e.id):[]))
 const trash=(entry:Entry)=>modal('Move sticky to Trash?',<p>“{title(entry)}” will stay in Trash until you restore or permanently delete it.</p>,'Move to Trash',async()=>{const x=liveChild(entry.id,id);if(x!==entry)throw Error('This sticky changed. Reopen it and try again.');await patch(x.id,{trash:Date.now(),updated:Date.now()});toast('Sticky moved to Trash.')},true)
 const duplicate=(entry:Entry)=>modal('Duplicate sticky',<p>Make an independent copy in this sticky file?</p>,'Duplicate',async()=>{const x=liveChild(entry.id,id);if(x!==entry)throw Error('This sticky changed. Reopen it and try again.');await transfer([x.id],id,true);toast('Sticky duplicated.')})
 if(form){
  const entry=form.entry,simple=simpleHTML(form.original?.html||'')
  return <section className="sticky-collection panel" aria-label="Sticky editor"><div className="row sticky-collection-head"><strong>{form.original?'Edit sticky':'Add sticky'}</strong><small className="muted">{dirty?'Unsaved draft':'Saved only when you choose Save'}</small></div>
  <form ref={formRoot} className="sticky-collection-form scroll" onSubmit={submit}>
   <label>Title (optional)<input ref={titleInput} aria-label="Sticky title" value={entry.name} onChange={e=>update({name:e.target.value})} maxLength={160} disabled={busy}/></label>
   <div role="group" aria-label="Sticky colour" className="sticky-collection-colours"><span>Colour</span>{colours.map(c=><button key={c} type="button" data-colour={c} aria-label={c+' sticky colour'} aria-pressed={colour(entry.color)===c} disabled={busy} onClick={()=>update({color:c})}>{colour(entry.color)===c?'✓':''}</button>)}</div>
   <OptionalStickyNoteLink entry={entry} disabled={busy} onChange={trick=>update({trick})}/>
   {simple?<StickyFormat key={entry.id} initial={entry.html||''} onChange={html=>update({html})} disabled={busy} onReadHtml={bindEditorSnapshot}/>:<><p className="muted">This existing sticky contains content beyond the small sticky editor. Its original text and attachments will be preserved unchanged.</p><div className="sticky-collection-preview" dangerouslySetInnerHTML={{__html:clean(entry.html||'')}}/></>}
   {error&&<p role="alert" className="delete">{error}</p>}
   {recoveryStatus&&<small className="muted" role="status">{recoveryStatus}</small>}
   <div className="row sticky-collection-actions"><B label="Cancel sticky" disabled={busy} on={cancel}>Cancel</B><button type="submit" className="primary" disabled={busy}>{busy?'Saving…':'Save sticky'}</button></div>
  </form></section>
 }
 return <section className="sticky-collection panel" aria-label="Sticky Notes"><div className="row sticky-collection-head"><strong>Sticky Notes</strong><CollectionExportButton ownerId={id} buildRow={buildStickyExportRow}/><B cls="primary" label="Add sticky" disabled={blockedRecovery} on={add}><Plus/>Add sticky</B></div>
 <CollectionRecoveryBanner recovery={recovery} onRestore={restoreSticky}/>
 <div className="row sticky-collection-search"><Search/><input type="search" aria-label="Search sticky notes" placeholder="Search sticky notes…" value={query} onChange={e=>{setQuery(e.target.value);setPage(0)}}/></div>
 <div className="scroll sticky-collection-scroll" aria-busy={searching}>{error&&<p role="alert">{error}<B label="Return to sticky list" on={finish}>Back</B></p>}
 {searching?<p className="muted" role="status">Searching sticky notes…</p>:!filtered.length?<div className="empty"><StickyNote/><p>{query?'No matching sticky notes.':'No sticky notes yet.'}</p></div>:<>{[...groups].map(([key,group])=><section key={key} className="sticky-linked-group"><div className="row sticky-linked-group-heading"><div><strong>{group.note?title(group.note):group.linked?'Linked note unavailable':'Standalone sticky notes'}</strong>{group.note&&<small className="sticky-linked-destination" title={displayPath(group.note.parentId)}><Link2 size={13} aria-hidden="true"/> Linked · {displayPath(group.note.parentId)}</small>}</div>{group.note&&<B label={'Open linked note '+title(group.note)} disabled={!onOpenFile} on={()=>onOpenFile?.(group.note!.id)}><ExternalLink size={14}/>Open note</B>}</div><div className="sticky-collection-grid">{group.entries.map(x=><article key={x.id} data-sticky-id={x.id} className="sticky-collection-paper" data-colour={colour(x.color)}>
  <button type="button" className="sticky-collection-hit" aria-label={'Edit sticky: '+title(x)} disabled={blockedRecovery} onClick={()=>open(x)}>{showPaperTitle(x)&&<strong>{title(x)}</strong>}<div dangerouslySetInnerHTML={{__html:clean(x.html||'')}}/></button>
  <div className="row sticky-collection-card-actions"><B label={'Duplicate '+title(x)} on={()=>duplicate(x)}><Copy/></B><B label={'Move '+title(x)+' to Trash'} on={()=>trash(x)}><Trash2/></B></div></article>)}</div></section>)}</>}
 </div>{last>0&&<div className="row sticky-collection-pages"><B label="Previous sticky page" disabled={p===0} on={()=>setPage(p-1)}><ChevronLeft/></B><span>Page {p+1} of {last+1}</span><B label="Next sticky page" disabled={p===last} on={()=>setPage(p+1)}><ChevronRight/></B></div>}</section>
}
