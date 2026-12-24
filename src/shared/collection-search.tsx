import React,{useLayoutEffect,useRef,useState} from 'react'
import {Search,X} from 'lucide-react'

type Props={label:string;value:string;onChange:(value:string)=>void;placeholder?:string;disabled?:boolean;size?:'small'|'medium'|'large';initiallyExpanded?:boolean;className?:string;openLabel?:string;clearLabel?:string;closeLabel?:string;clearAndClose?:boolean;textInput?:boolean;onExpandedChange?:(expanded:boolean)=>void}
export default function CollectionSearch({label,value,onChange,placeholder=label,disabled,size='medium',initiallyExpanded=false,className='',openLabel,clearLabel,closeLabel,clearAndClose=false,textInput=false,onExpandedChange}:Props){
 const [expanded,setExpanded]=useState(initiallyExpanded)
 const trigger=useRef<HTMLButtonElement>(null),input=useRef<HTMLInputElement>(null),focusRequest=useRef<'input'|'trigger'|null>(initiallyExpanded?'input':null)
 const lower=label.toLowerCase(),openName=openLabel??'Open '+lower
 useLayoutEffect(()=>{
  const target=focusRequest.current;focusRequest.current=null
  if(target==='input')input.current?.focus({preventScroll:true})
  else if(target==='trigger')trigger.current?.focus({preventScroll:true})
 },[expanded])
 function changeExpanded(next:boolean){focusRequest.current=next?'input':'trigger';setExpanded(next);onExpandedChange?.(next)}
 function collapse(){changeExpanded(false)}
 const closeName=value?(clearLabel??'Clear '+lower):(closeLabel??'Close '+lower)
 return <div className={'study-collection-search search-size-'+size+(expanded?' expanded':'')+(value?' has-query':'')+(className?' '+className:'')+(className.includes('finder-search')&&!expanded?' finder-search-collapsed':'')}>
  {expanded?<><Search aria-hidden="true"/><input ref={input} type={textInput?'text':'search'} aria-label={label} placeholder={placeholder} value={value} disabled={disabled} onChange={e=>onChange(e.target.value)} onKeyDown={e=>{
   if(!initiallyExpanded&&e.key==='Escape'&&!e.nativeEvent.isComposing&&e.nativeEvent.keyCode!==229){e.preventDefault();e.stopPropagation();if(!clearAndClose||!value)collapse()}
  }}/><button type="button" disabled={disabled||initiallyExpanded&&!value} aria-label={closeName} title={closeName} onClick={()=>{if(value){onChange('');if(clearAndClose)collapse();else input.current?.focus({preventScroll:true})}else if(!initiallyExpanded)collapse()}}><X aria-hidden="true"/></button></>:
  <button ref={trigger} type="button" disabled={disabled} aria-label={openName} aria-expanded={false} aria-description={value?'Current filter: '+value:undefined} title={value?label+' · '+value:label} onClick={()=>changeExpanded(true)}><Search aria-hidden="true"/>{value&&<span className="collection-search-active-dot" aria-hidden="true"/>}</button>}
 </div>
}
