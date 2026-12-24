import React,{useDeferredValue,useEffect,useMemo,useRef,useState} from 'react'
import {ArrowLeft,ArrowRight,Copy,Edit3,Eye,Layers3,MoreHorizontal,Plus,RotateCcw,Search,Trash2,Volume2} from 'lucide-react'
import {B,Rich,modal,field} from '../../shared/common'
import {get,groups,items,match,norm,path,put,title,toast,transfer,trashed,type Entry,type StudyChange} from '../../storage/store'
import {flushAll} from '../../shared/editor/drafts'
import {collectDeckIds} from './deck-scale'
import {TermEditor} from './term-editor'
import {buildTermExportRow} from './term-export'
import {CollectionExportButton} from '../../shared/collection-export-button'
import {releaseRecoveryReservation} from '../../recovery/notes-recovery'
import {useCollectionRecovery,CollectionRecoveryBanner,type RestoredCollectionDraft} from '../../recovery/collection-recovery'
import {COLLECTION_NEW_ITEM} from '../../desktop/collection-routing'
import {useFlashcardTurn} from '../../shared/flashcard-turn'
const PAGE=24,EMPTY:string[]=[]
const visibleText=(s?:string)=>!!s?.trim()
const richContent=(s?:string)=>!!s&&(/<(?:figure|table|hr)\b/i.test(s)||s.replace(/<[^>]*>/g,'').replace(/(?:&nbsp;|&#160;|\s)/g,'').length>0)
const liveTerm=(key:string,id:string)=>{const x=get(key);return x?.type==='card'&&x.parentId===id&&!x.trash?x:undefined}
const dateKey=(n:number)=>new Date(n).toDateString()
const dateLabel=(n:number)=>new Date(n).toLocaleDateString(undefined,{dateStyle:'medium'})
function say(text:string){
 try{
  if(!('speechSynthesis' in window)||!text.trim()){toast('Pronunciation is unavailable.');return}
  const tamil=/[\u0B80-\u0BFF]/.test(text),voice=speechSynthesis.getVoices().find(v=>v.localService&&v.lang.toLowerCase().startsWith(tamil?'ta':'en'))
  if(!voice){toast('Offline pronunciation voice unavailable on this device.');return}
  speechSynthesis.cancel();const u=new SpeechSynthesisUtterance(text);u.voice=voice;u.lang=voice.lang;speechSynthesis.speak(u)
 }catch{toast('Pronunciation is unavailable.')}
}
function Details({x}:{x:Entry}){
 return <div className="term-details">
  {visibleText(x.answer)&&<section><small>Meaning</small><p>{x.answer}</p></section>}
  {visibleText(x.trick)&&<section className="term-memory"><small>Memory Trick</small><p>{x.trick}</p></section>}
  {richContent(x.html)&&<section><small>Extra</small><Rich html={x.html!}/></section>}
  {!visibleText(x.name)||!visibleText(x.trick)?<small className="muted">Draft · Add Text and Memory Trick to complete this term.</small>:null}
 </div>
}
const TermCard=React.memo(function TermCard({x,flash,flipped,onFlip,onEdit,onMore,editDisabled=false}:{x:Entry,flash:boolean,flipped:boolean,editDisabled?:boolean,onFlip:(id:string)=>void,onEdit:(id:string)=>void,onMore:(x:Entry)=>void}){
 const name=title(x),complete=visibleText(x.name)&&visibleText(x.trick)
 const turn=useFlashcardTurn(flipped,flash),shown=turn.shown
 const info=()=>modal(name,<Details x={x}/>,undefined,undefined,false,'term-info-dialog')
 return <article data-card-id={x.id} className={'term-card'+(flash?' term-flash':'')+(shown&&flash?' term-flipped':'')} tabIndex={-1}>
  {!flash?<><div className="term-card-head"><h3>{name}</h3><div className="term-card-actions"><B label={'Pronounce '+name} disabled={!visibleText(x.name)} on={()=>say(x.name)}><Volume2/></B><B label={'Edit '+name} disabled={editDisabled} on={()=>onEdit(x.id)}><Edit3/></B><B label={'More actions for '+name} on={()=>onMore(x)}><MoreHorizontal/></B></div></div><Details x={x}/></>:
    <><div ref={turn.face} className={'term-paper flashcard-motion-face'+(shown?' term-paper-back':'')} data-side={shown?'answer':'question'} id={'term-face-'+x.id}>
       {shown?<><small className="term-side-label">Memory Trick</small><p className="term-trick-only">{x.trick?.trim()?x.trick:'Memory Trick not added.'}</p><B label={'Show all details for '+name} cls="term-info" on={info}><Eye/></B></>:
        <><small className="term-side-label">Text</small><h3>{name}</h3>{!complete&&<small className="muted">Draft</small>}</>}
      </div>
      <div className="term-flash-footer"><B label={'Pronounce '+name} disabled={!visibleText(x.name)} on={()=>say(x.name)}><Volume2/></B><button type="button" className="term-flip-button" aria-label={(shown?'Flip to text for ':'Tap here to flip ')+name} aria-pressed={shown} aria-controls={'term-face-'+x.id} onClick={()=>onFlip(x.id)}><RotateCcw/>{shown?'Flip to text':'Tap here to flip'}</button><B label={'Edit '+name} disabled={editDisabled} on={()=>onEdit(x.id)}><Edit3/></B></div></>}
 </article>
})
export default function Deck({id,childId,onOpenChild,active=true,onMinimize,termPrefill}:{id:string,childId?:string,termPrefill?:string,onOpenChild:(id?:string)=>void,active?:boolean,onMinimize?:()=>void}){
 const [revision,setRevision]=useState(0),[query,setQuery]=useState(''),[page,setPage]=useState(0),[flash,setFlash]=useState(()=>get(id)?.mode==='flashcard'),[flipped,setFlipped]=useState<Set<string>>(new Set())
 const recovery=useCollectionRecovery(id),[restored,setRestored]=useState<RestoredCollectionDraft>()
 const pendingRestore=!!restored&&childId!==(restored.edit.base?.id??COLLECTION_NEW_ITEM)
 const blockedRecovery=!recovery.ready||!!recovery.offer||recovery.busy||pendingRestore
 const routeTerm=(child:string)=>{if(!blockedRecovery)onOpenChild(child)}
 const editorClosed=()=>{if(restored)releaseRecoveryReservation(restored.edit);setRestored(undefined);recovery.editorClosed()}
 const closeTerm=()=>{editorClosed();onOpenChild(undefined)}
 const restoreTerm=(draft:RestoredCollectionDraft)=>{setRestored(draft);recovery.acknowledgeRestore();onOpenChild(draft.edit.base?.id??COLLECTION_NEW_ITEM)}
 useEffect(()=>()=>{if(restored)releaseRecoveryReservation(restored.edit)},[restored])
 const [result,setResult]=useState<{source:readonly string[],token:string,ids:string[],total:number,error?:string}|null>(null),[busy,setBusy]=useState(false)
 const scroll=useRef<HTMLDivElement>(null),running=useRef(false)
 useEffect(()=>{const listener=(event:Event)=>{const d=(event as CustomEvent<StudyChange>).detail;if(!d||(d.kind==='entries'&&d.parents.includes(id)))setRevision(x=>x+1)};window.addEventListener('study-change',listener);return()=>window.removeEventListener('study-change',listener)},[id])
 const source=useMemo(()=>Array.from(groups.get(id)||[]),[id,revision]),deferred=useDeferredValue(query),needle=norm(deferred),pending=norm(query)!==needle,token=id+':'+revision+':'+needle
 useEffect(()=>{let cancelled=false,total=0;void collectDeckIds(source,key=>{const x=liveTerm(key,id);if(!x)return false;total++;return !needle||match(x,needle)},()=>cancelled,key=>-(get(key)?.updated??0)).then(ids=>{if(!cancelled&&ids)setResult({source,token,ids,total})}).catch(()=>{if(!cancelled)setResult({source,token,ids:[],total:0,error:'Unable to load terms.'})});return()=>{cancelled=true}},[source,token,id,needle])
 const complete=result?.source===source&&result.token===token&&!pending,ready=!!complete&&!result?.error,ids=ready?result!.ids:EMPTY,pages=Math.max(1,Math.ceil(ids.length/PAGE)),currentPage=Math.min(page,pages-1)
 const rows=useMemo(()=>ids.slice(currentPage*PAGE,(currentPage+1)*PAGE).map(key=>liveTerm(key,id)).filter((x):x is Entry=>!!x),[ids,currentPage,id,revision])
 const changePage=(n:number)=>{setPage(Math.max(0,Math.min(pages-1,n)));setFlipped(new Set());scroll.current?.scrollTo({top:0})}
 function flip(key:string){setFlipped(old=>{const next=new Set(old);next.has(key)?next.delete(key):next.add(key);return next})}
 function changeMode(){setFlash(x=>!x);setFlipped(new Set())}
 async function act(f:()=>Promise<unknown>){if(running.current)return;running.current=true;setBusy(true);try{await f()}catch(e){toast(e instanceof Error?e.message:'Unable to complete action.')}finally{running.current=false;setBusy(false)}}
 function more(x:Entry){
  modal('Term actions',close=><div className="deck-action-menu">
   <B label="Duplicate term" disabled={busy} on={()=>{close();void act(async()=>{await flushAll();if(!liveTerm(x.id,id))throw Error('Term no longer exists.');await transfer([x.id],id,true);toast('Term duplicated.')})}}><Copy/>Duplicate</B>
   <B label="Move term" disabled={busy} on={()=>{close();const decks=Array.from(items.values()).filter(v=>v.type==='deck'&&v.id!==id&&!trashed(v.id));if(!decks.length){toast('Create another Terms file first.');return}modal('Move term',<label>Destination<select name="dest" required>{decks.map(d=><option value={d.id} key={d.id}>{path(d.id)}</option>)}</select></label>,'Move',async f=>{await flushAll();const to=field(f,'dest');if(!liveTerm(x.id,id)||get(to)?.type!=='deck'||trashed(to))throw Error('Destination or term changed.');await transfer([x.id],to);toast('Term moved.')})}}><ArrowRight/>Move to Terms file</B>
   <B label="Move term to Trash" cls="delete" disabled={busy} on={()=>{close();modal('Move term to Trash?',<p>{title(x)} can be restored from Trash. Existing study progress is retained until permanent deletion.</p>,'Move to Trash',async()=>{await flushAll();const current=liveTerm(x.id,id);if(!current)throw Error('Term no longer exists.');await put({...current,trash:Date.now(),updated:Date.now()});toast('Term moved to Trash.')},true)}}><Trash2/>Move to Trash</B>
  </div>)
 }
 return <div className="deck-view panel terms-view" aria-label="Terms collection">
  <div className="term-toolbar"><div className="term-search"><Search/><input type="search" aria-label="Search terms" placeholder="Search" value={query} onChange={e=>{setQuery(e.target.value);setPage(0);setFlipped(new Set());scroll.current?.scrollTo({top:0})}}/></div>
   <CollectionExportButton ownerId={id} buildRow={buildTermExportRow}/><B label="Add term" cls="primary term-add" disabled={busy||blockedRecovery} on={()=>routeTerm(COLLECTION_NEW_ITEM)}><Plus/><span>Add term</span></B>
  </div>
  <CollectionRecoveryBanner recovery={recovery} onRestore={restoreTerm}/>
  {pendingRestore&&<div className="row"><small role="status">Opening recovery draft…</small><B label="Cancel recovery opening" on={closeTerm}>Cancel</B></div>}
  <div className="term-status-row"><small aria-live="polite">{ready?(query?ids.length+' matches · '+result!.total+' terms':result!.total+' terms'):'Loading terms…'}</small><label className="term-switch">Flashcard <input type="checkbox" role="switch" aria-label="Flashcard mode" checked={flash} onChange={changeMode}/></label></div>
  <div className="deck-scroll scroll term-scroll" ref={scroll} aria-busy={!ready}>
   {!ready?<div className="empty" role="status">{result?.error??'Loading terms…'}</div>:!rows.length?<div className="empty"><Layers3/><strong>{query?'No matching terms':'No terms yet'}</strong><p>{query?'Try another search.':'Add a term to get started.'}</p></div>:
   <div className={'term-list deck-list'+(flash?' term-list-flash':'')}>{rows.map((x,i)=><React.Fragment key={x.id}>{(i===0||dateKey(rows[i-1].updated)!==dateKey(x.updated))&&<h4 className="term-date">{dateLabel(x.updated)}</h4>}<TermCard x={x} flash={flash} flipped={flipped.has(x.id)} onFlip={flip} onEdit={routeTerm} editDisabled={blockedRecovery} onMore={more}/></React.Fragment>)}</div>}
  </div>
  {ready&&pages>1&&<footer className="term-pagination"><B label="Previous results page" disabled={currentPage===0} on={()=>changePage(currentPage-1)}><ArrowLeft/></B><small>{currentPage*PAGE+1}–{Math.min(ids.length,(currentPage+1)*PAGE)} of {ids.length}</small><form key={currentPage} onSubmit={e=>{e.preventDefault();const n=Number(new FormData(e.currentTarget).get('page'));if(Number.isInteger(n)&&n>=1&&n<=pages)changePage(n-1)}}><input type="number" name="page" aria-label="Go to terms page" min={1} max={pages} defaultValue={currentPage+1}/><button type="submit" aria-label="Go to page">Go</button></form><B label="Next results page" disabled={currentPage>=pages-1} on={()=>changePage(currentPage+1)}><ArrowRight/></B></footer>}
  {childId&&!blockedRecovery&&<TermEditor key={childId} ownerId={id} childId={childId} initialText={termPrefill} recovered={restored&&childId===(restored.edit.base?.id??COLLECTION_NEW_ITEM)?restored:undefined} onEditorOpened={recovery.editorOpened} onEditorClosed={editorClosed} active={active} onMinimize={onMinimize} onClose={closeTerm}/>}
 </div>
}
