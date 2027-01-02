import React,{memo,useEffect,useState} from 'react'
import {hasActiveOperations,subscribeOperationActivity} from '../shared/operation-progress'

export type RobotEyeShape=
 |'normal'|'tall'|'wide'|'squint'|'half'|'happy'|'joy'|'wink'|'closed'
 |'sad'|'angry'|'heart'|'star'|'cross'|'ring'|'dot'|'spiral'|'upArc'|'pixel'|'bolt'

export type RobotEyeSpec={shape:RobotEyeShape;x:number;y:number;scale?:number}

export type RobotMouth=
 |'none'|'smile'|'grin'|'flat'|'wave'|'o'|'sad'|'zigzag'|'cute'|'dots'|'eq'|'smirk'

export type RobotDetail=
 |'none'|'blush'|'sparkles'|'zzz'|'heart'|'bolt'|'sweat'|'question'|'exclaim'
 |'music'|'wifi'|'thought'|'anger'|'scan'|'battery'|'fire'

export type RobotFaceSpec={
 expression:string
 duration:number
 eyes:readonly [RobotEyeSpec,RobotEyeSpec]
 mouth:RobotMouth
 detail?:RobotDetail
 visor?:boolean
}

const e=(shape:RobotEyeShape='normal',x=0,y=0,scale=1):RobotEyeSpec=>({shape,x,y,scale})
const pair=(shape:RobotEyeShape='normal',x=0,y=0,scale=1):readonly [RobotEyeSpec,RobotEyeSpec]=>[e(shape,x,y,scale),e(shape,x,y,scale)]
const r=(
 expression:string,
 duration:number,
 eyes:readonly [RobotEyeSpec,RobotEyeSpec],
 mouth:RobotMouth='none',
 detail:RobotDetail='none',
 visor=false
):RobotFaceSpec=>({expression,duration,eyes,mouth,detail,visor})

// 120 cute, story-connected OLED robot reactions organized into 10 flowing
// mini-arcs so every reaction transitions naturally into the next.
const BASE_ROBOT_REACTIONS:readonly RobotFaceSpec[]=[
 // Arc 1 (1-12): Waking Up & Friendly Hello
 r('calm',1050,pair('normal',0,0),'smile','none'),
 r('blink',200,pair('closed',0,0),'smile','none'),
 r('look-left',950,pair('normal',-3.6,0),'none','none'),
 r('look-right',950,pair('normal',3.6,0),'cute','none'),
 r('curious-left',1150,[e('wide',-1.6,0),e('normal',-1.6,0.4)],'o','question'),
 r('curious-right',1150,[e('normal',1.6,0.4),e('wide',1.6,0)],'smile','question'),
 r('perk-up',1150,pair('tall',0,-0.8),'grin','sparkles'),
 r('happy',1450,pair('happy',0,0),'smile','blush'),
 r('wink-left',1600,[e('wink',0,0),e('normal',-0.6,0)],'smile','none'),
 r('wink-right',1600,[e('normal',0.6,0),e('wink',0,0)],'smile','none'),
 r('warm-smile',2000,pair('upArc',0,0),'smile','blush'),
 r('giggle',1800,pair('happy',0,0.4),'cute','blush'),

 // Arc 2 (13-24): Looking Around & Finding Something Sparkly
 r('look-up',1600,pair('normal',0,-2.1),'none','none'),
 r('look-up-right',1600,pair('normal',3,-1.9),'none','none'),
 r('whoa',1800,pair('wide',0,-0.8),'o','sparkles'),
 r('starry-eyed',2000,pair('star',0,0),'smile','sparkles'),
 r('star-wow',1900,pair('star',0,-0.5),'o','sparkles'),
 r('star-grin',1900,pair('star',0,0),'grin','none'),
 r('super-joy',1900,pair('joy',0,-0.5),'grin','sparkles'),
 r('cheering',1800,pair('joy',0,-1),'grin','fire'),
 r('proud',2000,pair('happy',0,-1),'smirk','sparkles'),
 r('bliss',2200,pair('upArc',0,0.4),'cute','sparkles'),
 r('serene',2300,pair('upArc',0,0.6),'none','none'),
 r('soft-blink',260,pair('closed',0,0.2),'smile','none'),

 // Arc 3 (25-38): Cute Study Buddy & Focus Mode
 r('visor-ready',1900,pair('normal',0,0),'smile','none',true),
 r('focused',2000,pair('squint',0,0),'flat','none',true),
 r('studying',2100,pair('squint',0,1.4),'flat','none'),
 r('reading-left',1500,pair('squint',-3,1.6),'none','none'),
 r('reading-right',1500,pair('squint',3,1.6),'none','none'),
 r('reading-down',1600,pair('normal',0,2.1),'none','none'),
 r('thinking',2100,pair('normal',2.6,-2),'flat','thought'),
 r('deep-thought',2100,[e('squint',-2,-1.4),e('half',-2,0.5)],'dots','thought'),
 r('pondering',2000,pair('half',2.8,-1.7),'wave','thought'),
 r('calculating',2000,pair('pixel',0,0),'dots','scan'),
 r('idea-spark',1800,pair('tall',0,-1),'o','exclaim'),
 r('eureka',1900,pair('wide',0,-1),'grin','bolt'),
 r('got-this',1900,pair('normal',0,-0.4),'grin','fire',true),
 r('happy-nod',1800,pair('happy',0,-0.6),'grin','sparkles'),

 // Arc 4 (39-50): Cute Shy & Heart-Warming Affection
 r('shy',2000,pair('normal',-2.1,1.5),'cute','blush'),
 r('bashful',2000,pair('upArc',-1.4,0.9),'none','blush'),
 r('peek-left',1700,pair('normal',-3.1,1.8),'none','blush'),
 r('peek-right',1700,pair('normal',3.1,1.8),'none','blush'),
 r('blush-smile',2000,pair('normal',0,0.4),'cute','blush'),
 r('heart-eyes',2100,pair('heart',0,0),'smile','blush'),
 r('in-love',2100,pair('heart',0,-0.5),'cute','heart'),
 r('adore',2100,pair('heart',0,0.5),'grin','heart'),
 r('wink-heart-left',1800,[e('wink',0,0),e('heart',0,0)],'cute','blush'),
 r('wink-heart-right',1800,[e('heart',0,0),e('wink',0,0)],'cute','blush'),
 r('cozy-hug',2100,pair('happy',0,0.3),'smile','heart'),
 r('cozy-blink',2200,pair('closed',0,0.2),'cute','heart'),

 // Arc 5 (51-64): Playful, Silly & Cheeky
 r('playful-left',1700,[e('squint',1.8,0),e('normal',-0.8,0)],'cute','none'),
 r('playful-right',1700,[e('normal',0.8,0),e('squint',-1.8,0)],'cute','none'),
 r('wink-cheeky-left',1700,[e('wink',0,0),e('wide',-0.9,0)],'smirk','sparkles'),
 r('wink-cheeky-right',1700,[e('wide',0.9,0),e('wink',0,0)],'smirk','sparkles'),
 r('wink-star-left',1800,[e('wink',0,0),e('star',0,0)],'smile','sparkles'),
 r('wink-star-right',1800,[e('star',0,0),e('wink',0,0)],'smile','sparkles'),
 r('cross-eyed',1700,[e('normal',3.5,0.5,0.9),e('normal',-3.5,0.5,0.9)],'cute','none'),
 r('derpy',1800,[e('wide',2.2,-0.9),e('dot',-1.8,0.9)],'wave','none'),
 r('silly-grin',1800,[e('wide',-1,0),e('squint',1,0)],'grin','blush'),
 r('smug',1900,pair('half',1.8,0),'smirk','none'),
 r('sly-left',1800,pair('squint',-3,0.4),'smirk','none'),
 r('sly-right',1800,pair('squint',3,0.4),'smirk','none'),
 r('laugh-cute',1800,pair('joy',0,0),'smile','blush'),
 r('giggle-fit',1800,pair('joy',0,0.4),'grin','blush'),

 // Arc 6 (65-76): Lo-Fi Music & Cozy Vibing
 r('tune-in',1800,pair('normal',0,-0.4),'smile','music'),
 r('lo-fi-study',2100,pair('half',-1.4,0.9),'eq','none'),
 r('chill-beats',2100,pair('half',0,0.4),'eq','music'),
 r('vibing',2000,pair('happy',0,0),'eq','music'),
 r('head-bob-left',1500,pair('happy',-2.6,-0.5),'smile','music'),
 r('head-bob-right',1500,pair('happy',2.6,-0.5),'smile','music'),
 r('jamming',1900,pair('joy',0,-0.5),'eq','music'),
 r('hum-cozy',2100,pair('upArc',0,0),'wave','music'),
 r('groove-wink',1800,[e('wink',0,0),e('happy',0,0)],'eq','music'),
 r('happy-beats',1900,pair('star',0,0),'eq','music'),
 r('floaty',2100,pair('upArc',1.4,-1.2),'smile','sparkles'),
 r('dreamy',2200,pair('normal',1.5,-1.9),'smile','sparkles'),

 // Arc 7 (77-88): Cute Tech Check, Pixels & Signal
 r('boot-check',1700,pair('pixel',0,0),'flat','none'),
 r('pixel-happy',1800,pair('pixel',0,-0.7),'smile','sparkles'),
 r('pixel-left',1500,pair('pixel',-2.8,0),'none','none'),
 r('pixel-right',1500,pair('pixel',2.8,0),'none','none'),
 r('pixel-wink',1700,[e('wink',0,0),e('pixel',0,0)],'smile','none'),
 r('scanning-left',1700,pair('tall',-3,0),'flat','scan'),
 r('scanning-right',1700,pair('tall',3,0),'flat','scan'),
 r('visor-scan',1900,pair('squint',0,0),'flat','scan',true),
 r('signal-check',1800,pair('tall',0,-1.4),'dots','wifi'),
 r('syncing',1900,pair('ring',0,0),'wave','wifi'),
 r('connected',1900,pair('normal',0,-0.5),'smile','wifi'),
 r('power-up',1800,pair('wide',0,0),'smile','bolt'),

 // Arc 8 (89-102): Energy Rush → Cute Oops & Recovery
 r('charged',1900,pair('bolt',0,0),'grin','battery'),
 r('turbo',1800,pair('bolt',0,0),'smile','fire'),
 r('overdrive',1800,pair('bolt',0,-0.5),'none','bolt',true),
 r('surprised',1700,pair('wide',0,0),'o','exclaim'),
 r('startled',1700,pair('tall',0,-1.4),'zigzag','exclaim'),
 r('dizzy',1900,pair('spiral',0,0),'wave','none'),
 r('confused-spin',1900,pair('spiral',0,0),'o','question'),
 r('oops',1800,pair('cross',0,0),'o','sweat'),
 r('sweating',1900,pair('half',0,0.5),'zigzag','sweat'),
 r('awkward',1900,pair('normal',-2.3,0.9),'wave','sweat'),
 r('nervous',1900,pair('wide',1.8,0.5),'zigzag','sweat'),
 r('worried',2000,pair('sad',0,0.6),'o','sweat'),
 r('pout',2000,pair('sad',0,0.4),'flat','blush'),
 r('deep-breath',2000,pair('upArc',0,0.2),'o','none'),

 // Arc 9 (103-110): Tiny Sassy Grump → Cute Forgive
 r('skeptical-left',1900,[e('half',-2.2,0.7),e('wide',-2.2,-0.5)],'flat','none'),
 r('skeptical-right',1900,[e('wide',2.2,-0.5),e('half',2.2,0.7)],'flat','none'),
 r('unimpressed',2000,pair('half',0,0.8),'flat','none'),
 r('deadpan',2000,pair('dot',0,0),'flat','none'),
 r('mini-grump',1900,pair('angry',0,0.4),'flat','blush'),
 r('determined',1900,pair('angry',0,-0.4),'smirk','fire'),
 r('soften',1900,pair('half',0,0),'smile','blush'),
 r('forgive-smile',2000,pair('normal',0,0),'smile','heart'),

 // Arc 10 (111-120): Getting Sleepy → Power Nap → Wake Back to Calm
 r('daydream',2200,pair('half',2,-1.6),'cute','thought'),
 r('yawn',2000,pair('squint',0,0.5),'o','zzz'),
 r('sleepy',2300,pair('half',0,1.5),'none','zzz'),
 r('drowsy',2300,pair('half',0,2.1),'o','zzz'),
 r('battery-low',2100,pair('half',0,1.5),'flat','battery'),
 r('charging-nap',2300,pair('closed',0,0.6),'smile','battery'),
 r('dozing',2400,pair('closed',0,0.8),'flat','zzz'),
 r('deep-sleep',2500,pair('closed',0,1),'o','zzz'),
 r('waking-up',1900,[e('half',0,0.9),e('normal',0,0.4)],'o','none'),
 r('peaceful',2200,pair('closed',0,0.4),'smile','blush')
] as const

const MATRIX_EYES:readonly RobotEyeShape[]=['normal','tall','wide','squint','half','happy','joy','wink','closed','sad','angry','heart','star','cross','ring','dot','spiral','upArc','pixel','bolt']
const MATRIX_MOUTHS:readonly RobotMouth[]=['none','smile','grin','flat','wave','o','sad','zigzag','cute','dots','eq','smirk']
const MATRIX_DETAILS:readonly RobotDetail[]=['none','blush','sparkles','zzz','heart','bolt','sweat','question','exclaim','music','wifi','thought','anger','scan','battery','fire']
const MATRIX_GAZES:readonly (readonly [number,number])[]=[[0,0],[-2.4,0],[2.4,0],[0,-1.5],[0,1.4],[-2,-1.1],[2,-1.1],[-1.8,1.1],[1.8,1.1]]

function buildThousandReactions():readonly RobotFaceSpec[]{
 const list:RobotFaceSpec[]=[...BASE_ROBOT_REACTIONS]
 const seen=new Set<string>(list.map(item=>`${item.eyes[0].shape}:${item.eyes[1].shape}:${item.eyes[0].x}:${item.eyes[0].y}:${item.mouth}:${item.detail??'none'}:${item.visor?1:0}`))
 let seq=1
 for(let dIdx=0;dIdx<MATRIX_DETAILS.length&&list.length<1000;dIdx++){
  const detail=MATRIX_DETAILS[dIdx]
  for(let eIdx=0;eIdx<MATRIX_EYES.length&&list.length<1000;eIdx++){
   const leftEye=MATRIX_EYES[eIdx]
   const rightEye=dIdx%5===4?MATRIX_EYES[(eIdx+3)%MATRIX_EYES.length]:leftEye
   for(let mIdx=0;mIdx<MATRIX_MOUTHS.length&&list.length<1000;mIdx++){
    const mouth=MATRIX_MOUTHS[mIdx]
    const gaze=MATRIX_GAZES[(eIdx+mIdx+dIdx)%MATRIX_GAZES.length]
    const visor=(eIdx+mIdx+dIdx)%11===0
    const sig=`${leftEye}:${rightEye}:${gaze[0]}:${gaze[1]}:${mouth}:${detail}:${visor?1:0}`
    if(seen.has(sig))continue
    seen.add(sig)
    const duration=leftEye==='closed'&&rightEye==='closed'?360:1650+((seq*137)%750)
    list.push(r(`mood-${seq}`,duration,[e(leftEye,gaze[0],gaze[1]),e(rightEye,gaze[0],gaze[1])],mouth,detail,visor))
    seq++
   }
  }
 }
 return Object.freeze(list)
}

// 1,000 curated + combinatorial OLED robot reactions (preserving the first 120
// story-connected mini-arcs and exact initial 8-expression sequence).
export const ROBOT_REACTIONS:readonly RobotFaceSpec[]=buildThousandReactions()

export type Expression=string

const filledLed=(shape:RobotEyeShape)=>
 shape==='normal'||shape==='tall'||shape==='wide'||shape==='squint'||
 shape==='half'||shape==='sad'||shape==='angry'||shape==='heart'||
 shape==='star'||shape==='dot'||shape==='bolt'

function renderEyeGlyph(shape:RobotEyeShape,side:'left'|'right'){
 switch(shape){
  case 'tall':
   return <>
    <ellipse data-cat-part="eye" rx="5.8" ry="6.6" fill="currentColor"/>
    <ellipse data-cat-part="pupil" cx="-1.2" cy="-.4" rx="2.25" ry="3" fill="var(--island-cat-pupil)"/><circle cx="-.6" cy="-1.6" r=".9" fill="currentColor"/>
   </>
  case 'wide':
   return <>
    <ellipse data-cat-part="eye" rx="7" ry="6.25" fill="currentColor"/>
    <circle data-cat-part="pupil" cx="-1.1" cy="-.35" r="2.65" fill="var(--island-cat-pupil)"/><circle cx="-.4" cy="-1.6" r="1" fill="currentColor"/>
   </>
  case 'squint':
   return <>
    <rect data-cat-part="eye" x="-7.2" y="-2.4" width="14.4" height="4.8" rx="2.4" fill="currentColor"/>
    <rect data-cat-part="pupil" x="-3.8" y="-1" width="3.1" height="1.6" rx=".8" fill="var(--island-cat-pupil)" opacity=".35"/>
   </>
  case 'half':
   return <>
    <path data-cat-part="eye" d="M-7.2 -1.2 H7.2 V3.4 Q7.2 6 4.4 6 H-4.4 Q-7.2 6 -7.2 3.4 Z" fill="currentColor"/>
    <rect data-cat-part="pupil" x="-3.3" y="0.8" width="3.1" height="1.6" rx=".8" fill="var(--island-cat-pupil)" opacity=".35"/>
   </>
  case 'sad':
   return <>
    <path data-cat-part="eye" d={side==='left'?'M-7.2 1.6 L6.6 -4.2 Q7.4 5.6 3.6 6 H-4.4 Q-7.2 6 -7.2 1.6 Z':'M-6.6 -4.2 L7.2 1.6 Q7.2 6 4.4 6 H-3.6 Q-7.4 5.6 -6.6 -4.2 Z'} fill="currentColor"/>
    <circle data-cat-part="pupil" cx={side==='left'?1.2:-1.2} cy="1.8" r="1.4" fill="var(--island-cat-pupil)" opacity=".38"/>
   </>
  case 'angry':
   return <>
    <path data-cat-part="eye" d={side==='left'?'M-6.5 -1 Q0 -4.5 6.5 .2 Q6.3 5.8 0 5.8 Q-6.3 5.8 -6.5 -1Z':'M-6.5 .2 Q0 -4.5 6.5 -1 Q6.3 5.8 0 5.8 Q-6.3 5.8 -6.5 .2Z'} fill="currentColor"/>
    <circle data-cat-part="pupil" cx={side==='left'?-1.5:1.5} cy="2" r="1.4" fill="var(--island-cat-pupil)" opacity=".38"/>
   </>
  case 'happy':
   return <path data-cat-part="eye" d="M-7 2.8 Q0 -6 7 2.8" fill="none" stroke="currentColor" strokeWidth="3.1" strokeLinecap="round"/>
  case 'joy':
   return <path data-cat-part="eye" d="M-6.6 3.2 L0 -4 L6.6 3.2" fill="none" stroke="currentColor" strokeWidth="2.9" strokeLinecap="round" strokeLinejoin="round"/>
  case 'wink':
   return <path data-cat-part="eye" d="M-7 1 Q0 -3.4 7 1" fill="none" stroke="currentColor" strokeWidth="2.7" strokeLinecap="round"/>
  case 'upArc':
   return <path data-cat-part="eye" d="M-6.8 -0.8 Q0 4.3 6.8 -0.8" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round"/>
  case 'closed':
   return <path data-cat-part="eye" d="M-7 0.4 H7" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"/>
  case 'heart':
   return <path data-cat-part="eye" d="M0 5.4 C-5.8 1.6 -7.8 -3.4 -4 -5.8 C-1.6 -7.2 0 -4.6 0 -3.4 C0 -4.6 1.6 -7.2 4 -5.8 C7.8 -3.4 5.8 1.6 0 5.4 Z" fill="currentColor"/>
  case 'star':
   return <path data-cat-part="eye" d="M0 -6.6 L2.1 -2.1 L6.6 0 L2.1 2.1 L0 6.6 L-2.1 2.1 L-6.6 0 L-2.1 -2.1 Z" fill="currentColor"/>
  case 'cross':
   return <path data-cat-part="eye" d="M-5.5 1.8 Q0 -3.8 5.5 1.8" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round"/>
  case 'ring':
   return <circle data-cat-part="eye" cx="0" cy="0" r="4.9" fill="none" stroke="currentColor" strokeWidth="2.4"/>
  case 'dot':
   return <circle data-cat-part="eye" cx="0" cy="0" r="2.7" fill="currentColor"/>
  case 'spiral':
   return <path data-cat-part="eye" d="M-4.8 1 Q-4.4 -4.2 .3 -4.3 Q5 -4 4.8 1 Q4.4 4.6 0 4.6 Q-3.8 4.5 -4.8 1Z" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round"/>
  case 'pixel':
   return <g data-cat-part="eye" fill="currentColor">
    <rect x="-5.6" y="-5" width="4.6" height="4.2" rx="1.2"/>
    <rect x="1" y="-5" width="4.6" height="4.2" rx="1.2"/>
    <rect x="-5.6" y="0.8" width="4.6" height="4.2" rx="1.2"/>
    <rect x="1" y="0.8" width="4.6" height="4.2" rx="1.2"/>
   </g>
  case 'bolt':
   return <path data-cat-part="eye" d="M0 -5.6 Q1.7 -1.7 5.6 0 Q1.7 1.7 0 5.6 Q-1.7 1.7 -5.6 0 Q-1.7 -1.7 0 -5.6Z" fill="currentColor"/>
  default:
   return <>
    <ellipse data-cat-part="eye" rx="5.95" ry="5.8" fill="currentColor"/>
    <circle data-cat-part="pupil" cx="-.8" cy="-.25" r="2.45" fill="var(--island-cat-pupil)"/><circle cx="-.2" cy="-1.5" r=".95" fill="currentColor"/>
   </>
 }
}

function renderMouth(mouth:RobotMouth){
 switch(mouth){
  case 'none':return null
  case 'smile':return <path data-cat-part="mouth" d="M29.8 18.6 Q34 22.3 38.2 18.6" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"/>
  case 'grin':return <path data-cat-part="mouth" d="M28.8 18 Q34 23.2 39.2 18 Q34 20 28.8 18 Z" fill="currentColor" stroke="currentColor" strokeWidth="1.1" strokeLinejoin="round"/>
  case 'flat':return <path data-cat-part="mouth" d="M30.2 19.6 H37.8" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"/>
  case 'wave':return <path data-cat-part="mouth" d="M28.8 19.6 Q30.6 17.7 32.5 19.6 Q34.4 21.5 36.3 19.6 Q37.8 18.1 39.2 19.6" fill="none" stroke="currentColor" strokeWidth="1.55" strokeLinecap="round"/>
  case 'o':return <ellipse data-cat-part="mouth" cx="34" cy="19.6" rx="2.2" ry="2.5" fill="none" stroke="currentColor" strokeWidth="1.65"/>
  case 'sad':return <path data-cat-part="mouth" d="M30.2 21.4 Q34 17.9 37.8 21.4" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"/>
  case 'zigzag':return <path data-cat-part="mouth" d="M28.8 20.4 L31 18.2 L33.1 20.5 L35.2 18.2 L37.3 20.5 L39.2 18.6" fill="none" stroke="currentColor" strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round"/>
  case 'cute':return <path data-cat-part="mouth" d="M29.8 18.8 Q31.9 21.5 34 19.2 Q36.1 21.5 38.2 18.8" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"/>
  case 'dots':return <g data-cat-part="mouth" fill="currentColor"><circle cx="30.6" cy="19.6" r="1.05"/><circle cx="34" cy="19.6" r="1.05"/><circle cx="37.4" cy="19.6" r="1.05"/></g>
  case 'eq':return <g data-cat-part="mouth" fill="currentColor"><rect x="29.6" y="18.2" width="1.8" height="3.2" rx=".9"/><rect x="33.1" y="17.2" width="1.8" height="4.8" rx=".9"/><rect x="36.6" y="18.5" width="1.8" height="2.8" rx=".9"/></g>
  case 'smirk':return <path data-cat-part="mouth" d="M30.2 20.2 Q34.6 20.8 38.4 18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"/>
 }
}

function renderDetail(detail?:RobotDetail){
 switch(detail){
  case 'blush':return <g data-robot-detail="blush" stroke="var(--island-robot-blush,#ff7d95)" strokeWidth="1.25" strokeLinecap="round" opacity=".92"><path d="M8.6 18.6 L10.2 15.6 M11.1 18.6 L12.7 15.6 M13.6 18.6 L15.2 15.6"/><path d="M52.8 18.6 L54.4 15.6 M55.3 18.6 L56.9 15.6 M57.8 18.6 L59.4 15.6"/></g>
  case 'sparkles':return <path data-robot-detail="sparkles" d="M4.5 2.5 L5.4 4.6 L7.5 5.5 L5.4 6.4 L4.5 8.5 L3.6 6.4 L1.5 5.5 L3.6 4.6 Z M63.5 2.5 L64.4 4.6 L66.5 5.5 L64.4 6.4 L63.5 8.5 L62.6 6.4 L60.5 5.5 L62.6 4.6 Z" fill="currentColor" opacity=".82"/>
  case 'zzz':return <path data-robot-detail="zzz" d="M58 5.2 H62.2 L58 9.2 H62.2 M63.4 2 H66.2 L63.4 4.6 H66.2" fill="none" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round" opacity=".85"/>
  case 'heart':return <path data-robot-detail="heart" d="M62.5 7.4 C59.8 5.6 59 3.4 60.7 2.4 C61.7 1.8 62.5 2.8 62.5 3.4 C62.5 2.8 63.3 1.8 64.3 2.4 C66 3.4 65.2 5.6 62.5 7.4 Z" fill="currentColor" opacity=".88"/>
  case 'bolt':return <path data-robot-detail="bolt" d="M63.4 1.8 L59.8 6.4 H62.4 L61.2 10.2 L65.2 5.4 H62.6 Z" fill="currentColor" opacity=".88"/>
  case 'sweat':return <path data-robot-detail="sweat" d="M62.5 2.4 Q65 6.4 62.5 8.2 Q60 6.4 62.5 2.4 Z" fill="currentColor" opacity=".82"/>
  case 'question':return <g data-robot-detail="question"><path d="M60.8 4.2 Q60.8 2 63 2 Q65 2 65 4 Q65 5.4 63 6.2 V7.1" fill="none" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round"/><circle cx="63" cy="9.2" r=".85" fill="currentColor"/></g>
  case 'exclaim':return <g data-robot-detail="exclaim" fill="currentColor"><rect x="61.9" y="1.8" width="2" height="5.2" rx="1"/><circle cx="62.9" cy="9" r="1"/></g>
  case 'music':return <g data-robot-detail="music" fill="currentColor"><circle cx="60.4" cy="8.4" r="1.4"/><circle cx="64.8" cy="7.4" r="1.4"/><path d="M61.6 8.2 V3.2 L66 2.2 V7.2" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round"/></g>
  case 'wifi':return <path data-robot-detail="wifi" d="M59.4 4.8 Q62.5 2.2 65.6 4.8 M60.6 6.8 Q62.5 5.1 64.4 6.8 M62.5 8.8 L62.51 8.8" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round"/>
  case 'thought':return <g data-robot-detail="thought" fill="currentColor" opacity=".85"><circle cx="59.6" cy="5.8" r="1"/><circle cx="62.2" cy="3.8" r="1.45"/><circle cx="65.2" cy="2.6" r="1.1"/></g>
  case 'anger':return <path data-robot-detail="anger" d="M60 3.2 L62 5.2 L60 7.2 M65.4 3.2 L63.4 5.2 L65.4 7.2" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round"/>
  case 'scan':return <path data-robot-detail="scan" d="M2.5 6 V18 M65.5 6 V18" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeDasharray="2 2.5" opacity=".7"/>
  case 'battery':return <g data-robot-detail="battery" stroke="currentColor" fill="none"><rect x="58.4" y="3.4" width="6.8" height="4.4" rx="1" strokeWidth="1.15"/><rect x="59.6" y="4.6" width="3.8" height="2" rx=".4" fill="currentColor" stroke="none"/><path d="M65.8 4.8 V6.4" strokeWidth="1.2" strokeLinecap="round"/></g>
  case 'fire':return <path data-robot-detail="fire" d="M62.6 2 C64.8 4.6 65.6 7.8 62.6 9.4 C59.8 8 60.4 5.2 61.6 3.8 C61.4 5.2 62.4 5.6 62.6 2 Z" fill="currentColor" opacity=".88"/>
  default:return null
 }
}

/** Original decorative OLED robot vector. One timeout per expression, not an
 * animation JavaScript loop or frame callback. Local eye transforms are CSS-only.
 * Mount only in the collapsed, genuinely idle Island. Background/explicit app
 * Reduce motion always pause. An explicit opt-in may change discrete expressions
 * under OS reduced motion; CSS transitions and repeating movement remain disabled. */
// Curated sequential cute story arc (never jumps randomly to unrelated moods).
const CUTE_COHESIVE_ARC:readonly RobotFaceSpec[]=BASE_ROBOT_REACTIONS.filter(item=>
 !['angry','cross','spiral','sad'].includes(item.eyes[0].shape)&&
 !['angry','cross','spiral','sad'].includes(item.eyes[1].shape)&&
 !['zigzag','sad'].includes(item.mouth)&&
 !['anger','sweat'].includes(item.detail??'none')
)

export const IslandIdleFace=memo(function IslandIdleFace({explicitMotion=false}:{explicitMotion?:boolean}={}){
 const [expression,setExpression]=useState<Expression>(CUTE_COHESIVE_ARC[0].expression)
 const [animated,setAnimated]=useState(false)
 const [blinkingSwap,setBlinkingSwap]=useState(false)
 useEffect(()=>{
  let timeout:number|undefined,swapTimeout:number|undefined,index=0,stopped=false
  const reduced=window.matchMedia?.('(prefers-reduced-motion: reduce)')
  const allowed=()=>!stopped&&document.visibilityState==='visible'&&(!reduced?.matches||explicitMotion)&&!document.documentElement.classList.contains('reduce-motion')&&!hasActiveOperations()
  const clear=()=>{
   if(timeout!==undefined)window.clearTimeout(timeout)
   if(swapTimeout!==undefined)window.clearTimeout(swapTimeout)
   timeout=undefined;swapTimeout=undefined
  }
  const schedule=(duration:number)=>{
   clear()
   if(!allowed())return
   timeout=window.setTimeout(()=>{
    timeout=undefined
    if(!allowed())return
    const nextIndex=(index+1)%CUTE_COHESIVE_ARC.length
    const nextFace=CUTE_COHESIVE_ARC[nextIndex]
    const useBlink=!reduced?.matches&&!document.documentElement.classList.contains('reduce-motion')
    if(useBlink){
     // Close eyes smoothly, swap face while closed, then open into the related mood
     setBlinkingSwap(true)
     swapTimeout=window.setTimeout(()=>{
      swapTimeout=undefined
      if(!allowed()){setBlinkingSwap(false);return}
      index=nextIndex
      setExpression(nextFace.expression)
      setBlinkingSwap(false)
      schedule(nextFace.duration)
     },140)
    }else{
     index=nextIndex
     setExpression(nextFace.expression)
     schedule(nextFace.duration)
    }
   },duration)
  }
  const sync=()=>{
   if(!allowed()){clear();index=0;setBlinkingSwap(false);setAnimated(false);setExpression(CUTE_COHESIVE_ARC[0].expression);return}
   setAnimated(true)
   if(timeout===undefined&&swapTimeout===undefined)schedule(CUTE_COHESIVE_ARC[index].duration)
  }
  const unsubscribeActivity=subscribeOperationActivity(sync)
  document.addEventListener('visibilitychange',sync)
  if(reduced?.addEventListener)reduced.addEventListener('change',sync)
  else reduced?.addListener?.(sync)
  const observer=new MutationObserver(sync);observer.observe(document.documentElement,{attributes:true,attributeFilter:['class']})
  sync()
  return()=>{stopped=true;clear();observer.disconnect();unsubscribeActivity();document.removeEventListener('visibilitychange',sync);if(reduced?.removeEventListener)reduced.removeEventListener('change',sync);else reduced?.removeListener?.(sync)}
 },[explicitMotion])

 const face:RobotFaceSpec=CUTE_COHESIVE_ARC.find(item=>item.expression===expression)??CUTE_COHESIVE_ARC[0]
 const renderEye=(side:'left'|'right',cx:number,spec:RobotEyeSpec)=>{
  const blinkable=filledLed(spec.shape)||spec.shape==='ring'||spec.shape==='pixel'
  const inner=<g className="island-cat-pupil" style={{transform:'translate('+spec.x+'px, '+spec.y+'px)'+(spec.scale&&spec.scale!==1?' scale('+spec.scale+')':'')}}>
   <g className="island-cat-pupil-motion">
    {renderEyeGlyph(spec.shape,side)}
   </g>
  </g>
  return <g key={side} transform={'translate('+cx+' 10.5)'}>
   <g className={'island-cat-swap-eye'+(blinkingSwap?' swapping':'')}>
    {blinkable?<g className="island-cat-blink-eye">{inner}</g>:inner}
   </g>
  </g>
 }

 return <svg
  className={'island-idle-cat'+(blinkingSwap?' is-swapping':'')}
  viewBox="0 0 68 24"
  aria-hidden="true"
  focusable="false"
  data-expression={expression}
  data-motion={animated?'running':'paused'}
  data-artwork="robot-face-v2"
  data-reaction-count={ROBOT_REACTIONS.length}
 >
  {face.visor&&<rect data-robot-visor="true" x="7" y="1.6" width="54" height="20.8" rx="7.5" fill="none" stroke="currentColor" strokeWidth="1.2" opacity=".45"/>}
  <path data-robot-frame="left" d="M4.8 9.2 V14.8" fill="none" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" opacity=".32"/>
  <path data-robot-frame="right" d="M63.2 9.2 V14.8" fill="none" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" opacity=".32"/>
  {renderEye('left',21.5,face.eyes[0])}
  {renderEye('right',46.5,face.eyes[1])}
  {renderMouth(face.mouth)}
  {renderDetail(face.detail)}
 </svg>
})
