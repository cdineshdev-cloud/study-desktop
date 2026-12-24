import CollectionSearch from '../../shared/collection-search'
import React,{useEffect,useState} from 'react'
import {get,items,norm,path,title,type Entry,type StudyChange} from '../../storage/store'
import {B} from '../../shared/common'
import {savedFlowchart} from '../flowcharts/linked-flowchart'

/** Pick a stable saved child from anywhere. Local-folder rows are suggested
 * first, but the query scans the entire committed workspace in small slices. */
export function FlowchartLinkPicker({ownerId,onSelect}:{ownerId:string;onSelect:(entry:Entry)=>void}){
 const [query,setQuery]=useState(''),[limit,setLimit]=useState(48),[revision,setRevision]=useState(0),[result,setResult]=useState<{rows:Entry[],total:number}|null>(null)
 useEffect(()=>{const listener=(e:Event)=>{const d=(e as CustomEvent<StudyChange>).detail;if(!d||d.kind==='entries')setRevision(v=>v+1)};window.addEventListener('study-change',listener);return()=>window.removeEventListener('study-change',listener)},[])
 useEffect(()=>{setLimit(48)},[query])
 useEffect(()=>{
  let disposed=false,timer:ReturnType<typeof setTimeout>|undefined,total=0,done=false
  const local:Entry[]=[],other:Entry[]=[],q=norm(query),folder=get(ownerId)?.parentId,it=items.values()
  setResult(null)
  function step(){
   if(disposed)return
   const end=performance.now()+6
   for(let i=0;i<128&&performance.now()<end;i++){
    const item=it.next();if(item.done){done=true;break}
    const row=item.value;if(row.type!=='flowchart'||savedFlowchart(row.id)!==row)continue
    if(q&&!norm(title(row)+' '+path(row.id)).includes(q))continue
    total++;const list=get(row.parentId)?.parentId===folder?local:other;if(list.length<limit)list.push(row)
   }
   if(done)setResult({rows:[...local,...other].slice(0,limit),total});else timer=setTimeout(step,0)
  }
  timer=setTimeout(step,0)
  return()=>{disposed=true;if(timer)clearTimeout(timer)}
 },[ownerId,query,limit,revision])
 return <section aria-label="Saved flowchart picker"><CollectionSearch size="small" label="Search saved flowcharts" value={query} onChange={setQuery} placeholder="Diagram or folder name"/><small className="muted">Choose any saved diagram. Diagrams in this folder appear first.</small>
 {!result?<p role="status">Finding saved flowcharts…</p>:!result.rows.length?<p>No saved flowcharts match.</p>:<><p role="status">{result.total} saved diagrams</p>{result.rows.map(row=><B key={row.id} label={'Link '+title(row)+' — '+path(row.id)} on={()=>{const current=savedFlowchart(row.id);if(current)onSelect(current)}}><span>{title(row)} · {path(row.id)}</span></B>)}{result.total>result.rows.length&&<B label="Show more saved flowcharts" on={()=>setLimit(n=>n+48)}>Show more</B>}</>}
 </section>
}
