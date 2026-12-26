/** Last-resort app context menu. Specialized Finder, Dock, card and
 * selection handlers always have first refusal on the bubbling event. */
import React,{useEffect,useLayoutEffect,useRef,useState} from 'react'
import {createPortal} from 'react-dom'
import type {Editor} from '@tiptap/core'
import {Clipboard,Copy,Scissors,Check,RotateCcw,Search,Plus,Download,Minus,Maximize2,X,ArrowLeft,Folder,Settings,BookOpen} from 'lucide-react'
import {clipboard,copyText} from './clipboard'
import {initialOverlayStyle,placeFixedOverlay} from './safe-area'
import {toast,get} from '../storage/store'
import {readableTextSelector,readableTextTarget,readableSelectionAtPoint,readWordAtPoint} from '../shared/readable-text'
import {createTouchSelectionTracker,nativeEditableTarget} from './native-touch-selection'

type Action={label:string;icon?:React.ReactNode;run:()=>unknown}
type Request={x:number;y:number;label:string;actions:Action[];anchor:HTMLElement;portal:HTMLElement;restore?:()=>boolean;touch?:boolean}
const textMenuSelector='.finder-menu[role=menu],.dock-context-menu,[role=menu].collection-card-context-menu'
const appMenuSelector=textMenuSelector+',.selection-terms-action'
const textFieldSelector='textarea,input:not([type]),input[type=text],input[type=search],input[type=url],input[type=tel]'
const editableSelector='input,textarea,select,[contenteditable=true],[role=textbox]'
const ownSurface=(target:Element)=>!!target.closest('#root,dialog[open]')||target===document.body||target===document.documentElement
const enabled=(el:HTMLElement)=>el.isConnected&&!el.closest('[hidden],[inert],fieldset[disabled]')&&!(el instanceof HTMLButtonElement&&el.disabled)&&getComputedStyle(el).display!=='none'&&getComputedStyle(el).visibility!=='hidden'&&el.getClientRects().length>0
const safeError=(error:unknown)=>toast(error instanceof Error?error.message:'Unable to complete that action.')
const pasteGuidance='Clipboard access unavailable. Use Ctrl+V or Command+V to paste.'
async function copySelected(text:string){
 if(!text)return false
 const inApp=copyText(text)
 try{if(!navigator.clipboard?.writeText)throw Error('Clipboard unavailable');await navigator.clipboard.writeText(text);toast('Copied');return true}catch{if(inApp){toast('Copied to temporary Study Clipboard');return true}toast('Clipboard unavailable. Select text and use Ctrl+C or Command+C.');return false}
}
async function pasteText(){
 // Only the explicitly clicked Paste command may read the OS clipboard.
 // Existing explicit Study Clipboard text is a safe fallback on denial.
 clipboard.resetIfLibraryChanged();const fallbackHistory=clipboard.snapshot()
 try{if(navigator.clipboard?.readText){const text=await navigator.clipboard.readText();if(text)return text;toast('Clipboard is empty.');return undefined}}catch{/* browser permission denied */}
 clipboard.resetIfLibraryChanged()
 if(clipboard.snapshot()!==fallbackHistory){toast('Study Clipboard changed. Paste again.');return undefined}
 const old=fallbackHistory.find(c=>c.kind==='text')
 if(old?.kind==='text'){toast('Pasting from Study Clipboard. Use Ctrl+V or Command+V for the system clipboard.');return old.text}
 toast(pasteGuidance);return undefined
}
const guardPaste=(text:string)=>{if(text.length>65536){toast('Clipboard text is large. Use Ctrl+V or Command+V for this paste.');return false}return true}
// Bind an asynchronous clipboard request to its actual interaction. Equality
// of a value/range alone is not enough if a user moves away and back.
const pendingClipboard=new WeakMap<HTMLElement,object>()
function watchClipboardInteraction(element:HTMLElement){
 const token={};pendingClipboard.set(element,token);let valid=true
 const invalidate=()=>{valid=false}
 const hidden=()=>{if(document.visibilityState==='hidden')invalidate()}
 const events=['pointerdown','keydown','focusin','input'] as const
 for(const event of events)document.addEventListener(event,invalidate,true)
 window.addEventListener('blur',invalidate);window.addEventListener('pagehide',invalidate);document.addEventListener('visibilitychange',hidden)
 // Plain fields do not have a ProseMirror transaction identity. Fence actual
 // range changes, including A-to-B-to-A, without treating a duplicate late
 // notification of the restored original selection as a new interaction.
 const field=element instanceof HTMLInputElement||element instanceof HTMLTextAreaElement?element:undefined
 const start=field?.selectionStart,end=field?.selectionEnd,direction=field?.selectionDirection
 const changedRange=()=>{if(field&&(field.selectionStart!==start||field.selectionEnd!==end||field.selectionDirection!==direction))invalidate()}
 if(field){field.addEventListener('select',changedRange);field.addEventListener('selectionchange',changedRange);document.addEventListener('selectionchange',changedRange)}
 return {valid:()=>valid&&pendingClipboard.get(element)===token,dispose:()=>{
  for(const event of events)document.removeEventListener(event,invalidate,true)
  window.removeEventListener('blur',invalidate);window.removeEventListener('pagehide',invalidate);document.removeEventListener('visibilitychange',hidden)
  if(field){field.removeEventListener('select',changedRange);field.removeEventListener('selectionchange',changedRange);document.removeEventListener('selectionchange',changedRange)}
  if(pendingClipboard.get(element)===token)pendingClipboard.delete(element)
 }}
}


function selectedWord(text:string){
 const word=text.trim()
 // The service contract supports English and Tamil; never send a block of
 // notes, mixed-script text, or personal identifiers as a dictionary query.
 const english=/^[A-Za-z]+(?:[-'’][A-Za-z]+)*$/
 const tamil=/^[\p{Script_Extensions=Tamil}]+(?:[-'’][\p{Script_Extensions=Tamil}]+)*$/u
 const pieces=word.split(/\s+/u)
 return word.length>0&&word.length<=80&&pieces.length<=5&&(pieces.every(p=>english.test(p))||pieces.every(p=>tamil.test(p)))?pieces.join(' '):undefined
}
function meaningAction(text:string,anchor:HTMLElement,restore:()=>boolean,stillSelected:()=>boolean,revision?:()=>unknown):Action|undefined{
 const word=selectedWord(text)
 if(!word||anchor.closest('.selection-dictionary'))return undefined
 return {label:'Meaning / Dictionary',icon:<BookOpen/>,run:async()=>{
  if(!restore())return
  const task=watchClipboardInteraction(anchor),identity=revision?.()
  try{const dictionary=await import('../shared/selection-dictionary-dialog');if(!task.valid()||revision&&revision()!==identity||!stillSelected())throw Error('The text selection changed. Choose the word again.');dictionary.openSelectionDictionary(word)}
  finally{task.dispose()}
 }}
}
function addTermsAction(anchor:HTMLElement,text:string,restore:()=>boolean):Action|undefined{
 const win=anchor.closest<HTMLElement>('.window.active:not([hidden])[data-entry-id]'),row=win&&get(win.dataset.entryId||'')
 if(!row||!['notes','concepts','note','concept'].includes(row.type))return undefined
 return {label:'Add to Terms',icon:<Plus/>,run:()=>{if(restore())window.dispatchEvent(new CustomEvent('study-add-selected-term',{detail:{anchor,text}}))}}
}
function fieldActions(field:HTMLInputElement|HTMLTextAreaElement):{actions:Action[],restore:()=>boolean}|undefined{
 if(field.disabled||field.closest('fieldset[disabled],[inert],[hidden]')||field.selectionStart===null||field.selectionEnd===null)return undefined
 const value=field.value,start=field.selectionStart,end=field.selectionEnd,direction=field.selectionDirection
 const selected=value.slice(start,end)
 const available=()=>field.isConnected&&!field.disabled&&field.value===value&&!field.closest('[hidden],[inert],fieldset[disabled]')
 const restore=()=>{if(!available())return false;field.focus({preventScroll:true});field.setSelectionRange(start,end,direction??'none');return true}
 const stillSelected=()=>available()&&document.activeElement===field&&field.selectionStart===start&&field.selectionEnd===end
 const replace=(text:string)=>{
  // Permission/OS clipboard completion may arrive after the user moved
  // focus or caret to another field/window. Never restore a stale target
  // after that asynchronous boundary or raise its floating window.
  if(field.readOnly||!stillSelected())throw Error(text?'The field or selection changed. Paste again.':'Copied, but the selection changed. Nothing was cut.')
  const next=value.slice(0,start)+text+value.slice(end)
  if(field.maxLength>=0&&next.length>field.maxLength)throw Error('The pasted text exceeds this field’s length limit.')
  const proto=field instanceof HTMLTextAreaElement?HTMLTextAreaElement.prototype:HTMLInputElement.prototype
  Object.getOwnPropertyDescriptor(proto,'value')?.set?.call(field,next)
  field.setSelectionRange(start+text.length,start+text.length)
  // Notify React controlled fields instead of changing only the DOM.
  field.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:text?'insertFromPaste':'deleteByCut',data:text||null}))
 }
 const actions:Action[]=[]
 if(selected){actions.push({label:'Copy',icon:<Copy/>,run:()=>{if(restore())return copySelected(selected)}})
  if(!field.readOnly)actions.push({label:'Cut',icon:<Scissors/>,run:async()=>{
   if(!restore())return;const task=watchClipboardInteraction(field)
   try{if(await copySelected(selected)){if(!task.valid())throw Error('Copied, but the selection changed. Nothing was cut.');replace('')}}finally{task.dispose()}
  }})}
 if(!field.readOnly)actions.push({label:'Paste',icon:<Clipboard/>,run:async()=>{
  if(!restore())return;const task=watchClipboardInteraction(field)
  try{const text=await pasteText();if(text!==undefined&&guardPaste(text)){if(!task.valid())throw Error('The field or selection changed. Paste again.');replace(text)}}finally{task.dispose()}
 }})
 const meaning=meaningAction(selected,field,restore,stillSelected);if(meaning)actions.push(meaning)
 const addTerm=selected&&addTermsAction(field,selected,restore);if(addTerm)actions.push(addTerm)
 actions.push({label:'Select All',icon:<Check/>,run:()=>{if(field.isConnected){field.focus({preventScroll:true});field.select()}}})
 return {actions,restore}
}
function richActions(element:HTMLElement):{actions:Action[],restore:()=>boolean}|undefined{
 const editor=(element as HTMLElement&{editor?:Editor}).editor
 if(!editor||editor.isDestroyed||!editor.isEditable||element.closest('[inert],[hidden],fieldset[disabled],[contenteditable=false]'))return undefined
 const {doc,selection}=editor.state
 let from=selection.from,to=selection.to
 // Use the live scoped DOM range when available, without importing the
 // ProseMirror runtime into the startup desktop shell. A touch selection can
 // be newer than the editor's last selection notification.
 const native=element.ownerDocument.getSelection()
 const owns=(n:Node|null)=>!!n&&element.contains(n)&&!(n instanceof Element?n:n.parentElement)?.closest('[contenteditable=false]')
 if(native&&!native.isCollapsed&&owns(native.anchorNode)&&owns(native.focusNode))try{
  const anchor=editor.view.posAtDOM(native.anchorNode!,native.anchorOffset),head=editor.view.posAtDOM(native.focusNode!,native.focusOffset)
  if(doc.resolve(anchor).parent.inlineContent&&doc.resolve(head).parent.inlineContent){from=Math.min(anchor,head);to=Math.max(anchor,head)}
 }catch{/* Retain the editor's safe current selection. */}
 const node=from===selection.from&&to===selection.to?(selection as unknown as {node?:unknown}).node:undefined
 const selected=node?'':doc.textBetween(from,to,'\n')
 const live=()=>element.isConnected&&!editor.isDestroyed&&editor.isEditable&&!element.closest('[hidden],[inert],fieldset[disabled]')&&editor.state.doc===doc
 let restoredFrom=from,restoredTo=to
 const restore=()=>{if(!live())return false;editor.view.focus();if(!node)editor.commands.setTextSelection({from,to})
  // ProseMirror can normalize a whole-document AllSelection into valid
  // text endpoints when restoring focus. Fence the actual applied range.
  restoredFrom=editor.state.selection.from;restoredTo=editor.state.selection.to;return true
 }
 const stillSelected=()=>live()&&editor.view.hasFocus()&&!('node' in editor.state.selection)&&editor.state.selection.from===restoredFrom&&editor.state.selection.to===restoredTo
 const actions:Action[]=[]
 if(selected)actions.push({label:'Copy',icon:<Copy/>,run:()=>{if(restore())return copySelected(selected)}},{label:'Cut',icon:<Scissors/>,run:async()=>{
  if(!restore())return;const task=watchClipboardInteraction(element),state=editor.state
  try{if(await copySelected(selected)){if(!task.valid()||editor.state!==state||!stillSelected())throw Error('Copied, but the selection changed. Nothing was cut.');editor.commands.deleteSelection()}}finally{task.dispose()}
 }})
 if(!node)actions.push({label:'Paste',icon:<Clipboard/>,run:async()=>{
  if(!restore())return;const task=watchClipboardInteraction(element),state=editor.state
  try{
   const text=await pasteText();if(text===undefined||!guardPaste(text))return
   if(!task.valid()||editor.state!==state||!stillSelected())throw Error('The editor or selection changed. Paste again.')
   const lines=text.split(/\r\n?|\n/),content=lines.length===1?{type:'text',text}:lines.map(line=>({type:'paragraph',content:line?[{type:'text',text:line}]:[]}))
   if(!editor.commands.insertContentAt({from:restoredFrom,to:restoredTo},content))throw Error('Could not paste text into this editor.')
  }finally{task.dispose()}
 }})
 const meaning=meaningAction(selected,element,restore,stillSelected,()=>editor.state);if(meaning)actions.push(meaning)
 const addTerm=selected&&addTermsAction(element,selected,restore);if(addTerm)actions.push(addTerm)
 actions.push({label:'Select All',icon:<Check/>,run:()=>{if(live()){editor.view.focus();editor.commands.selectAll()}}})
 if(editor.can().undo())actions.push({label:'Undo',icon:<RotateCcw/>,run:()=>{if(restore())editor.commands.undo()}})
 return {actions,restore}
}
function readingSelection(scope:HTMLElement){
 const s=window.getSelection()
 if(!s||s.isCollapsed||!s.rangeCount||!scope.contains(s.anchorNode)||!scope.contains(s.focusNode)||!readableTextTarget(s.anchorNode)||!readableTextTarget(s.focusNode))return null
 const text=s.toString(),range=s.getRangeAt(0).cloneRange()
 const privateNodes='[data-private],[data-sensitive],[data-clipboard-private],[hidden],[inert],[aria-hidden=true],button,input,textarea,select,[role=button]'
 const safe=()=>scope.isConnected&&range.startContainer.isConnected&&range.endContainer.isConnected&&scope.contains(range.startContainer)&&scope.contains(range.endContainer)&&range.toString()===text&&readableTextTarget(range.startContainer)&&readableTextTarget(range.endContainer)&&Array.from(scope.querySelectorAll(privateNodes)).every(el=>!range.intersectsNode(el))
 if(!text||!safe())return null
 const restore=()=>{if(!safe())return false;const selected=window.getSelection();selected?.removeAllRanges();selected?.addRange(range);return selected?.toString()===text}
 const stillSelected=()=>{const selected=window.getSelection();return safe()&&!!selected?.rangeCount&&selected.toString()===text&&selected.getRangeAt(0).startContainer===range.startContainer&&selected.getRangeAt(0).startOffset===range.startOffset&&selected.getRangeAt(0).endContainer===range.endContainer&&selected.getRangeAt(0).endOffset===range.endOffset}
 const anchor=range.startContainer instanceof HTMLElement?range.startContainer:range.startContainer.parentElement
 const actions:Action[]=[{label:'Copy',icon:<Copy/>,run:()=>{if(restore())return copySelected(text)}}]
 if(anchor){const meaning=meaningAction(text,anchor,restore,stillSelected);if(meaning)actions.push(meaning);const add=addTermsAction(anchor,text,restore);if(add)actions.push(add)}
 return {restore,actions}
}
function command(scope:HTMLElement,labels:string[],icon?:React.ReactNode,label?:string):Action|undefined{
 const list=Array.from(scope.querySelectorAll<HTMLButtonElement>('button'))
 for(const name of labels){const button=list.find(b=>(b.getAttribute('aria-label')||b.textContent?.trim())===name&&enabled(b));if(button)return {label:label??name,icon,run:()=>{if(enabled(button)){button.focus({preventScroll:true});button.click()}else toast('This action is no longer available.')}}}
 return undefined
}
function relevantActions(scope:HTMLElement,target:HTMLElement):Action[]{
 const result:Action[]=[]
 const add=(a?:Action)=>{if(a&&!result.some(x=>x.label===a.label))result.push(a)}
 const win=scope.matches('.window')?scope:undefined,header=win&&Array.from(win.children).find(el=>el.tagName==='HEADER') as HTMLElement|undefined
 if(header&&(header.contains(target)||target===win)){
  add(command(header,['Back'],<ArrowLeft/>));add(command(header,['Minimize window'],<Minus/>));add(command(header,['Maximize / restore window'],<Maximize2/>));add(command(header,['Close window'],<X/>));return result
 }
 // Select actual visible controls from the originating collection/window.
 const actualButton=target.closest<HTMLButtonElement>('button')
 if(actualButton&&scope.contains(actualButton)&&enabled(actualButton)){
  const name=actualButton.getAttribute('aria-label')||actualButton.textContent?.trim();if(name)add({label:name,run:()=>{if(enabled(actualButton)){actualButton.focus({preventScroll:true});actualButton.click()}}})
 }
 if(win){
  const search=Array.from(win.querySelectorAll<HTMLInputElement>('.study-collection-search>input')).find(enabled)
  if(search)add({label:search.getAttribute('aria-label')||'Search',icon:<Search/>,run:()=>{if(enabled(search))search.focus({preventScroll:true})}})
  else {const trigger=Array.from(win.querySelectorAll<HTMLButtonElement>('.study-collection-search>button[aria-expanded=false]')).find(enabled);if(trigger)add({label:'Search',icon:<Search/>,run:()=>{if(enabled(trigger)){trigger.focus({preventScroll:true});trigger.click()}}})}
  add(command(win,['Add term','New note','Add concept','Create flowchart','Add sticky','Create item','Create an item'],<Plus/>))
  add(command(win,['Folder actions'],<Folder/>))
  add(command(win,['Export','Export collection','Export PDF','Export PNG'],<Download/>))
  add(command(win,['Flowchart Documentation']))
  if(header)add(command(header,['Minimize window'],<Minus/>))
 }else if(scope.matches('dialog[open]')){
  add(command(scope,['Close dialog','Close term editor'],<X/>));add(command(scope,['Cancel','Cancel sticky','Cancel flowchart edit']))
 }else{
  add(command(scope,['Settings'],<Settings/>));add(command(scope,['Show open windows'],<Folder/>));add(command(scope,['Show desktop'],<Folder/>))
 }
 return result.slice(0,7)
}
function selectRequest(target:HTMLElement,x:number,y:number,touch=false):Request|undefined{
 const dialog=target.closest<HTMLDialogElement>('dialog[open]'),win=target.closest<HTMLElement>('.window:not([hidden])')
 const scope=dialog??win??document.getElementById('root')??document.body
 if(!scope||target.closest('[hidden],[inert],[data-private],[data-sensitive],[data-clipboard-private],input[autocomplete*="password" i],input[autocomplete*="one-time-code" i],input[autocomplete*="cc-number" i],input[autocomplete*="cc-csc" i],input[autocomplete*="cc-exp" i]'))return undefined
 const base={x,y,anchor:target,portal:dialog??document.body,touch}
 const field=target.closest<HTMLInputElement|HTMLTextAreaElement>(textFieldSelector)
 if(field){const text=fieldActions(field);if(text)return {...base,anchor:field,label:'Text actions',...text}}
 const rich=target.closest<HTMLElement>('.tiptap[contenteditable=true]')
 if(rich){const text=richActions(rich);if(text)return {...base,anchor:rich,label:'Editor actions',...text}}
 // Never expose password values or arbitrary native control contents.
 if(target.closest('input[type=password],input[type=file],input[type=number],select'))return undefined
 // Learning readers are immutable: show only scoped text actions, never
 // unrelated file/delete/window commands when the target is readable text.
 if(readableTextTarget(target)){
  const selected=readingSelection(scope)
  return selected?{...base,label:'Selected text',...selected}:undefined
 }
 const actions=relevantActions(scope,target)
 if(!actions.length)return undefined
 return {...base,label:scope.matches('.window')?'Window actions':'Study Desktop actions',actions}
}

type TextChip={target:HTMLElement;portal:HTMLElement}
function nativeTextSelection(){
 const active=document.activeElement
 if((active instanceof HTMLInputElement||active instanceof HTMLTextAreaElement)&&nativeEditableTarget(active)&&!active.closest('[data-private],[data-sensitive],[data-clipboard-private],[hidden],[inert]')){
  const start=active.selectionStart,end=active.selectionEnd
  if(start!==null&&end!==null&&start!==end&&active.closest('.window.active:not([hidden]),dialog[open]'))return {target:active,rect:active.getBoundingClientRect()}
 }
 const selected=window.getSelection()
 if(!selected||selected.isCollapsed||!selected.rangeCount||!selected.toString())return null
 const anchor=selected.anchorNode instanceof HTMLElement?selected.anchorNode:selected.anchorNode?.parentElement
 const focus=selected.focusNode instanceof HTMLElement?selected.focusNode:selected.focusNode?.parentElement
 if(!anchor||!focus)return null
 const editor=nativeEditableTarget(anchor),scope=anchor.closest<HTMLElement>('dialog[open],.window.active:not([hidden])')
 if(!scope||!scope.contains(focus)||anchor.closest('[data-private],[data-sensitive],[data-clipboard-private],[hidden],[inert]'))return null
 if(editor&&editor===nativeEditableTarget(focus)&&editor instanceof HTMLElement)return {target:editor,rect:selected.getRangeAt(0).getBoundingClientRect?.()??anchor.getBoundingClientRect()}
 if(readableTextTarget(anchor)&&readableTextTarget(focus)&&readingSelection(scope))return {target:anchor,rect:selected.getRangeAt(0).getBoundingClientRect?.()??anchor.getBoundingClientRect()}
 return null
}
// Mobile text actions live in existing document chrome, not over text or
// native selection handles. The title flexes/truncates while the action is
// visible, so dense documents retain the same explicit Meaning entry without
// scanning the document or competing with the user's reading/editing range.
function locateTextChip():TextChip|null{
 const selected=nativeTextSelection();if(!selected||selected.rect.width<=0||selected.rect.height<=0)return null
 const {target}=selected,scope=target.closest<HTMLElement>('dialog[open],.window.active:not([hidden])')
 if(!scope)return null
 const portal=scope.querySelector<HTMLElement>(':scope>header,:scope>form>.term-editor-header,:scope>.operation-dialog-header,:scope>form>.row.justify-between')
 return portal&&enabled(portal)?{target,portal}:null
}

export default function AppContextFallback(){
 const [request,setRequest]=useState<Request|null>(null),current=useRef<Request|null>(null),menu=useRef<HTMLDivElement>(null),shield=useRef<HTMLDivElement>(null),dismissArmed=useRef(false)
 const [chip,setChip]=useState<TextChip|null>(null)
 const hold=useRef<{id:number,x:number,y:number,timer:number}|null>(null),trailing=useRef(0)
 const clearHold=()=>{if(hold.current){window.clearTimeout(hold.current.timer);hold.current=null}}
 // A dismissed menu owns only its own focus restoration. A later trusted
 // gesture or menu must not be overwritten by a deferred old field/caret.
 const focusGeneration=useRef(0),pendingRestore=useRef<{request:Request;previous:Element|null;generation:number}|null>(null)
 const invalidateFocusRestore=()=>{focusGeneration.current++;pendingRestore.current=null}
 const close=(restore:boolean)=>{const old=current.current;invalidateFocusRestore();pendingRestore.current=restore&&old?{request:old,previous:document.activeElement,generation:focusGeneration.current}:null;current.current=null;setRequest(null)}
 const show=(next:Request)=>{setChip(null);invalidateFocusRestore();dismissArmed.current=false;current.current=next;setRequest(next)}
 useLayoutEffect(()=>{
  if(request)return
  const pending=pendingRestore.current;pendingRestore.current=null
  if(!pending||current.current||pending.generation!==focusGeneration.current)return
  const active=document.activeElement,old=pending.request
  // Removing the menu normally leaves focus at body. Do not steal a newer
  // connected focus owner, even if it was set without a pointer event.
  if(active&&active!==document.body&&active!==document.documentElement&&active!==pending.previous&&active.isConnected)return
  if(!old.anchor.isConnected||old.anchor.closest('[hidden],[inert]'))return
  if(old.restore?.())return
  const target=old.anchor.closest<HTMLElement>('button,input,textarea,select,[tabindex],[contenteditable=true]')??old.anchor.closest('.window')?.querySelector<HTMLElement>(':scope > header')??old.anchor
  target.focus({preventScroll:true})
 },[request])
 const desktopContext=(target:HTMLElement,x:number,y:number)=>{
  if(target.closest('#desktop')&&!target.closest('button,input,textarea,select')&&(!target.closest('#files')||target===document.getElementById('files'))){
   const files=document.getElementById('files');if(files){files.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,button:2,clientX:x,clientY:y}));return true}
  }
  return false
 }
 useEffect(()=>{
  // Chromium can synthesize a mouse contextmenu during a rapid ordinary
  // touch tap (e.g. selection of a dialog button's text). Its pointerType
  // may be "mouse" even though no mouse press occurred. Opening a menu
  // then steals focus and retargets the pending activation click.
  const activationControl='button,a[href],[role=button],input[type=button],input[type=submit],input[type=reset]'
  const nativeTouch=createTouchSelectionTracker(target=>{
   const element=target instanceof Element?target:target instanceof Node?target.parentElement:null
   return element&&readableTextTarget(element)?element.closest(readableTextSelector):null
  })
  let chipFrame=0
  const scheduleChip=()=>{cancelAnimationFrame(chipFrame);chipFrame=requestAnimationFrame(()=>{chipFrame=0;setChip(old=>{const next=(nativeTouch.nativeEditorSelection()||window.matchMedia?.('(pointer:fine)').matches)&&!current.current&&!document.querySelector(textMenuSelector)?locateTextChip():null;return old?.target===next?.target&&old?.portal===next?.portal?old:next})})}

  let touchActivation:{id:number;control:Element;start:number;end?:number}|undefined
  let readHold:{id:number;target:HTMLElement;x:number;y:number;start:number;epoch:number}|undefined,readTimer=0,epoch=0
  const clearReadHold=()=>{epoch++;readHold=undefined;if(readTimer){window.clearTimeout(readTimer);readTimer=0}}
  const trackPointer=(e:PointerEvent)=>{
   if(!e.isTrusted)return
   invalidateFocusRestore()
   nativeTouch.pointerDown(e)
   const control=e.pointerType==='touch'&&e.isPrimary!==false&&e.button===0&&e.target instanceof Element?e.target.closest(activationControl):null
   touchActivation=control?{id:e.pointerId,control,start:performance.now()}:undefined
  }
  const trackEnd=(e:PointerEvent)=>{nativeTouch.pointerEnd(e);if(touchActivation?.id===e.pointerId)touchActivation.end=performance.now()}
  const trackKeyboard=(e:KeyboardEvent)=>{if(e.isTrusted)invalidateFocusRestore();touchActivation=undefined;nativeTouch.keyboard(e)}
  const accidentalTouchContext=(e:MouseEvent,target:Element)=>{
   const touch=touchActivation,now=performance.now()
   // A stationary App Group long-press opens its own modal on pointerup.
   // Some Chromium builds then deliver the same gesture's contextmenu to
   // the new dialog (not the original tile). No fresh pointerdown or key
   // has occurred, so it is still the tile's gesture, not editor actions.
   if(touch?.end!==undefined&&now-touch.end<800&&touch.control.closest('.app-group-tile')&&document.querySelector('dialog.app-group-popover[open]'))return true
   return !!(e.isTrusted&&touch&&touch.control===target.closest(activationControl)&&((touch.end??now)-touch.start)<350&&now-(touch.end??now)<800)
  }
  const handledMenu=(text=false)=>!!document.querySelector(text?textMenuSelector:appMenuSelector)
  const route=(target:HTMLElement,x:number,y:number,touch=false)=>{if(current.current)close(false);const text=readableTextTarget(target)||!!nativeEditableTarget(target);if(handledMenu(text))return;if(!text&&desktopContext(target,x,y))return;const next=selectRequest(target,x,y,touch);if(next)show(next)}
  const context=(e:MouseEvent)=>{
   if(e.defaultPrevented||!(e.target instanceof HTMLElement||e.target instanceof SVGElement)||!ownSurface(e.target))return
   const target=e.target instanceof HTMLElement?e.target:e.target.closest<HTMLElement>('button,[role=button]')??e.target.parentElement;if(!target)return
   if(nativeTouch.nativeContext(e,target)){clearHold();clearReadHold();if(current.current)close(false);scheduleChip();return}
   // Always preserve the browser's native Copy / Cut / Paste / Select All menu
   // inside editable controls, readable text, or whenever any text is selected.
   const activeSel=window.getSelection()
   const hasActiveSel=!!(activeSel&&!activeSel.isCollapsed&&activeSel.toString().trim())
   if(nativeEditableTarget(target)||readableTextTarget(target)||hasActiveSel){
    clearHold();clearReadHold();if(current.current)close(false);return
   }
   clearHold();if(accidentalTouchContext(e,target)||performance.now()<trailing.current||handledMenu(false)){e.preventDefault();return}
   const isTouch=(e as PointerEvent).pointerType==='touch'
   if(current.current)close(false)
   if(desktopContext(target,e.clientX,e.clientY)){e.preventDefault();return}
   const next=selectRequest(target,e.clientX,e.clientY,isTouch)
   if(next){e.preventDefault();show(next)}
  }
  // A keyboard shortcut may land on a focusable card around the selected
  // words. Give that exact selection priority over the card's file actions.
  const selectedKeys=(e:KeyboardEvent)=>{
   if(e.defaultPrevented||current.current||!(e.target instanceof HTMLElement)||!ownSurface(e.target)||!(e.key==='ContextMenu'||e.shiftKey&&e.key==='F10'))return
   if(handledMenu(true))return
   // Inline Rename and some modal forms stop bubbling key events.
   if(nativeEditableTarget(e.target)){
    const rect=e.target.getBoundingClientRect(),next=selectRequest(e.target,rect.left,rect.bottom)
    if(next&&(next.label==='Text actions'||next.label==='Editor actions')){e.preventDefault();e.stopPropagation();show(next)}
    return
   }
   const selected=nativeTextSelection()
   if(!selected||!readableTextTarget(selected.target)||!e.target.contains(selected.target))return
   const next=selectRequest(selected.target,selected.rect.left,selected.rect.bottom)
   if(!next)return
   e.preventDefault();e.stopPropagation();show(next)
  }
  const keys=(e:KeyboardEvent)=>{
   if(current.current&&e.key==='Escape'&&!e.defaultPrevented){e.preventDefault();e.stopPropagation();close(true);return}
   if(e.defaultPrevented||e.key!=='ContextMenu'&&!(e.shiftKey&&e.key==='F10')||!(e.target instanceof HTMLElement)||!ownSurface(e.target))return
   const target=(e.target===document.body||e.target===document.documentElement)?nativeTextSelection()?.target??e.target:e.target
   const text=readableTextTarget(target)||!!nativeEditableTarget(target)
   if(handledMenu(text))return
   e.preventDefault();const r=target.getBoundingClientRect();route(target,r.left,r.bottom)
  }
  const down=(e:PointerEvent)=>{
   trailing.current=0;clearHold();clearReadHold()
   if(e.isTrusted&&e.pointerType==='touch'&&e.button===0&&e.isPrimary!==false&&e.target instanceof HTMLElement&&ownSurface(e.target)&&readableTextTarget(e.target)&&!e.target.closest('a[href]')&&!handledMenu()){readHold={id:e.pointerId,target:e.target,x:e.clientX,y:e.clientY,start:performance.now(),epoch};return}
   if(e.pointerType!=='touch'||e.button!==0||e.isPrimary===false||!(e.target instanceof HTMLElement)||!ownSurface(e.target)||handledMenu()||readableTextTarget(e.target))return
   // Existing app-specific long-press handlers own their surfaces. Editable
   // areas keep browser touch selection/caret gestures (no synthetic timer).
   if(nativeEditableTarget(e.target)||e.target.closest(editableSelector+',a,button,[role=button],#files,.finder-item,.finder-grid,.finder-list,.dock-window,.notes-card,.term-card,.collection-concept-card,.collection-flow-card,.sticky-collection-paper,.selection-terms-action'))return
   const target=e.target,x=e.clientX,y=e.clientY,id=e.pointerId
   hold.current={id,x,y,timer:window.setTimeout(()=>{if(hold.current?.id!==id||!target.isConnected||handledMenu())return;hold.current=null;trailing.current=performance.now()+1000;route(target,x,y,true)},550)}
  }
  const move=(e:PointerEvent)=>{const h=hold.current;if(h?.id===e.pointerId&&Math.hypot(e.clientX-h.x,e.clientY-h.y)>10)clearHold();if(readHold?.id===e.pointerId&&Math.hypot(e.clientX-readHold.x,e.clientY-readHold.y)>10)clearReadHold()}
  const cancel=()=>{clearHold();clearReadHold()}
  const up=(e:PointerEvent)=>{
   clearHold();const h=readHold;readHold=undefined
   if(!h||h.id!==e.pointerId||!e.isTrusted||performance.now()-h.start<600||Math.hypot(e.clientX-h.x,e.clientY-h.y)>10||readableSelectionAtPoint(h.x,h.y))return
   // The compatibility click may be retargeted to a nearby control (e.g.
   // Flowchart <summary>) before the delayed native-selection check. This
   // same held gesture must not close or activate it. A fresh press resets.
   trailing.current=performance.now()+1000
   // Do not interfere with native selection/context handles. Only a browser
   // that completed the trusted hold with neither gets this explicit copy menu.
   readTimer=window.setTimeout(()=>{
    readTimer=0
    if(epoch!==h.epoch||!h.target.isConnected||readableSelectionAtPoint(h.x,h.y)||handledMenu()||!readableTextTarget(h.target))return
    const hit=document.elementFromPoint(h.x,h.y);if(!hit||!h.target.contains(hit))return
    const result=readWordAtPoint(h.target,h.x,h.y);if(!result)return
    const {range,word,block,blockText}=result,portal=h.target.closest<HTMLDialogElement>('dialog[open]')??document.body
    const restore=()=>{if(!range.startContainer.isConnected||!readableTextTarget(range.startContainer))return false;const selection=window.getSelection();if(!selection)return false;selection.removeAllRanges();selection.addRange(range);return selection.toString()===word}
    if(!restore())return
    const actions:Action[]=[{label:'Copy',icon:<Copy/>,run:()=>{if(restore())return copySelected(word)}}]
    const still=()=>{const selected=window.getSelection(),currentRange=selected?.rangeCount?selected.getRangeAt(0):null;return readableTextTarget(range.startContainer)&&readableTextTarget(range.endContainer)&&selected?.toString()===word&&currentRange?.startContainer===range.startContainer&&currentRange.startOffset===range.startOffset&&currentRange.endContainer===range.endContainer&&currentRange.endOffset===range.endOffset}
    const meaning=meaningAction(word,h.target,restore,still);if(meaning)actions.push(meaning)
    const add=addTermsAction(h.target,word,restore);if(add)actions.push(add)

    if(blockText.trim()&&blockText!==word&&blockText.length<=65536)actions.push({label:'Copy text block',icon:<Copy/>,run:()=>{if(block.isConnected&&readableTextTarget(block)&&!block.querySelector('button,input,textarea,select,[role=button],[hidden],[inert],[aria-hidden=true],[data-private],[data-sensitive],[data-clipboard-private]')&&block.innerText===blockText)return copySelected(blockText)}})
    trailing.current=performance.now()+1000 // trailing compatibility click cannot choose Copy
    show({x:h.x,y:h.y,label:'Selected text',actions,anchor:h.target,portal,restore,touch:true})
   },110)
  }
  const click=(e:MouseEvent)=>{if(e.detail!==0&&performance.now()<trailing.current){e.preventDefault();e.stopImmediatePropagation();trailing.current=0}}
  document.addEventListener('selectionchange',scheduleChip);document.addEventListener('pointerup',scheduleChip,true);document.addEventListener('scroll',scheduleChip,true);window.addEventListener('resize',scheduleChip);window.visualViewport?.addEventListener('resize',scheduleChip);window.visualViewport?.addEventListener('scroll',scheduleChip)
  document.addEventListener('pointerdown',trackPointer,true);document.addEventListener('pointerup',trackEnd,true);document.addEventListener('pointercancel',trackEnd,true);document.addEventListener('keydown',trackKeyboard,true);document.addEventListener('keydown',selectedKeys,true)
  document.addEventListener('contextmenu',context);document.addEventListener('keydown',keys);document.addEventListener('pointerdown',down);document.addEventListener('pointermove',move);document.addEventListener('pointerup',up);document.addEventListener('pointercancel',cancel);document.addEventListener('scroll',clearReadHold,true);document.addEventListener('click',click,true)
  return()=>{cancelAnimationFrame(chipFrame);document.removeEventListener('selectionchange',scheduleChip);document.removeEventListener('pointerup',scheduleChip,true);document.removeEventListener('scroll',scheduleChip,true);window.removeEventListener('resize',scheduleChip);window.visualViewport?.removeEventListener('resize',scheduleChip);window.visualViewport?.removeEventListener('scroll',scheduleChip);cancel();document.removeEventListener('pointerdown',trackPointer,true);document.removeEventListener('pointerup',trackEnd,true);document.removeEventListener('pointercancel',trackEnd,true);document.removeEventListener('keydown',trackKeyboard,true);document.removeEventListener('keydown',selectedKeys,true);document.removeEventListener('contextmenu',context);document.removeEventListener('keydown',keys);document.removeEventListener('pointerdown',down);document.removeEventListener('pointermove',move);document.removeEventListener('pointerup',up);document.removeEventListener('pointercancel',cancel);document.removeEventListener('scroll',clearReadHold,true);document.removeEventListener('click',click,true)}
 },[])
 useLayoutEffect(()=>{if(!request||!menu.current)return;placeFixedOverlay(menu.current,(r,b)=>({x:request.x,y:request.y+r.height>b.bottom?request.y-r.height:request.y}));menu.current.querySelector<HTMLElement>('button')?.focus({preventScroll:true})},[request])
 useEffect(()=>{if(!request)return;const outside=(e:PointerEvent)=>{if(e.target instanceof Node&&!menu.current?.contains(e.target)&&!shield.current?.contains(e.target))close(false)};const resize=()=>close(true)
  const removed=new MutationObserver(()=>{if(!request.anchor.isConnected||request.anchor.closest('[hidden],[inert]')||request.portal instanceof HTMLDialogElement&&!request.portal.open)close(false)})
  removed.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['hidden','inert','open']})
  document.addEventListener('pointerdown',outside,true);window.addEventListener('resize',resize);return()=>{removed.disconnect();document.removeEventListener('pointerdown',outside,true);window.removeEventListener('resize',resize)}
 },[request])
 if(!request||!request.portal.isConnected)return chip&&chip.portal.isConnected?createPortal(<button type="button" className="native-text-actions-chip native-text-actions-chrome" aria-label="Text actions" title="Text actions" onPointerDown={event=>{event.preventDefault();event.stopPropagation()}} onDoubleClick={event=>event.stopPropagation()} onClick={event=>{event.stopPropagation();
  const selection=nativeTextSelection()
  if(!selection||selection.target!==chip.target){setChip(null);toast('Text selection changed. Select the text again.');return}
  const button=event.currentTarget.getBoundingClientRect(),next=selectRequest(selection.target,button.left+button.width/2,button.bottom,true)
  if(next)show(next)
 }}><Clipboard aria-hidden="true"/><span>Text actions</span></button>,chip.portal):null
 return createPortal(<><div ref={shield} className="finder-menu-dismiss-shield app-context-shield" aria-hidden="true" onPointerDown={e=>{e.stopPropagation();dismissArmed.current=true;trailing.current=0}} onPointerUp={e=>e.stopPropagation()} onPointerCancel={e=>{e.stopPropagation();if(dismissArmed.current)close(false)}} onContextMenu={e=>{e.preventDefault();e.stopPropagation()}} onClick={e=>{e.stopPropagation();e.preventDefault();if(dismissArmed.current)close(true)}}/>
 <div ref={menu} className="finder-menu app-context-menu" style={initialOverlayStyle} role="menu" aria-label={request.label} onContextMenu={e=>{e.preventDefault();e.stopPropagation()}} onKeyDown={e=>{
  e.stopPropagation();if(e.key==='Escape'||e.key==='Tab'){e.preventDefault();close(true);return}
  if(!['ArrowUp','ArrowDown','Home','End'].includes(e.key))return;e.preventDefault();const buttons=Array.from(e.currentTarget.querySelectorAll('button')),i=buttons.indexOf(document.activeElement as HTMLButtonElement),n=buttons.length;if(n)buttons[e.key==='Home'?0:e.key==='End'?n-1:e.key==='ArrowDown'?(i+1+n)%n:(i-1+n)%n]?.focus()
 }}>{request.actions.map(action=><button key={action.label} type="button" role="menuitem" tabIndex={-1} onClick={e=>{e.stopPropagation();if(e.detail!==0&&performance.now()<trailing.current)return;close(false);try{Promise.resolve(action.run()).catch(safeError)}catch(error){safeError(error)}}}>{action.icon}<span>{action.label}</span></button>)}</div></>,request.portal)
}
