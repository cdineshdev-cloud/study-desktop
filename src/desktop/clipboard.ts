import {db,get,trashed,transfer,flushWrites,topIds,validParent,assertWrite,toast} from '../storage/store'
import {selectionRaw,SELECTION_KEY} from '../storage/library-pointer'
import {createClipboardSession,type Clip} from './clipboard-session'

const key=()=>db.name+'|'+(selectionRaw()??'')
export const clipboard=createClipboardSession(key)
let copyAttempt=0
clipboard.subscribe(()=>window.dispatchEvent(new Event('study-clipboard')))
export function clearClipboard(){copyAttempt++;clipboard.clear()}
window.addEventListener('pagehide',clearClipboard)
window.addEventListener('study-library-replaced',clearClipboard)
window.addEventListener('storage',event=>{if(event.key===SELECTION_KEY||event.key===null)clipboard.resetIfLibraryChanged()})
export function copyFiles(ids:string[],cut=false){copyAttempt++;clipboard.resetIfLibraryChanged();if(ids.length>128)return false;const roots=topIds(ids);if(!roots.length||roots.some(id=>!get(id)||trashed(id)))return false;return clipboard.copyFiles(roots,cut)}
export function copyText(text:string){copyAttempt++;return clipboard.copyText(text)}
// A trusted native copy/cut bubbles through both the document and a rich
// editor's own handler. Record the physical clipboard event only once;
// separate explicit Copy gestures (even same text) are separate history rows.
const recordedNativeText=new WeakSet<Event>()
export function recordNativeClipboardText(event:Event,text:string){
 if(!event.isTrusted||!text||recordedNativeText.has(event)||event.target instanceof Element&&event.target.closest('[data-private],[data-sensitive],[data-clipboard-private],[hidden],[inert],[aria-hidden=true],input[type=password],input[type=file],input[type=hidden]'))return
 recordedNativeText.add(event)
 if(!copyText(text))toast('Text is too large for the temporary Study Clipboard.')
}

export async function copyImageRef(id:string,mime:(blob:Blob)=>Promise<string>){
 const request=++copyAttempt,identity=key();const a=await db.assets.get(id)
 if(!a||!/^image\/(png|jpeg|webp|gif|avif|bmp)$/.test(a.blob.type)||await mime(a.blob)!==a.blob.type)throw Error('Only an existing saved image can be copied. Save this draft first.')
 if(request!==copyAttempt||identity!==key())return false
 return clipboard.copyImage(id,a.name)
}
export async function pasteFiles(id:number,to:string,targetValid=()=>true){
 const c=clipboard.begin(id);let ok=false
 try{
  if(c.kind!=='files')throw Error('Choose a copied file.')
  const guard=()=>{clipboard.assertCurrent(c);assertWrite()
   if(!targetValid()||to&&(!get(to)||get(to)?.type!=='folder'||trashed(to)))throw Error('The destination changed. Open an available folder or Show desktop.')
   if(c.ids.some(x=>{const entry=get(x);return !entry||trashed(x)||!validParent(entry,to)}))throw Error('A copied source is unavailable or destination is invalid. Copy it again.')
  }
  // Do not call flushAll: this must never autosave an unrelated draft.
  await flushWrites();guard()
  const moved=await transfer([...c.ids],to,!c.cut,guard);ok=true;return moved
 }finally{clipboard.finish(c,ok)}
}
export type ManualPasteTarget={element:HTMLElement;accepts?:readonly ('text'|'image')[];label:()=>string;available:()=>boolean;insert:(clip:Extract<Clip,{kind:'text'}|{kind:'image'}>,assert:()=>void)=>Promise<boolean>}
const targets=new Map<HTMLElement,ManualPasteTarget>()
export const notifyClipboardTarget=()=>window.dispatchEvent(new Event('study-clipboard-target'))
export function registerManualPasteTarget(target:ManualPasteTarget){targets.set(target.element,target);notifyClipboardTarget();return()=>{if(targets.get(target.element)===target){targets.delete(target.element);notifyClipboardTarget()}}}
export function currentClipboardDialog(){return Array.from(document.querySelectorAll<HTMLDialogElement>('dialog[open]')).at(-1)}
export function currentPasteTarget(){
 const dialog=currentClipboardDialog(),win=dialog??document.querySelector('.window.active:not([hidden])');if(!win)return undefined
 const candidates=[...targets.values()].filter(t=>win.contains(t.element)&&t.element.isConnected&&!t.element.closest('[inert],[hidden],fieldset[disabled]')&&t.element.getClientRects().length>0&&t.available())
 return candidates.length===1?candidates[0]:undefined
}
export async function pasteIntoEditor(id:number,target:ManualPasteTarget){
 const c=clipboard.begin(id);let ok=false
 try{
  if(c.kind==='files')throw Error('Open a folder to paste files.')
  if(target.accepts&&!target.accepts.includes(c.kind))throw Error('This editor accepts text only.')
  const guard=()=>{clipboard.assertCurrent(c);assertWrite();if(currentPasteTarget()!==target)throw Error('The edit target changed. Select it again.')}
  guard();ok=await target.insert(c,guard);if(!ok)throw Error('Could not insert copied content.')
 }finally{clipboard.finish(c,ok)}
}
export function currentFileDestination(){
 if(currentClipboardDialog())return undefined
 const win=document.querySelector<HTMLElement>('.window.active:not([hidden])')
 if(!win){const desktop=document.getElementById('desktop');return desktop&&!desktop.closest('[inert]')?'':undefined}
 const id=win.dataset.entryId
 return id!==undefined&&(id===''||get(id)?.type==='folder'&&!trashed(id))?id:undefined
}
