import CollectionSearch from '../../shared/collection-search'
import SavedNoteTree from './saved-note-tree'
import React,{useEffect,useState} from 'react'
import {type Entry,items,get,trashed,isLinkableNote,stickyLinkedNoteId,linkedNote,stickyNoteMarker,norm,title,groups} from '../../storage/store'
import {displayPath,displayFileName,collectionInputName} from '../../desktop/collection-routing'
import {collectionFilename} from '../../storage/entry-model'
/** Bounded incremental choices: don't synchronously build a select with a
 * potentially huge workspace. Search title/path to reach any saved note/file. */
type Kind='note'|'stickies'
function eligible(x:Entry|undefined,kind:Kind){return !!x&&(kind==='note'?isLinkableNote(x):x.type==='stickies')&&!trashed(x.id)}
type PickerProps={kind:Kind;value:string;onChange:(id:string)=>void;disabled?:boolean;name?:string;required?:boolean;currentFolder?:string;notesOwnerId?:string}
export function StickyLinkPicker({kind,value,onChange,disabled,name,required,currentFolder,notesOwnerId}:PickerProps){
 const [query,setQuery]=useState(''),[revision,setRevision]=useState(0),[result,setResult]=useState<{query:string;revision:number;rows:Entry[];more:boolean}|null>(null)
 useEffect(()=>{const changed=(e:Event)=>{const d=(e as CustomEvent).detail;if(!d||d.kind==='entries')setRevision(n=>n+1)};window.addEventListener('study-change',changed);return()=>window.removeEventListener('study-change',changed)},[])
 const q=norm(query)
 const [suggestion,setSuggestion]=useState<{ownerId:string;revision:number;folder:string;name:string;ids:string[]}|null>(null)
 useEffect(()=>{
  const owner=notesOwnerId?get(notesOwnerId):undefined
  if(kind!=='stickies'||!owner||owner.type!=='notes'||trashed(owner.id)){setSuggestion(null);return}
  const base=collectionInputName(owner.name,'notes').trim();if(!base){setSuggestion(null);return}
  const name=collectionFilename(base,'stickies'),folder=owner.parentId,scan=(groups.get(folder)||new Set<string>()).values(),ids:string[]=[]
  let canceled=false,timer=0
  const finish=()=>{if(!canceled)setSuggestion({ownerId:owner.id,revision,folder,name,ids})}
  const step=()=>{const start=performance.now();for(let i=0;i<128&&performance.now()-start<6;i++){const n=scan.next();if(n.done){finish();return}const x=get(n.value);if(x?.type==='stickies'&&!trashed(x.id)&&norm(displayFileName(x))===norm(name)){ids.push(x.id);if(ids.length===2){finish();return}}}if(!canceled)timer=window.setTimeout(step,0)}
  timer=window.setTimeout(step,0);return()=>{canceled=true;window.clearTimeout(timer)}
 },[kind,notesOwnerId,revision])
 const proposed=suggestion&&suggestion.ownerId===notesOwnerId&&suggestion.revision===revision?suggestion:null
 const exact=proposed?.ids.length===1?get(proposed.ids[0]):undefined
 const match=proposed&&exact?.type==='stickies'&&exact.parentId===proposed.folder&&!trashed(exact.id)&&norm(displayFileName(exact))===norm(proposed.name)?exact:undefined
 useEffect(()=>{
  let canceled=false,timer=0,more=false;const rows:Entry[]=[]
  const local=(x:Entry)=>currentFolder!==undefined&&(kind==='note'?(get(x.parentId)?.type==='notes'?get(x.parentId)?.parentId:x.parentId):x.parentId)===currentFolder
  function* prioritized(){
   if(currentFolder!==undefined)for(const id of groups.get(currentFolder)||[]){const x=get(id);if(x&&local(x))yield x
    if(kind==='note'&&x?.type==='notes')for(const childId of groups.get(x.id)||[]){const child=get(childId);if(child&&local(child))yield child}}
   for(const x of items.values())if(!local(x))yield x
  }
  const scan=prioritized()
  const step=()=>{
   const start=performance.now()
   for(let i=0;i<128&&performance.now()-start<6;i++){
    const n=scan.next();if(n.done){if(!canceled)setResult({query:q,revision,rows,more});return}
    const x=n.value;if(!eligible(x,kind))continue
    if(q&&!norm(displayPath(x.id)).includes(q))continue
    if(rows.length===64){more=true;if(!canceled)setResult({query:q,revision,rows,more});return}
    rows.push(x)
   }
   if(!canceled)timer=window.setTimeout(step,0)
  }
  timer=window.setTimeout(step,0);return()=>{canceled=true;window.clearTimeout(timer)}
 },[q,kind,revision,currentFolder])
 const shown=result?.query===q&&result.revision===revision?result:null,current=value?get(value):undefined
 const label=kind==='note'?'Linked note':'Sticky file'
 return <div className="sticky-link-picker">
  <CollectionSearch size="small" label={kind==='note'?'Find saved notes':'Find sticky files'} value={query} disabled={disabled} onChange={setQuery}/>
  {proposed&&<div className="sticky-destination-suggestion">{match?<><small>Suggested: {displayPath(match.id)}</small><button type="button" aria-label="Use this file (suggested sticky file)" disabled={disabled} onClick={()=>onChange(match.id)}>Use this file</button></>:proposed.ids.length>1?<small>Multiple same-name files here. Choose the exact destination below.</small>:<small>Suggested file name: {proposed.name} · {displayPath(proposed.folder)}. Create it in Finder or choose an existing file.</small>}</div>}
  <label>{label}<select name={name} aria-label={label} value={value} disabled={disabled} required={required} onChange={e=>onChange(e.target.value)}>
   <option value="">{kind==='note'?'No linked note':'Choose a sticky file'}</option>
   {value&&!shown?.rows.some(x=>x.id===value)&&<option value={value}>{eligible(current,kind)?displayPath(value):label+' unavailable'}</option>}
   {shown?.rows.map(x=><option key={x.id} value={x.id}>{displayPath(x.id)}{shown.rows.some(y=>y.id!==x.id&&displayPath(y.id)===displayPath(x.id))?' ['+x.id.slice(-8)+']':''}</option>)}
  </select></label>
  {!shown?<small role="status">Searching saved items…</small>:shown.more?<small>First 64 matches. Refine your search for more.</small>:!shown.rows.length?<small>{kind==='note'?'No matching saved notes.':'No matching sticky files. Create one in Finder first.'}</small>:null}
 </div>
}
export function OptionalStickyNoteLink({entry,onChange,disabled}:{entry:Entry;onChange:(marker:string|undefined)=>void;disabled:boolean}){
 const [expanded,setExpanded]=useState(false),id=stickyLinkedNoteId(entry),note=linkedNote(entry)
 if(entry.trick&&!id)return <p className="muted">Existing legacy metadata is preserved. This sticky cannot be relinked here.</p>
 return <div className="sticky-link-field"><button type="button" aria-label="Choose linked note" aria-expanded={expanded} disabled={disabled} onClick={()=>setExpanded(x=>!x)}>{id?'Linked: '+(note?title(note):'Note unavailable'):'Linked note (optional)'} {expanded?'▾':'▸'}</button>
 {expanded&&<SavedNoteTree currentFolder={get(entry.parentId)?.parentId} value={id||''} disabled={disabled} onChange={next=>onChange(next?stickyNoteMarker(next):undefined)}/>}</div>
}
