import React,{lazy,Suspense,useEffect,useId,useMemo,useRef,useState} from 'react'
import {ArrowLeft,Download,FileText,Paperclip,Pencil,Plus,Search,Trash2} from 'lucide-react'
import {B,Rich,prepareStagedAttachment,rasterMime} from '../../shared/common'
import {type Asset,type Entry,db,fresh,get,kids,markDraftPending,markDraftSaved,match,norm,patch,saveCollectionItemManual,title,trashed,type StudyChange} from '../../storage/store'
import LazyOutletBoundary from '../../shared/lazy-outlet-boundary'
import {registerCollectionGuard,registerCollectionDraftActions,notifyCollectionDraftActions,displayFileName} from '../../desktop/collection-routing'
const Editor=lazy(()=>import('../../shared/editor/editor'))
type Props={id:string;childId?:string;onOpenChild:(id?:string)=>void;active?:boolean}
type Edit={base?:Entry;row:Entry;html:string;assets:Map<string,Asset>}
const draftChanged=(edit:Edit)=>edit.assets.size>0||edit.row.name!==(edit.base?.name??'')||(edit.row.label??'')!==(edit.base?.label??'')||edit.html!==(edit.base?.html??'')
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
function NoteCard({entry,onOpen}:{entry:Entry;onOpen:()=>void}){
 const info=useMemo(()=>describe(entry.html??''),[entry.html])
 return <button type="button" className="notes-card" onClick={onOpen} aria-label={'Open note '+title(entry)}>
  {info.cover&&<Cover asset={info.cover}/>}
  <strong>{title(entry)}</strong><span className="notes-excerpt">{info.excerpt||'Open note to view its content.'}</span>
  <span className="notes-meta"><NoteDate updated={entry.updated}/>{info.count>0&&<span><Paperclip size={13} aria-hidden="true"/> {info.count}</span>}</span>
 </button>
}
export default function NotesCollection({id,childId,onOpenChild,active=true}:Props){
 const [revision,setRevision]=useState(0),[query,setQuery]=useState(''),[limit,setLimit]=useState(48),[collapsed,setCollapsed]=useState<Set<string>>(new Set())
 const [editing,setEditing]=useState<Edit|null>(null),editRef=useRef<Edit|null>(null)
 const [saving,setSaving]=useState(false),busyRef=useRef(false),[attachmentBusy,setAttachmentBusy]=useState(false),attachmentRef=useRef(false),[ready,setReady]=useState(false),[error,setError]=useState('')
 const listId=useId(),root=useRef<HTMLElement>(null),readyRef=useRef(false),saveRef=useRef<()=>Promise<boolean>>(async()=>false)
 const editorReady=(value:boolean)=>{readyRef.current=value;setReady(value)}
 const [exportStatus,setExportStatus]=useState(''),[exportBusy,setExportBusy]=useState(false)
 const exporting=useRef(false),live=useRef(true),selectedRef=useRef(childId);selectedRef.current=childId
 useEffect(()=>{live.current=true;return()=>{live.current=false}},[])
 useEffect(()=>{setExportStatus('')},[childId])
 async function exportNote(row:Entry,kind:'pdf'|'png'){
  if(exporting.current)return
  exporting.current=true;setExportBusy(true);setExportStatus('')
  const current=()=>live.current&&selectedRef.current===row.id&&get(row.id)===row&&!trashed(row.id)
  try{const mod=await import('./note-export');if(!current())return
   const result=kind==='pdf'?await mod.printNotePdf(row,current):await mod.downloadNotePng(row,current)
   if(!current()||!result)return
   setExportStatus((kind==='pdf'?'Choose Save as PDF in the print dialog.':'PNG downloaded.')+(result.nonVisual?' '+result.nonVisual+' attachment or media item(s) shown as labels rather than embedded content.':''))
  }catch(e){if(current())setExportStatus(e instanceof Error?e.message:'Unable to export this note.')}
  finally{exporting.current=false;if(live.current)setExportBusy(false)}
 }
 const rows=useMemo(()=>kids(id).filter(x=>x.type==='note'&&x.label!=='Study Desktop Sticky Note v1').sort((a,b)=>b.updated-a.updated||a.id.localeCompare(b.id)),[id,revision])
 const selected=rows.find(x=>x.id===childId)
 const filtered=useMemo(()=>rows.filter(x=>!query.trim()||match(x,norm(query))),[rows,query])
 const topicCounts=useMemo(()=>{const counts=new Map<string,number>();for(const row of filtered){const key=norm(normalizedTopic(row));counts.set(key,(counts.get(key)??0)+1)}return counts},[filtered])
 const grouped=useMemo(()=>{const groups=new Map<string,{label:string,entries:Entry[]}>();for(const row of filtered.slice(0,limit)){const label=normalizedTopic(row),key=norm(label);const group=groups.get(key)??{label,entries:[]};group.entries.push(row);groups.set(key,group)}return [...groups]},[filtered,limit])
 const topics=useMemo(()=>[...new Set(rows.map(normalizedTopic).filter(Boolean))],[rows])
 const syncGuard=()=>{if(attachmentRef.current||busyRef.current||editRef.current&&draftChanged(editRef.current))markDraftPending(id);else markDraftSaved(id);notifyCollectionDraftActions(id)}
 const update=(edit:Edit|null)=>{editRef.current=edit;setEditing(edit);syncGuard()}
 const clear=()=>{editRef.current=null;setEditing(null);setError('');editorReady(false);syncGuard()}
 const canLeave=()=>{if(busyRef.current||attachmentRef.current){setError('Wait for the current attachment or save to finish.');return false}
  if(editRef.current&&draftChanged(editRef.current)&&!window.confirm('Discard unsaved changes to this note?'))return false
  clear();return true
 }
 useEffect(()=>{
  const listener=(event:Event)=>{const change=(event as CustomEvent<StudyChange>).detail;if(!change||change.kind==='entries'&&(change.parents.includes(id)||change.ids.includes(id)))setRevision(v=>v+1)}
  window.addEventListener('study-change',listener);return()=>window.removeEventListener('study-change',listener)
 },[id])
 useEffect(()=>{const unregister=registerCollectionGuard(id,{canLeave,handleBack:()=>{if(!editRef.current)return false;canLeave();return true}});return()=>{unregister();markDraftSaved(id)}},[id])
 useEffect(()=>registerCollectionDraftActions(id,{
  getDraft:()=>{const current=editRef.current,owner=get(id);if(!current||!owner||!(attachmentRef.current||busyRef.current||draftChanged(current)))return undefined
   return {name:displayFileName(owner),childId:current.base?.id,childName:current.row.name.trim()||'Untitled note'}},
  save:()=>saveRef.current()
 }),[id])
 
 // Local edit is independent of the controlled read route; parent must call close guard before external route changes.
 useEffect(()=>{setLimit(48);setCollapsed(new Set())},[query])
 const start=(base?:Entry,topic='')=>{setError('');editorReady(false);update({base,row:base?{...base}:{...fresh('note',id,''),label:topic},html:base?.html??'',assets:new Map()})}
 const updateField=(fields:Partial<Entry>)=>{const draft=editRef.current;if(draft&&!busyRef.current)update({...draft,row:{...draft.row,...fields}})}
 const updateHtml=(html:string)=>{const draft=editRef.current;if(draft&&!busyRef.current)update({...draft,html})}
 async function stage(f:File,image:boolean){
  const draft=editRef.current;if(!draft||busyRef.current)throw Error('The note editor is not available.')
  const asset=await prepareStagedAttachment(f,image)
  if(editRef.current?.row.id!==draft.row.id)throw Error('The draft was closed.')
  draft.assets.set(asset.id,asset);syncGuard();return asset.id
 }
 const setAttachment=(busy:boolean)=>{attachmentRef.current=busy;setAttachmentBusy(busy);syncGuard()}
 async function save(){
  const draft=editRef.current;if(!draft||busyRef.current||attachmentRef.current||!readyRef.current){setError('Wait until the note and its attachments are ready, then retry.');return false}
  if(!draft.row.name.trim()){setError('Enter a note title.');root.current?.querySelector<HTMLInputElement>('[aria-label="Note title"]')?.focus();return false}
  busyRef.current=true;setSaving(true);setError('');if(document.activeElement instanceof HTMLElement&&root.current?.contains(document.activeElement))document.activeElement.blur();syncGuard()
  try{
   const row=await saveCollectionItemManual({...draft.row,name:draft.row.name.trim(),label:(draft.row.label??'').trim(),html:draft.html,updated:Date.now()},[...draft.assets.values()],draft.base)
   busyRef.current=false;clear();setQuery('');setCollapsed(new Set());onOpenChild(row.id);return true
  }catch(e){setError(e instanceof Error?e.message:'Unable to save note. Your draft is still here.');return false}
  finally{busyRef.current=false;setSaving(false);syncGuard()}
 }
 saveRef.current=save
 async function remove(row:Entry){
  if(busyRef.current||!window.confirm('Move “'+title(row)+'” to Trash?'))return
  busyRef.current=true;setSaving(true);setError('')
  try{if(get(row.id)!==row||trashed(row.id))throw Error('This note changed. Reopen it before deleting.');await patch(row.id,{trash:Date.now()});onOpenChild(undefined)}
  catch(e){setError(e instanceof Error?e.message:'Unable to move to Trash.')}finally{busyRef.current=false;setSaving(false)}
 }
 return <section className="notes-collection scroll" ref={root} aria-label="Notes collection">
  {editing?<div className="notes-edit" key={editing.row.id}>
   <header className="notes-editor-header"><input aria-label="Note title" placeholder="Untitled note" value={editing.row.name} maxLength={180} disabled={saving} onChange={e=>updateField({name:e.target.value})}/><B label="Cancel note editing" disabled={saving||attachmentBusy} on={()=>canLeave()}>Cancel</B><B label="Save note" cls="primary" disabled={saving||attachmentBusy||!ready} on={()=>void save()}>{saving?'Saving…':'Save'}</B></header>
   <label className="notes-topic-field">Topic / tags<input aria-label="Topic / tags" list={listId} value={editing.row.label??''} maxLength={500} disabled={saving} placeholder="Optional topic, tags" onChange={e=>updateField({label:e.target.value})}/></label>
   <datalist id={listId}>{topics.map(t=><option key={t} value={t}/>)}</datalist>
   <fieldset className="notes-editor-fields" disabled={saving} inert={saving}><LazyOutletBoundary label="Note editor"><Suspense fallback={<p role="status">Opening editor…</p>}><Editor initial={editing.html} onChange={updateHtml} storeAttachment={stage} resolveAttachment={async asset=>editRef.current?.assets.get(asset)} onAttachmentBusy={setAttachment} onReady={editorReady}/></Suspense></LazyOutletBoundary></fieldset>
   <p className="notes-meta" role="status">{attachmentBusy?'Preparing attachment locally…':saving?'Saving locally…':'Changes are kept only when you select Save.'}</p>
  </div>:selected?<article className="notes-reading">
   <header className="notes-detail-toolbar"><B label="All notes" on={()=>{setError('');onOpenChild(undefined)}}><ArrowLeft size={16}/> All notes</B><div className="row"><B label="Print / Save as PDF" disabled={exportBusy} on={()=>void exportNote(selected,'pdf')}><Download size={15}/> PDF</B><B label="Save note as PNG" disabled={exportBusy} on={()=>void exportNote(selected,'png')}><Download size={15}/> PNG</B><B label="Edit note" on={()=>start(selected)}><Pencil size={15}/> Edit</B><B label="Move note to Trash" disabled={saving} on={()=>void remove(selected)}><Trash2 size={15}/></B></div></header>
   <h1>{title(selected)}</h1><div className="notes-meta"><NoteDate updated={selected.updated}/>{selected.label&&<span>{selected.label}</span>}</div>
   {exportBusy||exportStatus?<p className="notes-meta" role="status">{exportBusy?'Preparing local export…':exportStatus}</p>:null}{active&&<Rich html={selected.html??''}/>}
  </article>:<>
   <header className="notes-list-toolbar"><label className="notes-search"><Search size={17} aria-hidden="true"/><input type="search" aria-label="Search notes" value={query} placeholder="Search notes" onChange={e=>setQuery(e.target.value)}/></label><B label="New note" cls="primary" on={()=>start()}><Plus size={15}/> New note</B></header>
   <p className="notes-meta">{filtered.length} {filtered.length===1?'note':'notes'}</p>
   {grouped.length?grouped.map(([key,group])=><section className="notes-topic" key={key}>
    <div className="notes-topic-heading"><button type="button" aria-expanded={!collapsed.has(key)} onClick={()=>setCollapsed(old=>{const next=new Set(old);next.has(key)?next.delete(key):next.add(key);return next})}>{collapsed.has(key)?'▸':'▾'} {group.label||'Notes'} <span>({topicCounts.get(key)??group.entries.length})</span></button>{group.label&&<B label={'New note in '+group.label} on={()=>start(undefined,group.label)}><Plus size={14}/></B>}</div>
    {!collapsed.has(key)&&<div className="notes-grid">{group.entries.map(row=><NoteCard key={row.id} entry={row} onOpen={()=>{setError('');onOpenChild(row.id)}}/>)}</div>}
   </section>):<div className="notes-empty"><FileText size={34} aria-hidden="true"/><strong>{query?'No matching notes':'Start your first note'}</strong><span>{query?'Try searching for another title or phrase.':'Add formatted text, links, tables, images and attachments.'}</span></div>}
   {filtered.length>limit&&<B label="Show more notes" on={()=>setLimit(n=>n+48)}>Show more</B>}
  </>}
  {error&&<p role="alert" className="notes-error">{error}</p>}
 </section>
}
