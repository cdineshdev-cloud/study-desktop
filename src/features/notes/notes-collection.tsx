import {useCollectionCardMenu} from '../../shared/collection-card-menu'
import {useEntrySnapshot} from '../../storage/entry-subscription'
import CollectionSearch from '../../shared/collection-search'
import {createNotesRecoveryJournal,noteRecoveryOffer,restoreNotesRecovery,discardNotesRecovery,releaseRecoveryReservation,type RecoveryOffer,type RecoveryEdit,canonicalRecoveryEntry} from '../../recovery/notes-recovery'
import {useChunkedCollectionFilter} from '../../shared/use-chunked-collection-filter'
import {saveCollectionItemWithProgress} from '../../shared/manual-save-progress'
import {openItemHtmlExport} from '../../shared/html-export-action'
import {NotesExportButton} from './notes-export-button'
import type {CollectionExportBuilder} from '../../shared/collection-export'
import React,{lazy,Suspense,useCallback,useEffect,useId,useMemo,useRef,useState} from 'react'
import {ArrowLeft,Download,FileText,Paperclip,Pencil,Plus,Trash2,Copy,AppWindow,StickyNote as StickyIcon,ExternalLink,Link2,ChevronRight,X} from 'lucide-react'
import {B,Rich,prepareStagedAttachment,rasterMime} from '../../shared/common'
import {type Asset,type Entry,db,fresh,get,kids,chain,linkedStickyRows,clean,stickyNoteMarker,STICKY_LABEL,markDraftPending,markDraftSaved,match,norm,patch,title,toast,trashed,transfer,type StudyChange} from '../../storage/store'
import LazyOutletBoundary from '../../shared/lazy-outlet-boundary'
import {showPaperTitle,derivedTitle,textOf,randomLinkedColour} from '../sticky/sticky-text'
import {registerCollectionGuard,registerCollectionDraftActions,notifyCollectionDraftActions,displayFileName,displayPath} from '../../desktop/collection-routing'
const LinkedStickyDialog=lazy(()=>import('../sticky/linked-sticky-dialog'))
const QueuedStickyEditor=lazy(()=>import('../sticky/queued-sticky-editor'))
const Editor=lazy(()=>import('../../shared/editor/editor'))
/** Saved reader outline derived only from the rendered sanitized note.
 * Never writes heading IDs or navigation metadata to the saved document. */
function NoteReaderBody({html,active=true,id}:{html:string;active?:boolean;id?:string}){
 const body=useRef<HTMLDivElement>(null),details=useRef<HTMLDetailsElement>(null),frame=useRef(0)
 const [headings,setHeadings]=useState<Array<{index:number;level:number;label:string}>>([]),[limit,setLimit]=useState(80)
 const selector='.rich > h1,.rich > h2,.rich > h3,.rich > h4,.rich > h5,.rich > h6'
 useEffect(()=>{
  const current=body.current
  setLimit(80);if(details.current)details.current.open=false
  const headings=active&&current?Array.from(current.querySelectorAll<HTMLElement>(selector)).flatMap((el,index)=>{
   const label=(el.textContent||'').replace(/\s+/g,' ').trim()
   return label?[{index,level:Number(el.tagName.slice(1)),label}]:[]
  }):[]
  setHeadings(headings)
  return()=>{if(frame.current)cancelAnimationFrame(frame.current);frame.current=0}
 },[html,active])
 const go=(index:number)=>{
  if(frame.current)cancelAnimationFrame(frame.current)
  if(details.current)details.current.open=false
  frame.current=requestAnimationFrame(()=>{
   frame.current=0
   const heading=body.current?.querySelectorAll<HTMLElement>(selector)[index]
   if(!heading?.isConnected)return
   const scroll=body.current?.closest('.notes-collection'),toolbar=body.current?.closest('.notes-reading')?.querySelector('.notes-detail-toolbar')
   const margin=scroll&&toolbar?Math.max(14,toolbar.getBoundingClientRect().bottom-scroll.getBoundingClientRect().top+14):14
   const previous=heading.style.scrollMarginBlockStart
   heading.tabIndex=-1;heading.style.scrollMarginBlockStart=margin+'px'
   heading.focus({preventScroll:true});heading.scrollIntoView({block:'start',behavior:'auto'})
   heading.style.scrollMarginBlockStart=previous
  })
 }
 return <>{headings.length>1&&<details ref={details} className="notes-reader-outline"><summary>Contents ({headings.length})</summary><nav aria-label="Note contents"><ol>{headings.slice(0,limit).map(h=><li key={h.index} style={{paddingInlineStart:Math.min(3,Math.max(0,h.level-1))*8}}><button type="button" onClick={()=>go(h.index)}>{h.label}</button></li>)}</ol>{headings.length>limit&&<button type="button" onClick={()=>setLimit(n=>n+80)}>Show more headings</button>}</nav></details>}<div ref={body} className="notes-reader-body" id={id}>{active&&<Rich html={html}/>}</div></>
}
type Props={id:string;childId?:string;onOpenNoteWindow?:(id:string)=>void;noteEditRequest?:string;onOpenChild:(id?:string)=>void;onOpenFile?:(id:string)=>void;active?:boolean}
type Edit=RecoveryEdit
const draftChanged=(edit:Edit)=>edit.assets.size>0||edit.queued.length>0||!!edit.queueOpen||edit.row.name!==(edit.base?.name??'')||(edit.row.label??'')!==(edit.base?.label??'')||edit.html!==(edit.base?.html??'')
const normalizedTopic=(row:Entry)=>(row.label??'').split(',')[0].trim()
const excerptBlocks=new Set(['P','DIV','BR','H1','H2','H3','H4','H5','H6','LI','UL','OL','PRE','BLOCKQUOTE','HR','TABLE','TR','TD','TH','FIGURE'])
/** Keep words split by block/line breaks separate, without introducing spaces
 * inside inline formatting (net<strong>work</strong> stays network).
 * Stop walking once the card's bounded preview is full. */
function noteExcerpt(fragment:DocumentFragment){
 let text=''
 const append=(value:string)=>{let part=value.replace(/\s+/g,' ');if(!text||text.endsWith(' '))part=part.replace(/^ /,'');text=(text+part).slice(0,180)}
 const visit=(node:Node)=>{
  if(text.length>=180)return
  if(node.nodeType===Node.TEXT_NODE){append(node.textContent??'');return}
  const block=node.nodeType===Node.ELEMENT_NODE&&excerptBlocks.has((node as Element).tagName)
  if(block)append(' ')
  for(const child of node.childNodes){visit(child);if(text.length>=180)break}
  if(block)append(' ')
 }
 visit(fragment);return text.trim()
}
function describe(html:string){
 const node=document.createElement('template');node.innerHTML=html
 const cover=node.content.querySelector<HTMLElement>('figure[data-asset][data-media=image]')
 const count=node.content.querySelectorAll('figure[data-asset],figure[data-src]').length
 const excerpt=noteExcerpt(node.content)
 return {cover:cover?.dataset.asset,count,excerpt}
}
function Cover({asset}:{asset:string}){
 const ref=useRef<HTMLDivElement>(null),[url,setUrl]=useState('')
 useEffect(()=>{
  let live=true,objectUrl='',observer:IntersectionObserver|undefined
  setUrl('')
  const load=()=>{observer?.disconnect();void db.assets.get(asset).then(async value=>{
   if(!value||!live||!/^image\/(webp|png|jpeg|gif|avif|bmp)$/.test(value.blob.type)||await rasterMime(value.blob)!==value.blob.type||!live)return
   objectUrl=URL.createObjectURL(value.blob);setUrl(objectUrl)
  }).catch(()=>{})}
  if(typeof IntersectionObserver==='undefined')load();else{observer=new IntersectionObserver(entries=>{if(entries.some(e=>e.isIntersecting))load()},{rootMargin:'160px'});if(ref.current)observer.observe(ref.current)}
  return()=>{live=false;observer?.disconnect();if(objectUrl)URL.revokeObjectURL(objectUrl)}
 },[asset])
 return <div className="notes-cover" ref={ref} aria-hidden="true">{url?<img alt="" src={url} loading="lazy" decoding="async" onError={()=>setUrl('')}/>:<FileText size={24}/>}</div>
}
/** Older backups may contain finite numbers beyond the ECMAScript Date range.
 * Display a neutral fallback without altering the stored timestamp. */
function NoteDate({updated}:{updated:number}){
 const date=new Date(updated)
 if(!Number.isFinite(date.getTime()))return <span>Unknown date</span>
 return <time dateTime={date.toISOString()}>{date.toLocaleDateString()}</time>
}
function NoteCard({entry,onOpen,menuProps}:{entry:Entry;onOpen:()=>void;menuProps?:React.HTMLAttributes<HTMLElement>}){
 const info=useMemo(()=>describe(entry.html??''),[entry.html])
 return <article className="notes-card" tabIndex={0} onClick={onOpen} {...menuProps} aria-label={title(entry)+' note preview'}>
  {info.cover&&<Cover asset={info.cover}/>}
  <div className="notes-card-title-row"><strong data-study-readable>{title(entry)}</strong><button type="button" className="notes-card-open" onClick={onOpen} aria-label={'Open note '+title(entry)} title="Open note"><ChevronRight size={18} aria-hidden="true"/></button></div>
  <span className="notes-excerpt" data-study-readable>{info.excerpt||'Open note to view its content.'}</span>
  <span className="notes-meta"><NoteDate updated={entry.updated}/>{info.count>0&&<span><Paperclip size={13} aria-hidden="true"/> {info.count}</span>}</span>
 </article>
}
const buildNotesExportRow:CollectionExportBuilder=async(row,{signal})=>{signal.throwIfAborted();return {id:row.id,title:title(row),richHtml:row.html??''}}
export default function NotesCollection({id,childId,onOpenChild,onOpenFile,onOpenNoteWindow,noteEditRequest,active=true}:Props){
 const [revision,setRevision]=useState(0),[query,setQuery]=useState(''),[limit,setLimit]=useState(48),[collapsed,setCollapsed]=useState<Set<string>>(new Set())
 const [editing,setEditing]=useState<Edit|null>(null),editRef=useRef<Edit|null>(null),[preview,setPreview]=useState(false)
 const journal=useRef<ReturnType<typeof createNotesRecoveryJournal>|null>(null),offerRef=useRef<RecoveryOffer|undefined>(undefined),recoveryChecking=useRef(true)
 const [offer,setOffer]=useState<RecoveryOffer>(),[recoveryReady,setRecoveryReady]=useState(false),[recoveryStatus,setRecoveryStatus]=useState(''),[recoveryBusy,setRecoveryBusy]=useState(false)
 const setRecoveryOffer=(value:RecoveryOffer|undefined)=>{offerRef.current=value;setOffer(value)}
 const beginJournal=(expectedRevision?:number,reservation?:RecoveryEdit['reservation'])=>{
  const owner=get(id);if(!owner)return false
  try{journal.current=createNotesRecoveryJournal(id,owner,()=>{const draft=editRef.current;return draft&&draftChanged(draft)?draft:null},message=>{if(live.current)setRecoveryStatus(message)},expectedRevision,reservation);return true}
  catch(e){setRecoveryStatus('Recovery unavailable. Keep this tab open and Save.');return false}
 }
 const checkpoint=()=>{if(journal.current)void journal.current.checkpoint()}
 useEffect(()=>{
  let mounted=true;recoveryChecking.current=true
  const refresh=()=>{if(editRef.current)return;void noteRecoveryOffer(id).then(value=>{if(mounted&&!editRef.current)setRecoveryOffer(value)},()=>{if(mounted)setRecoveryStatus('Recovery unavailable. Notes still work; Save explicitly.')}).finally(()=>{if(mounted){recoveryChecking.current=false;setRecoveryReady(true)}})}
  refresh();window.addEventListener('study-recovery-resolved',refresh)
  const visibility=()=>{if(document.hidden)checkpoint()}
  window.addEventListener('pagehide',checkpoint);document.addEventListener('visibilitychange',visibility)
  return()=>{mounted=false;window.removeEventListener('study-recovery-resolved',refresh);window.removeEventListener('pagehide',checkpoint);document.removeEventListener('visibilitychange',visibility);journal.current?.abandon()}
 },[id])

 const resolvePreview=useCallback(async (asset:string)=>editRef.current?.assets.get(asset),[])
 const [saving,setSaving]=useState(false),busyRef=useRef(false),[attachmentBusy,setAttachmentBusy]=useState(false),attachmentRef=useRef(false),[ready,setReady]=useState(false),[error,setError]=useState('')
 const listId=useId(),root=useRef<HTMLElement>(null),readyRef=useRef(false),saveRef=useRef<()=>Promise<boolean>>(async()=>false)
 const documentEditing=!!editing&&!editing.linkedOnly
 useEffect(()=>{
  const host=root.current;if(!host||!documentEditing)return
  let frame=0
  const measure=()=>{frame=0;const vv=window.visualViewport,r=host.getBoundingClientRect(),top=vv?.offsetTop??0,bottom=top+(vv?.height??window.innerHeight);host.toggleAttribute('data-short-writing-area',Math.min(r.bottom,bottom)-Math.max(r.top,top)<260)}
  const schedule=()=>{if(!frame)frame=requestAnimationFrame(measure)}
  measure();window.addEventListener('resize',schedule);window.visualViewport?.addEventListener('resize',schedule);window.visualViewport?.addEventListener('scroll',schedule)
  return()=>{cancelAnimationFrame(frame);window.removeEventListener('resize',schedule);window.visualViewport?.removeEventListener('resize',schedule);window.visualViewport?.removeEventListener('scroll',schedule);host.removeAttribute('data-short-writing-area')}
 },[documentEditing])

 const readHtml=useRef<(()=>string)|undefined>(undefined),normalizedInitial=useRef<string|undefined>(undefined),htmlEdited=useRef(false),committingNote=useRef(false)
 const resetEditorSnapshot=()=>{readHtml.current=undefined;normalizedInitial.current=undefined;htmlEdited.current=false}
 const bindEditorSnapshot=(read:(()=>string)|undefined)=>{readHtml.current=read;if(read&&normalizedInitial.current===undefined)normalizedInitial.current=read()}

 const editorReady=(value:boolean)=>{readyRef.current=value;setReady(value)}
 const [exportStatus,setExportStatus]=useState(''),[exportBusy,setExportBusy]=useState(false),[linkedLimit,setLinkedLimit]=useState(24),[linkDialogBusy,setLinkDialogBusy]=useState(false)
 const [readingScale,setReadingScale]=useState<'compact'|'comfortable'|'large'>(()=>{try{const v=localStorage.getItem('study-reading-scale');return v==='compact'||v==='large'?v:'comfortable'}catch{return 'comfortable'}})
 const changeReadingScale=(next:'compact'|'comfortable'|'large')=>{setReadingScale(next);try{localStorage.setItem('study-reading-scale',next)}catch{}}
 const exporting=useRef(false),live=useRef(true),selectedRef=useRef(childId);selectedRef.current=childId
 useEffect(()=>{live.current=true;return()=>{live.current=false}},[])
 useEffect(()=>{setExportStatus('');setLinkedLimit(24)},[childId])
 async function exportNote(row:Entry,kind:'pdf'|'png',requireSelection=true){
  if(exporting.current)return
  exporting.current=true;setExportBusy(true);setExportStatus('')
  const linked=linkedStickyRows(row.id)
  const current=()=>{const actual=linkedStickyRows(row.id);return live.current&&(!requireSelection||selectedRef.current===row.id)&&get(row.id)===row&&!trashed(row.id)&&actual.length===linked.length&&actual.every((x,i)=>x===linked[i])}
  try{const mod=await import('../../shared/collection-export');if(!current())return
   const result=await mod.exportReadingNoteVisual(row,linked,kind,current)
   if(!current()||!result)return
   setExportStatus(kind==='pdf'?'PDF downloaded. Text is selectable and links are clickable.'+('warnings' in result&&Array.isArray(result.warnings)&&result.warnings.length?' '+result.warnings.join(' '):''):(result.pages>1?'PNG sheets ZIP downloaded.':'PNG downloaded.')+' Links are visual only.')
  }catch(e){if(current())setExportStatus(e instanceof Error?e.message:'Unable to export this note.')}
  finally{exporting.current=false;if(live.current)setExportBusy(false)}
 }
 const rows=useMemo(()=>kids(id).filter(x=>x.type==='note'&&x.label!=='Study Desktop Sticky Note v1').sort((a,b)=>b.updated-a.updated||a.id.localeCompare(b.id)),[id,revision])
 const selected=rows.find(x=>x.id===childId)
 const linked=useMemo(()=>selected?linkedStickyRows(selected.id):[],[selected,revision])
 const pathDeps=useRef<Set<string>>(new Set());pathDeps.current=new Set(linked.slice(0,linkedLimit).flatMap(x=>chain(x.parentId).map(y=>y.id)))
 function addLinked(row:Entry){
  if(linkDialogBusy||editRef.current||recoveryChecking.current||offerRef.current||busyRef.current||get(row.id)!==row||trashed(row.id))return
  if(!beginJournal()){setError('Recovery could not open; retry before creating a linked sticky.');return}
  setPreview(false);setError('');setRecoveryStatus('')
  update({base:row,row:{...row},html:row.html??'',assets:new Map(),queued:[],queueOpen:true,linkedOnly:true,stickyId:fresh('note',id,'').id,nestedSticky:{destination:'',name:'',colour:randomLinkedColour(),html:'<p></p>'}})
 }
 const {filtered,searching}=useChunkedCollectionFilter(rows,query,match)
 const topicCounts=useMemo(()=>{const counts=new Map<string,number>();for(const row of filtered){const key=norm(normalizedTopic(row));counts.set(key,(counts.get(key)??0)+1)}return counts},[filtered])
 const grouped=useMemo(()=>{const groups=new Map<string,{label:string,entries:Entry[]}>();for(const row of filtered.slice(0,limit)){const label=normalizedTopic(row),key=norm(label);const group=groups.get(key)??{label,entries:[]};group.entries.push(row);groups.set(key,group)}return [...groups]},[filtered,limit])
 const topics=useMemo(()=>[...new Set(rows.map(normalizedTopic).filter(Boolean))],[rows])
 const syncGuard=()=>{if(attachmentRef.current||busyRef.current||editRef.current&&draftChanged(editRef.current))markDraftPending(id);else markDraftSaved(id);notifyCollectionDraftActions(id)}
 const update=(edit:Edit|null)=>{editRef.current=edit;setEditing(edit);syncGuard();if(edit&&(draftChanged(edit)||journal.current?.hasAttempted()))journal.current?.schedule()}
 const clear=()=>{resetEditorSnapshot();setPreview(false);editRef.current=null;setEditing(null);setError('');editorReady(false);syncGuard()}
 const finishRecovery=async()=>{const current=journal.current;if(!current)return
  if(current.hasAttempted())await current.finish();else current.abandon()
  if(journal.current===current)journal.current=null
 }
 const canLeave=async(confirmDiscard=true)=>{if(busyRef.current||attachmentRef.current){setError('Wait for the current attachment or save to finish.');return false}
  if(confirmDiscard&&editRef.current&&draftChanged(editRef.current)&&!window.confirm('Discard unsaved changes to this note?'))return false
  if(editRef.current){
   busyRef.current=true;setRecoveryBusy(true)
   try{await finishRecovery();setRecoveryStatus('')}catch(e){setRecoveryStatus('Recovery could not be discarded. Keep this tab open and retry or Save.');return false}
   finally{busyRef.current=false;setRecoveryBusy(false)}
  }
  clear();return true
 }

 useEffect(()=>{
  const listener=(event:Event)=>{const change=(event as CustomEvent<StudyChange>).detail;if(!change||change.kind==='entries'&&(change.parents.includes(id)||change.ids.includes(id)||change.ids.some(changedId=>pathDeps.current.has(changedId))||!!selectedRef.current&&change.linkedNotes?.includes(selectedRef.current)))setRevision(v=>v+1)}
  window.addEventListener('study-change',listener);return()=>window.removeEventListener('study-change',listener)
 },[id])
 useEffect(()=>{const unregister=registerCollectionGuard(id,{canLeave:()=>canLeave(),handleBack:async()=>{if(!editRef.current)return false;await canLeave();return true}});return()=>{unregister();markDraftSaved(id)}},[id])
 useEffect(()=>registerCollectionDraftActions(id,{
  getDraft:()=>{const current=editRef.current,owner=get(id);if(!current||!owner||!(attachmentRef.current||busyRef.current||draftChanged(current)))return undefined
   return {name:displayFileName(owner),childId:current.base?.id,childName:current.linkedOnly?(current.nestedSticky?.name.trim()||'New linked sticky'):current.row.name.trim()||'Untitled note'}},
  save:()=>saveRef.current(),discard:()=>canLeave(false)
 }),[id])
 
 // Local edit is independent of the controlled read route; parent must call close guard before external route changes.
 useEffect(()=>{setLimit(48);setCollapsed(new Set())},[query])
 const start=(base?:Entry,topic='')=>{if(recoveryChecking.current||offerRef.current||busyRef.current)return;resetEditorSnapshot();setPreview(false);setError('');setRecoveryStatus('');editorReady(false);beginJournal();update({base,row:base?{...base}:{...fresh('note',id,''),label:topic},html:base?.html??'',assets:new Map(),queued:[]})}
 const handledEditRequest=useRef<string|undefined>(undefined)
 useEffect(()=>{
  if(!noteEditRequest||handledEditRequest.current===noteEditRequest||!selected||!recoveryReady||offer||recoveryBusy)return
  handledEditRequest.current=noteEditRequest
  // An existing dirty editor is never replaced by a standalone reader action.
  // External route changes have already passed the owning window guard.
  if(!editRef.current&&get(selected.id)===selected&&!trashed(selected.id))start(selected)
 },[noteEditRequest,selected,recoveryReady,offer,recoveryBusy])
 const updateField=(fields:Partial<Entry>)=>{const draft=editRef.current;if(draft&&!busyRef.current)update({...draft,row:{...draft.row,...fields}})}
 const updateHtml=(html:string)=>{const draft=editRef.current;if(draft){htmlEdited.current=true;if(!busyRef.current||committingNote.current)update({...draft,html})}}
 async function stage(f:File,image:boolean,quality:'compressed'|'hd'='compressed'){
  const draft=editRef.current;if(!draft||busyRef.current)throw Error('The note editor is not available.')
  const asset=await prepareStagedAttachment(f,image,quality)
  if(editRef.current?.row.id!==draft.row.id)throw Error('The draft was closed.')
  draft.assets.set(asset.id,asset);syncGuard();journal.current?.schedule();return asset.id
 }
 const setAttachment=(busy:boolean)=>{attachmentRef.current=busy;setAttachmentBusy(busy);syncGuard();if(!busy&&editRef.current&&draftChanged(editRef.current))journal.current?.schedule()}
 async function saveLinked(){
  const draft=editRef.current,n=draft?.nestedSticky
  if(!draft?.linkedOnly||!draft.base||!draft.stickyId||!n||busyRef.current)return false
  const dest=get(n.destination),source=get(draft.base.id),body=clean(n.html)
  if(!source||canonicalRecoveryEntry(source)!==canonicalRecoveryEntry(draft.base)||trashed(source.id)){setError('The saved note changed. Nothing was saved.');return false}
  if(n.destination&&(!dest||dest.type!=='stickies'||trashed(dest.id)||canonicalRecoveryEntry(dest)!==n.destinationBase)){setError('Choose an unchanged sticky destination. Nothing was saved.');return false}
  if(!textOf(body).trim()){setError('Enter sticky text.');return false}
  busyRef.current=true;setSaving(true);setError('');syncGuard()
  try{
   const sticky={...fresh('note',dest?.id??'',n.name.trim()||derivedTitle(body)),id:draft.stickyId,label:STICKY_LABEL,trick:stickyNoteMarker(source.id),html:body,color:n.colour}
   await saveCollectionItemWithProgress(sticky,[],undefined,[],{note:source,destination:dest})
   toast('Linked sticky saved.')
   try{await finishRecovery();setRecoveryStatus('')}catch{journal.current?.abandon();journal.current=null;setRecoveryStatus('Sticky saved. Old recovery cleanup failed; the committed sticky ID prevents a duplicate.')}
   busyRef.current=false;clear();onOpenChild(source.id);void noteRecoveryOffer(id).then(setRecoveryOffer).catch(()=>{});return true
  }catch(e){setError(e instanceof Error?e.message:'Unable to save linked sticky. Draft retained.');return false}
  finally{busyRef.current=false;setSaving(false);syncGuard()}
 }
 async function save(){
  if(editRef.current?.linkedOnly)return saveLinked()
  const draft=editRef.current;if(!draft||busyRef.current||attachmentRef.current||!readyRef.current){setError('Wait until the note and its attachments are ready, then retry.');return false}
  if(draft.queueOpen){setError('Add or cancel the open sticky draft before saving this note.');return false}
  busyRef.current=true;committingNote.current=true;setSaving(true);setError('');if(document.activeElement instanceof HTMLElement&&root.current?.contains(document.activeElement))document.activeElement.blur();syncGuard()
  try{
   // Save may itself blur a focused field (e.g. Island/keyboard Save).
   // Read the live editor after that synchronous final transaction, not the
   // captured pre-blur React draft. Preserve unedited original HTML exactly.
   const editorHtml=readHtml.current?.(),html=editorHtml!==undefined&&(htmlEdited.current||editorHtml!==normalizedInitial.current)?editorHtml:draft.html
   const titleInput=root.current?.querySelector<HTMLInputElement>('[aria-label="Note title"]'),topicInput=root.current?.querySelector<HTMLInputElement>('[aria-label="Topic / tags"]')
   const name=titleInput?.value??draft.row.name,label=topicInput?.value??draft.row.label??''
   const latest={...draft,row:{...draft.row,name,label},html}
   if(html!==draft.html||name!==draft.row.name||label!==(draft.row.label??''))update(latest)
   if(!name.trim()){setError('Enter a note title.');titleInput?.focus();return false}
   const row=await saveCollectionItemWithProgress({...latest.row,name:name.trim(),label:label.trim(),html:latest.html,updated:Date.now()},[...latest.assets.values()],latest.base,latest.queued)
   let recoveryClean=true
   try{await finishRecovery();setRecoveryStatus('')}catch{recoveryClean=false;journal.current?.abandon();journal.current=null;setRecoveryStatus('Note saved. Old recovery cleanup failed; it cannot overwrite the saved note.')}
   // Inert prevents new user interaction, but a delayed editor transaction
   // can still land while the immutable save snapshot is being committed.
   // Retain it against the committed row, not the stale pre-save base.
   const pending=editRef.current
   if(pending&&(pending.html!==latest.html||pending.row.name!==latest.row.name||(pending.row.label??'')!==(latest.row.label??''))){
    const savedMedia=document.createElement('template');savedMedia.innerHTML=row.html??''
    const assets=new Map(pending.assets)
    for(const figure of savedMedia.content.querySelectorAll<HTMLElement>('figure[data-asset]'))assets.delete(figure.dataset.asset!)
    const rebased={...pending,base:row,row:{...row,name:pending.row.name,label:pending.row.label},assets,queued:[],reservation:undefined}
    if(recoveryClean)beginJournal()
    update(rebased)
    setError('Earlier changes saved locally. Newer changes remain unsaved; choose Save again.')
    if(recoveryClean)checkpoint()
    return false
   }
   toast('Saved locally.')
   busyRef.current=false;clear();setQuery('');setCollapsed(new Set());onOpenChild(row.id);void noteRecoveryOffer(id).then(setRecoveryOffer).catch(()=>{});return true
  }catch(e){setError(e instanceof Error?e.message:'Unable to save note. Your draft is still here.');return false}
  finally{committingNote.current=false;busyRef.current=false;setSaving(false);syncGuard()}
 }
 saveRef.current=save
 async function remove(row:Entry){
  if(busyRef.current||!window.confirm('Move “'+title(row)+'” to Trash?'))return
  busyRef.current=true;setSaving(true);setError('')
  try{if(get(row.id)!==row||trashed(row.id))throw Error('This note changed. Reopen it before deleting.');await patch(row.id,{trash:Date.now()});onOpenChild(undefined)}
  catch(e){setError(e instanceof Error?e.message:'Unable to move to Trash.')}finally{busyRef.current=false;setSaving(false)}
 }
 async function duplicateNote(row:Entry){
  if(busyRef.current)return
  busyRef.current=true;setSaving(true);setError('')
  const guard=()=>{if(get(row.id)!==row||row.parentId!==id||trashed(row.id)||editRef.current)throw Error('This saved note changed. Reopen it before duplicating.')}
  try{guard();await transfer([row.id],id,true,guard);toast('Note duplicated.'+(linkedStickyRows(row.id).length?' Existing linked stickies stay with the original note.':''))}
  catch(e){setError(e instanceof Error?e.message:'Unable to duplicate note.')}
  finally{busyRef.current=false;setSaving(false)}
 }
 const cardMenu=useCollectionCardMenu((row:Entry)=>title(row),row=>[
  {label:'Open in New Window',icon:<AppWindow size={16}/>,disabled:!onOpenNoteWindow,run:()=>{if(get(row.id)===row&&!trashed(row.id))onOpenNoteWindow?.(row.id);else toast('This note is no longer available.')}},
  {label:'Duplicate',icon:<Copy size={16}/>,disabled:saving||!recoveryReady||!!offer||recoveryBusy,run:()=>duplicateNote(row)},
  {label:'Save as PDF',icon:<Download size={16}/>,disabled:exportBusy,run:()=>exportNote(row,'pdf',false)},
  {label:'Save as PNG',icon:<Download size={16}/>,disabled:exportBusy,run:()=>exportNote(row,'png',false)},
  {label:'Save as HTML',icon:<Download size={16}/>,disabled:exportBusy,run:()=>openItemHtmlExport(row)},
  {label:'Edit',icon:<Pencil size={16}/>,disabled:saving||!recoveryReady||!!offer||recoveryBusy,run:()=>{if(get(row.id)===row&&!trashed(row.id))start(row);else toast('This note changed. Reopen it before editing.')}},
  {label:'Delete',icon:<Trash2 size={16}/>,danger:true,disabled:saving||!recoveryReady||!!offer||recoveryBusy,run:()=>remove(row)}
 ],active&&!editing&&!selected)
 async function recoverDraft(){
  const current=offerRef.current;if(!current?.restorable||editRef.current||busyRef.current)return
  busyRef.current=true;setRecoveryBusy(true);setRecoveryStatus('')
  try{
   const draft=await restoreNotesRecovery(current)
   if(!live.current||offerRef.current!==current||editRef.current){releaseRecoveryReservation(draft);return}
   if(!beginJournal(current.summary.revision,draft.reservation)){releaseRecoveryReservation(draft);throw Error('Recovery could not be opened. Review it again.')}
   resetEditorSnapshot();editorReady(false);setPreview(false);setRecoveryOffer(undefined);update(draft)
   setRecoveryStatus('Recovery restored into an unsaved draft. Choose Save to commit it.')
  }catch(e){setRecoveryStatus((e as Error).message);void noteRecoveryOffer(id).then(setRecoveryOffer).catch(()=>{})}
  finally{busyRef.current=false;setRecoveryBusy(false);syncGuard()}
 }
 async function discardRecovery(){
  const current=offerRef.current;if(!current||busyRef.current||editRef.current||!window.confirm('Discard this local recovery draft? The saved Notes file will not change.'))return
  busyRef.current=true;setRecoveryBusy(true)
  try{await discardNotesRecovery(current.summary);setRecoveryOffer(undefined);setRecoveryStatus('Recovery discarded. Saved notes were not changed.')}
  catch(e){setRecoveryStatus((e as Error).message)}
  finally{busyRef.current=false;setRecoveryBusy(false)}
 }
 const queuedReturn=useRef<{note:string;top:number}|null>(null)
 const addQueuedSticky=()=>{const d=editRef.current;if(d&&!d.queueOpen&&!busyRef.current){queuedReturn.current={note:d.row.id,top:root.current?.scrollTop??0};update({...d,queueOpen:true,nestedSticky:{destination:"",name:"",colour:randomLinkedColour(),html:"<p></p>"}})}}
 const returnQueuedFocus=()=>{const last=queuedReturn.current;queuedReturn.current=null;if(!last)return;requestAnimationFrame(()=>{const d=editRef.current,host=root.current;if(!host||!d||d.row.id!==last.note||d.queueOpen)return;host.scrollTop=last.top;host.querySelector<HTMLElement>('[aria-label="Add sticky (queued linked draft)"]')?.focus({preventScroll:true})})}
 return <section className="notes-collection scroll" data-note-editor-mode={editing&&!editing.linkedOnly?'true':undefined} ref={root} aria-label="Notes collection">
  {!editing&&offer&&<section className="notes-recovery" aria-label="Recovery draft"><strong>Recovery draft · {offer.summary.title||'Untitled note'}</strong><p>{offer.restorable?'A local checkpoint is available. It may not contain changes made just before the app closed. Restore opens an unsaved draft.':offer.reason}</p><div className="row flex-wrap">{offer.restorable&&<B label="Restore recovery draft" cls="primary" disabled={recoveryBusy} on={()=>void recoverDraft()}>Restore</B>}<B label="Discard recovery draft" disabled={recoveryBusy} on={()=>void discardRecovery()}>Discard</B></div></section>}
  {recoveryStatus&&!editing?.linkedOnly&&<p className="notes-meta" role="status">{recoveryStatus}</p>}

  {editing&&!editing.linkedOnly?<div className="notes-edit" data-unsaved={draftChanged(editing)?'true':undefined} key={editing.row.id} onKeyDown={e=>{if((e.metaKey||e.ctrlKey)&&!e.altKey&&e.key.toLowerCase()==='s'){e.preventDefault();e.stopPropagation();if(!saving&&!recoveryBusy&&!attachmentBusy&&ready&&!editing.queueOpen)void save()}}}>
   <header className="notes-editor-header">
    <input className="notes-title-input" aria-label="Note title" placeholder="Untitled note" value={editing.row.name} maxLength={180} disabled={saving} onChange={e=>updateField({name:e.target.value})}/>
    <B label="Cancel note editing" disabled={saving||attachmentBusy||recoveryBusy} on={()=>void canLeave()}><X aria-hidden="true"/><span className="notes-editor-cancel-label">Cancel</span></B>
    <B label="Save note" cls="primary" disabled={saving||recoveryBusy||attachmentBusy||!ready||editing.queueOpen} on={()=>void save()}>{saving?'Saving…':'Save'}</B></header>
   <div className="notes-page-heading">
    <label className="notes-topic-field">Topic / tags<input aria-label="Topic / tags" list={listId} value={editing.row.label??''} maxLength={500} disabled={saving} placeholder="Optional" onChange={e=>updateField({label:e.target.value})}/></label>
    <datalist id={listId}>{topics.map(t=><option key={t} value={t}/>)}</datalist>
   </div>
   <fieldset className="notes-editor-fields" disabled={saving||recoveryBusy} inert={saving||recoveryBusy}><LazyOutletBoundary label="Note editor"><Suspense fallback={<p role="status">Opening editor…</p>}><Editor toolbarMode="notes" initial={editing.html} flowchartLinkOwner={id} onChange={updateHtml} onReadHtml={bindEditorSnapshot} storeAttachment={stage} resolveAttachment={async asset=>editRef.current?.assets.get(asset)} onAttachmentBusy={setAttachment} onReady={editorReady} previewDraft={preview} onPreviewDraft={()=>setPreview(v=>!v)} previewDraftDisabled={saving||attachmentBusy||!ready} onAddQueuedSticky={addQueuedSticky} queuedStickyDisabled={saving||editing.queueOpen} previewContent={preview?<section className="notes-draft-preview" aria-label="Note draft preview" data-reading-scale={readingScale}><Rich html={editing.html} resolveAttachment={resolvePreview}/></section>:undefined}/></Suspense></LazyOutletBoundary></fieldset>
   <section className="notes-linked-stickies" aria-label="Queued linked stickies">
    <div className="row notes-linked-heading"><h2>New sticky drafts ({editing.queued.length})</h2></div>
    {editing.queued.map(x=><div className="notes-linked-paper" data-colour={x.color||'yellow'} key={x.id}><strong>{title(x)}</strong><div dangerouslySetInnerHTML={{__html:clean(x.html||'')}}/><small className="notes-linked-destination"><Link2 size={13} aria-hidden="true"/> {x.parentId?displayPath(x.parentId):"Saved with this note"}</small><B label={'Remove queued sticky '+title(x)} disabled={saving} on={()=>{const d=editRef.current;if(d&&!busyRef.current)update({...d,queued:d.queued.filter(y=>y.id!==x.id)})}}>Remove draft</B></div>)}
    {editing.queueOpen&&<LazyOutletBoundary label="Sticky draft editor"><Suspense fallback={<p>Opening sticky editor…</p>}><QueuedStickyEditor focusOnOpen draft={editing.nestedSticky!} onChange={nestedSticky=>{const d=editRef.current;if(d?.queueOpen&&!busyRef.current)update({...d,nestedSticky})}} noteId={editing.row.id} notesOwnerId={id} currentFolder={get(id)?.parentId} onQueue={entry=>{const d=editRef.current;if(d?.queueOpen&&!busyRef.current)update({...d,queued:[...d.queued,entry],queueOpen:false,nestedSticky:undefined});returnQueuedFocus()}} onCancel={()=>{const d=editRef.current;if(d&&!busyRef.current)update({...d,queueOpen:false,nestedSticky:undefined});returnQueuedFocus()}}/></Suspense></LazyOutletBoundary>}
   </section>
   <p className="notes-meta" role="status">{attachmentBusy?'Preparing attachment locally…':saving?'Saving locally…':'Changes are kept only when you select Save.'}</p>
  </div>:selected?<article className="notes-reading" data-reading-scale={readingScale}>
   <header className="notes-detail-toolbar"><B label="All notes" on={()=>{setError('');onOpenChild(undefined)}}><ArrowLeft size={16}/> All notes</B><div className="row"><div className="reading-scale-group" role="group" aria-label="Reading text size"><button type="button" aria-label="Compact reading text" aria-pressed={readingScale==='compact'} onClick={()=>changeReadingScale('compact')}>A−</button><button type="button" aria-label="Standard reading text" aria-pressed={readingScale==='comfortable'} onClick={()=>changeReadingScale('comfortable')}>A</button><button type="button" aria-label="Large reading text" aria-pressed={readingScale==='large'} onClick={()=>changeReadingScale('large')}>A+</button></div><NotesExportButton ownerId={id} note={selected} buildRow={buildNotesExportRow} disabled={exportBusy}/><B label="Edit note" disabled={!recoveryReady||!!offer||recoveryBusy} on={()=>start(selected)}><Pencil size={15}/> Edit</B><B label="Move note to Trash" disabled={saving} on={()=>void remove(selected)}><Trash2 size={15}/></B></div></header>
   <div className="notes-page-heading notes-reader-heading"><h1>{title(selected)}</h1><div className="notes-meta"><NoteDate updated={selected.updated}/>{selected.label&&<span>{selected.label}</span>}</div></div>
   {exportBusy||exportStatus?<p className="notes-meta" role="status">{exportBusy?'Preparing local export…':exportStatus}</p>:null}<NoteReaderBody key={selected.id} id={listId+'-body'} html={selected.html??''} active={active}/>
   {active&&<section className="notes-linked-stickies" aria-label="Linked sticky notes"><div className="row notes-linked-heading"><h2>Linked Sticky Notes ({linked.length})</h2><B label="Add sticky (linked to this note)" disabled={linkDialogBusy||!recoveryReady||!!offer||recoveryBusy||!!editing} on={()=>addLinked(selected)}><StickyIcon size={15}/>Add sticky</B></div>
    {linked.length>0&&<div className="notes-linked-grid">{linked.slice(0,linkedLimit).map(x=><article className="notes-linked-paper" data-colour={x.color||'yellow'} key={x.id}>{showPaperTitle(x)&&<strong>{title(x)}</strong>}<Rich html={x.html||''}/><small className="notes-linked-destination" title={displayPath(x.parentId)}><Link2 size={13} aria-hidden="true"/> Linked · {displayPath(x.parentId)}</small><B label={'Open linked sticky '+title(x)} disabled={!onOpenFile} on={()=>onOpenFile?.(x.id)}><ExternalLink size={14}/>Open sticky</B></article>)}</div>}
    {linked.length>linkedLimit&&<B label="Show more linked stickies" on={()=>setLinkedLimit(n=>n+24)}>Show more</B>}
   </section>}

  </article>:<>
   <header className="notes-list-toolbar"><CollectionSearch label="Search notes" value={query} onChange={setQuery}/><div className="collection-toolbar-actions"><NotesExportButton ownerId={id} buildRow={buildNotesExportRow} disabled={exportBusy}/><B label="New note" cls="primary" disabled={!recoveryReady||!!offer||recoveryBusy} on={()=>start()}><Plus size={15}/> New note</B></div></header>
   {exportBusy||exportStatus?<p className="notes-meta" role="status">{exportBusy?'Preparing local export…':exportStatus}</p>:null}
   <p className="notes-meta" role="status">{searching?'Searching notes…':<>{filtered.length} {filtered.length===1?'note':'notes'}</>}</p>
   {searching?null:grouped.length?grouped.map(([key,group])=><section className="notes-topic" key={key}>
    <div className="notes-topic-heading"><button type="button" aria-expanded={!collapsed.has(key)} onClick={()=>setCollapsed(old=>{const next=new Set(old);next.has(key)?next.delete(key):next.add(key);return next})}>{collapsed.has(key)?'▸':'▾'} {group.label||'Other notes'} <span>({topicCounts.get(key)??group.entries.length})</span></button><B label={'New note in '+(group.label||'Other notes')} disabled={!recoveryReady||!!offer||recoveryBusy} on={()=>start(undefined,group.label)}><Plus size={14}/></B></div>
    {!collapsed.has(key)&&<div className="notes-grid">{group.entries.map(row=><NoteCard key={row.id} entry={row} onOpen={()=>{setError('');onOpenChild(row.id)}} menuProps={cardMenu.cardProps(row,()=>{setError('');onOpenChild(row.id)})}/>)}</div>}
   </section>):<div className="notes-empty"><FileText size={34} aria-hidden="true"/><strong>{query?'No matching notes':'Start your first note'}</strong><span>{query?'Try searching for another title or phrase.':'Add formatted text, links, tables, images and attachments.'}</span></div>}
   {filtered.length>limit&&<B label="Show more notes" on={()=>setLimit(n=>n+48)}>Show more</B>}
  </>}
  {editing?.linkedOnly&&editing.base&&editing.nestedSticky&&<LazyOutletBoundary label="Linked sticky editor"><Suspense fallback={<p>Opening linked sticky editor…</p>}><LinkedStickyDialog note={editing.base} ownerId={id} folder={get(id)?.parentId} draft={editing.nestedSticky} onChange={nestedSticky=>{const d=editRef.current;if(d?.linkedOnly&&!busyRef.current)update({...d,nestedSticky})}} onSave={()=>void saveLinked()} onCancel={()=>void canLeave(false)} onRequestClose={()=>void canLeave()} active={active} busy={saving||recoveryBusy} status={recoveryStatus} error={error}/></Suspense></LazyOutletBoundary>}
  {cardMenu.menu}
  {error&&!editing?.linkedOnly&&<p role="alert" className="notes-error">{error}</p>}
 </section>
}


/** Independent saved-note reader. No second editable owning collection,
 * recovery journal or draft guard. All writes remain in the owning window. */
export function StandaloneNoteWindow({id,onOpenFile,onOpenCollection,onEdit}:{id:string,onOpenFile:(id:string)=>void,onOpenCollection:()=>void,onEdit:()=>void}){
 const row=useEntrySnapshot(id),[revision,setRevision]=useState(0),[limit,setLimit]=useState(24),[scale,setScale]=useState<'compact'|'comfortable'|'large'>('comfortable')
 const live=useRef(true)
 useEffect(()=>{live.current=true;const change=(event:Event)=>{const detail=(event as CustomEvent<StudyChange>).detail;if(!detail||detail.kind==='entries')setRevision(n=>n+1)};window.addEventListener('study-change',change);return()=>{live.current=false;window.removeEventListener('study-change',change)}},[])
 const linked=useMemo(()=>linkedStickyRows(id),[id,row,revision])
 if(!row||trashed(id))return <p>This saved note is no longer available.</p>
 return <section className="notes-collection scroll standalone-note-reader" aria-label="Saved note reader"><article className="notes-reading" data-reading-scale={scale}>
  <header className="notes-detail-toolbar"><B label="Open containing Notes file" on={onOpenCollection}><ArrowLeft size={16}/> Notes file</B><div className="row"><div className="reading-scale-group" role="group" aria-label="Reading text size"><button type="button" aria-label="Compact reading text" aria-pressed={scale==='compact'} onClick={()=>setScale('compact')}>A−</button><button type="button" aria-label="Standard reading text" aria-pressed={scale==='comfortable'} onClick={()=>setScale('comfortable')}>A</button><button type="button" aria-label="Large reading text" aria-pressed={scale==='large'} onClick={()=>setScale('large')}>A+</button></div><NotesExportButton ownerId={row.parentId!} note={row} buildRow={buildNotesExportRow}/><B label="Edit note in Notes file" on={onEdit}><Pencil size={15}/> Edit</B></div></header>
  <div className="notes-page-heading notes-reader-heading"><h1>{title(row)}</h1><div className="notes-meta"><NoteDate updated={row.updated}/>{row.label&&<span>{row.label}</span>}</div></div>
  <NoteReaderBody key={row.id} html={row.html??''}/>
  <section className="notes-linked-stickies" aria-label="Linked sticky notes"><div className="row notes-linked-heading"><h2>Linked Sticky Notes ({linked.length})</h2></div>
  {linked.length>0&&<div className="notes-linked-grid">{linked.slice(0,limit).map(x=><article className="notes-linked-paper" data-colour={x.color||'yellow'} key={x.id}>{showPaperTitle(x)&&<strong>{title(x)}</strong>}<Rich html={x.html||''}/><small className="notes-linked-destination" title={displayPath(x.parentId)}><Link2 size={13} aria-hidden="true"/> Linked · {displayPath(x.parentId)}</small><B label={'Open linked sticky '+title(x)} on={()=>onOpenFile(x.id)}><ExternalLink size={14}/>Open sticky</B></article>)}</div>}
  {linked.length>limit&&<B label="Show more linked stickies" on={()=>setLimit(n=>n+24)}>Show more</B>}</section>
 </article></section>
}
