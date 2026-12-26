import React,{useCallback,useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react'
import {createPortal} from 'react-dom'
import {initialOverlayStyle,placeFixedOverlay} from '../desktop/safe-area'
import {createTrailingClickGate} from '../desktop/desktop-grid'
import {toast} from '../storage/store'
import {readableTextTarget,hasReadableSelection} from './readable-text'

export type CollectionCardAction={label:string,icon?:React.ReactNode,danger?:boolean,disabled?:boolean,run:()=>unknown}
type Request<T>={item:T,anchor:HTMLElement,x:number,y:number}
function innerControl(event:{target:EventTarget|null,currentTarget:HTMLElement}){
 const target=event.target
 return target instanceof Element&&!!target.closest('button,input,textarea,select,a,[role=button],[contenteditable=true]')&&target.closest('button,input,textarea,select,a,[role=button],[contenteditable=true]')!==event.currentTarget
}
function cardAnchor(event:{target:EventTarget|null,currentTarget:HTMLElement}){
 const nested=event.target instanceof Element?event.target.closest<HTMLElement>('button,[role=button]'):null
 return nested&&event.currentTarget.contains(nested)?nested:event.currentTarget
}
function editableControl(event:{target:EventTarget|null}){
 const target=event.target
 return target instanceof Element&&!!target.closest('input,textarea,select,a,[contenteditable=true],[role=textbox]')
}
/** Saved-card-only actions; context handling never attaches to editable content. */
export function useCollectionCardMenu<T>(name:(item:T)=>string,actions:(item:T)=>readonly CollectionCardAction[],active=true){
 const [request,setRequest]=useState<Request<T>|null>(null),requestRef=useRef(request);requestRef.current=request
 const pendingFocus=useRef<{anchor:HTMLElement,previous:Element|null}|null>(null)
 const hold=useRef<{timer:number,id:number,x:number,y:number}|null>(null),menuRef=useRef<HTMLDivElement>(null),shieldRef=useRef<HTMLDivElement>(null),dismissArmed=useRef(false)
 const gate=useMemo(()=>createTrailingClickGate(),[]),contextSuppressed=useRef(0)
 const clearHold=useCallback(()=>{if(hold.current){window.clearTimeout(hold.current.timer);hold.current=null}},[])
 const close=useCallback((focus:boolean)=>{const old=requestRef.current;pendingFocus.current=focus&&old?{anchor:old.anchor,previous:document.activeElement}:null;setRequest(null)},[])
 const fresh=()=>{gate.reset();contextSuppressed.current=0}
 const suppress=()=>{const now=performance.now();gate.arm(now);contextSuppressed.current=now+1000}
 const show=(item:T,anchor:HTMLElement,x:number,y:number)=>{pendingFocus.current=null;dismissArmed.current=false;setRequest({item,anchor,x,y})}
 useEffect(()=>()=>clearHold(),[clearHold])
 useEffect(()=>{if(!active){clearHold();close(false)}},[active,clearHold,close])
 // Restore the anchor in the commit that removes its menu. A pending frame
 // must never take keyboard focus away from a newer card or menu.
 useLayoutEffect(()=>{if(request)return;const restore=pendingFocus.current;pendingFocus.current=null;if(!active||!restore)return
  const current=document.activeElement,{anchor,previous}=restore
  if(current&&current!==document.body&&current!==previous&&current.isConnected)return
  if(anchor.isConnected&&!anchor.closest('[hidden],[inert]')&&!anchor.matches(':disabled'))anchor.focus({preventScroll:true})
 },[request,active])
 useLayoutEffect(()=>{if(!request||!menuRef.current)return;placeFixedOverlay(menuRef.current,(size,bounds)=>({x:request.x,y:request.y+size.height>bounds.bottom?request.y-size.height:request.y}));(menuRef.current.querySelector<HTMLButtonElement>('button:not(:disabled)')??menuRef.current).focus({preventScroll:true})},[request])
 useEffect(()=>{if(!request)return
  const outside=(e:PointerEvent)=>{if(e.target instanceof Node&&!menuRef.current?.contains(e.target)&&!shieldRef.current?.contains(e.target))close(false)}
  const resize=()=>close(true);document.addEventListener('pointerdown',outside,true);window.addEventListener('resize',resize)
  return()=>{document.removeEventListener('pointerdown',outside,true);window.removeEventListener('resize',resize)}
 },[request,close])
 const cardProps=(item:T,activate?:()=>void)=>({
  'aria-haspopup':'menu' as const,'aria-expanded':!!request&&Object.is(item,request.item),'aria-keyshortcuts':'Shift+F10 ContextMenu',
  onContextMenu:(e:React.MouseEvent<HTMLElement>)=>{const sel=window.getSelection();if(!active||editableControl(e)||readableTextTarget(e.target)||(sel&&!sel.isCollapsed&&sel.toString().trim())){clearHold();return}e.preventDefault();e.stopPropagation();const touch=!!hold.current;clearHold();if(performance.now()<contextSuppressed.current)return;if(touch)suppress();show(item,cardAnchor(e),e.clientX,e.clientY)},
  onKeyDown:(e:React.KeyboardEvent<HTMLElement>)=>{if(!active||editableControl(e)||readableTextTarget(e.target)||(e.key!=='ContextMenu'&&!(e.shiftKey&&e.key==='F10')))return;e.preventDefault();e.stopPropagation();fresh();const anchor=cardAnchor(e),r=anchor.getBoundingClientRect();show(item,anchor,r.left,r.bottom)},
  onPointerDown:(e:React.PointerEvent<HTMLElement>)=>{fresh();clearHold();if(!active||editableControl(e)||readableTextTarget(e.target))return;if(e.pointerType!=='touch'||e.button!==0||e.isPrimary===false)return;const anchor=cardAnchor(e),x=e.clientX,y=e.clientY,id=e.pointerId;hold.current={id,x,y,timer:window.setTimeout(()=>{if(hold.current?.id!==id||!anchor.isConnected)return;hold.current=null;suppress();show(item,anchor,x,y)},480)}},
  onPointerMove:(e:React.PointerEvent<HTMLElement>)=>{const g=hold.current;if(g&&g.id===e.pointerId&&Math.hypot(e.clientX-g.x,e.clientY-g.y)>10)clearHold()},
  onPointerUp:()=>clearHold(),onPointerCancel:()=>clearHold(),onPointerLeave:()=>clearHold(),
  onClickCapture:(e:React.MouseEvent<HTMLElement>)=>{if(gate.consume(e.detail,performance.now())){e.preventDefault();e.stopPropagation()}},
  onClick:(e:React.MouseEvent<HTMLElement>)=>{if(active&&!innerControl(e)&&!readableTextTarget(e.target)&&!hasReadableSelection())activate?.()}
 })
 const menu=request&&active?createPortal(<><div className="finder-menu-dismiss-shield collection-card-dismiss-shield" style={{display:'block',position:'fixed',inset:0,zIndex:19999,touchAction:'none',background:'transparent'}} ref={shieldRef} aria-hidden="true" onPointerDown={e=>{e.stopPropagation();dismissArmed.current=true;fresh()}} onPointerUp={e=>e.stopPropagation()} onPointerCancel={e=>{e.stopPropagation();if(dismissArmed.current){dismissArmed.current=false;close(false)}}} onContextMenu={e=>{e.preventDefault();e.stopPropagation()}} onClick={e=>{e.preventDefault();e.stopPropagation();if(dismissArmed.current){dismissArmed.current=false;close(true)}}}/>
 <div className="finder-menu collection-card-context-menu" ref={menuRef} style={initialOverlayStyle} role="menu" tabIndex={-1} aria-label={'Actions for '+name(request.item)} onPointerDown={fresh} onContextMenu={e=>{e.preventDefault();e.stopPropagation()}} onKeyDown={e=>{
  e.stopPropagation();if(e.key==='Escape'||e.key==='Tab'){e.preventDefault();close(true);return}if(!['ArrowUp','ArrowDown','Home','End'].includes(e.key))return;e.preventDefault()
  const buttons=[...e.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')],i=buttons.indexOf(document.activeElement as HTMLButtonElement),n=buttons.length
  if(n)buttons[e.key==='Home'?0:e.key==='End'?n-1:e.key==='ArrowDown'?(i+1+n)%n:(i-1+n)%n]?.focus()
 }}>{actions(request.item).map(action=><button key={action.label} type="button" role="menuitem" tabIndex={-1} disabled={action.disabled} className={action.danger?'delete':''} onClick={e=>{e.stopPropagation();if(gate.consume(e.detail,performance.now()))return;const anchor=request.anchor;close(false);if(anchor.isConnected)anchor.focus({preventScroll:true});Promise.resolve().then(action.run).catch(error=>toast(error instanceof Error?error.message:'Unable to complete that action.'))}}>{action.icon}<span>{action.label}</span></button>)}</div></>,document.body):null
 return {cardProps,menu}
}
