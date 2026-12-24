import React,{useLayoutEffect,useRef,useState} from 'react'
import {Search,X} from 'lucide-react'

/** A small command in the collapsed state; the parent owns the actual query
 * so collapsing, resizing and reopening never silently discard a filter. */
export default function CollectionSearch({label,value,onChange,placeholder=label}:{label:string,value:string,onChange:(value:string)=>void,placeholder?:string}){
 const [expanded,setExpanded]=useState(false)
 const trigger=useRef<HTMLButtonElement>(null),input=useRef<HTMLInputElement>(null),focusRequest=useRef<'input'|'trigger'|null>(null)
 const lower=label.toLowerCase()
 useLayoutEffect(()=>{
  const target=focusRequest.current;focusRequest.current=null
  if(target==='input')input.current?.focus({preventScroll:true})
  else if(target==='trigger')trigger.current?.focus({preventScroll:true})
 },[expanded])
 function collapse(){focusRequest.current='trigger';setExpanded(false)}
 return <div className={'study-collection-search'+(expanded?' expanded':'')+(value?' has-query':'')}>
  {expanded?<><Search aria-hidden="true"/><input ref={input} type="search" aria-label={label} placeholder={placeholder} value={value} onChange={e=>onChange(e.target.value)} onKeyDown={e=>{
   if(e.key==='Escape'&&!e.nativeEvent.isComposing&&e.nativeEvent.keyCode!==229){e.preventDefault();e.stopPropagation();collapse()}
  }}/><button type="button" aria-label={(value?'Clear ':'Close ')+lower} title={(value?'Clear ':'Close ')+lower} onClick={()=>{if(value){onChange('');input.current?.focus({preventScroll:true})}else collapse()}}><X aria-hidden="true"/></button></>:
  <button ref={trigger} type="button" aria-label={'Open '+lower} aria-expanded={false} aria-description={value?'Current filter: '+value:undefined} title={value?label+' · '+value:label} onClick={()=>{focusRequest.current='input';setExpanded(true)}}><Search aria-hidden="true"/>{value&&<span className="collection-search-active-dot" aria-hidden="true"/>}</button>}
 </div>
}
