import CollectionSearch from '../../shared/collection-search'
import {useCollectionRecovery,CollectionRecoveryBanner,type RestoredCollectionDraft} from '../../recovery/collection-recovery'
import {releaseRecoveryReservation} from '../../recovery/notes-recovery'
import {HtmlItemExportButton,openItemHtmlExport} from '../../shared/html-export-action'
import {CollectionExportButton} from '../../shared/collection-export-button'
import {buildConceptExportRow} from './concept-collection-export'
import React,{lazy,Suspense,useCallback,useEffect,useMemo,useRef,useState} from 'react'
import {ArrowLeft,ChevronDown,ChevronRight,Layers,Plus,RotateCw,Edit3,Trash2,Info,Volume2,Copy,Download,Eye} from 'lucide-react'
import {B,Rich,modal,prepareStagedAttachment} from '../../shared/common'
import {fresh,get,kids,norm,title,toast,put,transfer,unsaved,type Entry} from '../../storage/store'
import {COLLECTION_NEW_ITEM} from '../../desktop/collection-routing'
import {useStudyCollectionRows,useCollectionPager,useManualStudyDraft,type StudyCollectionProps} from '../../shared/collection-study-shared'
import {pronounceConcept} from '../../shared/concept-assist'
import {useFlashcardTurn} from '../../shared/flashcard-turn'
import {useCollectionCardMenu,type CollectionCardAction} from '../../shared/collection-card-menu'
import {assertSavedStudyCard,exportSavedStudyCard} from '../../shared/individual-study-card-export'
import {flushAll} from '../../shared/editor/drafts'
import LazyOutletBoundary from '../../shared/lazy-outlet-boundary'
const Editor=lazy(()=>import('../../shared/editor/editor'))
const topicKey=(x:Entry)=>norm(x.label||'')
function ConceptCard({entry,flash,onEdit,cardMenu,editDisabled=false}:{entry:Entry;flash:boolean;onEdit:()=>void;editDisabled?:boolean;cardMenu:React.HTMLAttributes<HTMLElement>}){
 const [requested,setTurned]=useState(false)
 const turn=useFlashcardTurn(requested,flash),turned=turn.shown
 useEffect(()=>setTurned(false),[flash,entry.id])
 const memory=<div className="collection-memory"><strong>Memory trick</strong><p>{entry.trick||'No memory trick yet.'}</p></div>
 const details=<>{memory}{entry.answer&&<div><strong>Explanation</strong><p className="collection-prewrap">{entry.answer}</p></div>}{entry.html&&<div className="collection-extra"><strong>Extra details</strong><Rich html={entry.html}/></div>}</>
 return <article data-card-id={entry.id} className={'collection-concept-card'+(flash?' collection-flash':'')} {...cardMenu} tabIndex={0} aria-label={title(entry)+' concept'}>
  <div className="row collection-card-top"><small className="muted">{flash?(turned?'Answer':'Concept'):'Concept'}</small><div className="row">
   {flash&&turned&&(entry.html||entry.answer)&&<B label={'Concept details: '+title(entry)} on={()=>modal('Concept details',<section aria-label="Extra details" data-study-readable><h3>{title(entry)}</h3>{entry.answer&&<p className="collection-prewrap">{entry.answer}</p>}{entry.html&&<Rich html={entry.html}/>}<HtmlItemExportButton row={entry}/></section>)}><Info/></B>}
   <B label={'Pronounce '+title(entry)} disabled={!entry.name.trim()} on={e=>pronounceConcept(entry.name,e.currentTarget)}><Volume2/></B>
   <B label={'Edit '+title(entry)} disabled={editDisabled} on={onEdit}><Edit3/></B>
  </div></div>
  {!flash?<h3><B label={'Open concept: '+title(entry)} cls="concept-title-edit" disabled={editDisabled} on={onEdit}>{title(entry)}</B></h3>:<div ref={turn.face} className="flashcard-motion-face collection-turn-face" data-side={turned?'answer':'question'}>{!turned?<h3>{title(entry)}</h3>:<div className="collection-answer">{memory}</div>}</div>}
  {!flash&&details}
  {flash&&<button type="button" className="collection-flip" aria-pressed={turned} aria-label={'Tap here to flip — '+(turned?'to concept: ':'to details: ')+title(entry)} onClick={()=>setTurned(v=>!v)}><RotateCw size={16} aria-hidden="true"/><span className="flip-label-wide">Tap here to flip</span><span className="flip-label-short">Flip</span></button>}
 </article>
}
function ConceptEditor({owner,child,initialTopic,back,saved,recovered,onEditorOpened,onEditorClosed}:{owner:string;child:Entry|undefined;initialTopic:string;back:()=>void;saved:(entry:Entry)=>void;recovered?:RestoredCollectionDraft;onEditorOpened?:()=>void;onEditorClosed?:()=>void}){
 const [initial]=useState(()=>recovered?{...recovered.edit.row,html:recovered.edit.html}:child??{...fresh('concept',owner,''),label:initialTopic,html:'',trick:''})
 const d=useManualStudyDraft(owner,initial,child,back,recovered,onEditorOpened,onEditorClosed)
 const [editorReady,setEditorReady]=useState(false)
 const formRoot=useRef<HTMLFormElement>(null),topicInput=useRef<HTMLInputElement>(null),readHtml=useRef<(()=>string)|undefined>(undefined),normalizedInitial=useRef<string|undefined>(undefined),htmlEdited=useRef(false)
 const bindEditorSnapshot=(reader:(()=>string)|undefined)=>{readHtml.current=reader;if(reader&&normalizedInitial.current===undefined)normalizedInitial.current=reader()}
 const staged=d.staged
 const storeAttachment=useCallback(async(file:File,image:boolean,quality:'compressed'|'hd'='compressed')=>{const asset=await prepareStagedAttachment(file,image,quality);staged.current.set(asset.id,asset);return asset.id},[staged])
 const resolveAttachment=useCallback(async(id:string)=>staged.current.get(id),[staged])
 const topicOptions=useMemo(()=>[...new Set(kids(owner).map(x=>x.label?.trim()).filter((x):x is string=>!!x))],[owner])
 const blocked=d.busy||d.attachmentBusy
 const titleInput=useRef<HTMLInputElement>(null),memoryInput=useRef<HTMLTextAreaElement>(null)
 const saveDraft=async()=>{
  if(blocked||!editorReady){d.showError('Wait for the editor to finish opening or saving.');return false}
  // Island/keyboard Save can arrive while the rich editor is still focused.
  // Finish that local blur transaction and read the live form before locking.
  if(document.activeElement instanceof HTMLElement&&formRoot.current?.contains(document.activeElement))document.activeElement.blur()
  const before=d.currentValue(),fields:Partial<Entry>={},html=readHtml.current?.()
  if(html!==undefined&&(htmlEdited.current||html!==normalizedInitial.current)&&html!==before.html)fields.html=html
  const name=titleInput.current?.value??before.name,label=topicInput.current?.value??before.label??'',trick=memoryInput.current?.value??before.trick??''
  if(name!==before.name)fields.name=name;if(label!==(before.label??''))fields.label=label;if(trick!==(before.trick??''))fields.trick=trick
  if(Object.keys(fields).length)d.change(fields)
  const value=d.currentValue();if(!value.name.trim()){d.showError('Enter a concept title.');titleInput.current?.focus();return false}if(!value.trick?.trim()){d.showError('Memory Trick is required.');memoryInput.current?.focus();return false}
  return d.commit({name:value.name.trim(),label:value.label?.trim()||'',trick:value.trick?.trim()||''},saved)
 }
 d.saveAction.current=saveDraft
 return <section className="scroll collection-editor study-collection-editor concept-entry-editor">
  <header className="collection-editor-header"><B label="Back to concepts" disabled={blocked} on={d.cancel}><ArrowLeft/></B><h2>{child?'Edit concept':'Add concept'}</h2><span className="muted" role="status">{d.busy?'Saving…':d.dirty?'Unsaved changes':'Manual save'}</span></header>
  <form ref={formRoot} onSubmit={e=>{e.preventDefault();if(!blocked)void saveDraft()}} onKeyDown={e=>{if((e.metaKey||e.ctrlKey)&&!e.altKey&&e.key.toLowerCase()==='s'){e.preventDefault();e.stopPropagation();if(!blocked&&editorReady)void saveDraft()}}} className="collection-form">
   <fieldset className="concept-entry-fields" disabled={blocked}><label>Text<input ref={titleInput} aria-label="Concept text" autoFocus value={d.value.name} required maxLength={180} placeholder="Maintain business continuity" onChange={e=>d.change({name:e.target.value})}/></label>
   <label>Topic (optional)<input ref={topicInput} aria-label="Concept topic" value={d.value.label||''} maxLength={180} placeholder="Type a topic or leave blank" list={"concept-topics-"+owner} onChange={e=>d.change({label:e.target.value})}/><datalist id={'concept-topics-'+owner}>{topicOptions.map(t=><option key={t} value={t}/>)}</datalist></label>
   <div className="term-required"><label>Memory Trick <span aria-hidden="true">*</span><textarea ref={memoryInput} aria-label="Concept memory trick" required rows={3} value={d.value.trick||''} placeholder="A short memory hook" onChange={e=>d.change({trick:e.target.value})}/></label><small>This is the only answer on the flashcard.</small></div></fieldset>
   <p className="collection-extra-title">Extra details (rich text, links, images and attachments)</p>
   <div className={'collection-rich-editor'+(blocked?' collection-edit-busy':'')} inert={d.busy}>
    <LazyOutletBoundary label="Concept Extra editor"><Suspense fallback={<p role="status">Opening editor…</p>}><Editor toolbarMode="basic" initial={initial.html||''} onChange={html=>{htmlEdited.current=true;d.change({html})}} onReadHtml={bindEditorSnapshot} storeAttachment={storeAttachment} resolveAttachment={resolveAttachment} onAttachmentBusy={d.setAttBusy} onReady={setEditorReady}/></Suspense></LazyOutletBoundary>
   </div>
   {d.error&&<p className="delete" role="alert">{d.error}</p>}
   {d.recoveryStatus&&<small className="muted" role="status">{d.recoveryStatus}</small>}
   <footer className="collection-editor-actions">
    {child&&<B label="Delete concept" disabled={blocked||d.dirty} cls="delete" on={()=>void d.remove(back)}><Trash2/> Delete</B>}
    <div className="grow"/><B label="Cancel concept edit" disabled={blocked} on={d.cancel}>Cancel</B><button type="submit" className="primary" disabled={blocked||!editorReady||!d.value.name.trim()}>Save</button>
   </footer>
  </form>
 </section>
}
export function ConceptsCollection({id,childId,onOpenChild,active=true}:StudyCollectionProps){
 const [query,setQuery]=useState(''),[flash,setFlash]=useState(false),[collapsed,setCollapsed]=useState<Set<string>>(new Set()),topic=useRef('')
 const {all,rows,searching}=useStudyCollectionRows(id,'concept',query),pager=useCollectionPager(rows,query)
 const counts=new Map<string,number>();for(const item of rows){const key=topicKey(item);counts.set(key,(counts.get(key)||0)+1)}
 const recovery=useCollectionRecovery(id),[restored,setRestored]=useState<RestoredCollectionDraft>()
 const restoredRoute=restored?(restored.edit.base?.id??COLLECTION_NEW_ITEM):undefined,pendingRestore=!!restored&&childId!==restoredRoute
 const blockedRecovery=!recovery.ready||!!recovery.offer||recovery.busy||pendingRestore
 const restoreConcept=(draft:RestoredCollectionDraft)=>{setRestored(draft);recovery.acknowledgeRestore();onOpenChild(draft.edit.base?.id??COLLECTION_NEW_ITEM)}
 const closeRecovery=()=>{if(restored)releaseRecoveryReservation(restored.edit);setRestored(undefined);recovery.editorClosed()}
 useEffect(()=>()=>{if(restored)releaseRecoveryReservation(restored.edit)},[restored])
 const groups=new Map<string,{name:string,items:Entry[]}>()
 for(const item of pager.visible){const key=topicKey(item),g=groups.get(key);if(g)g.items.push(item);else groups.set(key,{name:item.label?.trim()||'No topic',items:[item]})}
 const add=(name='')=>{if(blockedRecovery)return;topic.current=name;onOpenChild(COLLECTION_NEW_ITEM)}
 const saved=(entry:Entry)=>{closeRecovery();setQuery('');setCollapsed(s=>{const next=new Set(s);next.delete(topicKey(entry));return next});onOpenChild(undefined)}
 const [actionBusy,setActionBusy]=useState(false),actionRunning=useRef(false),exportAbort=useRef<AbortController|undefined>(undefined)
 useEffect(()=>()=>exportAbort.current?.abort(),[id,active])
 const act=async(f:()=>Promise<unknown>)=>{if(actionRunning.current)return;actionRunning.current=true;setActionBusy(true);try{await f()}finally{actionRunning.current=false;setActionBusy(false)}}
 const assertReady=async(row:Entry)=>{assertSavedStudyCard(id,row);await flushAll();assertSavedStudyCard(id,row);if(unsaved())throw Error('Save or cancel pending changes first.')}
 const duplicate=(row:Entry)=>act(async()=>{await assertReady(row);await transfer([row.id],id,true,()=>assertSavedStudyCard(id,row));toast('Concept duplicated.')})
 const trash=(row:Entry)=>{assertSavedStudyCard(id,row);modal('Move concept to Trash?',<p>{title(row)} can be restored from Trash.</p>,'Move to Trash',async()=>{await assertReady(row);await put({...assertSavedStudyCard(id,row),trash:Date.now(),updated:Date.now()});toast('Concept moved to Trash.')},true)}
 const exportConcept=(row:Entry,format:'pdf'|'png'|'print')=>act(async()=>{const controller=new AbortController();exportAbort.current=controller;try{await exportSavedStudyCard(id,row,format,buildConceptExportRow,controller.signal)}finally{if(exportAbort.current===controller)exportAbort.current=undefined}})
 const actions=(row:Entry):CollectionCardAction[]=>{
  const disabled=blockedRecovery||actionBusy||!!childId
  return [
   {label:'Open details',icon:<Eye/>,disabled,run:()=>{const current=assertSavedStudyCard(id,row);modal('Concept details',<section aria-label="Saved concept details" data-study-readable><h3>{title(current)}</h3>{current.label&&<p><strong>Topic: </strong>{current.label}</p>}<p><strong>Memory Trick: </strong>{current.trick||''}</p>{current.answer&&<p className="collection-prewrap">{current.answer}</p>}{current.html&&<Rich html={current.html}/>}<HtmlItemExportButton row={current}/></section>)}},
   {label:'Edit concept',icon:<Edit3/>,disabled,run:()=>{assertSavedStudyCard(id,row);onOpenChild(row.id)}},
   {label:'Pronounce',icon:<Volume2/>,disabled:disabled||!row.name.trim(),run:()=>{const current=assertSavedStudyCard(id,row),trigger=document.querySelector<HTMLButtonElement>('[data-card-id="'+CSS.escape(row.id)+'"] button[aria-label^="Pronounce "]');pronounceConcept(current.name,trigger??undefined)}},
   {label:'Duplicate concept',icon:<Copy/>,disabled,run:()=>duplicate(row)},
   {label:'Print selectable PDF',icon:<Download/>,disabled,run:()=>exportConcept(row,'print')},{label:'Save as PDF',icon:<Download/>,disabled,run:()=>exportConcept(row,'pdf')},
   {label:'Save as PNG',icon:<Download/>,disabled,run:()=>exportConcept(row,'png')},
   {label:'Save as HTML',icon:<Download/>,disabled,run:()=>openItemHtmlExport(assertSavedStudyCard(id,row))},
   {label:'Move concept to Trash',icon:<Trash2/>,danger:true,disabled,run:()=>trash(row)}
  ]
 }
 const context=useCollectionCardMenu((row:Entry)=>title(row),actions,active&&!childId)

 if(childId&&!blockedRecovery){const child=childId===COLLECTION_NEW_ITEM?undefined:get(childId);if(childId!==COLLECTION_NEW_ITEM&&(!child||child.parentId!==id||child.type!=='concept'||child.trash))return <div className="empty"><b>Concept unavailable</b><B label="Back to concepts" on={()=>onOpenChild(undefined)}>Back</B></div>
  return <ConceptEditor key={id+':'+childId} owner={id} child={child} initialTopic={topic.current} recovered={restoredRoute===childId?restored:undefined} onEditorOpened={recovery.editorOpened} onEditorClosed={closeRecovery} back={()=>{closeRecovery();onOpenChild(undefined)}} saved={saved}/>
 }
 return <section className="collection-workspace scroll concepts-collection" aria-label="Concept collection">
  <header className="collection-list-header"><div><h2>Your concepts</h2><small className="muted">{all.length} {all.length===1?'concept':'concepts'}</small></div><div className="collection-toolbar-actions"><CollectionExportButton ownerId={id} buildRow={buildConceptExportRow} compact/><B label="Add concept" cls="primary" disabled={blockedRecovery} on={()=>add()}><Plus/> Add concept</B></div></header>
  <CollectionRecoveryBanner recovery={recovery} onRestore={restoreConcept}/>
  {pendingRestore&&<B label="Cancel recovery opening" on={()=>{closeRecovery();onOpenChild(undefined)}}>Cancel recovery opening</B>}
  <div className="collection-list-controls concept-search-controls"><CollectionSearch label="Search concepts" value={query} onChange={setQuery}/><label className="term-switch concept-flash-switch">Flashcard <input type="checkbox" role="switch" aria-label="Flashcard mode" checked={flash} onChange={e=>setFlash(e.currentTarget.checked)}/></label></div>
  {searching?<p role="status" className="muted">Searching concepts…</p>:!rows.length?<div className="empty"><Layers/><b>{query.trim()?'No matching concepts':'Save your first concept'}</b><p>{query.trim()?'Try another topic or keyword.':'Use a topic to group related cards, or leave it blank.'}</p></div>:<div className="collection-groups">{[...groups].map(([key,g])=>{const hidden=collapsed.has(key)&&!query.trim();return <section key={key} className="collection-group"><div className="collection-group-header"><button type="button" aria-expanded={!hidden} aria-label={'Toggle topic '+g.name} onClick={()=>setCollapsed(s=>{const n=new Set(s);n.has(key)?n.delete(key):n.add(key);return n})}>{hidden?<ChevronRight size={17}/>:<ChevronDown size={17}/>} <strong>{g.name}</strong><small>{counts.get(key)}</small></button><B label={'Add concept in '+g.name} disabled={blockedRecovery} on={()=>add(key?g.name:'')}><Plus/></B></div>{!hidden&&<div className="collection-card-grid">{g.items.map(entry=><ConceptCard key={entry.id} entry={entry} flash={flash} editDisabled={blockedRecovery||actionBusy} cardMenu={context.cardProps(entry)} onEdit={()=>{if(!blockedRecovery)onOpenChild(entry.id)}}/>)}</div>}</section>})}</div>}
  {context.menu}
  {!searching&&pager.last>0&&<footer className="collection-pagination"><B label="Previous concept page" disabled={!pager.page} on={pager.previous}><ArrowLeft/></B><span>Page {pager.page+1} of {pager.last+1}</span><B label="Next concept page" disabled={pager.page===pager.last} on={pager.next}><ChevronRight/></B></footer>}
 </section>
}
export default ConceptsCollection
