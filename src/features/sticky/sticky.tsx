import React,{useEffect,useMemo,useRef,useState} from 'react'
import {GripHorizontal,ExternalLink,Trash2,StickyNote} from 'lucide-react'
import {type Entry,patch,fresh,put,kids,uniqueName,toast,trashed,title,get} from '../../storage/store'
import {draft,schedule,saveDraft,flushAll} from '../../shared/editor/drafts'
import {B} from '../../shared/common'

/** A sticky note is an ordinary note, with metadata in fields already supported by
 * both V2 backups. No new schema, record type, or attachment representation. */
export const STICKY_LABEL='Study Desktop Sticky Note v1'
export const isSticky=(x:Entry)=>x.type==='note'&&x.label===STICKY_LABEL
const colours=['yellow','pink','mint','blue','lavender'] as const
const colour=(value?:string)=>colours.find(x=>x===value)||'yellow'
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
function StickyCard({entry,at,space,onPoint,onOpen,autofocus,fullOpen}:{entry:Entry,at:Point,space:number,onPoint:(p:Point)=>void,onOpen:(id:string)=>void,autofocus:boolean,fullOpen:boolean}){
 const [value,setValue]=useState(()=>plainText(draft.get(entry.id)?.html??entry.html??'').text)
 const [name,setName]=useState(draft.get(entry.id)?.name??entry.name)
 const [moving,setMoving]=useState<Point|null>(null)
 const [front,setFront]=useState(false)
 const drag=useRef<null|{id:number,x:number,y:number,from:Point}>(null)
 const card=useRef<HTMLElement>(null),body=useRef<HTMLTextAreaElement>(null),nameInput=useRef<HTMLInputElement>(null)
 const {rich}=plainText(entry.html??'')
 useEffect(()=>{if(document.activeElement!==body.current&&draft.get(entry.id)?.html===undefined)setValue(plainText(entry.html??'').text)},[entry.html,entry.id])
 useEffect(()=>{if(document.activeElement!==nameInput.current&&draft.get(entry.id)?.name===undefined)setName(entry.name)},[entry.name,entry.id])
 useEffect(()=>{if(autofocus){(body.current||nameInput.current)?.focus()}},[autofocus])
 const shown=moving??at
 const width=Math.max(0,space-Math.min(WIDTH,space))
 const bound=(p:Point)=>({x:clamp(p.x,0,100),y:clamp(p.y,0,100000)})
 const persist=(p:Point)=>onPoint(bound(p))
 const moveStart=(e:React.PointerEvent<HTMLButtonElement>)=>{
  if(e.button!==0||!card.current)return
  e.preventDefault()
  e.currentTarget.setPointerCapture(e.pointerId)
  drag.current={id:e.pointerId,x:e.clientX,y:e.clientY,from:at};setMoving(at);setFront(true)
 }
 const move=(e:React.PointerEvent<HTMLButtonElement>)=>{
  const d=drag.current;if(!d||d.id!==e.pointerId)return
  setMoving(bound({x:d.from.x+(width?100*(e.clientX-d.x)/width:0),y:d.from.y+e.clientY-d.y}))
 }
 const moveEnd=(e:React.PointerEvent<HTMLButtonElement>)=>{
  const d=drag.current;if(!d||d.id!==e.pointerId)return
  drag.current=null;setMoving(null);setFront(false)
  const p=bound({x:d.from.x+(width?100*(e.clientX-d.x)/width:0),y:d.from.y+e.clientY-d.y})
  if(p.x!==d.from.x||p.y!==d.from.y)persist(p)
 }
 const save=()=>safe(()=>saveDraft(entry.id))
 const openFull=()=>safe(async()=>{await saveDraft(entry.id);onOpen(entry.id)})
 return <article className={'sticky-card'+(front?' sticky-dragging':'')} ref={card} data-sticky={entry.id} data-colour={colour(entry.color)} aria-label={title(entry)+' — Sticky note'} style={{left:width*shown.x/100,top:shown.y}}>
  <div className="sticky-head">
   <button type="button" className="sticky-grip" aria-label="Move sticky note (arrow keys or drag)" title="Drag to move; arrow keys also move" onPointerDown={moveStart} onPointerMove={move} onPointerUp={moveEnd} onPointerCancel={()=>{drag.current=null;setMoving(null);setFront(false)}} onKeyDown={e=>{const delta=({ArrowLeft:[-8,0],ArrowRight:[8,0],ArrowUp:[0,-16],ArrowDown:[0,16]} as Record<string,number[]>)[e.key];if(delta){e.preventDefault();persist({x:at.x+delta[0],y:at.y+delta[1]})}}}><GripHorizontal/></button>
   <input ref={nameInput} className="sticky-name" aria-label="Sticky note title" placeholder="Sticky note" value={name} maxLength={160} disabled={fullOpen} onChange={e=>{setName(e.target.value);schedule(entry.id,{name:e.target.value})}} onBlur={save}/>
   <select className="sticky-colour" aria-label="Sticky note colour" title="Sticky note colour" value={colour(entry.color)} onChange={e=>{const c=colour(e.target.value);safe(()=>patch(entry.id,{color:c,updated:Date.now()}))}}>{colours.map(c=><option key={c} value={c}>{c[0].toUpperCase()+c.slice(1)}</option>)}</select>
   <B cls="sticky-icon" label="Open full sticky note" on={openFull}><ExternalLink/></B>
   <B cls="sticky-icon" label="Move sticky note to Trash" on={()=>safe(async()=>{await flushAll();const current=get(entry.id);if(current&&!trashed(entry.id))await patch(entry.id,{trash:Date.now(),updated:Date.now()})})}><Trash2/></B>
  </div>
  {rich||fullOpen?<div className="sticky-rich"><p>{plainText(entry.html??'').text.slice(0,400)}</p><B label="Edit in full note" on={openFull}>{fullOpen?'Editing in a window':'Open rich note'}</B></div>:<textarea ref={body} aria-label="Sticky note content" value={value} placeholder="Write a quick note…" onChange={e=>{setValue(e.target.value);schedule(entry.id,{html:stickyHTML(e.target.value)})}} onBlur={save}/>}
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
