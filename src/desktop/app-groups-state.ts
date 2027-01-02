import {currentSelection} from '../storage/library-pointer'
import {db,get,trashed,isCollection} from '../storage/store'
import {dropFilesIntoGroup,dropSystemIntoGroup,projectGroupMembership,createDesktopIconGroup,reorderGroupWithinParent} from './app-group-membership'

/** Deliberately local-only appearance metadata. Portable .dc preferences
 * use an exact-field contract; do not overload them or create fake entries. */
export const APP_GROUP_LIMIT=128,APP_GROUP_SHORTCUT_LIMIT=24
export const appGroupEvent='study-app-groups-change'
export type GroupShortcut=`system:${string}`|`file:${string}`
export type AppGroup={id:string;name:string;parentId:string;shortcuts:GroupShortcut[]}
const systemNames=new Set(['Settings','Trash','Shortcuts','Flowchart Documentation','Favourites','Pod'])
const plain=(x:unknown):x is Record<string,unknown>=>!!x&&Object.getPrototypeOf(x)===Object.prototype
const validShortcut=(x:unknown):x is GroupShortcut=>typeof x==='string'&&(x.startsWith('system:')&&systemNames.has(x.slice(7))||x.startsWith('file:')&&x.length>5&&x.length<=205&&!/[\u0000-\u001f]/.test(x))
const validName=(name:unknown):name is string=>typeof name==='string'&&name.trim()===name&&name.length>=1&&name.length<=64
const validId=(id:unknown):id is string=>typeof id==='string'&&/^[0-9a-f-]{36}$/.test(id)
export function appGroupScope(){const active=currentSelection().active.name;if(active!==db.name)throw Error('The active library changed. Reopen Study Desktop before editing App Groups.');return 'study.desktop.app-groups.v1:'+active}
export function readAppGroups(scope:string):AppGroup[]{
 const raw=localStorage.getItem(scope);if(raw===null)return []
 if(raw.length>1000000)throw Error('App Groups metadata is too large. No groups were changed.')
 const parsed:unknown=JSON.parse(raw)
 if(!plain(parsed)||parsed.version!==1||!Array.isArray(parsed.groups)||parsed.groups.length>APP_GROUP_LIMIT)throw Error('App Groups metadata is unreadable. No groups were changed.')
 const seen=new Set<string>()
 return parsed.groups.map((g:unknown)=>{
  if(!plain(g)||!validId(g.id)||seen.has(g.id)||!validName(g.name)||typeof g.parentId!=='string'||g.parentId.length>200||!Array.isArray(g.shortcuts)||g.shortcuts.length>APP_GROUP_SHORTCUT_LIMIT||!g.shortcuts.every(validShortcut)||new Set(g.shortcuts).size!==g.shortcuts.length)throw Error('App Groups metadata is unreadable. No groups were changed.')
  seen.add(g.id);return {id:g.id,name:g.name,parentId:g.parentId,shortcuts:[...g.shortcuts]}
 })
}
export function changeAppGroups(scope:string,edit:(groups:AppGroup[])=>AppGroup[]){
 if(appGroupScope()!==scope)throw Error('The active library changed. Reopen Study Desktop before editing App Groups.')
 const next=edit(readAppGroups(scope));if(next.length>APP_GROUP_LIMIT)throw Error(`Create up to ${APP_GROUP_LIMIT} App Groups on this device.`)
 for(const g of next)if(!validName(g.name)||!validId(g.id)||typeof g.parentId!=='string'||g.parentId.length>200||g.shortcuts.length>APP_GROUP_SHORTCUT_LIMIT||!g.shortcuts.every(validShortcut)||new Set(g.shortcuts).size!==g.shortcuts.length)throw Error('Invalid App Group. Nothing was changed.')
 localStorage.setItem(scope,JSON.stringify({version:1,groups:next}));window.dispatchEvent(new Event(appGroupEvent));return next
}

export function validGroupParent(id:string){return id===''||get(id)?.type==='folder'&&!trashed(id)}
export function groupFileParent(id:string){const row=get(id);return row&&row.type!=='card'&&!trashed(id)?row.parentId:undefined}
export function readGroupLayout(availableSystem:(name:string)=>boolean,scope=appGroupScope()){
 return projectGroupMembership(readAppGroups(scope),validGroupParent,groupFileParent,availableSystem)
}
export function reorderAppGroup(scope:string,id:string,direction:-1|1,availableSystem:(name:string)=>boolean){
 return changeAppGroups(scope,groups=>{
  const selected=groups.find(g=>g.id===id)
  if(!selected||!validGroupParent(selected.parentId))throw Error('This App Group is no longer available.')
  const next=reorderGroupWithinParent(groups,id,direction)
  const owners=projectGroupMembership(groups,validGroupParent,groupFileParent,availableSystem).owners
  const reordered=projectGroupMembership(next,validGroupParent,groupFileParent,availableSystem).owners
  // Older duplicate shortcut metadata uses first-owner projection. An order
  // change must never implicitly change which App Group owns an icon.
  if(owners.size!==reordered.size||[...owners].some(([key,owner])=>reordered.get(key)!==owner))throw Error('Resolve duplicate App Group shortcuts before changing their order.')
  return next
 })
}

export function moveFilesIntoAppGroup(parentId:string,groupId:string,ids:readonly string[]){
 if(!validGroupParent(parentId))throw Error('The folder is no longer available.')
 const scope=appGroupScope()
 return changeAppGroups(scope,groups=>dropFilesIntoGroup(groups,groupId,parentId,ids,groupFileParent,APP_GROUP_SHORTCUT_LIMIT))
}

export function moveSystemIntoAppGroup(parentId:string,groupId:string,systemName:string){
 if(!validGroupParent(parentId))throw Error('The folder is no longer available.')
 const scope=appGroupScope()
 return changeAppGroups(scope,groups=>dropSystemIntoGroup(groups,groupId,parentId,systemName,APP_GROUP_SHORTCUT_LIMIT))
}

export function autoGroupEligible(id:string){const row=get(id);return !!row&&row.parentId===''&&isCollection(row.type)&&!trashed(id)}
export function createAutoDesktopGroup(source:string,target:string){
 return changeAppGroups(appGroupScope(),groups=>createDesktopIconGroup(groups,crypto.randomUUID(),source,target,autoGroupEligible,APP_GROUP_LIMIT))
}
