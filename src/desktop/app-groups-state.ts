import {currentSelection} from '../storage/library-pointer'
import {db,get,trashed,isCollection} from '../storage/store'
import {dropFilesIntoGroup,dropSystemIntoGroup,projectGroupMembership,createDesktopIconGroup,reorderGroupWithinParent} from './app-group-membership'

/** App Groups metadata: persisted in localStorage AND mirrored into db.assets
 * under a reserved JSON asset ID so every .dc export/import and Google Drive
 * backup carries App Groups seamlessly without altering the v2 preferences contract. */
export const APP_GROUP_LIMIT=128,APP_GROUP_SHORTCUT_LIMIT=24
export const APP_GROUP_ASSET_ID='study-desktop-app-groups-v1'
export const DEFAULT_SYSTEM_GROUP_ID='00000000-0000-4000-8000-000000000001'
export const DEFAULT_SYSTEM_APPS=['Settings','Trash','Shortcuts','Flowchart Documentation','Favourites','Pod'] as const
export const appGroupEvent='study-app-groups-change'
export type GroupPos={x:number;y:number}
export type GroupShortcut=`system:${string}`|`file:${string}`
export type AppGroup={id:string;name:string;parentId:string;shortcuts:GroupShortcut[];pos?:GroupPos}
const systemNames=new Set<string>(DEFAULT_SYSTEM_APPS)
const plain=(x:unknown):x is Record<string,unknown>=>!!x&&Object.getPrototypeOf(x)===Object.prototype
const validShortcut=(x:unknown):x is GroupShortcut=>typeof x==='string'&&(x.startsWith('system:')&&systemNames.has(x.slice(7))||x.startsWith('file:')&&x.length>5&&x.length<=205&&!/[\u0000-\u001f]/.test(x))
const validName=(name:unknown):name is string=>typeof name==='string'&&name.trim()===name&&name.length>=1&&name.length<=64
const validId=(id:unknown):id is string=>typeof id==='string'&&/^[0-9a-f-]{36}$/.test(id)
const validPos=(p:unknown):p is GroupPos=>plain(p)&&typeof p.x==='number'&&Number.isFinite(p.x)&&typeof p.y==='number'&&Number.isFinite(p.y)

export function clampGroupPos(pos:GroupPos,w=82,h=96):GroupPos{
 const vw=typeof window!=='undefined'?window.innerWidth:1280
 const vh=typeof window!=='undefined'?window.innerHeight:800
 return {x:Math.round(Math.max(8,Math.min(Math.max(8,vw-w-8),pos.x))),y:Math.round(Math.max(10,Math.min(Math.max(10,vh-h-80),pos.y)))}
}

export function appGroupScope(){
 const active=currentSelection().active.name
 if(active!==db.name)throw Error('The active library changed. Reopen Study Desktop before editing App Groups.')
 return 'study.desktop.app-groups.v1:'+active
}

function defaultSystemGroup():AppGroup{
 return {
  id:DEFAULT_SYSTEM_GROUP_ID,
  name:'System',
  parentId:'',
  shortcuts:DEFAULT_SYSTEM_APPS.map(n=>`system:${n}` as GroupShortcut),
  pos:{x:14,y:14}
 }
}

function sanitizeGroups(rawGroups:unknown):AppGroup[]{
 if(!Array.isArray(rawGroups)||rawGroups.length>APP_GROUP_LIMIT)throw Error('App Groups data is unreadable. No groups were changed.')
 const seen=new Set<string>()
 return rawGroups.map((g:unknown)=>{
  if(!plain(g)||!validId(g.id)||seen.has(g.id)||!validName(g.name)||typeof g.parentId!=='string'||g.parentId.length>200||!Array.isArray(g.shortcuts)||g.shortcuts.length>APP_GROUP_SHORTCUT_LIMIT||!g.shortcuts.every(validShortcut)||new Set(g.shortcuts).size!==g.shortcuts.length)throw Error('App Groups data is unreadable. No groups were changed.')
  seen.add(g.id)
  const out:AppGroup={id:g.id,name:g.name,parentId:g.parentId,shortcuts:[...g.shortcuts]}
  if(validPos(g.pos))out.pos={x:Math.round(g.pos.x),y:Math.round(g.pos.y)}
  return out
 })
}

let mirrorTimer=0,mirrorGen=0
function mirrorToDbBackup(groups:AppGroup[]){
 mirrorGen++
 window.clearTimeout(mirrorTimer)
 const payload=JSON.stringify({version:1,groups})
 mirrorTimer=window.setTimeout(()=>{
  try{
   const blob=new Blob([payload],{type:'application/json'})
   void db.assets.put({id:APP_GROUP_ASSET_ID,name:'app-groups.json',blob}).catch(()=>{})
  }catch{/* best-effort backup mirror */}
 },120)
}

export async function hydrateAppGroupsFromBackup(scope=appGroupScope(),force=false):Promise<void>{
 try{
  if(!force&&localStorage.getItem(scope)!==null)return
  const genAtStart=mirrorGen
  const asset=await db.assets.get(APP_GROUP_ASSET_ID)
  if(!asset)return
  const raw=await asset.blob.text()
  if(raw.length>1000000)return
  const parsed:unknown=JSON.parse(raw)
  if(!plain(parsed)||parsed.version!==1)return
  const groups=sanitizeGroups(parsed.groups)
  if(genAtStart!==mirrorGen)return
  if(!force&&localStorage.getItem(scope)!==null)return
  if(force){window.clearTimeout(mirrorTimer);mirrorGen++}
  localStorage.setItem(scope,JSON.stringify({version:1,groups}))
  window.dispatchEvent(new Event(appGroupEvent))
 }catch{/* leave existing localStorage state intact on unreadable asset */}
}

export function ensureDefaultSystemGroup(scope:string):AppGroup[]{
 try{
  if(localStorage.getItem(scope)!==null)return readAppGroups(scope)
  const seeded=[defaultSystemGroup()]
  localStorage.setItem(scope,JSON.stringify({version:1,groups:seeded}))
  mirrorToDbBackup(seeded)
  return seeded
 }catch{
  return []
 }
}

export function readAppGroups(scope:string):AppGroup[]{
 const raw=localStorage.getItem(scope)
 if(raw===null)return []
 if(raw.length>1000000)throw Error('App Groups data is too large. No groups were changed.')
 const parsed:unknown=JSON.parse(raw)
 if(!plain(parsed)||parsed.version!==1)throw Error('App Groups data is unreadable. No groups were changed.')
 return sanitizeGroups(parsed.groups)
}

export function changeAppGroups(scope:string,edit:(groups:AppGroup[])=>AppGroup[]){
 if(appGroupScope()!==scope)throw Error('The active library changed. Reopen Study Desktop before editing App Groups.')
 const next=edit(readAppGroups(scope))
 if(next.length>APP_GROUP_LIMIT)throw Error(`Create up to ${APP_GROUP_LIMIT} App Groups.`)
 for(const g of next){
  if(!validName(g.name)||!validId(g.id)||typeof g.parentId!=='string'||g.parentId.length>200||g.shortcuts.length>APP_GROUP_SHORTCUT_LIMIT||!g.shortcuts.every(validShortcut)||new Set(g.shortcuts).size!==g.shortcuts.length)throw Error('Invalid App Group. Nothing was changed.')
 }
 localStorage.setItem(scope,JSON.stringify({version:1,groups:next}))
 mirrorToDbBackup(next)
 window.dispatchEvent(new Event(appGroupEvent))
 return next
}

export function moveAppGroupPosition(scope:string,id:string,pos:GroupPos){
 const clamped=clampGroupPos(pos)
 return changeAppGroups(scope,groups=>groups.map(g=>g.id===id?{...g,pos:clamped}:g))
}

export function removeItemFromAppGroup(scope:string,id:string,key:GroupShortcut){
 return changeAppGroups(scope,groups=>groups.map(g=>g.id===id?{...g,shortcuts:g.shortcuts.filter(k=>k!==key)}:g))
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
  if(owners.size!==reordered.size||[...owners].some(([key,owner])=>reordered.get(key)!==owner))throw Error('Resolve duplicate App Group items before changing their order.')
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
