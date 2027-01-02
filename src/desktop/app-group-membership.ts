/** Presentation-only membership. Never change or synthesize storage entries.
 * Old group references to another folder stay readable as links, but cannot
 * conceal a folder's own ancestors (or form cycles of inaccessible folders).
 */
import type {AppGroup,GroupShortcut} from './app-groups-state'
export type GroupProjection={groups:AppGroup[];owners:Map<GroupShortcut,string>}
export function projectGroupMembership(groups:AppGroup[],validParent:(id:string)=>boolean,fileParent:(id:string)=>string|undefined,availableSystem:(name:string)=>boolean):GroupProjection{
 const live=groups.filter(g=>validParent(g.parentId)),owners=new Map<GroupShortcut,string>()
 const isMember=(group:AppGroup,key:GroupShortcut)=>key.startsWith('system:')?availableSystem(key.slice(7)):fileParent(key.slice(5))===group.parentId
 for(const group of live)for(const key of group.shortcuts)if(isMember(group,key)&&!owners.has(key))owners.set(key,group.id)
 // Deterministic ownership for older duplicate references; metadata remains
 // untouched until a deliberate group edit. A removed parent restores icons.
 return {owners,groups:live.map(group=>({...group,shortcuts:group.shortcuts.filter(key=>!owners.has(key)||owners.get(key)===group.id)}))}
}
export function updateGroupMembership(groups:AppGroup[],next:AppGroup,affected:ReadonlySet<GroupShortcut>):AppGroup[]{
 const exists=groups.some(g=>g.id===next.id)
 // Explicitly selected/unselected membership transfers/detaches the icon.
 // Drop duplicate historical memberships only for these affected keys.
 const updated=groups.map(g=>g.id===next.id?next:{...g,shortcuts:g.shortcuts.filter(k=>!affected.has(k))})
 return exists?updated:[...updated,next]
}

/** Reorder only sibling groups. Leave group records, shortcut membership,
 * and the relative order of every other folder's groups unchanged. */
export function reorderGroupWithinParent(groups:AppGroup[],id:string,direction:-1|1){
 const index=groups.findIndex(g=>g.id===id)
 if(index<0)throw Error('This App Group is no longer available.')
 const parent=groups[index].parentId
 const siblings=groups.map((g,i)=>g.parentId===parent?i:-1).filter(i=>i>=0)
 const at=siblings.indexOf(index),target=siblings[at+direction]
 if(target===undefined)return groups
 const next=[...groups]
 ;[next[index],next[target]]=[next[target],next[index]]
 return next
}

/** Dropping direct children into an explicit App Group changes presentation
 * only. A foreign folder/invalid ID/capacity error rejects the whole drop. */
export function dropFilesIntoGroup(groups:AppGroup[],groupId:string,parentId:string,ids:readonly string[],fileParent:(id:string)=>string|undefined,limit:number){
 const group=groups.find(g=>g.id===groupId&&g.parentId===parentId)
 if(!group||!ids.length||new Set(ids).size!==ids.length||ids.some(id=>!id||fileParent(id)!==parentId))throw Error('Drop files from this folder into an available App Group.')
 const keys=ids.map(id=>`file:${id}` as const),shortcuts=[...new Set([...group.shortcuts,...keys])]
 if(shortcuts.length>limit)throw Error(`An App Group can hold up to ${limit} icons.`)
 return updateGroupMembership(groups,{...group,shortcuts},new Set(keys))
}

/** Dropping a system app icon onto an App Group moves it into that group
 *  (removing it from any prior group) without duplicating shortcuts. */
export function dropSystemIntoGroup(groups:AppGroup[],groupId:string,parentId:string,systemName:string,limit:number){
 const group=groups.find(g=>g.id===groupId&&g.parentId===parentId)
 if(!group||!systemName)throw Error('Drop an app icon into an available App Group.')
 const key=`system:${systemName}` as GroupShortcut
 const shortcuts=[...new Set([...group.shortcuts,key])]
 if(shortcuts.length>limit)throw Error(`An App Group can hold up to ${limit} icons.`)
 return updateGroupMembership(groups,{...group,shortcuts},new Set([key]))
}

export const APP_GROUP_HOVER_MS=450
export type GroupHover={target:string;since:number;ready:boolean}
export function groupHoverReady(hover:GroupHover|undefined,target:string|undefined,now:number){
 return !!hover?.ready&&hover.target===target&&now-hover.since>=APP_GROUP_HOVER_MS
}
/** Explicit two-icon, root-only group creation. No file moves, no drafts,
 * no changes to the portable backup. Detect live conflicts before saving. */
export function createDesktopIconGroup(groups:AppGroup[],id:string,source:string,target:string,eligible:(id:string)=>boolean,limit:number){
 if(!source||source===target||!eligible(source)||!eligible(target))throw Error('Choose two available desktop collection icons.')
 if(groups.length>=limit||groups.some(g=>g.id===id))throw Error('No more App Groups are available.')
 const keys=[`file:${source}`,`file:${target}`] as GroupShortcut[]
 if(groups.some(g=>g.parentId===''&&keys.some(k=>g.shortcuts.includes(k))))throw Error('An icon already belongs to another App Group.')
 const existing=new Set(groups.filter(g=>g.parentId==='').map(g=>g.name.normalize().toLocaleLowerCase()))
 let name='App Group',counter=2
 while(existing.has(name.normalize().toLocaleLowerCase()))name='App Group '+counter++
 return updateGroupMembership(groups,{id,name,parentId:'',shortcuts:keys},new Set(keys))
}
