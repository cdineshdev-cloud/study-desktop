import {type Entry,get,trashed,patch,unsaved,warning,flushWrites,markDraftPending,markDraftSaved} from '../../storage/store'
export const draft=new Map<string,Partial<Entry>>()
const timers=new Map<string,ReturnType<typeof setTimeout>>(),saving=new Map<string,Promise<unknown>>(),failed=new Set<string>()
const revisions=new Map<string,number>()
const notify=()=>window.dispatchEvent(new Event('study-draft-change'))
export const draftStatus=(id:string):'failed'|'saving'|'pending'|'saved'=>failed.has(id)?'failed':saving.has(id)?'saving':draft.has(id)?'pending':'saved'
export function schedule(id:string,fields:Partial<Entry>){
 if(!get(id)||trashed(id))return
 draft.set(id,{...draft.get(id),...fields});markDraftPending(id);revisions.set(id,(revisions.get(id)||0)+1)
 clearTimeout(timers.get(id));timers.set(id,setTimeout(()=>void saveDraft(id).catch(()=>{}),400));notify()
}
export function saveDraft(id:string):Promise<unknown>{
 clearTimeout(timers.get(id));timers.delete(id)
 const previous=saving.get(id)
 // One writer per entry. Keep the visible draft until the exact revision commits.
 if(previous)return previous.then(()=>draft.has(id)?saveDraft(id):undefined)
 const fields=draft.get(id),x=get(id)
 if(!fields)return Promise.resolve()
 if(!x||trashed(id))return Promise.reject(Error('This draft is no longer writable.'))
 const version=revisions.get(id)
 const op=Promise.resolve().then(()=>patch(id,{...fields,updated:Date.now()})).then(()=>{
  if(revisions.get(id)===version){draft.delete(id);revisions.delete(id);markDraftSaved(id)}
  failed.delete(id)
 },e=>{failed.add(id);warning('Could not save this edit. Retry or export your backup before closing.');throw e}).finally(()=>{saving.delete(id);notify()})
 saving.set(id,op);notify();return op
}
export async function flushAll(){
 // Edits can arrive while a transaction is awaiting completion. Drain to quiescence,
 // not a single initial snapshot, before a destructive window operation proceeds.
 while(draft.size||saving.size)await Promise.all([...new Set([...draft.keys(),...saving.keys()])].map(saveDraft))
 await flushWrites()
}
window.addEventListener('study-flush',()=>void flushAll().catch(()=>{}))
document.addEventListener('visibilitychange',()=>{if(document.hidden)void flushAll().catch(()=>{})})
window.addEventListener('pagehide',()=>void flushAll().catch(()=>{}))
window.addEventListener('beforeunload',e=>{if(draft.size||saving.size||unsaved()||document.querySelector('[data-attachment-busy]')){void flushAll().catch(()=>{});e.preventDefault();e.returnValue=true}})
