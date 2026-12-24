import {dictionaryStatus,dictionaryFailure,dictionaryDetails,DICTIONARY_DISCLOSURE} from '../../shared/dictionary-assist'
import {useCollectionRecovery,CollectionRecoveryBanner,type RestoredCollectionDraft} from '../../recovery/collection-recovery'
import {releaseRecoveryReservation} from '../../recovery/notes-recovery'
import {CollectionExportButton} from '../../shared/collection-export-button'
import {buildConceptExportRow} from './concept-collection-export'
import React,{lazy,Suspense,useCallback,useEffect,useMemo,useRef,useState} from 'react'
import {ArrowLeft,ChevronDown,ChevronRight,Layers,Plus,RotateCw,Search,Edit3,Trash2,Info,Volume2,Copy,BookOpen} from 'lucide-react'
import {B,Rich,modal,prepareStagedAttachment} from '../../shared/common'
import {fresh,get,kids,norm,title,toast,type Entry} from '../../storage/store'
import {COLLECTION_NEW_ITEM} from '../../desktop/collection-routing'
import {useStudyCollectionRows,useCollectionPager,useManualStudyDraft,type StudyCollectionProps} from '../../shared/collection-study-shared'
import {lookupConcept,conceptPrompt,pronounceConcept,type ConceptLookup} from '../../shared/concept-assist'
import {useFlashcardTurn} from '../../shared/flashcard-turn'
import LazyOutletBoundary from '../../shared/lazy-outlet-boundary'
const Editor=lazy(()=>import('../../shared/editor/editor'))
const topicKey=(x:Entry)=>norm(x.label||'')
function ConceptCard({entry,flash,onEdit,editDisabled=false}:{entry:Entry;flash:boolean;onEdit:()=>void;editDisabled?:boolean}){
 const [requested,setTurned]=useState(false)
 const turn=useFlashcardTurn(requested,flash),turned=turn.shown
 useEffect(()=>setTurned(false),[flash,entry.id])
 const memory=<div className="collection-memory"><strong>Memory trick</strong><p>{entry.trick||'No memory trick yet.'}</p></div>
 const details=<>{memory}{entry.answer&&<div><strong>Explanation</strong><p className="collection-prewrap">{entry.answer}</p></div>}{entry.html&&<div className="collection-extra"><strong>Extra details</strong><Rich html={entry.html}/></div>}</>
 return <article className={'collection-concept-card'+(flash?' collection-flash':'')}>
  <div className="row collection-card-top"><small className="muted">{flash?(turned?'Answer':'Concept'):'Concept'}</small><div className="row">
   {flash&&turned&&(entry.html||entry.answer)&&<B label={'Concept details: '+title(entry)} on={()=>modal('Concept details',<section aria-label="Extra details"><h3>{title(entry)}</h3>{entry.answer&&<p className="collection-prewrap">{entry.answer}</p>}{entry.html&&<Rich html={entry.html}/>}</section>)}><Info/></B>}
   <B label={'Pronounce '+title(entry)} disabled={!entry.name.trim()} on={()=>pronounceConcept(entry.name)}><Volume2/></B>
   <B label={'Edit '+title(entry)} disabled={editDisabled} on={onEdit}><Edit3/></B>
  </div></div>
  {!flash?<h3><B label={'Open concept: '+title(entry)} cls="concept-title-edit" disabled={editDisabled} on={onEdit}>{title(entry)}</B></h3>:<div ref={turn.face} className="flashcard-motion-face collection-turn-face" data-side={turned?'answer':'question'}>{!turned?<h3>{title(entry)}</h3>:<div className="collection-answer">{memory}</div>}</div>}
  {!flash&&details}
  {flash&&<button type="button" className="collection-flip" aria-pressed={turned} aria-label={'Tap here to flip — '+(turned?'to concept: ':'to details: ')+title(entry)} onClick={()=>setTurned(v=>!v)}><RotateCw size={16}/> Tap here to flip</button>}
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
 const [lookup,setLookup]=useState<ConceptLookup|null>(null),[lookupStatus,setLookupStatus]=useState(''),[copyStatus,setCopyStatus]=useState(''),[looking,setLooking]=useState(false),[applied,setApplied]=useState(false)
 const lookupAbort=useRef<AbortController|null>(null),mounted=useRef(true),extra=useRef<HTMLDivElement>(null),titleInput=useRef<HTMLInputElement>(null),memoryInput=useRef<HTMLTextAreaElement>(null)
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;lookupAbort.current?.abort()}},[])
 function changeText(value:string){
  if(d.currentValue().name.trim()!==value.trim()){const previous=lookupAbort.current;lookupAbort.current=null;previous?.abort();setLooking(false);setLookup(null);setLookupStatus('');setCopyStatus('');setApplied(false)}
  d.change({name:value})
 }
 async function lookUp(){
  const query=d.currentValue().name.trim();if(!query||query.length>80||lookupAbort.current||blocked)return
  const controller=new AbortController();lookupAbort.current=controller;setLooking(true);setLookup(null);setApplied(false);setLookupStatus('Looking up online…')
  const current=()=>mounted.current&&lookupAbort.current===controller&&d.currentValue().name.trim()===query,timer=window.setTimeout(()=>controller.abort(),8000)
  try{const value=await lookupConcept(query,controller.signal);if(current()&&!controller.signal.aborted){setLookup(value);setLookupStatus(value.source?dictionaryStatus(value):'Dictionary suggestion (English). Add what you need to Extra. Nothing is saved yet.')}}
  catch(e){if(current())setLookupStatus(dictionaryFailure(e,controller.signal.aborted))}
  finally{clearTimeout(timer);if(lookupAbort.current===controller){lookupAbort.current=null;if(mounted.current)setLooking(false)}}
 }
 async function copyPrompt(){
  const text=d.currentValue().name.trim(),prompt=conceptPrompt(text);if(!text)return
  try{await navigator.clipboard.writeText(prompt);if(mounted.current&&d.currentValue().name.trim()===text)setCopyStatus('Prompt copied. No AI service was contacted.')}
  catch{if(mounted.current&&d.currentValue().name.trim()===text)setCopyStatus(prompt)}
 }
 function insertDetails(){
  if(!lookup||lookup.query!==d.currentValue().name.trim()||applied||blocked||!editorReady)return
  const surface=extra.current?.querySelector('.editor-surface');if(!surface)return
  const rows=dictionaryDetails(lookup)
  if(!surface.dispatchEvent(new CustomEvent('insert-study-dictionary',{detail:rows,cancelable:true})))setApplied(true)
 }
 function snippet(label:string){extra.current?.querySelector('.editor-surface')?.dispatchEvent(new CustomEvent('insert-study-snippet',{detail:label}))}
 function pasteMemory(text:string){
  if(d.currentValue().trick?.trim()||text.length>100000)return
  const lines=text.split(/\r?\n/);let found=false;const content:string[]=[]
  for(const line of lines){const value=line.trim().replace(/^(?:#{1,6}\s+|[-*+]\s+|\d+\.\s+)/,'').replace(/\*\*/g,'');const match=value.match(/^(?:memory(?: trick)?)\s*:\s*(.*)$/i)
   if(match){if(found)break;found=true;if(match[1])content.push(match[1]);continue}
   if(found&&/^(?:extra(?: details)?|explanation|definition|meaning|tamil(?: meaning)?|examples?|synonyms?|antonyms?)\s*:/i.test(value))break
   if(found&&value)content.push(value)
  }
  const memory=content.join('\n').trim().slice(0,1500);if(memory)d.change({trick:memory})
 }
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
   <fieldset className="concept-entry-fields" disabled={blocked}><label>Text<input ref={titleInput} aria-label="Concept text" autoFocus value={d.value.name} required maxLength={180} placeholder="Maintain business continuity" onChange={e=>changeText(e.target.value)}/></label>
   <label>Topic (optional)<input ref={topicInput} aria-label="Concept topic" value={d.value.label||''} maxLength={180} placeholder="Type a topic or leave blank" list={"concept-topics-"+owner} onChange={e=>d.change({label:e.target.value})}/><datalist id={'concept-topics-'+owner}>{topicOptions.map(t=><option key={t} value={t}/>)}</datalist></label>
   <div className="term-required"><label>Memory Trick <span aria-hidden="true">*</span><textarea ref={memoryInput} aria-label="Concept memory trick" required rows={3} value={d.value.trick||''} placeholder="A short memory hook" onChange={e=>d.change({trick:e.target.value})}/></label><small>This is the only answer on the flashcard.</small></div></fieldset>
   <div className="term-lookup row"><B label="Look up (online)" disabled={!d.value.name.trim()||d.value.name.trim().length>80||looking||blocked} on={()=>void lookUp()}><BookOpen/> {looking?'Looking up…':'Look up (online)'}</B>{looking&&<B label="Cancel dictionary lookup" on={()=>{lookupAbort.current?.abort()}}>Cancel lookup</B>}<B label="AI Prompt" disabled={!d.value.name.trim()||blocked} on={()=>void copyPrompt()}><Copy/> AI Prompt</B></div>
   <small className="muted">{DICTIONARY_DISCLOSURE}</small>
   {lookupStatus&&<small role="status">{lookupStatus}</small>}
   {lookup&&lookup.query===d.value.name.trim()&&<div className="term-lookup-result"><strong>{lookup.definition}</strong>{lookup.source&&<p className="muted"><a href={lookup.source.url} target="_blank" rel="noopener noreferrer">Source: Wiktionary contributors</a> · <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noopener noreferrer">CC BY-SA 4.0</a>; formatted as plain text.</p>}{lookup.examples.length>0&&<p>Examples: {lookup.examples.join(' • ')}</p>}{lookup.synonyms.length>0&&<p>Synonyms: {lookup.synonyms.join(', ')}</p>}{lookup.antonyms.length>0&&<p>Antonyms: {lookup.antonyms.join(', ')}</p>}<B label="Add dictionary details to Extra" disabled={!editorReady||applied||blocked} on={insertDetails}>{applied?'Details added':'Add dictionary details to Extra'}</B></div>}
   {copyStatus&&<small role="status" className="term-copy-status">{copyStatus}</small>}
   <p className="collection-extra-title">Extra details (rich text, links, images and attachments)</p>
   <div className="term-extra-chips row" aria-label="Insert into Extra">{['Definition','Examples','Synonyms','Antonyms'].map(label=><B key={label} label={'Insert '+label+' in Extra'} disabled={!editorReady||blocked} on={()=>snippet(label)}>{label}</B>)}</div>
   <div ref={extra} className={'collection-rich-editor'+(blocked?' collection-edit-busy':'')} inert={d.busy}>
    <LazyOutletBoundary label="Concept Extra editor"><Suspense fallback={<p role="status">Opening editor…</p>}><Editor initial={initial.html||''} onChange={html=>{htmlEdited.current=true;d.change({html})}} onReadHtml={bindEditorSnapshot} storeAttachment={storeAttachment} resolveAttachment={resolveAttachment} onAttachmentBusy={d.setAttBusy} onPlainTextPaste={pasteMemory} onReady={setEditorReady}/></Suspense></LazyOutletBoundary>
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
 if(childId&&!blockedRecovery){const child=childId===COLLECTION_NEW_ITEM?undefined:get(childId);if(childId!==COLLECTION_NEW_ITEM&&(!child||child.parentId!==id||child.type!=='concept'||child.trash))return <div className="empty"><b>Concept unavailable</b><B label="Back to concepts" on={()=>onOpenChild(undefined)}>Back</B></div>
  return <ConceptEditor key={id+':'+childId} owner={id} child={child} initialTopic={topic.current} recovered={restoredRoute===childId?restored:undefined} onEditorOpened={recovery.editorOpened} onEditorClosed={closeRecovery} back={()=>{closeRecovery();onOpenChild(undefined)}} saved={saved}/>
 }
 return <section className="collection-workspace scroll concepts-collection" aria-label="Concept collection">
  <header className="collection-list-header"><div><h2>Your concepts</h2><small className="muted">{all.length} {all.length===1?'concept':'concepts'}</small></div><div className="row flex-wrap"><CollectionExportButton ownerId={id} buildRow={buildConceptExportRow}/><B label="Add concept" cls="primary" disabled={blockedRecovery} on={()=>add()}><Plus/> Add concept</B></div></header>
  <CollectionRecoveryBanner recovery={recovery} onRestore={restoreConcept}/>
  {pendingRestore&&<B label="Cancel recovery opening" on={()=>{closeRecovery();onOpenChild(undefined)}}>Cancel recovery opening</B>}
  <div className="collection-list-controls"><label className="collection-search"><Search/><input type="search" aria-label="Search concepts" placeholder="Search concepts" value={query} onChange={e=>setQuery(e.target.value)}/></label><button type="button" aria-label="Flashcard" aria-pressed={flash} className={flash?'pressed':''} onClick={()=>setFlash(f=>!f)}><RotateCw size={16}/> Flashcard {flash?'On':'Off'}</button></div>
  {searching?<p role="status" className="muted">Searching concepts…</p>:!rows.length?<div className="empty"><Layers/><b>{query.trim()?'No matching concepts':'Save your first concept'}</b><p>{query.trim()?'Try another topic or keyword.':'Use a topic to group related cards, or leave it blank.'}</p></div>:<div className="collection-groups">{[...groups].map(([key,g])=>{const hidden=collapsed.has(key)&&!query.trim();return <section key={key} className="collection-group"><div className="collection-group-header"><button type="button" aria-expanded={!hidden} aria-label={'Toggle topic '+g.name} onClick={()=>setCollapsed(s=>{const n=new Set(s);n.has(key)?n.delete(key):n.add(key);return n})}>{hidden?<ChevronRight size={17}/>:<ChevronDown size={17}/>} <strong>{g.name}</strong><small>{counts.get(key)}</small></button><B label={'Add concept in '+g.name} disabled={blockedRecovery} on={()=>add(key?g.name:'')}><Plus/></B></div>{!hidden&&<div className="collection-card-grid">{g.items.map(entry=><ConceptCard key={entry.id} entry={entry} flash={flash} editDisabled={blockedRecovery} onEdit={()=>{if(!blockedRecovery)onOpenChild(entry.id)}}/>)}</div>}</section>})}</div>}
  {!searching&&pager.last>0&&<footer className="collection-pagination"><B label="Previous concept page" disabled={!pager.page} on={pager.previous}><ArrowLeft/></B><span>Page {pager.page+1} of {pager.last+1}</span><B label="Next concept page" disabled={pager.page===pager.last} on={pager.next}><ChevronRight/></B></footer>}
 </section>
}
export default ConceptsCollection
