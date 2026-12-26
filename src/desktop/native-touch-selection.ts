/** Text controls must retain browser selection handles and edit actions on
 * touch devices. A native long press may produce a mouse-type contextmenu
 * even when its trusted pointer sequence originated from touch. */
export function nativeEditableTarget(target:EventTarget|null):Element|null{
 const element=target instanceof Element?target:target instanceof Node?target.parentElement:null
 if(!element)return null
 const field=element.closest('textarea,input:not([type=button]):not([type=submit]):not([type=reset]):not([type=checkbox]):not([type=radio]):not([type=file]):not([type=range]):not([type=color]):not([type=image]):not([type=hidden])')
 if(field)return field
 const editable=element.closest('[contenteditable]')
 return editable?.matches('[contenteditable=""],[contenteditable=true],[contenteditable=plaintext-only]')?editable:null
}

type TouchOrigin={id:number,target:Element,end?:number}
export function createTouchSelectionTracker(readableHost?:(target:EventTarget|null)=>Element|null){
 // The app may supply its committed reader host policy; editing-only
 // callers retain their original behavior. Track the actual host, not the
 // last touch elsewhere in the app.
 const nativeTextTarget=(target:EventTarget|null)=>nativeEditableTarget(target)??readableHost?.(target)??null
 let touch:TouchOrigin|undefined,lastPointer:string|undefined
 return {
  pointerDown(e:PointerEvent){
   if(!e.isTrusted||e.isPrimary===false)return
   lastPointer=e.pointerType
   const target=nativeTextTarget(e.target)
   touch=e.pointerType==='touch'&&e.button===0&&target?{id:e.pointerId,target}:undefined
  },
  pointerEnd(e:PointerEvent){if(e.isTrusted&&touch?.id===e.pointerId)touch.end=performance.now()},
  keyboard(e:KeyboardEvent){if(e.isTrusted)touch=undefined},
  /** Never mistake unrelated, synthetic or later mouse/keyboard context
   * gestures for a touch-generated event. Keep only a short trailing window
   * after trusted release/cancellation on the same editing host. */
  nativeContext(e:MouseEvent,target:EventTarget|null=e.target){
   const editor=nativeTextTarget(target)
   if(!e.isTrusted||!editor)return false
   if((e as PointerEvent).pointerType==='touch'||(e as MouseEvent&{sourceCapabilities?:{firesTouchEvents?:boolean}}).sourceCapabilities?.firesTouchEvents)return true
   return !!touch&&touch.target===editor&&(touch.end===undefined||performance.now()-touch.end<1000)
  },
  nativeEditorSelection(){
   // On hybrid devices a deliberate mouse/pen selection still exposes the
   // existing Add to Terms affordance; touch editing always owns its handles.
   return lastPointer===undefined?window.matchMedia?.('(pointer: coarse)').matches===true:lastPointer==='touch'
  }
 }
}
