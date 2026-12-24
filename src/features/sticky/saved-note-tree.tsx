import CollectionSearch from '../../shared/collection-search'
import React,{useEffect,useMemo,useRef,useState} from 'react'
import {Check,ChevronDown,ChevronRight,FileText,Folder,Monitor} from 'lucide-react'
import {type Entry,chain,get,groups,isLinkableNote,norm,trashed} from '../../storage/store'
import {displayFileName} from '../../desktop/collection-routing'

const PAGE=64
const ROOT='Desktop'
const branch=(x:Entry)=>x.type==='folder'||x.type==='notes'
const valid=(x:Entry|undefined):x is Entry=>!!x&&(branch(x)||isLinkableNote(x))&&!trashed(x.id)
const rowName=(x:Entry)=>displayFileName(x)
const sortRows=(rows:Entry[])=>rows.sort((a,b)=>Number(!branch(a))-Number(!branch(b))||rowName(a).localeCompare(rowName(b))||a.id.localeCompare(b.id))
type SearchResult={query:string;revision:number;paths:Entry[][];more:boolean}
type BranchPage={parent:string;revision:number;page:number;rows:Entry[];more:boolean}
type Props={value:string;onChange:(id:string)=>void;disabled?:boolean;currentFolder?:string}
type Context={value:string;disabled?:boolean;revision:number;expanded:Set<string>;searching:boolean;searchChildren:Map<string,Entry[]>;pinned:Map<string,Entry>;focusId:string;choose:(id:string)=>void;toggle:(id:string)=>void;focus:(id:string)=>void;key:(e:React.KeyboardEvent<HTMLLIElement>,id:string,isBranch:boolean,expanded:boolean)=>void}

function BranchChildren({parent,ctx,depth}:{parent:string;ctx:Context;depth:number}){
 const [page,setPage]=useState(0),[result,setResult]=useState<BranchPage|null>(null)
 useEffect(()=>{if(ctx.searching)return;let cancelled=false,timer=0,skip=page*PAGE,more=false;const rows:Entry[]=[],iter=(groups.get(parent)||new Set<string>()).values()
  const finish=()=>{if(!cancelled)setResult({parent,revision:ctx.revision,page,rows:sortRows(rows),more})}
  const step=()=>{const start=performance.now();for(let i=0;i<512&&performance.now()-start<6;i++){const next=iter.next();if(next.done){finish();return}const x=get(next.value);if(!valid(x))continue;if(skip){skip--;continue}if(rows.length===PAGE){more=true;finish();return}rows.push(x)}if(!cancelled)timer=window.setTimeout(step,0)}
  timer=window.setTimeout(step,0);return()=>{cancelled=true;window.clearTimeout(timer)}
 },[parent,page,ctx.revision,ctx.searching])
 const shown=result?.parent===parent&&result.revision===ctx.revision&&result.page===page?result:null
 const rows=ctx.searching?ctx.searchChildren.get(parent)??[]:shown?.rows??[]
 const pinned=ctx.searching?undefined:ctx.pinned.get(parent),available=pinned&&valid(pinned)&&!rows.some(x=>x.id===pinned.id)?[pinned,...rows]:rows
 return <ul role="group" className="saved-note-tree-children" style={depth>=8?{marginInlineStart:0,paddingInlineStart:0}:undefined}>
  {!ctx.searching&&!shown?<li role="none" className="saved-note-tree-status" aria-live="polite">Loading saved items…</li>:null}
  {available.map(x=><TreeNode key={x.id} entry={x} ctx={ctx} depth={depth}/>)}
  {(ctx.searching||shown)&&!available.length&&<li role="none" className="saved-note-tree-status">No saved notes or folders here.</li>}
  {!ctx.searching&&shown&&(page>0||shown.more)&&<li role="none" className="saved-note-tree-pages">{page>0&&<button type="button" disabled={ctx.disabled} onClick={()=>setPage(n=>Math.max(0,n-1))}>Previous items</button>}{shown.more&&<button type="button" disabled={ctx.disabled} onClick={()=>setPage(n=>n+1)}>More items</button>}</li>}
 </ul>
}
function TreeNode({entry,ctx,depth=0}:{entry?:Entry;ctx:Context;depth?:number}){
 const id=entry?.id??'',isBranch=!entry||branch(entry),expanded=isBranch&&ctx.expanded.has(id),selected=!isBranch&&ctx.value===id,name=entry?rowName(entry):ROOT
 return <li role="treeitem" data-tree-id={id} data-note-id={!isBranch?id:undefined} aria-label={name} aria-expanded={isBranch?expanded:undefined} aria-selected={isBranch?undefined:selected} aria-disabled={ctx.disabled||undefined} tabIndex={!ctx.disabled&&ctx.focusId===id?0:-1} onFocus={e=>{if(e.target===e.currentTarget)ctx.focus(id)}} onKeyDown={e=>ctx.key(e,id,isBranch,expanded)}>
  <div className={'saved-note-tree-row'+(selected?' selected':'')} onClick={e=>{e.stopPropagation();if(ctx.disabled)return;e.currentTarget.parentElement?.focus({preventScroll:true});if(isBranch)ctx.toggle(id);else ctx.choose(id)}}>
   <span className="saved-note-tree-chevron" aria-hidden="true">{isBranch?(expanded?<ChevronDown/>:<ChevronRight/>):null}</span>
   {!entry?<Monitor aria-hidden="true"/>:entry.type==='folder'?<Folder aria-hidden="true"/>:<FileText aria-hidden="true"/>}
   <span className="saved-note-tree-name">{name}</span>{selected&&<Check className="saved-note-tree-selected" aria-hidden="true"/>}
  </div>
  {expanded&&<BranchChildren parent={id} ctx={ctx} depth={depth+1}/>}
 </li>
}

/** Indexed child traversal for browse, bounded cancellable traversal for name
 * and path searching. Only explicit leaf selection updates the draft marker. */
export default function SavedNoteTree({value,onChange,disabled,currentFolder}:Props){
 const [query,setQuery]=useState(''),[revision,setRevision]=useState(0),[focusId,setFocusId]=useState(''),[result,setResult]=useState<SearchResult|null>(null)
 const tree=useRef<HTMLUListElement>(null),q=norm(query)
 const [browseExpanded,setBrowseExpanded]=useState<Set<string>>(()=>new Set(['',...chain(value||currentFolder||'').filter(branch).map(x=>x.id)]))
 const [searchCollapsed,setSearchCollapsed]=useState<Set<string>>(new Set())
 useEffect(()=>{const changed=(e:Event)=>{const detail=(e as CustomEvent).detail;if(!detail||detail.kind==='entries')setRevision(n=>n+1)};window.addEventListener('study-change',changed);return()=>window.removeEventListener('study-change',changed)},[])
 // Reveal the exact current saved leaf even when its containing file moved or
 // falls on a later child page. The pinned branch never adds duplicate leaves.
 const currentPath=useMemo(()=>value&&valid(get(value))?chain(value):[],[value,revision])
 const pinned=useMemo(()=>new Map(currentPath.map(x=>[x.parentId,x])),[currentPath])
 useEffect(()=>{if(currentPath.length)setBrowseExpanded(s=>new Set([...s,'',...currentPath.filter(branch).map(x=>x.id)]))},[currentPath])
 useEffect(()=>{setSearchCollapsed(new Set());setFocusId('')},[q])
 useEffect(()=>{
  if(!q){setResult(null);return}
  let cancelled=false,timer=0,more=false;const paths:Entry[][]=[],tokens=q.split(/[\s/\\›>]+/u).filter(Boolean)
  const frames:{iter:Iterator<string>;path:Entry[]}[]=[{iter:(groups.get('')||new Set<string>()).values(),path:[]}]
  const finish=()=>{if(!cancelled)setResult({query:q,revision,paths,more})}
  const step=()=>{const start=performance.now();for(let i=0;i<512&&performance.now()-start<6;i++){
   if(!frames.length){finish();return}
   const frame=frames.at(-1)!,next=frame.iter.next();if(next.done){frames.pop();continue}if(frame.path.some(parent=>parent.id===next.value))continue
   const x=get(next.value);if(!valid(x))continue
   const path=[...frame.path,x]
   if(branch(x)){frames.push({iter:(groups.get(x.id)||new Set<string>()).values(),path});continue}
   const haystack=norm([ROOT,...path.map(rowName)].join(' '))
   if(!tokens.every(token=>haystack.includes(token)))continue
   if(paths.length===PAGE){more=true;finish();return}paths.push(path)
  }if(!cancelled)timer=window.setTimeout(step,0)}
  timer=window.setTimeout(step,0);return()=>{cancelled=true;window.clearTimeout(timer)}
 },[q,revision])
 const shown=result?.query===q&&result.revision===revision?result:null
 const searchChildren=useMemo(()=>{const map=new Map<string,Entry[]>(),seen=new Set<string>();for(const path of shown?.paths??[])for(const x of path){if(seen.has(x.id))continue;seen.add(x.id);const list=map.get(x.parentId)??[];list.push(x);map.set(x.parentId,list)}for(const list of map.values())sortRows(list);return map},[shown])
 const expanded=useMemo(()=>q?new Set(['',...searchChildren.keys()].filter(id=>!searchCollapsed.has(id))):browseExpanded,[q,searchChildren,searchCollapsed,browseExpanded])
 const toggle=(id:string)=>{const change=(old:Set<string>)=>{const next=new Set(old);next.has(id)?next.delete(id):next.add(id);return next};if(!disabled)(q?setSearchCollapsed:setBrowseExpanded)(change)}
 const choose=(id:string)=>{if(!disabled&&(!id||isLinkableNote(get(id))&&!trashed(id)))onChange(id)}
 const focus=(id:string)=>setFocusId(id)
 const focusNode=(node?:HTMLElement)=>{if(node){focus(node.dataset.treeId??'');node.focus({preventScroll:true});node.scrollIntoView?.({block:'nearest',inline:'nearest'})}}
 const key=(e:React.KeyboardEvent<HTMLLIElement>,id:string,isBranch:boolean,opened:boolean)=>{
  if(e.target!==e.currentTarget||disabled)return
  const nodes=Array.from(tree.current?.querySelectorAll<HTMLElement>('[role=treeitem]')??[]),index=nodes.indexOf(e.currentTarget)
  if(['ArrowDown','ArrowUp','Home','End','ArrowLeft','ArrowRight','Enter',' '].includes(e.key)){e.preventDefault();e.stopPropagation()
   if(e.key==='Enter'||e.key===' '){isBranch?toggle(id):choose(id);return}
   if(e.key==='ArrowRight'){if(isBranch&&!opened)toggle(id);else if(opened)focusNode(e.currentTarget.querySelector<HTMLElement>(':scope > ul > [role=treeitem]')??undefined);return}
   if(e.key==='ArrowLeft'){if(opened)toggle(id);else focusNode(e.currentTarget.parentElement?.closest<HTMLElement>('[role=treeitem]')??undefined);return}
   focusNode(nodes[e.key==='Home'?0:e.key==='End'?nodes.length-1:Math.max(0,Math.min(nodes.length-1,index+(e.key==='ArrowUp'?-1:1)))])
  }
 }
 const ctx:Context={value,disabled,revision,expanded,searching:!!q,searchChildren,pinned,focusId,choose,toggle,focus,key}
 return <section className="saved-note-picker" aria-label="Linked note picker">
  <CollectionSearch label="Find saved notes" size="small" clearLabel="Clear note search" value={query} disabled={disabled} onChange={setQuery}/>
  <button type="button" aria-label="No linked note" className={'saved-note-none'+(!value?' selected':'')} aria-pressed={!value} disabled={disabled} onClick={()=>choose('')}>{!value&&<Check aria-hidden="true"/>}No linked note</button>
  {q&&!shown?<p role="status">Searching saved notes…</p>:q&&!shown?.paths.length?<p role="status">No matching saved notes.</p>:<ul ref={tree} role="tree" aria-label="Saved note tree" className="saved-note-tree"><TreeNode ctx={ctx}/></ul>}
  {shown?.more&&<small role="status">First {PAGE} matches. Refine your search for more.</small>}
 </section>
}
