import React,{useEffect,useLayoutEffect,useRef,useState} from 'react'
import {createPortal} from 'react-dom'
export type DockMenuRequest={key:string;anchor:HTMLButtonElement;x:number;y:number}
export type DockAction={label:string;icon?:React.ReactNode;run:()=>unknown}
function useDockTooltip(label:string,mobile:boolean,hidden=false){
 const anchor=useRef<HTMLButtonElement>(null),bubble=useRef<HTMLDivElement>(null),[hover,setHover]=useState(false),[focused,setFocused]=useState(false)
 const show=!mobile&&!hidden&&(hover||focused)
 useLayoutEffect(()=>{if(!show||!bubble.current||!anchor.current)return;const r=anchor.current.getBoundingClientRect(),t=bubble.current.getBoundingClientRect();bubble.current.style.left=Math.max(8,Math.min(r.left+r.width/2-t.width/2,innerWidth-t.width-8))+'px';bubble.current.style.top=Math.max(8,r.top-t.height-7)+'px'},[show,label])
 const tooltip=show?createPortal(<div ref={bubble} className="dock-tooltip" aria-hidden="true">{label}</div>,document.body):null
 return {anchor,tooltip,onFocus:()=>setFocused(true),onBlur:()=>setFocused(false),onPointerEnter:(e:React.PointerEvent)=>{if(e.pointerType==='mouse')setHover(true)},onPointerLeave:()=>setHover(false)}
}
export function DockDesktopButton({mobile,onShow,children}:{mobile:boolean;onShow:()=>void;children:React.ReactNode}){
 const {anchor,tooltip,...events}=useDockTooltip('Show desktop',mobile)
 return <button ref={anchor} {...events} type="button" className="dock-desktop" aria-label="Show desktop" onClick={onShow}>{children}{tooltip}</button>
}
export function DockWindowButton({windowKey,label,active,minimized,expanded,mobile,onShow,onMenu,children}:{windowKey:string;label:string;active:boolean;minimized:boolean;expanded:boolean;mobile:boolean;onShow:(keyboard:boolean)=>void;onMenu:(request:DockMenuRequest)=>void;children:React.ReactNode}){
 const {anchor,tooltip,onPointerLeave,...tooltipEvents}=useDockTooltip(label,mobile,expanded)
 const timer=useRef<ReturnType<typeof setTimeout>|null>(null),gesture=useRef<{id:number;x:number;y:number}|null>(null),suppression=useRef(0),held=useRef(false)
 const clear=()=>{if(timer.current!==null){clearTimeout(timer.current);timer.current=null}gesture.current=null}
 useEffect(()=>()=>clear(),[])
 const show=(anchor:HTMLButtonElement,x:number,y:number)=>onMenu({key:windowKey,anchor,x,y})
 return <button ref={anchor} {...tooltipEvents} type="button" className={'dock-window '+(active?'current ':'')+(minimized?'min':'')} aria-label={'Show '+label} aria-current={active?'true':undefined} aria-description={active?'Active window':minimized?'Minimized window':'Open window'} aria-haspopup="menu" aria-expanded={expanded} onClick={e=>{if(held.current||performance.now()<suppression.current){e.preventDefault();e.stopPropagation();held.current=false;suppression.current=0;return}onShow(e.detail===0)}}
 onContextMenu={e=>{e.preventDefault();e.stopPropagation();const wasTouch=!!gesture.current||held.current;clear();if(wasTouch){held.current=true;suppression.current=performance.now()+1000}show(e.currentTarget,e.clientX,e.clientY)}}
 onKeyDown={e=>{if(e.key==='ContextMenu'||(e.shiftKey&&e.key==='F10')){e.preventDefault();e.stopPropagation();held.current=false;suppression.current=0;const r=e.currentTarget.getBoundingClientRect();show(e.currentTarget,r.left,r.top)}}}
 onPointerDown={e=>{clear();if(e.button!==0)return;held.current=false;suppression.current=0;if(e.pointerType!=='touch'||e.isPrimary===false)return;const anchor=e.currentTarget,x=e.clientX,y=e.clientY;gesture.current={id:e.pointerId,x,y};timer.current=setTimeout(()=>{timer.current=null;if(!gesture.current||!anchor.isConnected||anchor.closest('[hidden]'))return;held.current=true;suppression.current=performance.now()+1000;show(anchor,x,y)},550)}}
 onPointerMove={e=>{const g=gesture.current;if(g&&g.id===e.pointerId&&Math.hypot(e.clientX-g.x,e.clientY-g.y)>10)clear()}}
 onPointerUp={e=>{if(held.current)suppression.current=performance.now()+1000;clear()}}
 onPointerCancel={()=>{clear();held.current=false;suppression.current=performance.now()+250}} onPointerLeave={()=>{clear();onPointerLeave()}}>{children}{tooltip}</button>
}
export function DockContextMenu({request,label,actions,onClose}:{request:DockMenuRequest;label:string;actions:DockAction[];onClose:(restoreFocus:boolean)=>void}){
 const ref=useRef<HTMLDivElement>(null),close=useRef(onClose);close.current=onClose
 useLayoutEffect(()=>{
  const menu=ref.current!;const edge=8,rect=menu.getBoundingClientRect(),width=Math.min(rect.width,Math.max(0,innerWidth-2*edge)),height=Math.min(rect.height,Math.max(0,innerHeight-2*edge)),anchor=request.anchor.getBoundingClientRect()
  const x=Math.max(edge,Math.min(request.x,innerWidth-width-edge)),desired=request.y+height>innerHeight-edge?Math.min(request.y-height,anchor.top-height-4):request.y
  menu.style.left=x+'px';menu.style.top=Math.max(edge,Math.min(desired,innerHeight-height-edge))+'px';menu.querySelector<HTMLButtonElement>('button')?.focus({preventScroll:true})
 },[request])
 useEffect(()=>{
  const outside=(e:PointerEvent)=>{if(e.target instanceof Node&&!ref.current?.contains(e.target))close.current(true)}
  const resize=()=>close.current(true)
  document.addEventListener('pointerdown',outside,true);window.addEventListener('resize',resize)
  return()=>{document.removeEventListener('pointerdown',outside,true);window.removeEventListener('resize',resize)}
 },[])
 return createPortal(<div ref={ref} className="finder-menu dock-context-menu" role="menu" aria-label={'Window actions for '+label} tabIndex={-1} onKeyDown={e=>{
  if(e.key==='Escape'||e.key==='Tab'){e.preventDefault();e.stopPropagation();onClose(true);return}
  if(!['ArrowUp','ArrowDown','Home','End'].includes(e.key))return
  e.preventDefault();const buttons=[...e.currentTarget.querySelectorAll<HTMLButtonElement>('button')],idx=buttons.indexOf(document.activeElement as HTMLButtonElement),n=buttons.length
  if(n)buttons[e.key==='Home'?0:e.key==='End'?n-1:e.key==='ArrowDown'?(idx+1+n)%n:(idx+n-1)%n]?.focus()
 }}>{actions.map((action,i)=><button type="button" key={i} role="menuitem" onClick={()=>{onClose(false);action.run()}}>{action.icon}<span>{action.label}</span></button>)}</div>,document.body)
}
