import React from 'react'
import {Bold,Italic,Underline,Strikethrough,Quote,List,ListOrdered,ListChecks} from 'lucide-react'
import type {Editor} from '@tiptap/core'
export const compactMarks=['bold','italic','underline','strike','blockquote','taskList','bulletList','orderedList'] as const
// Native color inputs accept only opaque #rrggbb values. Reflect a uniform
// authored selection; mixed/absent/unsupported colors retain the existing
// picker defaults without changing document content or normalizing marks.
function colorHex(value:unknown):string|undefined{
 if(typeof value!=='string')return
 const v=value.trim().toLowerCase()
 if(/^#[0-9a-f]{6}$/.test(v))return v
 if(/^#[0-9a-f]{3}$/.test(v))return '#'+[...v.slice(1)].map(c=>c+c).join('')
 const rgb=v.match(/^rgb\(\s*(\d{1,3}),\s*(\d{1,3}),\s*(\d{1,3})\s*\)$/)
 if(rgb){const channels=rgb.slice(1).map(Number);if(channels.every(n=>n<=255))return '#'+channels.map(n=>n.toString(16).padStart(2,'0')).join('')}
}
export function selectedEditorColors(ed:Editor,textDefault='#222222'){
 const uniform=(mark:string,fallback:string)=>{
  const raw=ed.getAttributes(mark).color,hex=colorHex(raw)
  return hex&&ed.isActive(mark,{color:raw})?hex:fallback
 }
 return {textColor:uniform('textStyle',textDefault),highlightColor:uniform('highlight','#fff090')}
}
const actions=[
 {label:'Bold',mark:'bold',Icon:Bold,run:(e:Editor)=>e.chain().focus().toggleBold().run()},
 {label:'Italic',mark:'italic',Icon:Italic,run:(e:Editor)=>e.chain().focus().toggleItalic().run()},
 {label:'Underline',mark:'underline',Icon:Underline,run:(e:Editor)=>e.chain().focus().toggleUnderline().run()},
 {label:'Strikethrough',mark:'strike',Icon:Strikethrough,run:(e:Editor)=>e.chain().focus().toggleStrike().run()},
 {label:'Quote',mark:'blockquote',Icon:Quote,run:(e:Editor)=>e.chain().focus().toggleBlockquote().run()},
 {label:'Checklist',mark:'taskList',Icon:ListChecks,run:(e:Editor)=>e.chain().focus().toggleTaskList().run()},
 {label:'Bullets',mark:'bulletList',Icon:List,run:(e:Editor)=>e.chain().focus().toggleBulletList().run()},
 {label:'Numbered list',mark:'orderedList',Icon:ListOrdered,run:(e:Editor)=>e.chain().focus().toggleOrderedList().run()},
]
export function CompactToolbar({active,heading,textColor,highlightColor,disabled,run}:{active:readonly string[];heading:string;textColor:string;highlightColor:string;disabled:boolean;run:(f:(e:Editor)=>unknown)=>void}){
 const button=({label,mark,Icon,run:command}:typeof actions[number])=><button key={mark} type="button" title={label} aria-label={label} disabled={disabled} aria-pressed={active.includes(mark)} className={active.includes(mark)?'pressed':''} onMouseDown={e=>e.preventDefault()} onClick={()=>run(command)}><Icon aria-hidden="true" size={17}/></button>
 return <>{actions.slice(0,4).map(button)}<label className="compact-color" title="Text color"><span aria-hidden="true">A</span><input type="color" aria-label="Text color" disabled={disabled} value={textColor} onChange={ev=>run(e=>e.chain().focus().setColor(ev.target.value).run())}/></label><label className="compact-color" title="Highlight color"><span aria-hidden="true">▰</span><input type="color" aria-label="Highlight color" disabled={disabled} value={highlightColor} onChange={ev=>run(e=>e.chain().focus().setHighlight({color:ev.target.value}).run())}/></label>{actions.slice(4).map(button)}<select aria-label="Heading" title="Text / Heading" disabled={disabled} value={heading} onChange={ev=>run(e=>ev.target.value==='p'?e.chain().focus().setParagraph().run():e.chain().focus().setHeading({level:Number(ev.target.value) as 1|2|3|4|5|6}).run())}><option value="p">Text</option>{[1,2,3,4,5,6].map(level=><option key={level} value={level}>Heading {level}</option>)}</select></>
}
