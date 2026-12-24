/** Passive capture of a user's native selected-text Copy/Cut. No key polling,
 * OS clipboard reads, clipboardData writes, prevented defaults or draft writes. */
import type {Editor} from '@tiptap/core'
import {currentClipboardDialog,recordNativeClipboardText} from './clipboard'

const privateSelector='input[type=password],input[type=file],input[type=hidden],input[type=number],input[autocomplete*="password" i],input[autocomplete*="one-time-code" i],input[autocomplete*="cc-number" i],input[autocomplete*="cc-csc" i],input[autocomplete*="cc-exp" i],[data-private],[data-sensitive],[data-clipboard-private],[hidden],[inert],[aria-hidden=true]'
const textFields='textarea,input:not([type]),input[type=text],input[type=search],input[type=url],input[type=tel]'
const asElement=(node:Node|null)=>node instanceof Element?node:node?.parentElement??null
function appScope(el:Element|null){
 if(!el||!el.isConnected||el.closest(privateSelector)||!el.getClientRects().length)return null
 const dialog=currentClipboardDialog()
 if(dialog)return dialog.contains(el)?dialog:null
 const root=el.closest('#root');if(!root)return null
 return el.closest('.window:not([hidden])')??root
}
function recordNativeSelection(event:ClipboardEvent){
 if(!event.isTrusted||event.defaultPrevented)return
 const target=asElement(event.target instanceof Node?event.target:null)
 const active=document.activeElement
 // Native clipboard event on an explicit selected field. Never read values
 // from a private/disabled/non-text field or infer selected text from focus.
 const field=target?.closest<HTMLInputElement|HTMLTextAreaElement>(textFields)
 if(field){
  if(!appScope(field)||field.disabled||field.closest('fieldset[disabled]'))return
  const start=field.selectionStart,end=field.selectionEnd
  if(start!==null&&end!==null&&end>start)recordNativeClipboardText(event,field.value.slice(start,end))
  return
 }
 // Ignore other control types including password/OTP and file pickers.
 if(target?.closest('input,textarea,select')||active?.matches('input[type=password],input[type=file],input[type=hidden]'))return
 const rich=target?.closest<HTMLElement>('.tiptap[contenteditable=true],.sticky-collection-editor[contenteditable=true]')
 if(rich&&appScope(rich)&&!target?.closest('[contenteditable=false]')){
  const ed=(rich as HTMLElement&{editor?:Editor}).editor
  if(ed&&!ed.isDestroyed){
   const sel=ed.state.selection,node=(sel as unknown as {node?:{type:{name:string}}}).node
   if(!sel.empty&&node?.type.name!=='media')recordNativeClipboardText(event,ed.state.doc.textBetween(sel.from,sel.to,'\n'))
   return
  }
 }
 // Read-only Notes/Concepts/details or user-selected ordinary app text.
 // The browser owns the native copy. Require both ends in the same live app
 // surface and the event origin there (or body for normal document selection).
 const selected=window.getSelection()
 if(!selected||selected.isCollapsed||!selected.rangeCount)return
 const a=appScope(asElement(selected.anchorNode)),b=appScope(asElement(selected.focusNode))
 if(!a||a!==b)return
 const eventScope=appScope(target)
 if((target===document.body||target===document.documentElement)&&active&&active!==document.body&&active!==document.documentElement&&!appScope(active))return
 if(eventScope!==a&&target!==document.body&&target!==document.documentElement)return
 recordNativeClipboardText(event,selected.toString())
}
document.addEventListener('copy',recordNativeSelection,true)
document.addEventListener('cut',recordNativeSelection,true)
