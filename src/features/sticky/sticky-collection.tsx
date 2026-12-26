import CollectionSearch from '../../shared/collection-search'
import {useCollectionRecovery,CollectionRecoveryBanner,type RestoredCollectionDraft} from '../../recovery/collection-recovery'
import {createStudyRecoveryJournal,releaseRecoveryReservation} from '../../recovery/notes-recovery'
import {useChunkedCollectionFilter} from '../../shared/use-chunked-collection-filter'
import {saveCollectionItemWithProgress} from '../../shared/manual-save-progress'
import {useCollectionCardMenu} from '../../shared/collection-card-menu'
import {openItemHtmlExport} from '../../shared/html-export-action'
import {CollectionExportButton} from '../../shared/collection-export-button'
import type {CollectionExportBuilder} from '../../shared/collection-export'
import React,{lazy,Suspense,useEffect,useMemo,useRef,useState} from 'react'
import {Plus,StickyNote,Copy,Trash2,ChevronLeft,ChevronRight,ExternalLink,Link2,Download,Edit3} from 'lucide-react'
import {Editor} from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import Highlight from '@tiptap/extension-highlight'
import {TextStyleKit} from '@tiptap/extension-text-style'
import {TaskList,TaskItem} from '@tiptap/extension-list'
import {CompactToolbar,compactMarks,selectedEditorColors} from '../../shared/editor/compact-toolbar'
import {captureFormatSelection,restoreFormatSelection,editorColorMarks,type FormatSelection} from '../../shared/editor/format-selection'
import {prepareClipboardHtml,clipboardContainsMedia} from '../../shared/editor/clipboard-html'
import {type Entry,type Asset,db,clean,get,kids,chain,norm,title,trashed,unsaved,toast,fresh,transfer,patch,markDraftPending,markDraftSaved,stickyLinkedNoteId,linkedNote,linkedStickyRows} from '../../storage/store'
import {STICKY_LABEL,isSticky} from './sticky'
import {OptionalStickyNoteLink} from './sticky-linked-picker'
import {textOf,derivedTitle,showPaperTitle} from './sticky-text'
import {B,modal,prepareStagedAttachment,rasterMime} from '../../shared/common'
import {recordNativeClipboardText,registerManualPasteTarget,notifyClipboardTarget} from '../../desktop/clipboard'
import {registerCollectionGuard,registerCollectionDraftActions,notifyCollectionDraftActions,displayFileName,displayPath} from '../../desktop/collection-routing'
const RichEditor=lazy(()=>import('../../shared/editor/editor'))
import {stickyColours as colours,stickyColour as colour} from './sticky-palette'
export {stickyColours as colours} from './sticky-palette'
const pageSize=48
type Props={id:string;childId?:string;onOpenChild:(id?:string)=>void;onOpenFile?:(id:string)=>void;active?:boolean}
type Form={original?:Entry;entry:Entry}
function hasStickyContent(html:string){
 const t=document.createElement('template');t.innerHTML=html
 return !!textOf(html).trim()||!!t.content.querySelector('figure[data-asset],figure[data-src],figure[data-flowchart]')
}
// Compact passive selectable preview. Do not mount media action
// buttons or open external sources as part of rendering a paper card.
function StickyPaperPreview({html}:{html:string}){
 const host=useRef<HTMLDivElement>(null)
 useEffect(()=>{
  const root=host.current;if(!root)return
  root.innerHTML=clean(html)
  for(const a of root.querySelectorAll('a'))a.replaceWith(...a.childNodes)
  for(const input of root.querySelectorAll('input'))input.replaceWith(document.createTextNode(input.type==='checkbox'?(input.checked?'☑ ':'☐ '):''))
  let live=true,observer:IntersectionObserver|undefined
  const urls:string[]=[]
  const populate=()=>{observer?.disconnect()
   for(const figure of root.querySelectorAll<HTMLElement>('figure[data-asset]')){
    if(figure.dataset.media!=='image')continue
    const id=figure.dataset.asset!,caption=figure.dataset.caption||''
    void db.assets.get(id).then(async asset=>{
     if(!live)return
     if(!asset||!/^image\/(webp|png|jpeg|gif|avif|bmp)$/.test(asset.blob.type)||await rasterMime(asset.blob)!==asset.blob.type){if(live)figure.textContent='Image unavailable';return}
     if(!live)return
     const url=URL.createObjectURL(asset.blob);urls.push(url);const img=document.createElement('img')
     img.alt=caption||asset.name;img.loading='lazy';img.decoding='async';img.onerror=()=>{if(live)figure.textContent='Image preview unavailable'};img.src=url
     if(live)figure.replaceChildren(img)
    }).catch(()=>{if(live)figure.textContent='Image unavailable'})
   }
  }
  if(root.querySelector('figure[data-asset]')){
   if(typeof IntersectionObserver==='undefined')populate()
   else{observer=new IntersectionObserver(entries=>{if(entries.some(e=>e.isIntersecting))populate()},{rootMargin:'200px'});observer.observe(root)}
  }
  return ()=>{live=false;observer?.disconnect();urls.forEach(url=>URL.revokeObjectURL(url))}
 },[html])
 return <div className="sticky-paper-preview" ref={host}/>
}
export function StickyFormat({initial,onChange,disabled,onReadHtml,compact=false}:{initial:string;onChange:(html:string)=>void;disabled:boolean;compact?:boolean;onReadHtml?:(read:(()=>string)|undefined)=>void}){
 const host=useRef<HTMLDivElement>(null),editor=useRef<Editor|null>(null),change=useRef(onChange);change.current=onChange
 const formatSelection=useRef<FormatSelection|undefined>(undefined),lastEditorSelection=useRef<FormatSelection|undefined>(undefined),formattingGesture=useRef<object|null>(null)
 const trackFocusedSelection=(ed:Editor)=>{if(ed.view.hasFocus()){const current={doc:ed.state.doc,selection:ed.state.selection};if(!formattingGesture.current){lastEditorSelection.current=current;formatSelection.current=current}}}
 const [colorMarks,setColorMarks]=useState({clearTextColor:false,clearHighlight:false})
 const [ready,setReady]=useState(false),[marks,setMarks]=useState<string[]>([]),[heading,setHeading]=useState('p'),[textColor,setTextColor]=useState('#222222'),[highlightColor,setHighlightColor]=useState('#fff090')
 useEffect(()=>{
  const syncColors=(ed:Editor)=>{const colors=selectedEditorColors(ed);setTextColor(colors.textColor);setHighlightColor(colors.highlightColor);const found=editorColorMarks(ed);setColorMarks(previous=>previous.clearTextColor===found.clearTextColor&&previous.clearHighlight===found.clearHighlight?previous:found)}
  const sync=(ed:Editor)=>{syncColors(ed);setMarks(compactMarks.filter(m=>ed.isActive(m)));const level=ed.getAttributes('heading').level;setHeading(ed.isActive('heading')&&level>=1&&level<=6?String(level):'p')}
  const ed=new Editor({element:host.current!,extensions:[StarterKit.configure({trailingNode:false,codeBlock:false,code:false,horizontalRule:false,link:false}),TextStyleKit,Highlight.configure({multicolor:true}),TaskList,TaskItem.configure({nested:true})],content:clean(initial||'<p></p>'),parseOptions:{preserveWhitespace:'full'},
   editorProps:{attributes:{class:'sticky-collection-editor',role:'textbox','aria-label':'Sticky text','aria-multiline':'true'},handleDOMEvents:{copy(view,event){
    if(event.isTrusted&&event.target instanceof Element&&!event.target.closest('input,textarea,select,[contenteditable=false]')&&!view.state.selection.empty){const sel=view.state.selection,text=view.state.doc.textBetween(sel.from,sel.to,'\n');recordNativeClipboardText(event,text)}return false
   }},handlePaste(view,event,slice){
    const text=event.clipboardData?.getData('text/plain')||'',files=Array.from(event.clipboardData?.files??[])
    if(files.length||clipboardContainsMedia(event.clipboardData?.getData('text/html')??'')){
     if(slice.content.textBetween(0,slice.content.size,'\n').trim())return false
     if(text.trim()){view.pasteText(text);return true}
     toast('Images are not available in this text editor.');return true
    }
    return false
   },transformPastedHTML:html=>prepareClipboardHtml(html,clean,false),handleDrop(){return true}},
   onUpdate:({editor:ed})=>{trackFocusedSelection(ed);change.current(ed.getHTML());sync(ed)},onSelectionUpdate:({editor:ed})=>{trackFocusedSelection(ed);sync(ed)},onTransaction:({editor:ed,transaction})=>{if(transaction.storedMarksSet&&!transaction.docChanged&&!transaction.selectionSet)sync(ed)}})
  editor.current=ed
  const ownToolbar=(node:EventTarget|null)=>node instanceof Element&&!!node.closest('.sticky-collection-toolbar')&&node.closest('.sticky-collection-format')===host.current?.closest('.sticky-collection-format')
  const abandonFormat=(event:PointerEvent|KeyboardEvent)=>{if(!ownToolbar(event.target)){formattingGesture.current=null;formatSelection.current=undefined;if(!(event.target instanceof Node&&ed.view.dom.contains(event.target)))lastEditorSelection.current=undefined}}
  const abandonFocus=(event:FocusEvent)=>{const target=event.target;if(target instanceof HTMLElement&&target!==document.body&&target!==document.documentElement&&!ownToolbar(target)&&!ed.view.dom.contains(target)){formattingGesture.current=null;formatSelection.current=undefined;lastEditorSelection.current=undefined}}
  const endFormattingGesture=()=>{const token=formattingGesture.current;if(token)setTimeout(()=>{if(formattingGesture.current===token)formattingGesture.current=null},0)}
  document.addEventListener('pointerup',endFormattingGesture,true);document.addEventListener('pointercancel',endFormattingGesture,true)
  document.addEventListener('pointerdown',abandonFormat,true);document.addEventListener('keydown',abandonFormat,true);document.addEventListener('focusin',abandonFocus,true)
  const unregister=registerManualPasteTarget({element:ed.view.dom,accepts:['text'],label:()=>ed.view.dom.closest('.window,dialog')?.getAttribute('aria-label')||'Sticky editor',available:()=>!ed.isDestroyed&&ed.isEditable,insert:async(clip,guard)=>{
   if(clip.kind!=='text')return false;guard()
   const lines=clip.text.split(/\r\n?|\n/),content=lines.length===1?{type:'text',text:clip.text}:lines.map(text=>({type:'paragraph',content:text?[{type:'text',text}]:[]}))
   return ed.commands.insertContentAt(ed.state.selection.to,content)
  }});sync(ed);onReadHtml?.(()=>ed.getHTML());setReady(true);return()=>{formattingGesture.current=null;document.removeEventListener('pointerup',endFormattingGesture,true);document.removeEventListener('pointercancel',endFormattingGesture,true);document.removeEventListener('pointerdown',abandonFormat,true);document.removeEventListener('keydown',abandonFormat,true);document.removeEventListener('focusin',abandonFocus,true);formatSelection.current=undefined;lastEditorSelection.current=undefined;unregister();onReadHtml?.(undefined);editor.current=null;ed.destroy()}
 },[])
 useEffect(()=>{editor.current?.setEditable(!disabled,false);notifyClipboardTarget()},[disabled])
 const rememberFormatting=()=>{const ed=editor.current;if(ed&&!ed.isDestroyed&&ed.isEditable&&!disabled)formatSelection.current=captureFormatSelection(ed,formatSelection.current??lastEditorSelection.current)}
 const toolbarTarget=(target:EventTarget|null)=>target instanceof Element&&!!target.closest('.sticky-collection-toolbar')
 const startFormatting=(event:React.PointerEvent<HTMLDivElement>)=>{if(!toolbarTarget(event.target)||event.button!==0||event.isPrimary===false)return;rememberFormatting();formattingGesture.current={};if(event.target instanceof Element&&event.target.closest('button')&&formatSelection.current)event.preventDefault()}
 const focusFormatting=(event:React.FocusEvent<HTMLDivElement>)=>{if(toolbarTarget(event.target)&&!formatSelection.current)rememberFormatting()}
 const blurFormatting=(event:React.FocusEvent<HTMLDivElement>)=>{if(toolbarTarget(event.relatedTarget)&&!formatSelection.current)rememberFormatting()}
 const run=(f:(e:Editor)=>unknown)=>{const ed=editor.current;if(!ed||ed.isDestroyed||disabled||!ed.isEditable)return;const held=formatSelection.current??captureFormatSelection(ed,lastEditorSelection.current);if(!restoreFormatSelection(ed,held)){formatSelection.current=undefined;toast('Text selection changed. Select the text again.');return}f(ed);formatSelection.current={doc:ed.state.doc,selection:ed.state.selection};lastEditorSelection.current=formatSelection.current}
 return <div className="sticky-collection-format" onPointerDownCapture={startFormatting} onFocusCapture={focusFormatting} onBlurCapture={blurFormatting}><span className="sticky-collection-label">Sticky text</span>{!compact&&<div role="toolbar" aria-label="Sticky formatting" className="sticky-collection-toolbar basic-editor-tools">
 <CompactToolbar active={marks} heading={heading} textColor={textColor} highlightColor={highlightColor} {...colorMarks} disabled={!ready||disabled} run={run}/></div>}<div ref={host}/></div>
}
function liveChild(id:string,owner:string){const x=get(id);return x&&x.parentId===owner&&isSticky(x)&&!trashed(id)?x:undefined}
const matchStickySearch=(x:Entry,q:string)=>norm(x.name+' '+textOf(x.html||'')+' '+(linkedNote(x)?.name??'')).includes(q)
const buildStickyExportRow:CollectionExportBuilder=async(row,{signal})=>{signal.throwIfAborted();const note=linkedNote(row),target=note?displayPath(note.id):stickyLinkedNoteId(row)?'Linked note unavailable':'Standalone';const date=new Date(row.updated);return {id:row.id,title:title(row),group:target,fields:[{label:'Linked note',value:target},{label:'Colour',value:row.color||'yellow'},{label:'Updated',value:Number.isFinite(date.getTime())?date.toLocaleString():'Unknown date'}],richHtml:row.html??''}}
export default function StickyCollection({id,childId,onOpenChild,onOpenFile,active=true}:Props){
 const [revision,setRevision]=useState(0),[query,setQuery]=useState(''),[page,setPage]=useState(0),[form,setForm]=useState<Form|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('')
 const running=useRef(false),staged=useRef(new Map<string,Asset>()),attachmentBusyRef=useRef(false),readyRef=useRef(false),route=useRef<string|undefined>(undefined),formRef=useRef<Form|null>(null),dirtyRef=useRef(false),saveRef=useRef<()=>Promise<boolean>>(async()=>false)
 const [editorReady,setEditorReady]=useState(false),[attachmentBusy,setAttachmentBusy]=useState(false)
 const editorFocusOrigin=useRef<Element|null>(null),activeEditorRef=useRef(active);activeEditorRef.current=active
 const onEditorReady=(value:boolean)=>{readyRef.current=value;setEditorReady(value);if(value){const origin=editorFocusOrigin.current;editorFocusOrigin.current=null;const focused=document.activeElement;if((!focused||focused===document.body||focused===origin||!focused.isConnected)&&formRef.current&&activeEditorRef.current&&!formRoot.current?.closest('[hidden],[inert]'))formRoot.current?.querySelector<HTMLElement>('.sticky-collection-editor[contenteditable=true]')?.focus({preventScroll:true})}}
 const onAttachmentBusy=(value:boolean)=>{attachmentBusyRef.current=value;setAttachmentBusy(value)
  // Hold the owner while staged image ingestion is active, even if its
  // initially clean rich content has not yet changed.
  if(value)markDraftPending(id);else if(!dirtyRef.current)markDraftSaved(id)
 }
 const formRoot=useRef<HTMLFormElement>(null),readHtml=useRef<(()=>string)|undefined>(undefined),normalizedInitial=useRef<string|undefined>(undefined)
 const bindEditorSnapshot=(reader:(()=>string)|undefined)=>{readHtml.current=reader;normalizedInitial.current=reader?.()}
 const recovery=useCollectionRecovery(id),blockedRecovery=!recovery.ready||!!recovery.offer||recovery.busy
 const journal=useRef<ReturnType<typeof createStudyRecoveryJournal>|null>(null),[recoveryStatus,setRecoveryStatus]=useState(''),mounted=useRef(true)
 function beginJournal(restored?:RestoredCollectionDraft){
  const owner=get(id);if(!owner)return false
  try{journal.current=createStudyRecoveryJournal(id,owner,()=>{const f=formRef.current;return f&&dirtyRef.current?{base:f.original,row:f.entry,html:f.entry.html??'',assets:staged.current,queued:[]}:null},status=>{if(mounted.current)setRecoveryStatus(status)},restored?.revision,restored?.edit.reservation);recovery.editorOpened();return true}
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
  const next=original?{original,entry:{...original}}:null;if(next)editorFocusOrigin.current=document.activeElement;staged.current.clear();readyRef.current=false;setEditorReady(false);formRef.current=next;dirtyRef.current=false;setForm(next);notifyCollectionDraftActions(id);if(next)beginJournal()
  if(childId&&!original)setError('This sticky is unavailable. Return to the sticky list.')
 },[childId,id,blockedRecovery])
 const open=(x:Entry)=>{if(!blockedRecovery)onOpenChild(x.id)}
 const add=()=>{if(blockedRecovery||formRef.current)return;editorFocusOrigin.current=document.activeElement;staged.current.clear();readyRef.current=false;setEditorReady(false);setError('');setRecoveryStatus('');const next={entry:{...fresh('note',id,''),label:STICKY_LABEL,html:'<p></p>',color:'yellow'}};formRef.current=next;dirtyRef.current=false;setForm(next);beginJournal();notifyCollectionDraftActions(id)}
 const update=(changes:Partial<Entry>)=>{const f=formRef.current;if(f&&Object.keys(changes).some(k=>!Object.is(f.entry[k as keyof Entry],changes[k as keyof Entry]))){markDraftPending(id);dirtyRef.current=true;const next={...f,entry:{...f.entry,...changes}};formRef.current=next;setForm(next);notifyCollectionDraftActions(id);journal.current?.schedule()}}
 const discard=()=>{staged.current.clear();readyRef.current=false;setEditorReady(false);const f=formRef.current;if(f&&dirtyRef.current)markDraftSaved(id);formRef.current=null;dirtyRef.current=false;setForm(null);setError('');setRecoveryStatus('');recovery.editorClosed();notifyCollectionDraftActions(id)}
 const finish=()=>{discard();route.current=childId;onOpenChild(undefined)}
 const canDiscard=async(confirmDiscard=true)=>{
  if(!formRef.current)return true
  if(attachmentBusyRef.current){toast('Wait for the attachment to finish before leaving this sticky.');return false}
  if(running.current||confirmDiscard&&dirtyRef.current&&!window.confirm('Discard this sticky draft?'))return false
  running.current=true;setBusy(true)
  try{await finishJournal();return true}catch{setError('Recovery could not be discarded. Keep this tab open and retry.');return false}
  finally{running.current=false;setBusy(false)}
 }
 const cancel=async()=>{if(await canDiscard())finish()}
 useEffect(()=>registerCollectionGuard(id,{canLeave:async()=>{if(!await canDiscard())return false;discard();return true},handleBack:async()=>{if(!formRef.current&&!childId)return false;await cancel();return true}}),[id,childId,onOpenChild])
 function restoreSticky(restored:RestoredCollectionDraft){
  if(formRef.current||running.current){releaseRecoveryReservation(restored.edit);recovery.editorClosed();return}
  editorFocusOrigin.current=document.activeElement;staged.current=new Map(restored.edit.assets);readyRef.current=false;setEditorReady(false)
  if(!beginJournal(restored)){staged.current.clear();recovery.editorClosed();setError('Recovery could not be opened. Review it again.');return}
  route.current=childId;const next={original:restored.edit.base,entry:{...restored.edit.row,html:restored.edit.html}}
  formRef.current=next;dirtyRef.current=true;markDraftPending(id);setForm(next);recovery.acknowledgeRestore();setRecoveryStatus('Recovery restored into an unsaved draft. Save to commit.');notifyCollectionDraftActions(id)
 }
 const dirty=dirtyRef.current
 // Form and Island invoke the same explicit atomic Save. No cleanup or
 // minimize path calls this function. Always read the latest in-memory form.
 async function saveSticky():Promise<boolean>{
  if(running.current||attachmentBusyRef.current||!readyRef.current||!formRef.current){setError('Wait for the editor or attachment to finish before saving.');return false}
  // Resolve the final local rich/field transaction before taking the durable
  // snapshot. Later edits during the transaction are still kept by the guard below.
  running.current=true;setBusy(true);setError('')
  try{
   if(document.activeElement instanceof HTMLElement&&formRoot.current?.contains(document.activeElement))document.activeElement.blur()
   const before=formRef.current;if(!before)return false
   const fields:Partial<Entry>={},liveHtml=readHtml.current?.()
   if(liveHtml!==undefined&&liveHtml!==normalizedInitial.current&&liveHtml!==before.entry.html)fields.html=liveHtml
   if(Object.keys(fields).length)update(fields)
   const current=formRef.current;if(!current)return false
   const html=clean(current.entry.html||'');if(!hasStickyContent(html)){setError('Enter sticky text.');return false}
   const entry={...current.entry,html,name:current.original?.name||current.entry.name.trim()||derivedTitle(html),updated:Date.now()}
   const committed=await saveCollectionItemWithProgress(entry,Array.from(staged.current.values()),current.original)
   let recoveryCleared=true;try{await finishJournal()}catch{journal.current?.abandon();journal.current=null;recoveryCleared=false;toast('Sticky saved. Old recovery cleanup failed; it cannot overwrite saved data.')}
   // If an editor transaction arrives between click and disabled render,
   // preserve that newer draft rather than closing over the saved snapshot.
   const latest=formRef.current
   if(latest&&latest!==current&&latest.entry.id===committed.id){
    const saved=document.createElement('template');saved.innerHTML=committed.html||''
    for(const figure of saved.content.querySelectorAll<HTMLElement>('figure[data-asset]'))if(figure.dataset.asset)staged.current.delete(figure.dataset.asset)
    const next={original:committed,entry:{...latest.entry,name:committed.name}};formRef.current=next;dirtyRef.current=true;markDraftPending(id);setForm(next);setError('Newer changes are still unsaved. Choose Save again.');if(recoveryCleared){beginJournal();journal.current?.schedule()}else setRecoveryStatus('Recovery paused after saved checkpoint cleanup failed. Save newer changes explicitly.');notifyCollectionDraftActions(id);return false
   }
   finish();toast('Sticky saved.');return true
  }catch(e){setError(e instanceof Error?e.message:'Could not save the sticky. Your draft is still open.');return false}
  finally{running.current=false;setBusy(false)}
 }
 saveRef.current=saveSticky
 const storeAttachment=async(file:File,image:boolean,quality:'compressed'|'hd'='compressed')=>{
  const owner=formRef.current?.entry.id
  if(!owner||running.current)throw Error('Sticky editor unavailable. Nothing was saved.')
  const asset=await prepareStagedAttachment(file,image,quality)
  if(!mounted.current||formRef.current?.entry.id!==owner)throw Error('Sticky editor closed. Nothing was saved.')
  staged.current.set(asset.id,asset)
  return asset.id
 }
 const resolveAttachment=async(assetId:string)=>staged.current.get(assetId)
 useEffect(()=>registerCollectionDraftActions(id,{
  getDraft:()=>{const current=formRef.current,owner=get(id);if(!dirtyRef.current||!current||!owner)return undefined
   return {name:displayFileName(owner),childName:current.entry.name.trim()||(current.original?title(current.original):textOf(current.entry.html||'').trim()?derivedTitle(current.entry.html||''):'New sticky'),childId:route.current===current.original?.id?current.original?.id:undefined}},
  save:()=>saveRef.current(),discard:async()=>{if(!await canDiscard(false))return false;finish();return true}
 }),[id])
 function submit(e:React.FormEvent){e.preventDefault();void saveSticky()}

 const entries=useMemo(()=>kids(id).filter(isSticky).sort((a,b)=>b.updated-a.updated||a.id.localeCompare(b.id)),[id,revision])
 const {filtered,searching}=useChunkedCollectionFilter(entries,query,matchStickySearch)
 const last=Math.max(0,Math.ceil(filtered.length/pageSize)-1),p=Math.min(page,last)
 const groups=new Map<string,{note?:Entry;linked:boolean;entries:Entry[]}>()
 for(const x of filtered.slice(p*pageSize,(p+1)*pageSize)){const key=stickyLinkedNoteId(x)||'',group=groups.get(key)||{note:linkedNote(x),linked:!!key,entries:[]};group.entries.push(x);groups.set(key,group)}
 pathDeps.current=new Set(Array.from(groups.values()).flatMap(g=>g.note?chain(g.note.parentId).map(e=>e.id):[]))
 const cardsBlocked=useRef(false);cardsBlocked.current=blockedRecovery||!!form||busy
 const requireSaved=(entry:Entry,checkPending=true)=>{
  if(cardsBlocked.current||formRef.current||checkPending&&unsaved())throw Error('Save or cancel open work before changing or exporting a sticky.')
  const x=liveChild(entry.id,id);if(x!==entry)throw Error('This sticky changed. Reopen it and try again.');return x
 }
 const trash=(entry:Entry)=>modal('Move sticky to Trash?',<p>“{title(entry)}” will stay in Trash until you restore or permanently delete it.</p>,'Move to Trash',async()=>{const x=requireSaved(entry,false);await patch(x.id,{trash:Date.now()});toast('Sticky moved to Trash.')},true)
 const duplicate=(entry:Entry)=>modal('Duplicate sticky',<p>Make an independent copy in this sticky file? Its saved note link and reusable image references stay intact.</p>,'Duplicate',async()=>{const x=requireSaved(entry);await transfer([x.id],id,true,()=>{requireSaved(entry,false)});toast('Sticky duplicated.')})
 const exportCard=async(entry:Entry,format:'pdf'|'png')=>{const row=requireSaved(entry),{exportSavedStudyCard}=await import('../../shared/individual-study-card-export');requireSaved(row);await exportSavedStudyCard(id,row,format,buildStickyExportRow)}
 const context=useCollectionCardMenu<Entry>(title,entry=>[
  {label:'Edit',icon:<Edit3/>,disabled:cardsBlocked.current,run:()=>{requireSaved(entry,false);open(entry)}},
  {label:'Duplicate',icon:<Copy/>,disabled:cardsBlocked.current,run:()=>{requireSaved(entry);duplicate(entry)}},
  {label:'Save PDF',icon:<Download/>,disabled:cardsBlocked.current,run:()=>exportCard(entry,'pdf')},
  {label:'Save PNG',icon:<Download/>,disabled:cardsBlocked.current,run:()=>exportCard(entry,'png')},
  {label:'Save as HTML',icon:<Download/>,disabled:cardsBlocked.current,run:()=>openItemHtmlExport(requireSaved(entry))},
  {label:'Delete',icon:<Trash2/>,danger:true,disabled:cardsBlocked.current,run:()=>{requireSaved(entry,false);trash(entry)}}
 ],active&&!form)
 if(form){
  const entry=form.entry
  return <section className="sticky-collection panel" aria-label="Sticky editor"><div className="row sticky-collection-head"><strong>{form.original?'Edit sticky':'Add sticky'}</strong><small className="muted">{dirty?'Unsaved draft':'Saved only when you choose Save'}</small></div>
  <form ref={formRoot} className="sticky-collection-form" onSubmit={submit} onKeyDown={e=>{if((e.metaKey||e.ctrlKey)&&!e.altKey&&e.key.toLowerCase()==='s'){e.preventDefault();e.stopPropagation();if(!busy)void saveSticky()}}}>
   <div className="sticky-collection-fields scroll">
   <div role="group" aria-label="Sticky colour" className="sticky-collection-colours"><span className="sticky-colour-label">Colour</span>{colours.map(c=><button key={c} type="button" data-colour={c} aria-label={c+' sticky colour'} title={c[0].toUpperCase()+c.slice(1)} aria-pressed={colour(entry.color)===c} disabled={busy} onClick={()=>update({color:c})}>{colour(entry.color)===c?'✓':''}</button>)}</div>
   <OptionalStickyNoteLink entry={entry} disabled={busy} onChange={trick=>update({trick})}/>
   <div className="sticky-collection-format"><span className="sticky-collection-label">Sticky text</span>
    <fieldset disabled={busy} className="sticky-rich-fieldset"><Suspense fallback={<p role="status">Opening editor…</p>}><RichEditor toolbarMode="basic" key={entry.id} initial={entry.html||''} accessibleLabel="Sticky text" surfaceClassName="sticky-collection-editor" imagesOnly disabled={busy} onChange={html=>update({html})} onReadHtml={bindEditorSnapshot} onReady={onEditorReady} onAttachmentBusy={onAttachmentBusy} storeAttachment={storeAttachment} resolveAttachment={resolveAttachment}/></Suspense></fieldset>
   </div>
   {error&&<p role="alert" className="delete">{error}</p>}
   {recoveryStatus&&<small className="muted" role="status">{recoveryStatus}</small>}</div>
   <div className="row sticky-collection-actions"><B label="Cancel sticky" disabled={busy||attachmentBusy} on={cancel}>Cancel</B><button type="submit" className="primary" disabled={busy||attachmentBusy||!editorReady}>{busy?'Saving…':attachmentBusy?'Preparing attachment…':'Save sticky'}</button></div>
  </form></section>
 }
 return <section className="sticky-collection panel" aria-label="Sticky Notes"><div className="row sticky-collection-head sticky-collection-list-head"><strong className="sr-only">Sticky Notes</strong><CollectionSearch label="Search sticky notes" value={query} onChange={value=>{setQuery(value);setPage(0)}}/><div className="collection-toolbar-actions"><CollectionExportButton ownerId={id} buildRow={buildStickyExportRow} compact/><B cls="primary" label="Add sticky" disabled={blockedRecovery} on={add}><Plus/>Add sticky</B></div></div>
 <CollectionRecoveryBanner recovery={recovery} onRestore={restoreSticky}/>
 <small className="sticky-collection-count" role="status">{searching?'Searching sticky notes…':<>{filtered.length} {filtered.length===1?'sticky note':'sticky notes'}</>}</small>
 <div className="scroll sticky-collection-scroll" aria-busy={searching}>{error&&<p role="alert">{error}<B label="Return to sticky list" on={finish}>Back</B></p>}
 {searching?null:!filtered.length?<div className="empty"><StickyNote/><p>{query?'No matching sticky notes.':'No sticky notes yet.'}</p></div>:<>{[...groups].map(([key,group])=><section key={key} className="sticky-linked-group"><div className="row sticky-linked-group-heading"><div><strong>{group.note?title(group.note):group.linked?'Linked note unavailable':'Standalone sticky notes'}</strong>{group.note&&<small className="sticky-linked-destination" title={displayPath(group.note.parentId)}><Link2 size={13} aria-hidden="true"/> Linked · {displayPath(group.note.parentId)}</small>}</div>{group.note&&<B label={'Open linked note '+title(group.note)} disabled={!onOpenFile} on={()=>onOpenFile?.(group.note!.id)}><ExternalLink size={14}/>Open note</B>}</div><div className="sticky-collection-grid">{group.entries.map(x=><article key={x.id} data-sticky-id={x.id} className="sticky-collection-paper" data-colour={colour(x.color)} tabIndex={-1} aria-label={title(x)} {...context.cardProps(x)}>
  <div className="sticky-collection-hit" data-study-readable>{showPaperTitle(x)&&<strong>{title(x)}</strong>}<StickyPaperPreview html={x.html||''}/></div>
  <div className="row sticky-collection-card-actions"><B label={'Edit sticky: '+title(x)} disabled={blockedRecovery} on={()=>open(x)}><Edit3/></B><B label={'Duplicate '+title(x)} disabled={blockedRecovery||busy} on={()=>duplicate(x)}><Copy/></B><B label={'Move '+title(x)+' to Trash'} disabled={blockedRecovery||busy} on={()=>trash(x)}><Trash2/></B></div></article>)}</div></section>)}</>}
 </div>{last>0&&<div className="row sticky-collection-pages"><B label="Previous sticky page" disabled={p===0} on={()=>setPage(p-1)}><ChevronLeft/></B><span>Page {p+1} of {last+1}</span><B label="Next sticky page" disabled={p===last} on={()=>setPage(p+1)}><ChevronRight/></B></div>}{context.menu}</section>
}
