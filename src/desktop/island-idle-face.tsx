import React,{memo,useEffect,useState} from 'react'
import {hasActiveOperations,subscribeOperationActivity} from '../shared/operation-progress'

type EyeShape='almond'|'wide'|'round'|'half'|'narrow'|'glare'|'sad'|'smile'|'closed'|'rest'
type EyeSpec={shape:EyeShape;x:number;y:number;rx:number;ry:number}
type Detail='cheeks'|'sparkles'|'thought'|'tongue'|'blush'
type FaceSpec={expression:string;duration:number;eyes:readonly [EyeSpec,EyeSpec];mouth:string;filled?:boolean;brows?:readonly [string?,string?];detail?:Detail}
const eyeSpec=(shape:EyeShape='almond',x=0,y=0,rx=3.1,ry=4.8):EyeSpec=>({shape,x,y,rx,ry})
const both=(shape:EyeShape='almond',x=0,y=0,rx=3.1,ry=4.8)=>[eyeSpec(shape,x,y,rx,ry),eyeSpec(shape,x,y,rx,ry)] as const
const lips={
 neutral:'M31 16 Q34 20 37 16',
 smile:'M28 16 Q34 23 40 16',
 slight:'M30 17 Q34 20 38 17',
 flat:'M31 18 L37 18',
 sad:'M31 20 Q34 15 37 20',
 o:'M34 16 C30 16 31 22 34 22 C37 22 38 16 34 16Z'
}
const raised='M-8 -7 Q0 -10 8 -7',tilted='M-8 -8 L8 -5',concernLeft='M-8 -5 Q0 -9 8 -8',concernRight='M-8 -8 Q0 -9 8 -5'
// Thirty original reactions share one tiny vector and one sparse timer.
// CSS-only glances and blinks add life between the held expressions.
const sequence=[
 {expression:'calm',duration:1600,eyes:both(),mouth:lips.neutral},
 {expression:'look-left',duration:1800,eyes:both('almond',-4),mouth:lips.neutral},
 {expression:'look-right',duration:1800,eyes:both('almond',4),mouth:lips.neutral},
 {expression:'look-up',duration:2400,eyes:both('almond',0,-2,2.7,3.9),mouth:'M32 17 Q34 18 36 17'},
 {expression:'look-down',duration:2400,eyes:both('almond',0,2,2.8,3.7),mouth:'M31 18 Q34 19 37 18'},
 {expression:'curious',duration:2000,eyes:[eyeSpec('wide',1,0,3.6,5.1),eyeSpec('almond',1,0,2.5,4.4)],mouth:'M31 17 Q34 20 38 16',brows:[raised,undefined]},
 {expression:'surprised',duration:1900,eyes:both('round',0,0,3.8,5.4),mouth:lips.o,filled:true},
 {expression:'sleepy',duration:3400,eyes:both('half',0,2,2.7,2.6),mouth:'M31 18 Q34 19 37 18'},
 {expression:'wink-left',duration:1700,eyes:[eyeSpec('smile'),eyeSpec('almond',-1,0)],mouth:lips.slight},
 {expression:'wink-right',duration:1700,eyes:[eyeSpec('almond',1,0),eyeSpec('smile')],mouth:lips.slight},
 {expression:'side-eye-left',duration:2200,eyes:both('half',-4,1.5,2.4,3),mouth:'M30 18 L36 17'},
 {expression:'side-eye-right',duration:2200,eyes:both('half',4,1.5,2.4,3),mouth:'M32 17 L38 18'},
 {expression:'glare',duration:1800,eyes:both('glare',0,2.8,1.7,3.2),mouth:lips.flat},
 {expression:'thoughtful',duration:2600,eyes:[eyeSpec('almond',-2,-1,2.5,3.9),eyeSpec('half',-2,1,2.6,2.8)],mouth:'M30 17 Q34 19 38 16',brows:[raised,undefined],detail:'thought'},
 {expression:'shy',duration:2300,eyes:both('almond',-2,1.8,2.7,3.5),mouth:lips.slight,detail:'cheeks'},
 {expression:'sad',duration:2200,eyes:both('sad',0,1.7,2.6,3.5),mouth:lips.sad},
 {expression:'smile',duration:2500,eyes:both('smile'),mouth:lips.smile},
 {expression:'content',duration:3400,eyes:both('rest'),mouth:lips.slight},
 {expression:'excited',duration:1800,eyes:both('wide',0,-.5,3.8,5.1),mouth:'M28 16 Q34 23 40 16 Q34 19 28 16Z',filled:true,detail:'sparkles'},
 {expression:'confused',duration:2400,eyes:[eyeSpec('round',1,0,3.2,4.6),eyeSpec('half',-1,2,2.5,2.8)],mouth:'M30 18 Q32 15 34 18 Q36 21 38 18',brows:[raised,undefined]},
 {expression:'unimpressed',duration:2600,eyes:both('narrow',0,1.8,2.5,2.6),mouth:'M29 18 H39'},
 {expression:'skeptical',duration:2400,eyes:[eyeSpec('half',-3,1.7,2.6,2.8),eyeSpec('wide',-3,0,2.9,4.8)],mouth:'M31 19 L37 16',brows:[undefined,raised]},
 {expression:'worried',duration:2100,eyes:both('sad',0,1,3.1,4),mouth:lips.o,brows:[concernLeft,concernRight]},
 {expression:'playful',duration:1900,eyes:[eyeSpec('narrow',2,1,2.3,2.8),eyeSpec('almond',-2,0,2.6,4)],mouth:'M29 16 Q34 21 39 16',detail:'tongue'},
 {expression:'determined',duration:2100,eyes:both('almond',0,0,2,4.4),mouth:'M30 19 L34 17 L38 19',brows:[tilted,'M-8 -5 L8 -8']},
 {expression:'dreamy',duration:3000,eyes:both('almond',1,-2,3.4,3.8),mouth:'M31 17 Q34 21 37 17',detail:'sparkles'},
 {expression:'laugh',duration:2100,eyes:both('smile'),mouth:'M28 16 Q34 24 40 16 Q34 19 28 16Z',filled:true},
 {expression:'embarrassed',duration:2400,eyes:both('half',2,2,2.4,2.6),mouth:'M31 18 Q34 16 37 18',detail:'blush'},
 {expression:'serene',duration:3600,eyes:both('rest'),mouth:'M32 17 Q34 19 36 17',detail:'cheeks'},
 {expression:'blink',duration:220,eyes:both('closed'),mouth:lips.neutral}
] as const satisfies readonly FaceSpec[]
type Expression=typeof sequence[number]['expression']
const eyePath=(shape:EyeShape,side:'left'|'right')=>{
 switch(shape){
  case 'wide':return 'M-11 0 Q-8 -8.5 0 -8.5 Q8 -8.5 11 0 Q8 7 0 7 Q-8 7 -11 0Z'
  case 'round':return 'M-9 0 C-9 -11 9 -11 9 0 C9 10 -9 10 -9 0Z'
  case 'half':return 'M-11 -1 Q0 -3 11 -1 Q8 6 0 6 Q-8 6 -11 -1Z'
  case 'narrow':return 'M-11 -2 L11 -2 Q8 5 0 5 Q-8 5 -11 -2Z'
  case 'glare':return side==='left'?'M-11 -4 L11 2 Q7 7 0 7 Q-8 6 -11 -4Z':'M-11 2 L11 -4 Q8 6 0 7 Q-7 7 -11 2Z'
  case 'sad':return side==='left'?'M-11 2 L11 -4 Q7 7 0 7 Q-8 6 -11 2Z':'M-11 -4 L11 2 Q8 6 0 7 Q-7 7 -11 -4Z'
  case 'smile':return 'M-10 2 Q0 -8 10 2'
  case 'rest':return 'M-10 0 Q0 3 10 0'
  case 'closed':return 'M-10 0 L10 0'
  default:return 'M-11 0 Q-8 -7 0 -7 Q8 -7 11 0 Q8 6 0 6 Q-8 6 -11 0Z'
 }
}
const closed=(shape:EyeShape)=>shape==='smile'||shape==='rest'||shape==='closed'

/** Original decorative vector. One timeout per expression, not an animation
 * JavaScript loop or frame callback. Local eye transforms are CSS-only.
 * Mount only in the collapsed, genuinely idle
 * Island. Background/explicit app Reduce motion always pause. An explicit
 * cat-only opt-in may change discrete expressions under OS reduced motion;
 * CSS transitions and repeating movement remain disabled by the OS. */
export const IslandIdleFace=memo(function IslandIdleFace({explicitMotion=false}:{explicitMotion?:boolean}={}){
 const [expression,setExpression]=useState<Expression>('calm'),[animated,setAnimated]=useState(false)
 useEffect(()=>{
  let timeout:number|undefined,index=0,stopped=false
  const reduced=window.matchMedia?.('(prefers-reduced-motion: reduce)')
  const allowed=()=>!stopped&&document.visibilityState==='visible'&&(!reduced?.matches||explicitMotion)&&!document.documentElement.classList.contains('reduce-motion')&&!hasActiveOperations()
  const clear=()=>{if(timeout!==undefined)window.clearTimeout(timeout);timeout=undefined}
  const schedule=(duration:number)=>{
   clear()
   if(!allowed())return
   timeout=window.setTimeout(()=>{
    timeout=undefined
    if(!allowed())return
    index=(index+1)%sequence.length
    setExpression(sequence[index].expression)
    schedule(sequence[index].duration)
   },duration)
  }
  const sync=()=>{
   if(!allowed()){clear();index=0;setAnimated(false);setExpression('calm');return}
   setAnimated(true)
   if(timeout===undefined)schedule(sequence[index].duration)
  }
  const unsubscribeActivity=subscribeOperationActivity(sync)
  document.addEventListener('visibilitychange',sync)
  if(reduced?.addEventListener)reduced.addEventListener('change',sync)
  else reduced?.addListener?.(sync)
  const observer=new MutationObserver(sync);observer.observe(document.documentElement,{attributes:true,attributeFilter:['class']})
  sync()
  return()=>{stopped=true;clear();observer.disconnect();unsubscribeActivity();document.removeEventListener('visibilitychange',sync);if(reduced?.removeEventListener)reduced.removeEventListener('change',sync);else reduced?.removeListener?.(sync)}
 },[explicitMotion])
 const face:FaceSpec=sequence.find(item=>item.expression===expression)??sequence[0]
 // Restore the earlier original minimalist eye/face artwork. Keep the
 // current local CSS glance/blink groups and the current safe scheduler.
 const eye=(side:'left'|'right',x:number,spec:EyeSpec,brow?:string)=><g key={side} transform={'translate('+x+' 9)'}>
  {brow&&<path d={brow} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>}
  {closed(spec.shape)?<path d={eyePath(spec.shape,side)} fill="none" stroke="currentColor" strokeWidth={spec.shape==='closed'?2.1:2.6} strokeLinecap="round"/>:<g className="island-cat-blink-eye">
   <path data-cat-part="eye" d={eyePath(spec.shape,side)} fill="currentColor"/>
   <g className="island-cat-pupil" style={{transform:'translate('+spec.x+'px, '+spec.y+'px)'}}>
    <g className="island-cat-pupil-motion">
     <ellipse data-cat-part="pupil" cx="0" cy="0" rx={spec.rx} ry={spec.ry} fill="var(--island-cat-pupil)"/>
     <circle cx="-.85" cy={-spec.ry*.42} r=".75" fill="currentColor"/>
    </g>
   </g>
  </g>}
 </g>
 return <svg className="island-idle-cat" viewBox="0 0 68 24" aria-hidden="true" focusable="false" data-expression={expression} data-motion={animated?'running':'paused'} data-artwork="minimal-face-side-hair">
  {eye('left',18,face.eyes[0],face.brows?.[0])}{eye('right',50,face.eyes[1],face.brows?.[1])}
  <path data-cat-part="mouth" d={face.mouth} fill={face.filled?'currentColor':'none'} stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round"/>
  {/* Only the requested two simple side hair strokes per cheek; no filled
      head, ears, nose or double-stroked whisker outlines. */}
  <path data-cat-part="side-hair" data-side="left" d="M1 15.5 L6.5 17 M1 19.5 L6.5 18.5" fill="none" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round"/>
  <path data-cat-part="side-hair" data-side="right" d="M67 15.5 L61.5 17 M67 19.5 L61.5 18.5" fill="none" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round"/>
  {face.detail==='cheeks'&&<g fill="none" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" opacity=".65"><path d="M8 16 L11 16 M57 16 L60 16"/></g>}
  {face.detail==='blush'&&<g fill="none" stroke="currentColor" strokeWidth="1.05" strokeLinecap="round" opacity=".85"><path d="M7 17 L9 14 M11 17 L13 14 M55 17 L57 14 M59 17 L61 14"/></g>}
  {face.detail==='sparkles'&&<path d="M3 3 L4 5 L6 6 L4 7 L3 9 L2 7 L0 6 L2 5Z M65 3 L66 5 L68 6 L66 7 L65 9 L64 7 L62 6 L64 5Z" fill="currentColor" opacity=".75"/>}
  {face.detail==='thought'&&<g fill="currentColor" opacity=".8"><circle cx="61" cy="3" r="1.3"/><circle cx="65" cy="1.6" r=".8"/></g>}
  {face.detail==='tongue'&&<path d="M35 18 Q35 23 38 21 Q40 20 38 18Z" fill="currentColor"/>}
 </svg>
})
