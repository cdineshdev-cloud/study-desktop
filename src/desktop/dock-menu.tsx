import React,{useEffect,useLayoutEffect,useRef,useState} from 'react'
import {createPortal} from 'react-dom'
import {initialOverlayStyle,placeFixedOverlay} from './safe-area'
export type DockMenuRequest={key:string;anchor:HTMLButtonElement;x:number;y:number}
export type DockAction={label:string;icon?:React.ReactNode;run:()=>unknown}
// One visible tooltip for the most recent genuine interaction. Only the old
// and new owners update; the shell and unrelated windows never subscribe.
type TooltipOwner={show:(visible:boolean)=>void}
let hovered:TooltipOwner|undefined,focused:TooltipOwner|undefined,visible:TooltipOwner|undefined,priority:'hover'|'focus'='focus'
function reconcileTooltip(){
 const next=priority==='hover'?hovered??focused:focused??hovered
 if(next===visible)return
 const previous=visible;visible=next;previous?.show(false);next?.show(true)
}
function selectTooltip(owner:TooltipOwner,kind:'hover'|'focus'){
 if(kind==='hover')hovered=owner;else focused=owner
 priority=kind;reconcileTooltip()
}
function releaseTooltip(owner:TooltipOwner,kind?:'hover'|'focus'){
 if(kind!=='focus'&&hovered===owner)hovered=undefined
 if(kind!=='hover'&&focused===owner)focused=undefined
 reconcileTooltip()
}
function useDockTooltip(label:string,mobile:boolean,hidden=false){
 const anchor=useRef<HTMLButtonElement>(null),bubble=useRef<HTMLDivElement>(null),[selected,setSelected]=useState(false)
 const owner=useRef<TooltipOwner>({show:setSelected}).current,hovering=useRef(false),eligible=!mobile&&!hidden
 const show=eligible&&selected
 // A hidden/menu-expanded/mobile/unmounted anchor cannot keep ownership.
 useLayoutEffect(()=>{
  if(!eligible)releaseTooltip(owner)
  else if(anchor.current===document.activeElement)selectTooltip(owner,'focus')
  else if(hovering.current)selectTooltip(owner,'hover')
  return()=>releaseTooltip(owner)
 },[eligible,owner])
 useLayoutEffect(()=>{if(!show||!bubble.current||!anchor.current)return
  const row=anchor.current.closest('.dock-items')
  const place=()=>{if(!bubble.current||!anchor.current)return
   const r=anchor.current.getBoundingClientRect(),clip=row?.getBoundingClientRect()
   const left=Math.max(r.left,clip?.left??r.left),right=Math.min(r.right,clip?.right??r.right)
   if(right<=left){bubble.current.style.visibility='hidden';return}
   placeFixedOverlay(bubble.current,(t,bounds)=>{const x=Math.max(bounds.left,Math.min((left+right-t.width)/2,bounds.right-t.width))
    let y=r.top-t.height-7
    const pill=document.querySelector('.island-pill')?.getBoundingClientRect()
    if(pill&&pill.width>0&&x<pill.right&&x+t.width>pill.left&&y<pill.bottom&&y+t.height>pill.top)y=pill.top-t.height-6
    return{x,y}
   })
  };place();row?.addEventListener('scroll',place,{passive:true});window.addEventListener('resize',place)
  return()=>{row?.removeEventListener('scroll',place);window.removeEventListener('resize',place)}
 },[show,label])
 const tooltip=show?createPortal(<div ref={bubble} className="dock-tooltip" style={initialOverlayStyle} aria-hidden="true">{label}</div>,document.body):null
 return {anchor,tooltip,onFocus:()=>{if(eligible)selectTooltip(owner,'focus')},onBlur:()=>releaseTooltip(owner,'focus'),onPointerEnter:(e:React.PointerEvent)=>{if(e.pointerType==='mouse'){hovering.current=true;if(eligible)selectTooltip(owner,'hover')}},onPointerMove:(e:React.PointerEvent)=>{if(e.pointerType==='mouse'&&(e.movementX||e.movementY)){hovering.current=true;if(eligible)selectTooltip(owner,'hover')}},onPointerLeave:()=>{hovering.current=false;releaseTooltip(owner,'hover')}}
}
export function DockDesktopButton({mobile,onShow,children}:{mobile:boolean;onShow:(keyboard:boolean)=>void;children:React.ReactNode}){
 const {anchor,tooltip,...events}=useDockTooltip('Show desktop',mobile)
 return <button ref={anchor} {...events} type="button" className="dock-desktop" aria-label="Show desktop" onClick={e=>onShow(e.detail===0)}>{children}{tooltip}</button>
}
export function DockWindowButton({windowKey,label,location,active,minimized,expanded,mobile,onShow,onMenu,children}:{windowKey:string;label:string;location?:string;active:boolean;minimized:boolean;expanded:boolean;mobile:boolean;onShow:(keyboard:boolean)=>void;onMenu:(request:DockMenuRequest)=>void;children:React.ReactNode}){
 const {anchor,tooltip,onPointerLeave,onPointerMove,...tooltipEvents}=useDockTooltip(location?label+' — '+location:label,mobile,expanded)
 const timer=useRef<ReturnType<typeof setTimeout>|null>(null),gesture=useRef<{id:number;x:number;y:number}|null>(null),suppression=useRef(0),held=useRef(false)
 const clear=()=>{if(timer.current!==null){clearTimeout(timer.current);timer.current=null}gesture.current=null}
 useEffect(()=>()=>clear(),[])
 const show=(anchor:HTMLButtonElement,x:number,y:number)=>onMenu({key:windowKey,anchor,x,y})
 return <button ref={anchor} {...tooltipEvents} type="button" className={'dock-window '+(active?'current ':'')+(minimized?'min':'')} aria-label={'Show '+label} aria-current={active?'true':undefined} aria-description={(active?'Active window':minimized?'Minimized window':'Open window')+(location?' · '+location:'')} aria-haspopup="menu" aria-expanded={expanded} onClick={e=>{if(held.current||performance.now()<suppression.current){e.preventDefault();e.stopPropagation();held.current=false;suppression.current=0;return}onShow(e.detail===0)}}
 onContextMenu={e=>{e.preventDefault();e.stopPropagation();const wasTouch=!!gesture.current||held.current;clear();if(wasTouch){held.current=true;suppression.current=performance.now()+1000}show(e.currentTarget,e.clientX,e.clientY)}}
 onKeyDown={e=>{if(e.key==='ContextMenu'||(e.shiftKey&&e.key==='F10')){e.preventDefault();e.stopPropagation();held.current=false;suppression.current=0;const r=e.currentTarget.getBoundingClientRect();show(e.currentTarget,r.left,r.top)}}}
 onPointerDown={e=>{clear();if(e.button!==0)return;held.current=false;suppression.current=0;if(e.pointerType!=='touch'||e.isPrimary===false)return;const anchor=e.currentTarget,x=e.clientX,y=e.clientY;gesture.current={id:e.pointerId,x,y};timer.current=setTimeout(()=>{timer.current=null;if(!gesture.current||!anchor.isConnected||anchor.closest('[hidden]'))return;held.current=true;suppression.current=performance.now()+1000;show(anchor,x,y)},550)}}
 onPointerMove={e=>{onPointerMove(e);const g=gesture.current;if(g&&g.id===e.pointerId&&Math.hypot(e.clientX-g.x,e.clientY-g.y)>10)clear()}}
 onPointerUp={e=>{if(held.current)suppression.current=performance.now()+1000;clear()}}
 onPointerCancel={()=>{clear();held.current=false;suppression.current=performance.now()+250}} onPointerLeave={()=>{clear();onPointerLeave()}}>{children}{tooltip}</button>
}
export function DockContextMenu({request,label,actions,onClose,onDismissTouch}:{request:DockMenuRequest;label:string;actions:DockAction[];onClose:(restoreFocus:boolean)=>void;onDismissTouch:()=>void}){
 const ref=useRef<HTMLDivElement>(null),shield=useRef<HTMLDivElement>(null),armed=useRef(false),close=useRef(onClose);close.current=onClose
 useLayoutEffect(()=>{
  armed.current=false;const menu=ref.current!,anchor=request.anchor.getBoundingClientRect()
  placeFixedOverlay(menu,(rect,bounds)=>({x:request.x,y:request.y+rect.height>bounds.bottom?Math.min(request.y-rect.height,anchor.top-rect.height-4):request.y}))
  menu.querySelector<HTMLButtonElement>('button')?.focus({preventScroll:true})
 },[request])
 useEffect(()=>{
  const outside=(e:PointerEvent)=>{if(e.target instanceof Node&&!ref.current?.contains(e.target)&&!shield.current?.contains(e.target))close.current(false)}
  const resize=()=>close.current(true)
  document.addEventListener('pointerdown',outside,true);window.addEventListener('resize',resize)
  return()=>{document.removeEventListener('pointerdown',outside,true);window.removeEventListener('resize',resize)}
 },[])
 // Keep the full outside touch gesture on a coarse-pointer dismissal
 // surface, as Finder does. Removing it on pointerdown would route the
 // trailing click to an underlying button (including Close window).
 return createPortal(<><div ref={shield} className="dock-menu-dismiss-shield" aria-hidden="true"
 onPointerDown={e=>{e.stopPropagation();armed.current=true}}
 onPointerUp={e=>e.stopPropagation()}
 onPointerCancel={e=>{e.stopPropagation();if(armed.current){armed.current=false;onDismissTouch()}}}
 onContextMenu={e=>{e.preventDefault();e.stopPropagation()}}
 onClick={e=>{e.preventDefault();e.stopPropagation();if(armed.current){armed.current=false;onDismissTouch()}}}/>
 <div ref={ref} className="finder-menu dock-context-menu" style={initialOverlayStyle} role="menu" aria-label={'Window actions for '+label} tabIndex={-1} onKeyDown={e=>{
  if(e.key==='Escape'||e.key==='Tab'){e.preventDefault();e.stopPropagation();onClose(true);return}
  if(!['ArrowUp','ArrowDown','Home','End'].includes(e.key))return
  e.preventDefault();const buttons=[...e.currentTarget.querySelectorAll<HTMLButtonElement>('button')],idx=buttons.indexOf(document.activeElement as HTMLButtonElement),n=buttons.length
  if(n)buttons[e.key==='Home'?0:e.key==='End'?n-1:e.key==='ArrowDown'?(idx+1+n)%n:(idx+n-1)%n]?.focus()
 }}>{actions.map((action,i)=><button type="button" key={i} role="menuitem" onClick={()=>{onClose(false);action.run()}}>{action.icon}<span>{action.label}</span></button>)}</div></>,document.body)
}
