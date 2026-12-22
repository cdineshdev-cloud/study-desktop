import {useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react'
import {get,kids,match,norm,put,markDraftPending,markDraftSaved,saveCollectionItemManual,toast,type Asset,type Entry,type Kind,type StudyChange} from './store'
import {registerCollectionGuard} from './collection-routing'
export type StudyCollectionProps={id:string;childId?:string;onOpenChild:(id?:string)=>void;active?:boolean}
export function useStudyCollectionRows(id:string,kind:Kind,query:string){
 const [rev,setRev]=useState(0)
 useEffect(()=>{const changed=(e:Event)=>{const d=(e as CustomEvent<StudyChange>).detail;if(!d||d.kind==='entries'&&(d.parents.includes(id)||d.ids.includes(id)))setRev(n=>n+1)};window.addEventListener('study-change',changed);return()=>window.removeEventListener('study-change',changed)},[id])
 const all=useMemo(()=>kids(id).filter(x=>x.type===kind).sort((a,b)=>a.order-b.order||a.id.localeCompare(b.id)),[id,kind,rev])
 const q=norm(query),[result,setResult]=useState<{all:Entry[];q:string;rows:Entry[]}|null>(null)
 useEffect(()=>{if(!q){setResult(null);return}let stopped=false,i=0,timer=0;const rows:Entry[]=[];const step=()=>{if(stopped)return;const until=performance.now()+6,limit=Math.min(all.length,i+128);if(i<limit){do{const x=all[i++];if(match(x,q))rows.push(x)}while(i<limit&&performance.now()<until)}if(i>=all.length)setResult({all,q,rows});else timer=window.setTimeout(step,0)};timer=window.setTimeout(step,75);return()=>{stopped=true;clearTimeout(timer)}},[q,all])
 const searching=!!q&&!(result?.all===all&&result.q===q)
 return {all,rows:q?(searching?[]:result!.rows):all,searching}
}
export function useCollectionPager<T>(rows:T[],query:string,size=48){
 const [page,setPage]=useState(0);useLayoutEffect(()=>setPage(0),[query])
 const last=Math.max(0,Math.ceil(rows.length/size)-1),index=Math.min(page,last)
 const visible=useMemo(()=>rows.slice(index*size,(index+1)*size),[rows,index,size])
 return {page:index,last,visible,previous:()=>setPage(p=>Math.max(0,p-1)),next:()=>setPage(p=>Math.min(last,p+1))}
}
/** Explicit-save only. Owner marker protects a new unsaved ID from backup or
 * collection deletion; item marker protects an existing child from mutation. */
export function useManualStudyDraft(owner:string,initial:Entry,expected:Entry|undefined,onBack:()=>void){
 // Capture the immutable expected record once; parent subscriptions can
 // replace the child prop while this draft is open. Never bless stale data.
 const originalExpected=useRef(expected).current
 const [value,setValue]=useState(initial),current=useRef(value),[dirty,setDirty]=useState(false),dirtyRef=useRef(false)
 const [busy,setBusy]=useState(false),busyRef=useRef(false),[attachmentBusy,setAttachmentBusy]=useState(false),attachmentRef=useRef(false),[error,setError]=useState('')
 const staged=useRef(new Map<string,Asset>()),back=useRef(onBack);back.current=onBack
 const mark=()=>{if(!dirtyRef.current){dirtyRef.current=true;markDraftPending(owner);markDraftPending(initial.id);setDirty(true)}}
 const clear=()=>{dirtyRef.current=false;markDraftSaved(owner);markDraftSaved(initial.id);staged.current.clear();setDirty(false)}
 const change=(fields:Partial<Entry>)=>{if(busyRef.current)return;const next={...current.current,...fields};if(Object.entries(fields).every(([k,v])=>Object.is(current.current[k as keyof Entry],v)))return;current.current=next;mark();setValue(next);setError('')}
 const setAttBusy=(v:boolean)=>{attachmentRef.current=v;setAttachmentBusy(v)}
 const canLeave=()=>{if(busyRef.current||attachmentRef.current){toast('Wait for the current save or attachment to finish.');return false}if(dirtyRef.current&&!window.confirm('Discard unsaved changes to this item?'))return false;clear();return true}
 const cancel=()=>{if(canLeave())back.current()}
 useEffect(()=>{const unregister=registerCollectionGuard(owner,{canLeave,handleBack:()=>{cancel();return true}});return()=>{unregister();markDraftSaved(owner);markDraftSaved(initial.id);staged.current.clear()}},[owner,initial.id])
 const commit=async(fields:Partial<Entry>={},after?:(saved:Entry)=>void)=>{
  if(busyRef.current||attachmentRef.current)return;busyRef.current=true;setBusy(true);setError('')
  try{
   const snapshot={...current.current,...fields,updated:Date.now()}
   if(!snapshot.name.trim())throw Error('Enter a title.')
   // A clean existing edit is only a close, not a gratuitous rewrite.
   const saved=originalExpected&&!dirtyRef.current?originalExpected:await saveCollectionItemManual(snapshot,[...staged.current.values()],originalExpected)
   clear();busyRef.current=false;setBusy(false);after?.(saved)
  }catch(e){setError(e instanceof Error?e.message:'Could not save. Your draft is still open.');busyRef.current=false;setBusy(false)}
 }
 const remove=async(after:()=>void)=>{
  if(!originalExpected||dirtyRef.current||busyRef.current||attachmentRef.current)return
  if(!window.confirm('Move this item to Trash?'))return
  busyRef.current=true;setBusy(true);setError('')
  try{if(get(originalExpected.id)!==originalExpected)throw Error('This item changed. Reopen it before deleting.');await put({...originalExpected,trash:Date.now()});clear();busyRef.current=false;setBusy(false);after()}
  catch(e){setError(e instanceof Error?e.message:'Could not move this item to Trash.');busyRef.current=false;setBusy(false)}
 }
 return {value,dirty,busy,attachmentBusy,error,staged,change,setAttBusy,cancel,commit,remove}
}
