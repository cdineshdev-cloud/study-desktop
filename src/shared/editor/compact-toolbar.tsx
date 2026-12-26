import React,{useState} from 'react'
import {Bold,Italic,Underline,Strikethrough,Quote,List,ListOrdered,ListChecks,Eraser,Palette} from 'lucide-react'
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
const swatches={text:['#222222','#c62828','#1565c0','#2e7d32','#6a1b9a','#e65100','#ffffff'],highlight:['#fff090','#ffb3b3','#ffd599','#bce8bc','#a8d8ff','#e1c9f5']} as const
export function EditorColorControl({kind,value,clearable,disabled,run,compact=false,caption}:{kind:'text'|'highlight';value:string;clearable:boolean;disabled:boolean;run:(f:(e:Editor)=>unknown)=>void;compact?:boolean;caption?:React.ReactNode}){
 const [open,setOpen]=useState(false),label=kind==='text'?'Text color':'Highlight color',clearLabel=kind==='text'?'Clear text color':'Clear highlight'
 const choose=(color:string)=>run(e=>kind==='text'?e.chain().focus().setColor(color).run():e.chain().focus().setHighlight({color}).run())
 const unset=()=>run(e=>kind==='text'?e.chain().focus().unsetColor().run():e.chain().focus().unsetHighlight().run())
 return <div className="editor-color-palette" onKeyDown={event=>{if(event.key==='Escape'&&open){event.preventDefault();event.stopPropagation();setOpen(false)}}}>
  <label className={compact?'compact-color':undefined} title={label}>{compact?<span aria-hidden="true">{kind==='text'?'A':'▰'}</span>:caption??label}<input type="color" aria-label={label} disabled={disabled} value={value} onChange={ev=>choose(ev.target.value)}/></label>
  <button type="button" className="editor-color-palette-toggle" title={label+' palette'} aria-label={label+' palette'} aria-expanded={open} disabled={disabled} onMouseDown={e=>e.preventDefault()} onClick={()=>setOpen(x=>!x)}><Palette aria-hidden="true" size={17}/></button>
  {clearable&&<button type="button" title={clearLabel} aria-label={clearLabel} disabled={disabled} onMouseDown={e=>e.preventDefault()} onClick={unset}><Eraser aria-hidden="true" size={17}/>{!compact&&<span>{clearLabel}</span>}</button>}
  {open&&!disabled&&<div className="editor-color-swatches" role="group" aria-label={label+' swatches'}>{swatches[kind].map(color=><button type="button" key={color} className="editor-color-swatch" title={(kind==='text'?'Set text color ':'Set highlight color ')+color} aria-label={(kind==='text'?'Set text color ':'Set highlight color ')+color} aria-pressed={clearable&&value===color} onMouseDown={e=>e.preventDefault()} onClick={()=>{choose(color);setOpen(false)}}><span aria-hidden="true" style={{backgroundColor:color}}/></button>)}</div>}
 </div>
}
export function CompactToolbar({active,heading,textColor,highlightColor,clearTextColor=false,clearHighlight=false,disabled,run}:{active:readonly string[];heading:string;textColor:string;highlightColor:string;clearTextColor?:boolean;clearHighlight?:boolean;disabled:boolean;run:(f:(e:Editor)=>unknown)=>void}){
 const button=({label,mark,Icon,run:command}:typeof actions[number])=><button key={mark} type="button" title={label} aria-label={label} disabled={disabled} aria-pressed={active.includes(mark)} className={active.includes(mark)?'pressed':''} onMouseDown={e=>e.preventDefault()} onClick={()=>run(command)}><Icon aria-hidden="true" size={17}/></button>
 return <>{actions.slice(0,4).map(button)}<EditorColorControl compact kind="text" value={textColor} clearable={clearTextColor} disabled={disabled} run={run}/><EditorColorControl compact kind="highlight" value={highlightColor} clearable={clearHighlight} disabled={disabled} run={run}/>{actions.slice(4).map(button)}<select aria-label="Heading" title="Text / Heading" disabled={disabled} value={heading} onChange={ev=>run(e=>ev.target.value==='p'?e.chain().focus().setParagraph().run():e.chain().focus().setHeading({level:Number(ev.target.value) as 1|2|3|4|5|6}).run())}><option value="p">Text</option>{[1,2,3,4,5,6].map(level=><option key={level} value={level}>Heading {level}</option>)}</select></>
}
