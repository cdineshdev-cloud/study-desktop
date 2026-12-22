import React,{useDeferredValue,useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react'
import {ArrowDown,ArrowLeft,ArrowRight,ArrowUp,Check,ChevronDown,ChevronUp,Copy,Edit3,History,Layers3,Maximize2,Minimize2,MoreHorizontal,Plus,RotateCcw,Search,Shuffle,Trash2} from 'lucide-react'
import {B,Rich,modal,field} from './common'
import {db,fresh,get,groups,items,kids,match,norm,path,progress,put,patch,rate,states,title,toast,transfer,trashed,type Entry,type Level,type Review,type StudyChange} from './store'
import {flushAll} from './drafts'
import {collectDeckIds,resolveDeckIndex} from './deck-scale'

type Mode='normal'|'flashcard'|'revision'
type Filter='Due for review'|'Difficult'|'Incorrect'|'All cards'
type Session={card:string,filter:Filter,seed:number}
const filters:Filter[]=['Due for review','Difficult','Incorrect','All cards']
const PAGE=40,MAX_BULK=200
const modeNames:Mode[]=['normal','flashcard','revision']
const INITIAL:Session={card:'',filter:'Due for review',seed:0}
function readMode(x?:Entry):Mode {return x?.mode==='flashcard'||x?.mode==='revision'?x.mode:'normal'}
function readSession(x?:Entry):Session {
 if(!x?.session)return {...INITIAL}
 try{
  const s=JSON.parse(x.session)
  return {card:typeof s.card==='string'?s.card:'',filter:filters.includes(s.filter)?s.filter:'Due for review',seed:Number.isSafeInteger(s.seed)?s.seed:0}
 }catch{return {...INITIAL,card:x.session}}
}
function showText(s?:string){return !!s?.trim()}
function showRich(s?:string){
 if(!s)return false
 // Treat attachments, embeds, rules and tables as content even without text.
 return /<(?:figure|table|hr)\b/i.test(s)||s.replace(/<[^>]*>/g,'').replace(/(?:&nbsp;|&#160;|\s)/g,'').length>0
}
const level=(x:Entry):Level=>progress.get(x.id)?.level??'New'
function eligible(x:Entry,f:Filter){const p=progress.get(x.id);switch(f){case 'Due for review':return !p||p.due<=Date.now();case 'Difficult':return p?.level==='Difficult';case 'Incorrect':return !!p?.wrong;default:return true}}
function hash(id:string,seed:number){let h=seed|0;for(let i=0;i<id.length;i++)h=Math.imul(h^id.charCodeAt(i),0x01000193);h^=h>>>16;h=Math.imul(h,0x85ebca6b);h^=h>>>13;return h>>>0}
const EMPTY_IDS:string[]=[]
function liveCard(cardId:string,deckId:string){const x=get(cardId);return x?.type==='card'&&x.parentId===deckId&&!x.trash?x:undefined}
function useCollectedIds(source:readonly string[],token:string,enabled:boolean,accept:(id:string)=>boolean,rank?:(id:string)=>number){
 const [result,setResult]=useState<{source:readonly string[],token:string,ids:string[],error?:string}|null>(null)
 useEffect(()=>{
  if(!enabled)return;let stopped=false
  void collectDeckIds(source,accept,()=>stopped,rank).then(ids=>{if(!stopped&&ids)setResult({source,token,ids})}).catch(()=>{if(!stopped)setResult({source,token,ids:[],error:'Unable to prepare this deck.'})})
  return()=>{stopped=true}
 },[source,token,enabled])
 const current=enabled&&result?.source===source&&result?.token===token
 return {ids:current?result!.ids:EMPTY_IDS,previous:result?.ids??EMPTY_IDS,ready:!!current&&!result!.error,error:current?result!.error:undefined}
}
function useReviewCounts(ids:readonly string[],token:string,enabled:boolean,deckId:string){
 const [state,setState]=useState<{ids:readonly string[],token:string,due:number,difficult:number}|null>(null)
 useEffect(()=>{if(!enabled)return;let cancelled=false,due=0,difficult=0
  void collectDeckIds(ids,key=>{const card=liveCard(key,deckId);if(card?.name.trim()){if(eligible(card,'Due for review'))due++;if(eligible(card,'Difficult'))difficult++}return false},()=>cancelled)
   .then(result=>{if(!cancelled&&result)setState({ids,token,due,difficult})}).catch(()=>{})
  return()=>{cancelled=true}
 },[ids,token,enabled,deckId])
 return state?.ids===ids&&state.token===token?state:null
}
function err(e:unknown){toast(e instanceof Error?e.message:'Unable to complete this action.')}
function CardBody({card,extra}:{card:Entry,extra:boolean}){
 return <div className="deck-card-body">
  {showText(card.answer)&&<section className="deck-field"><span className="muted">Meaning / Answer</span><p className="deck-text">{card.answer}</p></section>}
  {showText(card.trick)&&<section className="deck-field deck-trick"><span className="muted">Memory trick</span><p className="deck-text">{card.trick}</p></section>}
  {extra&&showRich(card.html)&&<section className="deck-field"><span className="muted">Extra</span><Rich html={card.html!}/></section>}
 </div>
}
function PageJump({page,pages,onJump}:{page:number,pages:number,onJump:(n:number)=>void}){
 return <form className="deck-pagejump" key={page} onSubmit={e=>{e.preventDefault();const input=e.currentTarget.elements.namedItem('page') as HTMLInputElement;const n=input.valueAsNumber;if(!Number.isSafeInteger(n)||n<1||n>pages){input.value=String(page+1);return}onJump(n-1)}}>
  <input name="page" type="number" inputMode="numeric" min={1} max={pages} aria-label="Go to flashcard page" defaultValue={page+1}/><span aria-label={'of '+pages+' pages'}>/{pages}</span><button type="submit" aria-label="Jump to page">Go</button>
 </form>
}
function ReviewHistory({id}:{id:string}){
 const [records,setRecords]=useState<Review[]>([]),[loading,setLoading]=useState(true),[error,setError]=useState('')
 useEffect(()=>{
  let active=true;const ids=new Set(kids(id).filter(x=>x.type==='card').map(x=>x.id))
  void db.history.orderBy('time').reverse().filter(h=>ids.has(h.card)).limit(100).toArray().then(r=>{if(active)setRecords(r)}).catch(()=>{if(active)setError('Could not open review history.')}).finally(()=>{if(active)setLoading(false)})
  return ()=>{active=false}
 },[id])
 if(loading)return <p role="status">Loading history…</p>
 if(error)return <p role="alert">{error}</p>
 if(!records.length)return <p className="muted">Your review history will appear here after you rate a card.</p>
 return <div className="deck-history">
  <p className="muted">Last {records.length} review{records.length!==1?'s':''}</p>
  <ol>{records.map(h=><li key={h.id}><strong>{get(h.card)?title(get(h.card)!):'Card'}</strong><span>{h.level}{h.wrong?' · Incorrect':''}</span><small>{new Date(h.time).toLocaleString()}</small></li>)}</ol>
 </div>
}
function Deck({id,initialCard,onOpenCard}:{id:string,initialCard?:string,onOpenCard:(id:string)=>void}){
 const [structureRev,setStructureRev]=useState(0),[contentRev,setContentRev]=useState(0),[progressRev,setProgressRev]=useState(0)
 const structureEpoch=useRef(0)
 const [mode,setMode]=useState<Mode>(()=>initialCard?'normal':readMode(get(id)))
 const [session,setSession]=useState<Session>(()=>readSession(get(id)))
 const [query,setQuery]=useState(''),[page,setPage]=useState(0),[selected,setSelected]=useState<Set<string>>(new Set())
 const [expanded,setExpanded]=useState<Set<string>>(new Set(initialCard?[initialCard]:[]))
 const [bulk,setBulk]=useState(false),[busy,setBusy]=useState(false),[flipped,setFlipped]=useState(false),[full,setFull]=useState(false)
 const [turn,setTurn]=useState(0)
 const [focusCard,setFocusCard]=useState(initialCard||'')
 const listRef=useRef<HTMLDivElement>(null),reviewRef=useRef<HTMLDivElement>(null),touch=useRef<{x:number,y:number}|null>(null)
 const running=useRef(false),lastInitial=useRef('')
 // Scope refreshes to the deck; unrelated edits and our own persisted session changes don't rescan cards.
 useEffect(()=>{const update=(event:Event)=>{const detail=(event as CustomEvent<StudyChange>).detail
  if(detail&&!detail.parents.includes(id))return
  if(!detail||detail.structure){structureEpoch.current++;setStructureRev(n=>n+1)}
  if(!detail||detail.kind==='entries')setContentRev(n=>n+1)
  if(!detail||detail.kind==='progress')setProgressRev(n=>n+1)
 };window.addEventListener('study-change',update);return()=>window.removeEventListener('study-change',update)},[id])
 const sourceIds=useMemo(()=>Array.from(groups.get(id)||[]),[id,structureRev])
 const deckAvailable=!trashed(id)
 const ordered=useCollectedIds(sourceIds,id+':'+structureRev,true,key=>deckAvailable&&!!liveCard(key,id),key=>get(key)?.order??0)
 const orderedIds=ordered.ready?ordered.ids:ordered.previous
 const deferred=useDeferredValue(query),needle=norm(deferred),searchPending=norm(query)!==needle
 const searched=useCollectedIds(orderedIds,id+':'+contentRev+':'+needle,mode==='normal'&&ordered.ready&&!!needle,key=>{const x=liveCard(key,id);return !!x&&match(x,needle)})
 const listReady=ordered.ready&&!searchPending&&(!needle||searched.ready)
 const matches=needle?searched.ids:orderedIds
 const pages=Math.max(1,Math.ceil(matches.length/PAGE)),currentPage=Math.min(page,pages-1)
 const visible=useMemo(()=>listReady?matches.slice(currentPage*PAGE,(currentPage+1)*PAGE).map(key=>liveCard(key,id)).filter((x):x is Entry=>!!x):[],[listReady,matches,currentPage,contentRev,structureRev,id])
 const poolResult=useCollectedIds(orderedIds,[id,mode,contentRev,mode==='revision'?progressRev:0,session.filter,session.seed].join(':'),mode!=='normal'&&ordered.ready,key=>{
  const x=liveCard(key,id);return !!x&&!!x.name.trim()&&(mode!=='revision'||eligible(x,session.filter))
 },session.seed?key=>hash(key,session.seed):undefined)
 const pool=poolResult.ids,poolReady=mode!=='normal'&&ordered.ready&&poolResult.ready
 const cursor=useRef(0)
 const activeIndex=poolReady?resolveDeckIndex(pool,session.card,cursor.current):cursor.current
 if(poolReady)cursor.current=activeIndex
 const activeKey=poolReady?pool[activeIndex]:session.card
 const activeCard=activeKey?liveCard(activeKey,id):undefined
 const chosen=useMemo(()=>[...selected].filter(key=>!!liveCard(key,id)),[id,selected,contentRev,structureRev])
 const counts=useReviewCounts(orderedIds,[contentRev,progressRev].join(':'),mode==='normal'&&ordered.ready,id)
 useEffect(()=>{
  if(!initialCard||lastInitial.current===initialCard||!ordered.ready)return
  const i=orderedIds.indexOf(initialCard);if(i<0)return
  lastInitial.current=initialCard;setMode('normal');setQuery('');setPage(Math.floor(i/PAGE));setFocusCard(initialCard)
  setExpanded(new Set([initialCard]))
 },[initialCard,ordered.ready,orderedIds])
 useEffect(()=>{
  if(!focusCard||mode!=='normal'||!listReady)return
  const el=listRef.current?.querySelector<HTMLElement>('[data-card-id="'+CSS.escape(focusCard)+'"]')
  if(!el)return
  el.scrollIntoView({block:'nearest'});el.focus({preventScroll:true});setFocusCard('')
 },[focusCard,mode,currentPage,contentRev,structureRev,listReady])
 const previousFace=useRef('')
 useLayoutEffect(()=>{if(mode==='normal')return
  if(activeCard?.id&&previousFace.current!==activeCard.id){previousFace.current=activeCard.id;setFlipped(false);setTurn(0)}
  else if(poolReady&&!activeCard){previousFace.current='';setFlipped(false);setTurn(0)}
 },[activeCard?.id,mode,poolReady])
 // Persist the actual resolved card ID, never a stale array index after an edit or removal.
 useEffect(()=>{if(poolReady&&activeCard&&activeCard.id!==session.card)setSession(s=>({...s,card:activeCard.id}))},[poolReady,activeCard?.id,session.card])
 useEffect(()=>{if(!full)return;const key=(e:KeyboardEvent)=>{if(e.key==='Escape'){setFull(false);if(document.fullscreenElement===reviewRef.current)void document.exitFullscreen().catch(()=>{})}};const change=()=>{if(!document.fullscreenElement)setFull(false)};window.addEventListener('keydown',key);document.addEventListener('fullscreenchange',change);return()=>{window.removeEventListener('keydown',key);document.removeEventListener('fullscreenchange',change)}},[full])
 // A card address + shuffle seed is small and deterministic, even for large files.
 useEffect(()=>{
  const deck=get(id);if(!deck||deck.type!=='deck'||trashed(id))return
  const saved=JSON.stringify(session)
  if(deck.mode!==mode||deck.session!==saved)void patch(id,{mode,session:saved}).catch(err)
 },[id,mode,session])
 const act=async(f:()=>Promise<unknown>)=>{if(running.current)return;running.current=true;setBusy(true);try{await f()}catch(e){err(e)}finally{setBusy(false);running.current=false}}
 function changePage(n:number){setPage(Math.max(0,Math.min(pages-1,n)));setExpanded(new Set());listRef.current?.scrollTo({top:0})}
 function toggleSelection(k:string){setSelected(old=>{const next=new Set(old);if(next.has(k))next.delete(k);else if(next.size<MAX_BULK)next.add(k);else toast('Select at most '+MAX_BULK+' cards at a time.');return next})}
 function selectPage(){setSelected(old=>{const s=new Set(old);for(const c of visible){if(s.size>=MAX_BULK)break;s.add(c.id)}return s})}
 function toggleExtra(k:string){setExpanded(old=>{const s=new Set(old);if(s.has(k))s.delete(k);else s.add(k);return s})}
 const add=()=>void act(async()=>{const next=fresh('card',id,'');await put(next);onOpenCard(next.id)})
 function duplicate(ids:string[]){void act(async()=>{await flushAll();if(ids.some(key=>!liveCard(key,id)))throw Error('Selected cards changed. Select them again.');await transfer(ids,id,true);setSelected(new Set());toast(ids.length===1?'Card duplicated.':ids.length+' cards duplicated.')})}
 function trash(ids:string[]){
  if(!ids.length)return
  modal(ids.length===1?'Move card to Trash?':'Move cards to Trash?',<p>{ids.length===1?'This card':ids.length+' selected cards'} can be restored from Trash. Review progress is kept until permanent deletion.</p>,'Move to Trash',async()=>{
   await flushAll();const now=Date.now(),changes=ids.map(get).filter((c):c is Entry=>!!c&&c.parentId===id&&!c.trash).map(c=>({...c,trash:now,updated:now}))
   if(changes.length)await put(...changes);setSelected(new Set());toast(changes.length+' moved to Trash.')
  },true)
 }
 function move(ids:string[]){
  const decks=Array.from(items.values()).filter(x=>x.type==='deck'&&x.id!==id&&!trashed(x.id)).sort((a,b)=>path(a.id).localeCompare(path(b.id)))
  if(!decks.length){modal('Move cards',<p>Create another flashcard file first.</p>);return}
  modal('Move cards',<label>Destination<select name="dest" required defaultValue=""><option value="" disabled>Select a flashcard file</option>{decks.map(x=><option key={x.id} value={x.id}>{path(x.id)}</option>)}</select></label>,'Move',async f=>{
   const to=field(f,'dest');if(!to||to===id)throw Error('Choose another file.');await flushAll();if(ids.some(key=>!liveCard(key,id)))throw Error('Selected cards changed. Select them again.');await transfer(ids,to);setSelected(new Set());toast(ids.length+' card'+(ids.length===1?'':'s')+' moved.')
  })
 }
 function reorder(card:string,direction:number){void act(async()=>{
  await flushAll();if(!ordered.ready||structureEpoch.current!==structureRev)throw Error('Card order changed. Wait for the list to finish loading and retry.')
  const from=orderedIds.indexOf(card),to=from+direction
  if(from<0||to<0||to>=orderedIds.length)return
  const a=liveCard(orderedIds[from],id),b=liveCard(orderedIds[to],id),rank=(i:number)=>get(orderedIds[i])?.order
  if(!a||!b)throw Error('Card order changed. Try again.')
  const unique=(i:number)=>rank(i-1)!==rank(i)&&rank(i+1)!==rank(i)
  if(a.order!==b.order&&unique(from)&&unique(to)){await put({...a,order:b.order},{...b,order:a.order})}
  else{
   // Imported equal ranks: normalize only a bounded neighborhood, never spread a huge deck into put().
   let lo=Math.max(0,Math.min(from,to)-8),hi=Math.min(orderedIds.length-1,Math.max(from,to)+8)
   while(rank(lo-1)!==undefined&&rank(hi+1)!==undefined&&rank(lo-1)! >= rank(hi+1)!&&hi-lo+1<MAX_BULK){if(lo>0)lo--;if(hi<orderedIds.length-1&&hi-lo+1<MAX_BULK)hi++}
   const slice=orderedIds.slice(lo,hi+1).map(key=>liveCard(key,id))
   if(slice.some(x=>!x))throw Error('Card order changed. Try again.')
   const current=slice as Entry[]
   const left=rank(lo-1),right=rank(hi+1);const low=left??((right??0)-slice.length-1),high=right??(low+slice.length+1),step=(high-low)/(slice.length+1)
   const ranks=slice.map((_,i)=>low+(i+1)*step)
   if(!(step>0)||ranks.some((v,i)=>!(v>(i?ranks[i-1]:low)&&v<high)))throw Error('This imported section has too many tied positions to reorder safely. No cards were changed.')
   ;[current[from-lo],current[to-lo]]=[current[to-lo],current[from-lo]]
   await put(...current.map((x,i)=>({...x,order:ranks[i]})))
  }
  if(!norm(query))changePage(Math.floor(to/PAGE));setFocusCard(card)
 })}
 function cardActions(card:Entry){
  const n=orderedIds.indexOf(card.id)
  modal('Card actions',close=><div className="deck-action-menu">
   <B label="Duplicate card" on={()=>{close();duplicate([card.id])}}><Copy/>Duplicate</B>
   <B label="Move card" on={()=>{close();move([card.id])}}><ArrowRight/>Move to file</B>
   <B label="Move card up" disabled={n<=0} on={()=>{close();reorder(card.id,-1)}}><ArrowUp/>Move up</B>
   <B label="Move card down" disabled={n<0||n>=orderedIds.length-1} on={()=>{close();reorder(card.id,1)}}><ArrowDown/>Move down</B>
   <B label="Move card to Trash" on={()=>{close();trash([card.id])}}><Trash2/>Move to Trash</B>
  </div>)
 }
 function chooseMode(m:Mode){
  if(m===mode)return;setMode(m);setFlipped(false);setTurn(0);setFull(false)
  if(m==='normal')setExpanded(new Set())
 }
 function navigate(dir:number){
  if(!poolReady||!pool.length||busy)return;const next=activeIndex+dir;if(next<0||next>=pool.length)return
  cursor.current=next;setSession(s=>({...s,card:pool[next]}));setFlipped(false);setTurn(0)
 }
 function changeFilter(filter:Filter){setSession(s=>({...s,filter}));setFlipped(false);setTurn(0)}
 function shuffle(){const seed=session.seed?0:Math.floor(Math.random()*2147483646)+1;setSession(s=>({...s,seed}));setFlipped(false);setTurn(0)}
 function mark(l:Level,wrong=false){if(!activeCard||!poolReady)return;const next=pool[activeIndex+1]||pool[activeIndex-1]||activeCard.id;void act(async()=>{await rate(activeCard.id,l,wrong);setSession(s=>({...s,card:next}));setFlipped(false);setTurn(0)})}
 async function fullscreen(){
  if(full){setFull(false);if(document.fullscreenElement===reviewRef.current)await document.exitFullscreen().catch(()=>{});return}
  setFull(true);try{await reviewRef.current?.requestFullscreen?.()}catch{/* Fixed-position CSS fallback. */}
 }
 function flip(){if(!activeCard)return;setFlipped(v=>!v);setTurn(v=>v+1)}
 const onReviewKey=(e:React.KeyboardEvent)=>{
  const el=e.target as HTMLElement;if(el.closest('input,textarea,select,[contenteditable],a,video,audio'))return
  if((e.key===' '||e.key==='Enter')&&el===reviewRef.current&&activeCard){e.preventDefault();flip();return}
  if(e.key==='ArrowRight'){e.preventDefault();navigate(1)}
  else if(e.key==='ArrowLeft'){e.preventDefault();navigate(-1)}
  else if(e.key==='Escape'&&full){setFull(false)}
 }
 return <div className="deck-view panel">
  <div className="deck-toolbar bar deck-modebar">
   <div className="tabs deck-tabs" role="tablist" aria-label="Study mode" onKeyDown={e=>{
     const key=e.key;if(!['ArrowLeft','ArrowRight','Home','End'].includes(key))return;e.preventDefault()
     const i=modeNames.indexOf(mode),n=key==='Home'?0:key==='End'?2:(i+(key==='ArrowLeft'?2:1))%3,next=modeNames[n];chooseMode(next)
     e.currentTarget.querySelectorAll<HTMLButtonElement>('[role=tab]')[n]?.focus()
   }}>
    {([['normal','Cards'],['flashcard','Flashcards'],['revision','Revision']] as const).map(([m,label])=><button type="button" key={m} role="tab" id={id+"-tab-"+m} aria-controls={id+"-deckpanel"} aria-selected={mode===m} tabIndex={mode===m?0:-1} className={mode===m?'on':''} onClick={()=>chooseMode(m)}>{label}</button>)}
   </div>
   <div className="grow"/>
   <B label="Review history" cls="deck-history-button" on={()=>modal('Revision history',<ReviewHistory id={id}/>,undefined,undefined,false,'history-dialog')}><History/><span>History</span></B>
   <B label="Add flashcard" cls="primary deck-add-button" disabled={busy} on={add}><Plus/><span>Add card</span></B>
  </div>
  {mode==='normal'?<>
   <div className="deck-toolbar deck-searchrow row">
    <div className="deck-search"><Search/><input aria-label="Search flashcards" type="search" placeholder="Search cards…" value={query} onChange={e=>{setQuery(e.target.value);setPage(0);setExpanded(new Set());setSelected(new Set())}}/></div>
    <B label={bulk?'Exit selection':'Select cards'} cls={bulk?'pressed':''} on={()=>{setBulk(x=>!x);setSelected(new Set())}}>{bulk?'Done':'Select'}</B>
   </div>
   {bulk&&<div className="deck-toolbar deck-bulk row" aria-label="Selected cards">
    <small>{chosen.length} selected</small><B label="Select all visible cards" disabled={!listReady} on={selectPage}>Select page</B><B label="Select all matching cards" disabled={!listReady||matches.length>MAX_BULK} on={()=>setSelected(new Set(matches))}>Select results</B>{matches.length>MAX_BULK&&<small>Select up to {MAX_BULK} cards at a time.</small>}<B label="Clear selection" disabled={!chosen.length} on={()=>setSelected(new Set())}>Clear</B>
    <B label="Duplicate selected cards" disabled={!listReady||busy||!chosen.length} on={()=>duplicate(chosen)}><Copy/><span>Copy</span></B><B label="Move selected cards" disabled={!listReady||busy||!chosen.length} on={()=>move(chosen)}>Move</B>
    <B label="Trash selected cards" cls="delete" disabled={!listReady||busy||!chosen.length} on={()=>trash(chosen)}><Trash2/></B>
   </div>}
   <div className="deck-scroll scroll" ref={listRef} id={id+"-deckpanel"} role="tabpanel" aria-labelledby={id+"-tab-normal"} aria-busy={!listReady}>
    {!listReady?<div className="empty" role="status">{ordered.error||searched.error||(needle?'Searching cards…':'Preparing cards…')}</div>:!visible.length?<div className="empty"><Layers3/><strong>{orderedIds.length?'No matching cards':'This flashcard file is empty'}</strong><p>{orderedIds.length?'Try another search.':'Create a card to capture your first idea.'}</p>{!orderedIds.length&&<B label="Create your first flashcard" cls="primary" disabled={busy} on={add}><Plus/>Add card</B>}</div>:
     <div className="deck-list">{visible.map((c,i)=><article key={c.id} data-card-id={c.id} className={'flashcard deck-card'+(selected.has(c.id)?' selected':'')} tabIndex={-1}>
      <div className="deck-card-head row">
       {bulk&&<input type="checkbox" aria-label={'Select '+title(c)} checked={selected.has(c.id)} onChange={()=>toggleSelection(c.id)}/>}
       <small className="card-meta">{currentPage*PAGE+i+1}</small><h3>{title(c)}</h3><span className="deck-level muted">{c.name.trim()?level(c):"Draft"}</span>
       <div className="card-actions deck-card-actions">
        <B label={'Edit '+title(c)} on={()=>onOpenCard(c.id)}><Edit3/></B><B label={'More actions for '+title(c)} on={()=>cardActions(c)}><MoreHorizontal/></B>
       </div>
      </div>
      <CardBody card={c} extra={expanded.has(c.id)}/>
      {showRich(c.html)&&<B label={(expanded.has(c.id)?'Hide':'Show')+' extra for '+title(c)} cls="deck-extra-toggle" on={()=>toggleExtra(c.id)}>{expanded.has(c.id)?<ChevronUp/>:<ChevronDown/>}{expanded.has(c.id)?'Hide extra':'Show extra'}</B>}
     </article>)}</div>}
   </div>
   <footer className="deck-pagebar">
    {!listReady?<small role="status">Loading cards…</small>:matches.length>0?<small>{currentPage*PAGE+1}–{Math.min((currentPage+1)*PAGE,matches.length)} of {matches.length}{query?' results':' cards'}</small>:<small>{orderedIds.length} cards</small>}
    {listReady&&pages>1&&<><B label="Previous results page" disabled={currentPage===0} on={()=>changePage(currentPage-1)}><ArrowLeft/></B><PageJump page={currentPage} pages={pages} onJump={changePage}/><B label="Next results page" disabled={currentPage>=pages-1} on={()=>changePage(currentPage+1)}><ArrowRight/></B></>}
    <small>{counts?counts.due+' due · '+counts.difficult+' difficult':'Updating review counts…'}</small>
   </footer>
  </>:<div className={'deck-review deck-scroll scroll'+(full?' deck-full':'')} ref={reviewRef} id={id+"-deckpanel"} role="tabpanel" aria-labelledby={id+"-tab-"+mode} aria-busy={!poolReady} tabIndex={0} onKeyDown={onReviewKey}>
   <div className="study">
    <div className="deck-progress row">
     {mode==='revision'&&<select aria-label="Revision filter" value={session.filter} onChange={e=>changeFilter(e.target.value as Filter)}>{filters.map(f=><option key={f}>{f}</option>)}</select>}
     <div className="grow"><small aria-live="polite">{poolReady?(pool.length?activeIndex+1:0)+' of '+pool.length:'Preparing study cards…'}</small><progress value={poolReady&&pool.length?activeIndex+1:0} max={Math.max(1,pool.length)} aria-label="Current card position"/></div>
     <B label={session.seed?'Restore normal order':'Shuffle cards'} cls={session.seed?'pressed':''} disabled={!poolReady} on={shuffle}><Shuffle/></B>
     <B label={full?'Exit full-screen study':'Full-screen study'} on={()=>void fullscreen()}>{full?<Minimize2/>:<Maximize2/>}</B>
    </div>
    {!activeCard&&!poolReady?<div className="empty" role="status">{poolResult.error||ordered.error||'Preparing study cards…'}</div>:!activeCard?<div className="empty"><Check/><strong>{orderedIds.length?'Nothing to review in this filter':'No complete cards yet'}</strong><p>{orderedIds.length?'Choose All cards or complete a card.':'Give a card a title to start studying.'}</p>{orderedIds.length?<B label="Review all cards" cls="primary" on={()=>changeFilter('All cards')}>All cards</B>:<B label="Add the first card" cls="primary" on={add}>Add card</B>}</div>:<>
     <div className={'face deck-face'+(flipped?' back':'')}
      onTouchStart={e=>{const t=e.touches[0];if(!t||(e.target as HTMLElement).closest('a,button,img,video,audio,input,textarea,iframe')){touch.current=null;return}touch.current={x:t.clientX,y:t.clientY}}}
      onTouchCancel={()=>{touch.current=null}}
      onTouchEnd={e=>{const t=e.changedTouches[0],s=touch.current;touch.current=null;if(!t||!s||window.getSelection()?.toString())return;const dx=t.clientX-s.x,dy=t.clientY-s.y;if(Math.abs(dx)>65&&Math.abs(dx)>1.6*Math.abs(dy))navigate(dx<0?1:-1)}}>
      <div key={activeCard.id+':'+turn} className={'deck-paper'+(turn?' deck-paper-turn':'')} data-side={flipped?'answer':'question'} id={id+'-card-face'}>
       <div className="deck-face-meta"><span aria-live="polite">{flipped?'Answer':'Question'}</span><small>{level(activeCard)}</small></div>
       <h2>{title(activeCard)}</h2>
       {flipped&&<CardBody card={activeCard} extra={true}/>}
      </div>
      <button type="button" className="deck-flip" title={flipped?'Flip to question':'Tap here to flip'} aria-label={flipped?'Flip to question':'Tap here to flip'} aria-pressed={flipped} aria-controls={id+'-card-face'} onClick={flip}><RotateCcw/>{flipped?'Flip to question':'Tap here to flip'}</button>
     </div>
     <div className="deck-navigate row"><B label="Previous card" disabled={!poolReady||activeIndex<=0||busy} on={()=>navigate(-1)}><ArrowLeft/>Previous</B><B label="Edit study card" on={()=>onOpenCard(activeCard.id)}><Edit3/>Edit</B><B label="Next card" disabled={!poolReady||activeIndex>=pool.length-1||busy} on={()=>navigate(1)}>Next<ArrowRight/></B></div>
     {flipped&&<div className="review-actions"><small className="muted">How well did you remember?</small><div className="row">{states.map(l=><B key={l} label={'Mark '+l} disabled={busy||!poolReady} on={()=>mark(l)}>{l}</B>)}</div><B label="Mark incorrect" cls="delete" disabled={busy||!poolReady} on={()=>mark('Difficult',true)}>Incorrect · review again</B></div>}
    </>}
   </div>
  </div>}
 </div>
}

export default React.memo(Deck)
