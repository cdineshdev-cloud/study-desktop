import CollectionSearch from '../shared/collection-search'
/** Read-only source selection; no clipboard, network or durable writes. */
import React,{useEffect,useRef,useState} from 'react'
import {get,items,trashed,norm,toast} from '../storage/store'
import {modal,field} from '../shared/common'
import {displayPath} from './collection-routing'
import {readableTextTarget,hasReadableSelection} from '../shared/readable-text'
import {createTouchSelectionTracker,nativeEditableTarget} from './native-touch-selection'
import {actionWidth,actionHeight,selectionActionPosition,type ActionRect} from './selection-terms-position'
type SelectionInfo={text:string;folder:string;source:HTMLElement;x:number;y:number;bounds:ActionRect}
function sourceWindow(node:Node|null){
 const element=node instanceof Element?node:node?.parentElement
 const win=element?.closest<HTMLElement>('.window.active:not([hidden])[data-entry-id]')
 const row=win&&get(win.dataset.entryId||'')
 if(!win||!row||!['notes','concepts','note','concept'].includes(row.type)||!element?.closest('.window>.panel'))return null
 if(element.closest('button,select,header,.editor-tools,.collection-list-controls,.notes-search'))return null
 return {win,row}
}
function selection(suppressNativeEditor=false):SelectionInfo|null{
 const input=document.activeElement
 let text='',anchor:Node|null=null,end:Node|null=null,rect:DOMRect|undefined
 if(input instanceof HTMLInputElement||input instanceof HTMLTextAreaElement){
  if(input instanceof HTMLInputElement&&!['text',''].includes(input.type))return null
  const a=input.selectionStart,b=input.selectionEnd;if(a===null||b===null||a===b)return null
  text=input.value.slice(a,b);anchor=end=input;rect=input.getBoundingClientRect()
 }else{
  const s=window.getSelection();if(!s||s.isCollapsed||!s.rangeCount)return null
  text=s.toString();anchor=s.anchorNode;end=s.focusNode;rect=s.getRangeAt(0).getBoundingClientRect()
 }
 if(suppressNativeEditor&&(nativeEditableTarget(anchor)||nativeEditableTarget(end)||readableTextTarget(anchor)||readableTextTarget(end)))return null
 const start=sourceWindow(anchor),finish=sourceWindow(end),trimmed=text.trim()
 if(!start||!finish||start.win!==finish.win||!trimmed||trimmed.length>10000||!rect)return null
 return {text:trimmed,source:start.win,folder:start.row.parentId,x:rect.left+rect.width/2,y:rect.top,bounds:{left:rect.left,top:rect.top,right:rect.right,bottom:rect.bottom}}
}
function Destinations({folder,text}:{folder:string;text:string}){
 const [query,setQuery]=useState(''),[chosen,setChosen]=useState('')
 const all=Array.from(items.values()).filter(x=>x.type==='deck'&&!trashed(x.id))
 const rows=all.filter(x=>!query.trim()||norm(displayPath(x.id)).includes(norm(query))).sort((a,b)=>Number(b.parentId===folder)-Number(a.parentId===folder)||displayPath(a.id).localeCompare(displayPath(b.id)))
 return <div className="selection-terms-destinations"><p className="muted">Selected Text</p><p className="selection-terms-text">{text}</p>
  <CollectionSearch size="small" label="Find a Terms file" value={query} onChange={value=>{setQuery(value);setChosen('')}}/>
  <label>Destination<select name="destination" required value={chosen} onChange={e=>setChosen(e.target.value)}><option value="">Choose an existing Terms file</option>{rows.slice(0,150).map(x=><option key={x.id} value={x.id}>{displayPath(x.id)}{x.parentId===folder?' (current folder)':''}</option>)}</select></label>
  {!rows.length&&<p>No matching Terms files. Create one in Finder first.</p>}{rows.length>150&&<p>Search to narrow the list.</p>}
 </div>
}
export default function SelectionTerms({onOpen}:{onOpen:(id:string,text:string)=>void}){
 const [picked,setPicked]=useState<SelectionInfo|null>(null),[context,setContext]=useState(false)
 const current=useRef<SelectionInfo|null>(null),button=useRef<HTMLButtonElement>(null)
 const assign=(value:SelectionInfo|null)=>{current.current=value;setPicked(value)}
 const openRef=useRef(onOpen);openRef.current=onOpen
 const startAdd=(s:SelectionInfo)=>{if(!s.source.isConnected)return;assign(null);setContext(false);modal('Add to Terms',<Destinations folder={s.folder} text={s.text}/>,'Continue',f=>{const id=field(f,'destination'),row=get(id);if(!row||row.type!=='deck'||trashed(id))throw Error('Choose an available Terms file.');openRef.current(id,s.text)})}

 useEffect(()=>{
  let frame=0
  const nativeTouch=createTouchSelectionTracker()
  const changed=()=>{cancelAnimationFrame(frame);frame=requestAnimationFrame(()=>{if(document.activeElement===button.current&&current.current)return;if(document.querySelector('dialog[open],.app-context-menu[role=menu]')){assign(null);return}const s=selection(nativeTouch.nativeEditorSelection()||!!window.matchMedia?.('(pointer:fine)').matches);assign(s);setContext(false)})}
  // The consolidated app-native text menu owns explicit desktop context;
  // keep Add to Terms available as a real action but never steal that menu
  // or the mobile browser's live selection handles.
  const right=(e:MouseEvent)=>{if(current.current?.source.contains(e.target as Node)){assign(null);setContext(false)}}
  const key=(e:KeyboardEvent)=>{nativeTouch.keyboard(e);if((e.key==='Escape'||e.key==='ContextMenu'||e.shiftKey&&e.key==='F10')&&current.current){assign(null);setContext(false)}}
  const addFromMenu=(e:Event)=>{const value=(e as CustomEvent<{anchor:HTMLElement;text:string}>).detail,s=selection(false);if(!s||!value||!s.source.contains(value.anchor)||s.text!==value.text.trim()){toast('Text selection changed. Select the text again.');return}startAdd(s)}
  const down=(e:PointerEvent)=>{nativeTouch.pointerDown(e);if(!button.current?.contains(e.target as Node)){assign(null);setContext(false)}}
  const end=(e:PointerEvent)=>nativeTouch.pointerEnd(e)
  document.addEventListener('pointerup',end,true);document.addEventListener('pointercancel',end,true);document.addEventListener('selectionchange',changed);document.addEventListener('contextmenu',right,true);document.addEventListener('keydown',key);document.addEventListener('pointerdown',down,true)
  window.addEventListener('resize',changed);window.addEventListener('study-add-selected-term',addFromMenu);document.addEventListener('scroll',changed,true)
  return()=>{cancelAnimationFrame(frame);document.removeEventListener('pointerup',end,true);document.removeEventListener('pointercancel',end,true);document.removeEventListener('selectionchange',changed);document.removeEventListener('contextmenu',right,true);document.removeEventListener('keydown',key);document.removeEventListener('pointerdown',down,true);window.removeEventListener('resize',changed);window.removeEventListener('study-add-selected-term',addFromMenu);document.removeEventListener('scroll',changed,true)}
 },[])
 if(!picked||!picked.source.isConnected)return null
 const add=()=>{const s=current.current;if(s)startAdd(s)}
 const css=getComputedStyle(document.documentElement),L=parseFloat(css.getPropertyValue('--safe-left'))||0,R=parseFloat(css.getPropertyValue('--safe-right'))||0,T=parseFloat(css.getPropertyValue('--safe-top'))||0,B=parseFloat(css.getPropertyValue('--safe-bottom'))||0
 const vv=window.visualViewport,vl=vv?.offsetLeft??0,vt=vv?.offsetTop??0
 const viewport={left:Math.max(L+8,vl+8),top:Math.max(T+8,vt+8),right:Math.min(innerWidth-R-8,vl+(vv?.width??innerWidth)-8),bottom:Math.min(innerHeight-B-8,vt+(vv?.height??innerHeight)-8)}
 const obstacles=Array.from(picked.source.querySelectorAll('header,.editor-tools')).flatMap(el=>{
  const r=el.getBoundingClientRect(),style=getComputedStyle(el)
  return r.width>0&&r.height>0&&style.visibility!=='hidden'&&style.display!=='none'?[r]:[]
 })
 const position=selectionActionPosition(picked.bounds,viewport,obstacles,context?picked:undefined)
 if(!position)return null
 return <button ref={button} type="button" className="selection-terms-action" style={{...position,width:actionWidth,height:actionHeight}} onPointerDown={e=>e.preventDefault()} onClick={add}>Add to Terms</button>
}
