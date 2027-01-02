/** Shared transient collection route and explicit manual-editor guard.
 * Never persisted as document data. */
import {get,chain,title,names,trashed,isCollection,collectionItemKind,collectionExtensions,collectionFilename,STICKY_LABEL,type Entry} from '../storage/store'
export const COLLECTION_NEW_ITEM='@new'
export type CollectionViewProps={id:string,childId?:string,onOpenChild:(id?:string)=>void,active?:boolean,onMinimize?:()=>void,onOpenFile?:(id:string)=>void}
type Guard={canLeave:()=>boolean|Promise<boolean>,handleBack:()=>boolean|Promise<boolean>}
const guards=new Map<string,Guard>(),leaving=new Map<string,Promise<boolean>>()
export function registerCollectionGuard(ownerId:string,guard:Guard){
 guards.set(ownerId,guard)
 return()=>{if(guards.get(ownerId)===guard)guards.delete(ownerId)}
}
export function canLeaveCollection(ownerId:string):Promise<boolean>{
 const pending=leaving.get(ownerId);if(pending)return pending
 const guard=guards.get(ownerId);if(!guard)return Promise.resolve(true)
 const result=Promise.resolve().then(guard.canLeave).finally(()=>{if(leaving.get(ownerId)===result)leaving.delete(ownerId)})
 leaving.set(ownerId,result);return result
}
export async function handleCollectionBack(ownerId:string){return await guards.get(ownerId)?.handleBack()??false}
export function displayKindName(kind:Entry['type']){return kind==='deck'?'Terms File':kind==='stickies'?'Sticky File':kind==='tracker'?'Tracker File':names[kind]}
export function displayFileName(entry:Entry){
 return collectionFilename(title(entry),entry.type)
}
export function collectionInputName(name:string,kind:Entry['type']){
 if(kind==='tracker')return name.toLowerCase().endsWith('.tracker')?name.slice(0,-8).trim():name
 if(!isCollection(kind))return name
 const extension=collectionExtensions[kind]
 return name.toLowerCase().endsWith(extension.toLowerCase())?name.slice(0,-extension.length).trim():name
}
export function displayPath(id:string){return ['Desktop',...chain(id).map(displayFileName)].join(' / ')}
export function isCollectionChild(owner:Entry,child:Entry){
 if(!isCollection(owner.type)||child.parentId!==owner.id||child.type!==collectionItemKind(owner.type))return false
 if(owner.type==='stickies')return child.label===STICKY_LABEL
 if(owner.type==='notes')return child.label!==STICKY_LABEL
 return true
}
export function availableCollectionRoute(ownerId:string,childId:string|undefined){
 const owner=get(ownerId);if(!owner||!isCollection(owner.type)||trashed(ownerId))return false
 if(childId===undefined||childId===COLLECTION_NEW_ITEM)return true
 const child=get(childId);return !!child&&isCollectionChild(owner,child)&&!trashed(childId)
}
export function resolveWindowTarget(id:string):{ownerId:string,childId?:string}|null{
 if(!id)return {ownerId:''}
 const entry=get(id);if(!entry||trashed(id))return null
 const parent=entry.parentId?get(entry.parentId):undefined
 if(parent&&isCollection(parent.type))return isCollectionChild(parent,entry)&&!trashed(parent.id)?{ownerId:parent.id,childId:entry.id}:null
 // Existing standalone note/card/concept/flowchart records at root or folder
 // are deliberately still opened as individual legacy documents.
 return {ownerId:entry.id}
}

/** Manual drafts only. This transient registry never commits automatically.
 * Readers get stable snapshots; editors publish only changes of name/status. */
export type CollectionDraftDetails={name:string,childId?:string,childName?:string}
export type CollectionDraftAction=CollectionDraftDetails&{ownerId:string,saving:boolean}
type DraftActions={getDraft:()=>CollectionDraftDetails|undefined,save:()=>Promise<boolean>,discard?:()=>Promise<boolean>}
const draftActions=new Map<string,DraftActions>(),draftRows=new Map<string,CollectionDraftAction>(),draftSaving=new Map<string,Promise<boolean>>(),draftListeners=new Set<()=>void>()
// A body-only edit must invalidate a confirmed destructive action without
// forcing the Island/review to repaint an unchanged display row.
const draftRevisions=new Map<string,symbol>()
let draftSnapshot:readonly CollectionDraftAction[]=[]
export function subscribeCollectionDraftActions(listener:()=>void){draftListeners.add(listener);return()=>{draftListeners.delete(listener)}}
export function getCollectionDraftActionsSnapshot(){return draftSnapshot}
function publishDraftRows(){draftSnapshot=Array.from(draftRows.values());for(const listener of draftListeners)listener()}
export function notifyCollectionDraftActions(ownerId:string,contentChanged=true){
 const data=draftActions.get(ownerId)?.getDraft(),old=draftRows.get(ownerId)
 if(!data){draftRevisions.delete(ownerId);if(draftRows.delete(ownerId))publishDraftRows();return}
 if(contentChanged||!draftRevisions.has(ownerId))draftRevisions.set(ownerId,Symbol())
 const next={...data,ownerId,saving:draftSaving.has(ownerId)}
 if(old&&old.name===next.name&&old.childId===next.childId&&old.childName===next.childName&&old.saving===next.saving)return
 draftRows.set(ownerId,next);publishDraftRows()
}
export function registerCollectionDraftActions(ownerId:string,actions:DraftActions){
 // A replacement editor registration must invalidate a previously displayed
 // exact-row action, even if its filename and child label happen to match.
 if(draftActions.has(ownerId)&&draftActions.get(ownerId)!==actions&&draftRows.delete(ownerId))publishDraftRows()
 draftActions.set(ownerId,actions);notifyCollectionDraftActions(ownerId)
 return()=>{if(draftActions.get(ownerId)!==actions)return;draftActions.delete(ownerId);notifyCollectionDraftActions(ownerId)}
}
export function saveCollectionDraft(ownerId:string,expected?:CollectionDraftAction):Promise<boolean>{
 if(expected&&draftRows.get(ownerId)!==expected)return Promise.resolve(false)
 const pending=draftSaving.get(ownerId);if(pending)return pending
 const action=draftActions.get(ownerId);if(!action?.getDraft())return Promise.resolve(false)
 // Re-check registration at invocation: another route may have replaced it.
 const result=Promise.resolve().then(async()=>draftActions.get(ownerId)===action&&!!action.getDraft()&&(!expected||sameDraftIdentity(expected,action.getDraft()))?await action.save():false).catch(()=>false).finally(()=>{if(draftSaving.get(ownerId)===result){draftSaving.delete(ownerId);notifyCollectionDraftActions(ownerId,false)}})
 draftSaving.set(ownerId,result);notifyCollectionDraftActions(ownerId,false);return result
}

// Review uses the current registry row object, never a filename lookup.
// Only an owning editor's registered discard callback can remove its draft.
const sameDraftIdentity=(row:CollectionDraftAction,value:CollectionDraftDetails|undefined)=>!!value&&row.name===value.name&&row.childId===value.childId&&row.childName===value.childName
export function canDiscardCollectionDraft(row:CollectionDraftAction){return draftRows.get(row.ownerId)===row&&!!draftActions.get(row.ownerId)?.discard&&!draftSaving.has(row.ownerId)}
export function collectionDraftRevision(row:CollectionDraftAction){return draftRows.get(row.ownerId)===row?draftRevisions.get(row.ownerId):undefined}
export function discardCollectionDraft(row:CollectionDraftAction,confirmedRevision=collectionDraftRevision(row)):Promise<boolean>{
 const ownerId=row.ownerId,action=draftActions.get(ownerId)
 if(!confirmedRevision||collectionDraftRevision(row)!==confirmedRevision||!action?.discard||!canDiscardCollectionDraft(row)||!sameDraftIdentity(row,action.getDraft()))return Promise.resolve(false)
 const result=Promise.resolve().then(async()=>{
  if(draftRevisions.get(ownerId)!==confirmedRevision||draftActions.get(ownerId)!==action||!sameDraftIdentity(row,action.getDraft()))return false
  return await action.discard!()
 }).catch(()=>false).finally(()=>{if(draftSaving.get(ownerId)===result){draftSaving.delete(ownerId);notifyCollectionDraftActions(ownerId,false)}})
 draftSaving.set(ownerId,result);notifyCollectionDraftActions(ownerId,false);return result
}
