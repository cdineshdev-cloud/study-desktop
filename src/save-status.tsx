import React,{useSyncExternalStore} from 'react'
import {draftStatus,saveDraft} from './drafts'
function subscribe(cb:()=>void){window.addEventListener('study-draft-change',cb);return ()=>window.removeEventListener('study-draft-change',cb)}
export default function SaveStatus({id,detail='This browser only',className='muted save-note'}:{id:string,detail?:string,className?:string}){
 const status=useSyncExternalStore(subscribe,()=>draftStatus(id))
 const text={saved:'Saved locally',pending:'Unsaved changes',saving:'Saving locally…',failed:'Save failed. Draft retained.'}[status]
 return <div className={className}><span role="status" aria-live="polite">{text} · {detail}</span>{status==='failed'&&<button type="button" className="draft-retry" aria-label="Retry local save" onClick={()=>void saveDraft(id).catch(()=>{})}>Retry</button>}</div>
}
