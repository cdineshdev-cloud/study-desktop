/** Shared transient collection route and explicit manual-editor guard.
 * Never persisted as document data. */
import {get,chain,title,names,trashed,isCollection,collectionItemKind,collectionExtensions,collectionFilename,STICKY_LABEL,type Entry} from './store'
export const COLLECTION_NEW_ITEM='@new'
export type CollectionViewProps={id:string,childId?:string,onOpenChild:(id?:string)=>void,active?:boolean,onMinimize?:()=>void}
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
export function displayKindName(kind:Entry['type']){return kind==='deck'?'Terms File':kind==='stickies'?'Sticky File':names[kind]}
export function displayFileName(entry:Entry){
 return collectionFilename(title(entry),entry.type)
}
export function collectionInputName(name:string,kind:Entry['type']){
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
