import {createStudyRecoveryJournal,studyRecoveryOffer,type RecoveryEdit,type RecoveryOffer} from '../../recovery/notes-recovery'
import React,{useEffect,useMemo,useRef,useState} from 'react'
import {GripHorizontal,ExternalLink,Trash2,StickyNote} from 'lucide-react'
import {type Entry,patch,fresh,put,kids,uniqueName,toast,trashed,title,get,saveLegacyItemManual,markManualDraftPending,markDraftSaved} from '../../storage/store'
import {flushAll} from '../../shared/editor/drafts'
import {registerCollectionGuard,registerCollectionDraftActions,notifyCollectionDraftActions} from '../../desktop/collection-routing'
import {B} from '../../shared/common'

/** A sticky note is an ordinary note, with metadata in fields already supported by
 * both V2 backups. No new schema, record type, or attachment representation. */
export const STICKY_LABEL='Study Desktop Sticky Note v1'
export const isSticky=(x:Entry)=>x.type==='note'&&x.label===STICKY_LABEL
import {stickyColours as colours,stickyColour as colour} from './sticky-palette'
const WIDTH=208,HEIGHT=168,STEP=184
type Point={x:number,y:number}
const clamp=(x:number,min:number,max:number)=>Math.min(max,Math.max(min,x))
function point(x:Entry,i:number):Point{
 const p=/^sticky:([\d.]+):([\d.]+)$/.exec(x.symbol||'')
 const a=p?Number(p[1]):NaN,b=p?Number(p[2]):NaN
 return Number.isFinite(a)&&Number.isFinite(b)?{x:clamp(a,0,100),y:clamp(b,0,100000)}:{x:i%2===0?0:100,y:Math.floor(i/2)*STEP}
}
const encodePoint=(p:Point)=>`sticky:${Math.round(p.x*100)/100}:${Math.round(p.y)}`
const safe=(f:()=>Promise<unknown>)=>void f().catch(e=>toast(e instanceof Error?e.message:'Could not save sticky note'))
const escape=(s:string)=>s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
export const stickyHTML=(s:string)=>s.split('\n').map(x=>`<p>${escape(x)||'<br>'}</p>`).join('')
function plainText(html:string):{text:string,rich:boolean}{
 const t=document.createElement('template');t.innerHTML=html||''
 const children=Array.from(t.content.childNodes)
 // Only our simple paragraph representation (and empty text) can be edited
 // inline; rich content or attachments belong in the full note editor.
 const rich=children.some(n=>n.nodeType!==Node.ELEMENT_NODE||(n as Element).tagName!=='P'||(n as Element).attributes.length>0||Array.from(n.childNodes).some(c=>c.nodeType!==Node.TEXT_NODE&&!(c.nodeType===Node.ELEMENT_NODE&&(c as Element).tagName==='BR'&&(c as Element).attributes.length===0)))
 return {text:children.map(n=>{if(rich)return n.textContent||'';if(n.childNodes.length===1&&n.firstChild?.nodeName==='BR')return '';return Array.from(n.childNodes,c=>c.nodeName==='BR'?'\n':c.textContent||'').join('')}).join('\n'),rich}
}
export async function createSticky(parent=''):Promise<Entry>{
 if(parent&&(!get(parent)||get(parent)?.type!=='folder'||trashed(parent)))throw Error('Choose an existing folder.');
 const root=kids(parent),existing=root.filter(isSticky),x=fresh('note',parent,uniqueName('Sticky note',parent))
 // Place beneath the existing board; user can move it anywhere afterward.
 const maxY=existing.reduce((max,e,i)=>Math.max(max,point(e,i).y),-STEP)
 Object.assign(x,{label:STICKY_LABEL,html:stickyHTML(''),color:'yellow',symbol:encodePoint({x:0,y:maxY+STEP}),slot:root.reduce((m,e)=>Math.max(m,e.slot??-1),-1)+1})
 await put(x)
 return x
}
// A dirty board item cannot gain a second editor.
const inlineDraftOwners=new Set<string>()
export const isInlineStickyDraftOwner=(id:string)=>inlineDraftOwners.has(id)
type InlineDraft={base:Entry;name:string;text:string}
const sameInlineContent=(base:Entry,current:Entry)=>current.id===base.id&&current.type===base.type&&current.parentId===base.parentId&&current.label===base.label&&current.name===base.name&&current.html===base.html&&current.trash===base.trash
function StickyCard({entry,at,space,onPoint,onOpen,autofocus,fullOpen}:{entry:Entry,at:Point,space:number,onPoint:(p:Point)=>void,onOpen:(id:string)=>void,autofocus:boolean,fullOpen:boolean}){
 const [editing,setEditing]=useState<InlineDraft|null>(null),editRef=useRef<InlineDraft|null>(null)
 const [busy,setBusy]=useState(false),running=useRef(false),layoutTail=useRef<Promise<unknown>>(Promise.resolve()),fullRef=useRef(fullOpen),saveRef=useRef<()=>Promise<boolean>>(async()=>false)
 fullRef.current=fullOpen
 const journal=useRef<ReturnType<typeof createStudyRecoveryJournal>|null>(null),offerRef=useRef<RecoveryOffer|undefined>(undefined),checking=useRef(true),live=useRef(true)
 const [offer,setOffer]=useState<RecoveryOffer>(),[recoveryReady,setRecoveryReady]=useState(false),[recoveryStatus,setRecoveryStatus]=useState('')
 function refreshRecovery(){
  checking.current=true;setRecoveryReady(false)
  void studyRecoveryOffer(entry.id).then(value=>{if(live.current&&!fullRef.current&&!editRef.current){offerRef.current=value;setOffer(value);checking.current=false;setRecoveryReady(true)}},()=>{if(live.current)setRecoveryStatus('Recovery could not be inspected. Review before editing.')})
 }
 function snapshot():RecoveryEdit|null{
  const d=editRef.current,current=get(entry.id);if(!d||!current)return null
  const original=plainText(d.base.html??''),html=d.text===original.text?current.html??'':stickyHTML(d.text)
  const row={...current,name:d.name};if(d.text!==original.text)row.html=html
  return {base:d.base,row,html,assets:new Map(),queued:[]}
 }
 function beginJournal(base:Entry){
  if(journal.current)return
  try{journal.current=createStudyRecoveryJournal(entry.id,base,snapshot,msg=>{if(live.current)setRecoveryStatus(msg)})}
  catch(e){setRecoveryStatus('Recovery unavailable. Keep this tab open and Save.')}
 }
 async function finishJournal(){if(!journal.current)return;await journal.current.finish();journal.current=null;setRecoveryStatus('')}
 useEffect(()=>{live.current=true;return()=>{live.current=false;journal.current?.abandon();journal.current=null}},[entry.id])
 useEffect(()=>{if(!fullOpen&&!editRef.current)refreshRecovery()},[entry.id,fullOpen])
 useEffect(()=>{const refresh=()=>{if(!fullRef.current&&!editRef.current)refreshRecovery()};window.addEventListener('study-recovery-resolved',refresh);return()=>window.removeEventListener('study-recovery-resolved',refresh)},[entry.id])
 const [moving,setMoving]=useState<Point|null>(null),[front,setFront]=useState(false)
 const drag=useRef<null|{id:number,x:number,y:number,from:Point}>(null)
 const card=useRef<HTMLElement>(null),body=useRef<HTMLTextAreaElement>(null),nameInput=useRef<HTMLInputElement>(null)
 const committedText=useMemo(()=>plainText(entry.html??''),[entry.html]),rich=committedText.rich
 const name=editing?.name??entry.name,value=editing?.text??committedText.text,dirty=!!editing
 const focusSave=()=>card.current?.querySelector<HTMLButtonElement>('[aria-label="Save sticky edits"]')?.focus()
 const blocked=()=>{toast('Save or cancel this sticky first.');focusSave();return false}
 function clearEdit(){
  editRef.current=null;inlineDraftOwners.delete(entry.id);markDraftSaved(entry.id);setEditing(null);notifyCollectionDraftActions(entry.id)
 }
 function edit(fields:Partial<Pick<InlineDraft,'name'|'text'>>){
  if(fullRef.current||running.current||checking.current||offerRef.current)return
  const base=editRef.current?.base??get(entry.id)
  if(!base||trashed(base.id))return
  const prior=editRef.current??{base,name:base.name,text:plainText(base.html??'').text},next={...prior,...fields}
  if(!editRef.current&&next.name===base.name&&next.text===plainText(base.html??'').text)return
  editRef.current=next;inlineDraftOwners.add(entry.id);markManualDraftPending(entry.id);setEditing(next);beginJournal(base);journal.current?.schedule();notifyCollectionDraftActions(entry.id)
 }
 async function discardInline(confirmDiscard=true):Promise<boolean>{
  if(running.current||fullRef.current||!editRef.current||confirmDiscard&&!window.confirm('Discard unsaved sticky edits?'))return false
  running.current=true;setBusy(true)
  try{await finishJournal();clearEdit();return true}catch(e){setRecoveryStatus('Recovery could not be discarded. Keep the draft open and retry or Save.');return false}
  finally{running.current=false;setBusy(false)}
 }
 function cancel(){void discardInline()}
 function applyLayout(fields:Pick<Partial<Entry>,'color'|'symbol'>){
  if(running.current||fullRef.current)return
  const pending=layoutTail.current.catch(()=>{}).then(()=>patch(entry.id,{...fields,updated:Date.now()}))
  layoutTail.current=pending;void pending.catch(e=>toast(e instanceof Error?e.message:'Could not save sticky appearance.'))
 }
 async function saveInline():Promise<boolean>{
  const currentDraft=editRef.current;if(!currentDraft||running.current||fullRef.current)return false
  running.current=true;setBusy(true)
  try{
   await layoutTail.current
   const current=get(entry.id)
   if(!current||trashed(current.id)||!sameInlineContent(currentDraft.base,current))throw Error('This sticky changed elsewhere. Cancel this draft or reopen after reviewing it.')
   const originalText=plainText(currentDraft.base.html??'')
   if(originalText.rich&&currentDraft.text!==originalText.text)throw Error('Open the full editor to edit rich sticky text.')
   const next={...current,name:currentDraft.name,html:currentDraft.text===originalText.text?current.html:stickyHTML(currentDraft.text),updated:Date.now()}
   await saveLegacyItemManual(next,[],current)
   let cleanupFailed=false
   try{await finishJournal()}catch(e){journal.current?.abandon();journal.current=null;cleanupFailed=true;setRecoveryStatus('Sticky saved. Old recovery cleanup failed; it cannot overwrite the saved sticky.')}
   clearEdit();if(cleanupFailed)refreshRecovery();toast('Sticky saved.');return true
  }catch(e){toast(e instanceof Error?e.message:'Could not save sticky. Your draft is still here.');return false}
  finally{running.current=false;setBusy(false)}
 }
 saveRef.current=saveInline
 useEffect(()=>{
  if(fullOpen)return
  const unregisterGuard=registerCollectionGuard(entry.id,{canLeave:()=>editRef.current||running.current?blocked():true,handleBack:()=>false})
  const unregisterActions=registerCollectionDraftActions(entry.id,{getDraft:()=>{const d=editRef.current;if(!d)return undefined;return {name:d.name.trim()||'Sticky note'}},save:()=>saveRef.current(),discard:()=>discardInline(false)})
  return()=>{unregisterGuard();unregisterActions()}
 },[entry.id,fullOpen])
 useEffect(()=>{if(autofocus&&!fullOpen){(body.current||nameInput.current)?.focus()}},[autofocus,fullOpen])
 const shown=moving??at,width=Math.max(0,space-Math.min(WIDTH,space))
 const bound=(p:Point)=>({x:clamp(p.x,0,100),y:clamp(p.y,0,100000)})
 const persist=(p:Point)=>{const next=bound(p);if(next.x!==at.x||next.y!==at.y)applyLayout({symbol:encodePoint(next)})}
 const moveStart=(e:React.PointerEvent<HTMLButtonElement>)=>{
  if(e.button!==0||!card.current||running.current||fullRef.current)return
  e.preventDefault();e.currentTarget.setPointerCapture(e.pointerId)
  drag.current={id:e.pointerId,x:e.clientX,y:e.clientY,from:at};setMoving(at);setFront(true)
 }
 const move=(e:React.PointerEvent<HTMLButtonElement>)=>{
  const d=drag.current;if(!d||d.id!==e.pointerId)return
  setMoving(bound({x:d.from.x+(width?100*(e.clientX-d.x)/width:0),y:d.from.y+e.clientY-d.y}))
 }
 const clearMove=()=>{drag.current=null;setMoving(null);setFront(false)}
 const moveEnd=(e:React.PointerEvent<HTMLButtonElement>)=>{
  const d=drag.current;if(!d||d.id!==e.pointerId)return
  clearMove();const p=bound({x:d.from.x+(width?100*(e.clientX-d.x)/width:0),y:d.from.y+e.clientY-d.y})
  if(p.x!==d.from.x||p.y!==d.from.y)persist(p)
 }
 const openFull=()=>safe(async()=>{
  if(editRef.current||running.current){blocked();return}
  await layoutTail.current
  if(editRef.current){blocked();return}
  onOpen(entry.id)
 })
 const trash=()=>safe(async()=>{
  if(editRef.current||running.current||offerRef.current||checking.current){toast('Review recovery or save this sticky before moving it to Trash.');return}
  await layoutTail.current;await flushAll()
  const current=get(entry.id);if(current&&!trashed(entry.id)&&!editRef.current&&!offerRef.current&&!checking.current)await patch(entry.id,{trash:Date.now(),updated:Date.now()})
 })
 return <article className={'sticky-card'+(front?' sticky-dragging':'')} ref={card} data-sticky={entry.id} data-colour={colour(entry.color)} aria-label={title(entry)+' — Sticky note'} style={{left:width*shown.x/100,top:shown.y}}>
  <div className="sticky-head">
   <button type="button" className="sticky-grip" disabled={fullOpen||busy} aria-label="Move sticky note (arrow keys or drag)" title="Drag to move; arrow keys also move" onPointerDown={moveStart} onPointerMove={move} onPointerUp={moveEnd} onPointerCancel={clearMove} onLostPointerCapture={clearMove} onKeyDown={e=>{const delta=({ArrowLeft:[-8,0],ArrowRight:[8,0],ArrowUp:[0,-16],ArrowDown:[0,16]} as Record<string,number[]>)[e.key];if(delta){e.preventDefault();persist({x:at.x+delta[0],y:at.y+delta[1]})}}}><GripHorizontal/></button>
   <input ref={nameInput} className="sticky-name" aria-label="Sticky note title" placeholder="Sticky note" value={name} maxLength={160} disabled={fullOpen||busy||!recoveryReady||!!offer} onChange={e=>edit({name:e.target.value})}/>
   <select className="sticky-colour" aria-label="Sticky note colour" title="Sticky note colour" value={colour(entry.color)} disabled={fullOpen||busy} onChange={e=>{const c=colour(e.target.value);if(c!==colour(entry.color))applyLayout({color:c})}}>{colours.map(c=><option key={c} value={c}>{c[0].toUpperCase()+c.slice(1)}</option>)}</select>
   <B cls="sticky-icon" label="Open full sticky note" disabled={busy} on={openFull}><ExternalLink/></B>
   <B cls="sticky-icon" label="Move sticky note to Trash" disabled={fullOpen||busy||!recoveryReady||!!offer} on={trash}><Trash2/></B>
  </div>
  {rich||fullOpen?<div className="sticky-rich"><p>{committedText.text.slice(0,400)}</p><B label="Edit in full note" disabled={busy} on={openFull}>{fullOpen?'Editing in a window':'Open rich note'}</B></div>:<textarea ref={body} aria-label="Sticky note content" value={value} disabled={busy||!recoveryReady||!!offer} placeholder="Write a quick note…" onChange={e=>edit({text:e.target.value})}/>}
  {!fullOpen&&offer&&<div className="sticky-inline-actions"><small>Recovery available</small><B label="Review sticky recovery" disabled={busy} on={openFull}>Review</B></div>}
  {!fullOpen&&!dirty&&!offer&&!recoveryReady&&<div className="sticky-inline-actions"><small>Checking recovery</small><B label="Retry sticky recovery inspection" disabled={busy} on={refreshRecovery}>Retry</B></div>}
  {dirty&&<div className="sticky-inline-actions"><small role="status" title={recoveryStatus}>{busy?'Saving…':recoveryStatus.includes('checkpoint kept')?'Recovery kept · Unsaved':recoveryStatus.includes('unavailable')?'Recovery unavailable · Unsaved':'Unsaved'}</small><B label="Cancel sticky edits" disabled={busy||fullOpen} on={cancel}>Cancel</B><B label="Save sticky edits" disabled={busy||fullOpen} on={()=>void saveInline()}>Save</B></div>}
 </article>
}
export default function StickyBoard({entries,onOpen,focusId}:{entries:Entry[],onOpen:(id:string)=>void,focusId:string}){
 const canvas=useRef<HTMLDivElement>(null),[space,setSpace]=useState(440),[openIds,setOpenIds]=useState<Set<string>>(()=>new Set())
 // Read dimensions once when mounted, then react to real resize; defaults keep
 // the board usable in older browsers until layout measurement.
 useEffect(()=>{const el=canvas.current;if(!el)return;const measure=()=>{if(el.clientWidth>0)setSpace(el.clientWidth)};measure();if(typeof ResizeObserver!=='undefined'){const ob=new ResizeObserver(measure);ob.observe(el);return()=>ob.disconnect()}window.addEventListener('resize',measure);return()=>window.removeEventListener('resize',measure)},[entries.length>0])
 // One observer for the board. Watch only window creation/removal/navigation;
 // don't observe the editor DOM subtree or trigger on every keystroke.
 useEffect(()=>{
  const windows=document.getElementById('windows')
  if(!windows||!entries.length)return
  const ob=new MutationObserver(sync)
  function sync(){
   const next=new Set<string>()
   for(const el of Array.from(windows!.children)){const id=el.getAttribute('data-entry-id');if(id)next.add(id);ob.observe(el,{attributes:true,attributeFilter:['data-entry-id']})}
   setOpenIds(old=>old.size===next.size&&Array.from(next).every(id=>old.has(id))?old:next)
  }
  ob.observe(windows,{childList:true});sync();return()=>ob.disconnect()
 },[entries.length>0])
 useEffect(()=>{
  const focusInline=(event:Event)=>{const id=(event as CustomEvent<{ownerId?:string}>).detail?.ownerId;if(!id||!isInlineStickyDraftOwner(id))return
   requestAnimationFrame(()=>{const el=Array.from(canvas.current?.querySelectorAll<HTMLElement>('[data-sticky]')??[]).find(card=>card.dataset.sticky===id)
    if(!el)return;el.scrollIntoView({block:'nearest',inline:'nearest'});const field=el.querySelector<HTMLElement>('textarea:not([disabled])')??el.querySelector<HTMLElement>('input:not([disabled])');field?.focus({preventScroll:true})})
  }
  window.addEventListener('study-focus-inline-sticky',focusInline);return()=>window.removeEventListener('study-focus-inline-sticky',focusInline)
 },[])
 const positions=useMemo(()=>entries.map((e,i)=>({entry:e,at:point(e,i)})),[entries])
 const height=Math.max(HEIGHT,...positions.map(x=>x.at.y+HEIGHT))
 if(!entries.length)return null
 return <section className="sticky-board" aria-label="Desktop sticky notes" onKeyDown={e=>e.stopPropagation()}>
  <div className="sticky-board-label"><StickyNote/><span>Sticky notes</span><small>{entries.length}</small></div>
  <div ref={canvas} className="sticky-canvas" style={{minHeight:height}}>
   {positions.map(({entry,at})=><StickyCard key={entry.id} entry={entry} at={at} space={space} onOpen={onOpen} autofocus={focusId===entry.id} fullOpen={openIds.has(entry.id)} onPoint={p=>safe(()=>patch(entry.id,{symbol:encodePoint(p),updated:Date.now()}))}/>)}
  </div>
 </section>
}
