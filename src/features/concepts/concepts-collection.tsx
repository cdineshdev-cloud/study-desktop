import React,{lazy,Suspense,useCallback,useEffect,useMemo,useRef,useState} from 'react'
import {ArrowLeft,ChevronDown,ChevronRight,Layers,Plus,RotateCw,Search,Edit3,Trash2} from 'lucide-react'
import {B,Rich,prepareStagedAttachment} from '../../shared/common'
import {fresh,get,kids,norm,title,type Entry} from '../../storage/store'
import {COLLECTION_NEW_ITEM} from '../../desktop/collection-routing'
import {useStudyCollectionRows,useCollectionPager,useManualStudyDraft,type StudyCollectionProps} from '../../shared/collection-study-shared'
import LazyOutletBoundary from '../../shared/lazy-outlet-boundary'
const Editor=lazy(()=>import('../../shared/editor/editor'))
const topicKey=(x:Entry)=>norm(x.label||'')
function ConceptCard({entry,flash,onEdit}:{entry:Entry;flash:boolean;onEdit:()=>void}){
 const [turned,setTurned]=useState(false)
 useEffect(()=>setTurned(false),[flash,entry.id])
 const details=<><div className="collection-memory"><strong>Memory trick</strong><p>{entry.trick||'No memory trick yet.'}</p></div>{entry.answer&&<div><strong>Explanation</strong><p className="collection-prewrap">{entry.answer}</p></div>}{entry.html&&<div className="collection-extra"><strong>Extra details</strong><Rich html={entry.html}/></div>}</>
 return <article className={'collection-concept-card'+(flash?' collection-flash':'')}>
  <div className="row collection-card-top"><small className="muted">{flash?(turned?'Answer':'Concept'):'Concept'}</small><B label={'Edit '+title(entry)} on={onEdit}><Edit3/></B></div>
  {!flash||!turned?<h3>{title(entry)}</h3>:<div className="collection-answer">{details}</div>}
  {!flash&&details}
  {flash&&<button type="button" className="collection-flip" aria-pressed={turned} aria-label={(turned?'Flip to concept: ':'Flip to details: ')+title(entry)} onClick={()=>setTurned(v=>!v)}><RotateCw size={16}/> Tap here to flip</button>}
 </article>
}
function ConceptEditor({owner,child,initialTopic,back,saved}:{owner:string;child:Entry|undefined;initialTopic:string;back:()=>void;saved:(entry:Entry)=>void}){
 const [initial]=useState(()=>child??{...fresh('concept',owner,''),label:initialTopic,html:'',trick:''})
 const d=useManualStudyDraft(owner,initial,child,back)
 const [editorReady,setEditorReady]=useState(false)
 const staged=d.staged
 const storeAttachment=useCallback(async(file:File,image:boolean)=>{const asset=await prepareStagedAttachment(file,image);staged.current.set(asset.id,asset);return asset.id},[staged])
 const resolveAttachment=useCallback(async(id:string)=>staged.current.get(id),[staged])
 const topicOptions=useMemo(()=>[...new Set(kids(owner).map(x=>x.label?.trim()).filter((x):x is string=>!!x))],[owner])
 const blocked=d.busy||d.attachmentBusy
 const saveDraft=async()=>{const value=d.currentValue();if(!value.name.trim()){d.showError('Enter a concept title.');return false}if(!editorReady){d.showError('Wait for the editor to finish opening.');return false}return d.commit({name:value.name.trim(),label:value.label?.trim()||'',trick:value.trick?.trim()||''},saved)}
 d.saveAction.current=saveDraft
 return <section className="scroll collection-editor study-collection-editor">
  <header className="collection-editor-header"><B label="Back to concepts" disabled={blocked} on={d.cancel}><ArrowLeft/></B><h2>{child?'Edit concept':'Add concept'}</h2><span className="muted" role="status">{d.busy?'Saving…':d.dirty?'Unsaved changes':'Manual save'}</span></header>
  <form onSubmit={e=>{e.preventDefault();if(!blocked)void saveDraft()}} className="collection-form">
   <fieldset disabled={blocked}><label>Text<input aria-label="Concept text" autoFocus value={d.value.name} required maxLength={180} placeholder="Maintain business continuity" onChange={e=>d.change({name:e.target.value})}/></label>
   <label>Topic (optional)<input aria-label="Concept topic" value={d.value.label||''} maxLength={180} placeholder="Type a topic or leave blank" list={"concept-topics-"+owner} onChange={e=>d.change({label:e.target.value})}/><datalist id={'concept-topics-'+owner}>{topicOptions.map(t=><option key={t} value={t}/>)}</datalist></label>
   <label>Memory trick<input aria-label="Concept memory trick" value={d.value.trick||''} maxLength={400} placeholder="A phrase to help you remember" onChange={e=>d.change({trick:e.target.value})}/></label></fieldset>
   <p className="collection-extra-title">Extra details (rich text, links, images and attachments)</p>
   <div className={'collection-rich-editor'+(blocked?' collection-edit-busy':'')} inert={d.busy}>
    <LazyOutletBoundary label="Concept Extra editor"><Suspense fallback={<p role="status">Opening editor…</p>}><Editor initial={initial.html||''} onChange={html=>d.change({html})} storeAttachment={storeAttachment} resolveAttachment={resolveAttachment} onAttachmentBusy={d.setAttBusy} onReady={setEditorReady}/></Suspense></LazyOutletBoundary>
   </div>
   {d.error&&<p className="delete" role="alert">{d.error}</p>}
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
 const groups=new Map<string,{name:string,items:Entry[]}>()
 for(const item of pager.visible){const key=topicKey(item),g=groups.get(key);if(g)g.items.push(item);else groups.set(key,{name:item.label?.trim()||'No topic',items:[item]})}
 const add=(name='')=>{topic.current=name;onOpenChild(COLLECTION_NEW_ITEM)}
 const saved=(entry:Entry)=>{setQuery('');setCollapsed(s=>{const next=new Set(s);next.delete(topicKey(entry));return next});onOpenChild(undefined)}
 if(childId){const child=childId===COLLECTION_NEW_ITEM?undefined:get(childId);if(childId!==COLLECTION_NEW_ITEM&&(!child||child.parentId!==id||child.type!=='concept'||child.trash))return <div className="empty"><b>Concept unavailable</b><B label="Back to concepts" on={()=>onOpenChild(undefined)}>Back</B></div>
  return <ConceptEditor key={id+':'+childId} owner={id} child={child} initialTopic={topic.current} back={()=>onOpenChild(undefined)} saved={saved}/>
 }
 return <section className="collection-workspace scroll concepts-collection" aria-label="Concept collection">
  <header className="collection-list-header"><div><h2>Your concepts</h2><small className="muted">{all.length} {all.length===1?'concept':'concepts'}</small></div><B label="Add concept" cls="primary" on={()=>add()}><Plus/> Add concept</B></header>
  <div className="collection-list-controls"><label className="collection-search"><Search/><input type="search" aria-label="Search concepts" placeholder="Search concepts" value={query} onChange={e=>setQuery(e.target.value)}/></label><button type="button" aria-label="Flashcard" aria-pressed={flash} className={flash?'pressed':''} onClick={()=>setFlash(f=>!f)}><RotateCw size={16}/> Flashcard {flash?'On':'Off'}</button></div>
  {searching?<p role="status" className="muted">Searching concepts…</p>:!rows.length?<div className="empty"><Layers/><b>{query.trim()?'No matching concepts':'Save your first concept'}</b><p>{query.trim()?'Try another topic or keyword.':'Use a topic to group related cards, or leave it blank.'}</p></div>:<div className="collection-groups">{[...groups].map(([key,g])=>{const hidden=collapsed.has(key)&&!query.trim();return <section key={key} className="collection-group"><div className="collection-group-header"><button type="button" aria-expanded={!hidden} aria-label={'Toggle topic '+g.name} onClick={()=>setCollapsed(s=>{const n=new Set(s);n.has(key)?n.delete(key):n.add(key);return n})}>{hidden?<ChevronRight size={17}/>:<ChevronDown size={17}/>} <strong>{g.name}</strong><small>{counts.get(key)}</small></button><B label={'Add concept in '+g.name} on={()=>add(key?g.name:'')}><Plus/></B></div>{!hidden&&<div className="collection-card-grid">{g.items.map(entry=><ConceptCard key={entry.id} entry={entry} flash={flash} onEdit={()=>onOpenChild(entry.id)}/>)}</div>}</section>})}</div>}
  {!searching&&pager.last>0&&<footer className="collection-pagination"><B label="Previous concept page" disabled={!pager.page} on={pager.previous}><ArrowLeft/></B><span>Page {pager.page+1} of {pager.last+1}</span><B label="Next concept page" disabled={pager.page===pager.last} on={pager.next}><ChevronRight/></B></footer>}
 </section>
}
export default ConceptsCollection
