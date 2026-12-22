import {useCallback,useSyncExternalStore} from 'react'
import {get,type StudyChange} from './store'
/** Entry writes replace immutable records in the existing map. Only the
 * requested entry's persisted identity can invalidate this subscriber. */
export function useEntrySnapshot(id:string){
 const subscribe=useCallback((notify:()=>void)=>{
  const listener=(event:Event)=>{const detail=(event as CustomEvent<StudyChange>).detail
   if(!detail||(detail.kind==='entries'&&detail.ids.includes(id)))notify()
  }
  window.addEventListener('study-change',listener)
  return()=>window.removeEventListener('study-change',listener)
 },[id])
 const snapshot=useCallback(()=>id?get(id):undefined,[id])
 return useSyncExternalStore(subscribe,snapshot,snapshot)
}
