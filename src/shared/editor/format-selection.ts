import type {Editor} from '@tiptap/core'
import type {Node as PMNode} from '@tiptap/pm/model'
import {TextSelection,type Selection} from '@tiptap/pm/state'

export type FormatSelection={doc:PMNode;selection:Selection}

// Mobile browsers may deliver selectionchange after the toolbar pointerdown,
// or clear the native range while a color/select popup takes focus. Capture
// the actual scoped DOM selection before that default action. Never read a
// native range from a different editor or from noneditable media descendants.
export function captureFormatSelection(ed:Editor,previous?:FormatSelection):FormatSelection{
 const {doc,selection}=ed.state,view=ed.view,root=view.dom
 const valid=previous?.doc===doc?previous:undefined
 const native=root.ownerDocument.getSelection()
 const owned=(node:Node|null)=>{const el=node instanceof Element?node:node?.parentElement;return !!node&&root.contains(node)&&!el?.closest('[contenteditable=false]')}
 if(native&&owned(native.anchorNode)&&owned(native.focusNode)&&(!native.isCollapsed||view.hasFocus()||!valid)){
  try{
   const anchor=view.posAtDOM(native.anchorNode!,native.anchorOffset),head=view.posAtDOM(native.focusNode!,native.focusOffset)
   if(anchor===selection.anchor&&head===selection.head)return {doc,selection}
   // Preserve a structural/node/whole-document selection rather than
   // converting non-text endpoints to a different range.
   if(doc.resolve(anchor).parent.inlineContent&&doc.resolve(head).parent.inlineContent)return {doc,selection:TextSelection.create(doc,anchor,head)}
  }catch{/* An invalid DOM range must not select any other document. */}
 }
 return !view.hasFocus()&&valid?valid:{doc,selection}
}

export function restoreFormatSelection(ed:Editor,held:FormatSelection):boolean{
 if(ed.isDestroyed||!ed.isEditable||held.doc!==ed.state.doc)return false
 if(!ed.state.selection.eq(held.selection))ed.view.dispatch(ed.state.tr.setSelection(held.selection))
 return true
}

// A uniform selected mark is useful for a picker, while removing formatting
// must also work on mixed selections. Inspect only selected text/stored marks.
export function editorColorMarks(ed:Editor){
 const {doc,selection,storedMarks}=ed.state
 let clearTextColor=false,clearHighlight=false
 const read=(marks:readonly import('@tiptap/pm/model').Mark[])=>{
  for(const mark of marks){
   if(mark.type.name==='textStyle'&&typeof mark.attrs.color==='string'&&mark.attrs.color.trim())clearTextColor=true
   if(mark.type.name==='highlight')clearHighlight=true
  }
 }
 if(selection.empty)read(storedMarks??selection.$from.marks())
 else doc.nodesBetween(selection.from,selection.to,node=>{if(node.isText)read(node.marks);return !(clearTextColor&&clearHighlight)})
 return {clearTextColor,clearHighlight}
}
