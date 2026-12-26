import React,{useEffect,useState,useRef} from 'react'
import {db,get,trashed,type StudyChange} from '../storage/store'
import {displayFileName,displayPath} from './collection-routing'
import {beginDelayedOperationProgress} from '../shared/operation-progress'
import {hasReadableSelection,readableTextTarget} from '../shared/readable-text'
import {addTerm,buildTermIndex,matchTerms,type TermMatch,type TermDefinition} from '../features/terms/term-match'
import {termReaderBlock,projectReaderBlock,projectReaderPoint,readerOffset,readerRange,type ReaderProjection} from '../features/terms/term-reader-projection'
const excluded='a,code,pre,button,input,textarea,select,script,style,svg,iframe,figure,[contenteditable=false],.editor-tools'
function content(node:Node|null){
 const el=node instanceof Element?node:node?.parentElement,win=el?.closest<HTMLElement>('.window.active:not([hidden])[data-entry-id]'),entry=win&&get(win.dataset.entryId||'')
 if(!el||!win||!entry||!['notes','concepts'].includes(entry.type)||el.closest(excluded)||el.closest('[contenteditable],.notes-linked-paper'))return null
 return el.closest('.notes-reading .rich,.concepts-collection .rich,.concepts-collection .collection-memory,.concepts-collection .collection-prewrap,.concepts-collection .collection-concept-card h3')?win:null
}
type Preview={text:string;definitions:TermDefinition[];x:number;y:number}
function caret(x:number,y:number):{node:Node;offset:number}|null{
 const d=document as Document&{caretPositionFromPoint?:(x:number,y:number)=>{offsetNode:Node;offset:number}|null;caretRangeFromPoint?:(x:number,y:number)=>Range|null}
 const p=d.caretPositionFromPoint?.(x,y);if(p)return {node:p.offsetNode,offset:p.offset}
 const r=d.caretRangeFromPoint?.(x,y);return r?{node:r.startContainer,offset:r.startOffset}:null
}
export default function TermPreview({onOpen}:{onOpen:(id:string)=>void}){
 const [shown,setShown]=useState<Preview|null>(null),panel=useRef<HTMLDivElement>(null)
 useEffect(()=>{
  let live=true,sequence=0,index=buildTermIndex([]),cache=new WeakMap<HTMLElement,{projection:ReaderProjection;matches:TermMatch[]}|null>(),frame=0,paintTimer=0,rebuildTimer=0,hideTimer=0,indexDirty=true
  const highlights=(globalThis.CSS as any)?.highlights,HighlightClass=(globalThis as any).Highlight
  const getMatches=(block:HTMLElement)=>{if(cache.has(block))return cache.get(block);const projection=projectReaderBlock(block);const value=projection?{projection,matches:matchTerms(projection.text,index,20000)}:null;cache.set(block,value);return value}
  let pointCache=new WeakMap<HTMLElement,{projection:ReaderProjection;matches:TermMatch[];center:number}>()
  const getMatchesAt=(block:HTMLElement,node:Text,offset:number)=>{
   const full=getMatches(block);if(full)return full
   const previous=pointCache.get(block),at=previous&&readerOffset(previous.projection,node,offset)
   // Reuse a local projection while the pointer stays near its center.
   if(previous&&at!==undefined&&Math.abs(at-previous.center)<1024)return previous
   const projection=projectReaderPoint(block,node,offset),center=projection&&readerOffset(projection,node,offset)
   if(!projection||center===undefined||center===null)return null
   const value={projection,matches:matchTerms(projection.text,index,20000),center};pointCache.set(block,value);return value
  }
  const reader=()=>document.querySelector<HTMLElement>('.window.active:not([hidden]) :is(.notes-reading,.concepts-collection)')
  let paintProgress:ReturnType<typeof beginDelayedOperationProgress>|undefined,indexProgress:ReturnType<typeof beginDelayedOperationProgress>|undefined
  const finishPaint=()=>{paintProgress?.end();paintProgress=undefined}
  const finishIndex=()=>{indexProgress?.end();indexProgress=undefined}
  const fileName=(root:HTMLElement)=>{const row=get(root.closest<HTMLElement>('.window[data-entry-id]')?.dataset.entryId||'');return row?displayFileName(row):'Study file'}
  const paint=()=>{
   clearTimeout(paintTimer);finishPaint()
   const root=reader()
   if(!root){finishIndex();highlights?.delete('study-saved-term');setShown(null);return}
   paintTimer=window.setTimeout(()=>{
    if(!live||reader()!==root||!highlights||typeof HighlightClass!=='function')return
    const task=beginDelayedOperationProgress('prepare','Preparing highlights',fileName(root));paintProgress=task
    const done=()=>{task.end();if(paintProgress===task)paintProgress=undefined}
    const highlight=new HighlightClass();highlights.set('study-saved-term',highlight)
    const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT),seen=new Set<HTMLElement>();let n:Node|null
    // Batch visible reader blocks; same-block inline text shares a projection.
    // Offscreen occurrences are evaluated on scroll. Keep individual range
    // generation resumable too, so a dense matching block does not monopolize.
    let pending:{projection:ReaderProjection;matches:TermMatch[];at:number}|undefined
    const next=()=>{if(!live||reader()!==root){done();return}try{const start=performance.now();while(true){
      if(pending){while(pending.at<pending.matches.length){const m=pending.matches[pending.at++],range=readerRange(pending.projection,m.from,m.to),b=range?.getBoundingClientRect();if(range&&b&&b.bottom>0&&b.top<innerHeight&&b.right>0&&b.left<innerWidth)highlight.add(range);if(performance.now()-start>6){paintTimer=window.setTimeout(next,0);return}}pending=undefined}
      n=walker.nextNode();if(!n)break
      if(n instanceof Text&&content(n)){const block=termReaderBlock(n);if(block&&!seen.has(block)){seen.add(block);const rect=block.getBoundingClientRect()
       if(rect.bottom>0&&rect.top<innerHeight&&rect.right>0&&rect.left<innerWidth){const value=getMatches(block);if(value)pending={...value,at:0}}
      }}
      if(performance.now()-start>6){paintTimer=window.setTimeout(next,0);return}
     }done()}catch{done();highlights?.delete('study-saved-term')}
    };next()
   },120)
  }
  // The committed term index is read-only, but even that work is unnecessary
  // until a saved reader is visible. Closing/switching invalidates any cursor;
  // Dexie until() stops it at the next record, not merely its progress badge.
  const cancelIndex=()=>{++sequence;clearTimeout(rebuildTimer);finishIndex()}
  const rebuild=()=>{
   cancelIndex()
   const root=reader();if(!root||!indexDirty)return
   const token=sequence
   rebuildTimer=window.setTimeout(async()=>{
    if(!live||token!==sequence||reader()!==root)return
    const task=beginDelayedOperationProgress('prepare','Preparing highlights',fileName(root));indexProgress=task
    const nextIndex=buildTermIndex([])
    try{await db.entries.where('type').equals('card').until(()=>!live||token!==sequence).each(row=>{if(!live||token!==sequence)return;const owner=get(row.parentId);if(owner?.type==='deck'&&!row.trash&&!trashed(owner.id)&&row.name.trim())addTerm(nextIndex,{id:row.id,text:row.name,meaning:row.answer??'',trick:row.trick??'',path:displayPath(owner.id)})})
     if(live&&token===sequence&&reader()===root){index=nextIndex;indexDirty=false;cache=new WeakMap();pointCache=new WeakMap();setShown(null);paint()}
    }catch{if(live&&token===sequence){index=buildTermIndex([]);cache=new WeakMap();pointCache=new WeakMap();highlights?.delete('study-saved-term');setShown(null)}}finally{task.end();if(indexProgress===task)indexProgress=undefined}
   },120)
  }
  const changed=(e:Event)=>{const d=(e as CustomEvent<StudyChange>).detail;if(!d||d.kind==='entries'&&(d.structure||d.parents.some(id=>get(id)?.type==='deck')||d.ids.some(id=>get(id)?.type==='card'||get(id)?.type==='deck'))){
   indexDirty=true;index=buildTermIndex([]);cache=new WeakMap();pointCache=new WeakMap();highlights?.delete('study-saved-term');setShown(null);rebuild()
  }}
  const show=(projection:ReaderProjection,match:TermMatch,x:number,y:number)=>{const text=projection.text.slice(match.from,match.to);setShown(old=>old?.text===text&&old.definitions===match.definitions?old:{text,definitions:match.definitions,x,y})}
  const at=(x:number,y:number)=>{if(!reader())return false;const p=caret(x,y);if(!p||!(p.node instanceof Text)||!content(p.node))return false;const block=termReaderBlock(p.node),value=block&&getMatchesAt(block,p.node,p.offset);if(!value)return false;const offset=readerOffset(value.projection,p.node,p.offset);if(offset===undefined)return false;const m=value.matches.find(m=>offset>=m.from&&offset<m.to);if(!m)return false;show(value.projection,m,x,y);return true}
  let touchRead:{id:number;x:number;y:number;start:number}|undefined
  const down=(e:PointerEvent)=>{if(panel.current?.contains(e.target as Node)||!readableTextTarget(e.target))return;clearTimeout(hideTimer);cancelAnimationFrame(frame);setShown(null);touchRead=e.pointerType==='touch'?{id:e.pointerId,x:e.clientX,y:e.clientY,start:performance.now()}:undefined}
  const cancelTouch=()=>{touchRead=undefined}
  const move=(e:PointerEvent)=>{if(e.pointerType!=='mouse'||!reader())return;clearTimeout(hideTimer);cancelAnimationFrame(frame);if(panel.current?.contains(e.target as Node)||document.querySelector('dialog[open]'))return;if(e.buttons||hasReadableSelection()){setShown(null);return}frame=requestAnimationFrame(()=>{if(!at(e.clientX,e.clientY))hideTimer=window.setTimeout(()=>setShown(null),220)})}
  const tap=(e:PointerEvent)=>{const p=touchRead;touchRead=undefined;if(panel.current?.contains(e.target as Node))return;if(p&&p.id===e.pointerId&&(performance.now()-p.start>=450||Math.hypot(e.clientX-p.x,e.clientY-p.y)>10)||hasReadableSelection()){setShown(null);return}if(!reader()||e.pointerType==='mouse'||panel.current?.contains(e.target as Node)||document.querySelector('dialog[open]'))return;if(!at(e.clientX,e.clientY))setShown(null)}
  const key=(e:KeyboardEvent)=>{if(e.key==='Escape'){setShown(null);return}if(!reader()||!(e.altKey&&e.key==='Enter'))return;const s=window.getSelection();if(!s||s.isCollapsed||!(s.anchorNode instanceof Text)||!(s.focusNode instanceof Text)||!content(s.anchorNode)||!content(s.focusNode))return;const block=termReaderBlock(s.anchorNode);if(!block||termReaderBlock(s.focusNode)!==block)return;const value=getMatchesAt(block,s.anchorNode,s.anchorOffset);if(!value)return;const a=readerOffset(value.projection,s.anchorNode,s.anchorOffset),b=readerOffset(value.projection,s.focusNode,s.focusOffset);if(a===undefined||b===undefined)return;const m=value.matches.find(m=>m.from===Math.min(a,b)&&m.to===Math.max(a,b));if(!m)return;e.preventDefault();const r=s.getRangeAt(0).getBoundingClientRect();show(value.projection,m,r.left,r.bottom);requestAnimationFrame(()=>panel.current?.querySelector<HTMLElement>('button')?.focus({preventScroll:true}))}
  let lastReader=reader();const observer=new MutationObserver(()=>{const next=reader();if(next!==lastReader){cancelIndex();if(next&&indexDirty)rebuild()}if(next||lastReader){cache=new WeakMap();pointCache=new WeakMap();paint()}lastReader=next});const windows=document.getElementById('windows');if(windows)observer.observe(windows,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['class','hidden']})
  window.addEventListener('study-change',changed);document.addEventListener('scroll',paint,true);window.addEventListener('resize',paint);document.addEventListener('pointerdown',down);document.addEventListener('pointercancel',cancelTouch);document.addEventListener('pointermove',move);document.addEventListener('pointerup',tap);document.addEventListener('keydown',key);rebuild()
  return()=>{live=false;++sequence;finishIndex();finishPaint();clearTimeout(rebuildTimer);clearTimeout(paintTimer);clearTimeout(hideTimer);cancelAnimationFrame(frame);observer.disconnect();highlights?.delete('study-saved-term');window.removeEventListener('study-change',changed);document.removeEventListener('scroll',paint,true);window.removeEventListener('resize',paint);document.removeEventListener('pointerdown',down);document.removeEventListener('pointercancel',cancelTouch);document.removeEventListener('pointermove',move);document.removeEventListener('pointerup',tap);document.removeEventListener('keydown',key)}
 },[])
 if(!shown)return null
 const css=getComputedStyle(document.documentElement),L=parseFloat(css.getPropertyValue('--safe-left'))||0,R=parseFloat(css.getPropertyValue('--safe-right'))||0,T=parseFloat(css.getPropertyValue('--safe-top'))||0,B=parseFloat(css.getPropertyValue('--safe-bottom'))||0
 const width=Math.min(320,innerWidth-L-R-16),left=Math.max(L+8,Math.min(innerWidth-R-width-8,shown.x)),top=Math.max(T+8,Math.min(innerHeight-B-220,shown.y+18))
 return <aside ref={panel} className="saved-term-preview" aria-label="Saved Terms preview" style={{left,top,width}} role="region"><header className="row"><strong>{shown.text}</strong><button type="button" aria-label="Close term preview" onClick={()=>setShown(null)}>×</button></header>{shown.definitions.slice(0,20).map(d=><section key={d.id}><small>{d.path}</small><p><b>Meaning:</b> {d.meaning||'Not added'}</p><p><b>Memory Trick:</b> {d.trick||'Not added'}</p><button type="button" onClick={()=>{setShown(null);onOpen(d.id)}}>Open term</button></section>)}{shown.definitions.length>20&&<small>More matching definitions in Terms.</small>}</aside>
}
