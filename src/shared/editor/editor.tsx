import React,{useEffect,useRef,useState} from 'react'
import {Image as ImageIcon,GitBranch,Type,AlignLeft,AlignCenter,AlignRight,AlignJustify,Table2,Code2,Braces,Link2,Ellipsis,IndentIncrease,IndentDecrease,Quote,Minus,Rows3,Columns3,Trash2,Undo2,Redo2,Search,Highlighter} from 'lucide-react'
import {CompactToolbar,selectedEditorColors} from './compact-toolbar'
import {Editor,Node,mergeAttributes,Extension} from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import {TextStyleKit} from '@tiptap/extension-text-style'
import Highlight from '@tiptap/extension-highlight'
import TextAlign from '@tiptap/extension-text-align'
import {TaskList,TaskItem} from '@tiptap/extension-list'
import {TableKit} from '@tiptap/extension-table'
import CodeBlockLowlight from '@tiptap/extension-code-block-lowlight'
import {lowlight} from './syntax'
import {mountMedia,attrs,modal,pick,storeFile,rasterMime,field,B,videoId,type MediaAttrs} from '../common'
import {recordNativeClipboardText,registerManualPasteTarget,notifyClipboardTarget} from '../../desktop/clipboard'
import {link,clean,toast,db,type Asset} from '../../storage/store'
import {LINKED_FLOWCHART_SELECTOR,mountLinkedFlowchart,savedFlowchart} from '../../features/flowcharts/linked-flowchart'
import type {ImageQuality} from '../../features/media/image-choice'
import {FlowchartLinkPicker} from '../../features/notes/flowchart-link-picker'
const createMedia=(resolveAttachment?:(id:string)=>Promise<Asset|undefined>)=>Node.create({
 name:'media',group:'block',atom:true,draggable:true,
 addAttributes(){return Object.fromEntries(attrs.map(k=>[k,{default:null,parseHTML:(el:HTMLElement)=>el.dataset[k]||null,renderHTML:(a:MediaAttrs)=>a[k]?{['data-'+k]:a[k]}:{}}]))},
 parseHTML(){return [{tag:'figure[data-asset],figure[data-src]'}]},
 renderHTML({HTMLAttributes}){return ['figure',mergeAttributes(HTMLAttributes)]},
 addNodeView(){return ({node,editor,getPos})=>{
  const dom=document.createElement('figure');let dispose=()=>{};
  const render=()=>{dispose();dispose=mountMedia(dom,node.attrs as MediaAttrs,data=>{
   const p=getPos();if(typeof p==='number')editor.chain().focus().setNodeSelection(p).updateAttributes('media',data).run()
  },()=>{const p=getPos();if(typeof p==='number')editor.chain().focus().deleteRange({from:p,to:p+node.nodeSize}).run()},resolveAttachment)};
  render();return {dom,update(n){if(n.type!==node.type)return false;node=n;render();return true},destroy(){dispose()},stopEvent(e){return e.target instanceof HTMLElement&&!!e.target.closest('button,a,img,input,video,audio')}}
 }}
})
// Always parse the marker so existing linked diagrams survive rich edits
// even when the editor does not expose a new insertion control.
const LinkedFlowchartNode=Node.create({
 name:'linkedFlowchart',group:'block',atom:true,draggable:true,
 addAttributes(){return {flowchart:{default:null,parseHTML:el=>el.getAttribute('data-flowchart'),renderHTML:a=>typeof a.flowchart==='string'?{'data-flowchart':a.flowchart}:{}}}},
 parseHTML(){return [{tag:LINKED_FLOWCHART_SELECTOR}]},
 renderHTML({HTMLAttributes}){return ['figure',mergeAttributes(HTMLAttributes)]},
 addNodeView(){return ({node,editor,getPos})=>{
  const dom=document.createElement('figure');const dispose=mountLinkedFlowchart(dom,String(node.attrs.flowchart??''),()=>{const p=getPos();if(typeof p==='number')editor.chain().focus().deleteRange({from:p,to:p+node.nodeSize}).run()})
  return {dom,destroy:dispose,stopEvent(e){return e.target instanceof HTMLElement&&!!e.target.closest('button,img')}}
 }}
})
const Indent=Extension.create({name:'indent',addGlobalAttributes(){return [{types:['paragraph','heading'],attributes:{indent:{default:0,parseHTML:el=>Math.max(0,Math.min(8,parseInt(el.style.marginLeft)||0)/24),renderHTML:a=>a.indent?{style:'margin-left:'+a.indent*24+'px'}:{}}}}]}})
export type RichEditorProps={initial:string,toolbarMode?:'full'|'basic'|'notes',accessibleLabel?:string,surfaceClassName?:string,imagesOnly?:boolean,disabled?:boolean,flowchartLinkOwner?:string,allowHd?:boolean,onChange:(html:string)=>void,storeAttachment?:(file:File,image:boolean,quality?:ImageQuality)=>Promise<string>,resolveAttachment?:(id:string)=>Promise<Asset|undefined>,onAttachmentBusy?:(busy:boolean)=>void,onReady?:(ready:boolean)=>void,onReadHtml?:(read:(()=>string)|undefined)=>void,onPlainTextPaste?:(text:string)=>void}
export default function RichEditor({initial,toolbarMode='full',accessibleLabel,surfaceClassName,imagesOnly,disabled,flowchartLinkOwner,allowHd,onChange,storeAttachment,resolveAttachment,onAttachmentBusy,onReady,onReadHtml,onPlainTextPaste}:RichEditorProps){
 const ref=useRef<HTMLDivElement>(null), editor=useRef<Editor|null>(null),change=useRef(onChange);change.current=onChange
 const plainPaste=useRef(onPlainTextPaste);plainPaste.current=onPlainTextPaste
 const [ready,setReady]=useState(false),[more,setMore]=useState(false),[active,setActive]=useState(''),[textStyle,setTextStyle]=useState('p')
 const [textColor,setTextColor]=useState(toolbarMode==='basic'?'#222222':'#000000'),[highlightColor,setHighlightColor]=useState('#fff090')
 const [pending,setPending]=useState(0),[fontSize,setFontSize]=useState('16px'),[inTable,setInTable]=useState(false)

 const marks=['bold','italic','underline','strike','bulletList','orderedList','taskList','code','codeBlock','blockquote']
 const syncColors=(e:Editor)=>{const colors=selectedEditorColors(e,toolbarMode==='basic'?'#222222':'#000000');setTextColor(colors.textColor);setHighlightColor(colors.highlightColor)}
 const syncActive=(e:Editor)=>{syncColors(e);setActive(marks.filter(m=>e.isActive(m)).join(' '));const level=e.getAttributes('heading').level;setTextStyle(e.isActive('heading')&&level>=1&&level<=6?String(level):'p');if(toolbarMode==='notes'){const size=e.getAttributes('textStyle').fontSize;setFontSize(typeof size==='string'&&/^\d+(?:\.\d+)?px$/.test(size)?size:'16px');setInTable(e.isActive('table'))}}
 useEffect(()=>{
  let alive=true,queue=Promise.resolve();let queued=0;const lifetime=new AbortController()
  const surface=ref.current!;const knownAssets=new Set<string>()
  void db.assets.toCollection().primaryKeys().then(ids=>ids.forEach(id=>knownAssets.add(String(id)))).catch(()=>{})
  const sanitizePaste=(html:string)=>{
   const t=document.createElement('template');t.innerHTML=clean(html)
   for(const el of t.content.querySelectorAll<HTMLElement>('figure')){
    if(el.dataset.asset&&!knownAssets.has(el.dataset.asset)){
     const p=document.createElement('p');p.textContent='[Attachment not available in this workspace]';el.replaceWith(p)
    }
   }
   return t.innerHTML
  }
  const updatePending=()=>{surface.closest('.rich-editor')?.toggleAttribute('data-attachment-busy',queued>0);if(alive){setPending(queued);onAttachmentBusy?.(queued>0);notifyClipboardTarget()}}
  const insertFile=async(f:File,ed:Editor,choose=false)=>{
   try{
    // New binary ingestion is image-only, including OS paste/drop and the
    // internal insertion event. Sniff bytes, not the supplied file extension
    // or MIME. Reject before opening a chooser or invoking any write/stage
    // callback. Existing generic asset references and URL media are separate.
    if(!await rasterMime(f))throw Error('Choose a supported raster image: PNG, JPEG, WebP, GIF or BMP. Nothing was saved.')
    if(!alive||ed.isDestroyed)return
    let quality:ImageQuality='compressed'
    if(choose){const chosen=await (await import('../../features/media/image-choice')).chooseImageFile(f,lifetime.signal,allowHd??!!storeAttachment);if(!chosen)return;f=chosen.file;quality=chosen.quality}
    if(!alive||ed.isDestroyed)return
    if(!await rasterMime(f))throw Error('Choose a supported raster image: PNG, JPEG, WebP, GIF or BMP. Nothing was saved.')
    if(!alive||ed.isDestroyed)return
    const asset=await (storeAttachment?storeAttachment(f,true,quality):storeFile(f,true))
    knownAssets.add(asset)
    if(!alive||ed.isDestroyed){if(!storeAttachment)toast('Attachment saved locally but the editor closed before it could be inserted.');return}
    // Media upload is an insertion, not a replacement. The live selection may
    // cover an existing atom (or selected text), particularly after a previous
    // upload, or may have moved while asynchronous image processing completed.
    // Insert at its end to preserve all selected material. Do not steal focus
    // from another window while this editor remains mounted in the background.
    const inserted=ed.commands.insertContentAt(ed.state.selection.to,{type:'media',attrs:{asset,media:'image',caption:f.name,width:'90',align:'center'}})
    if(!inserted)toast('Could not insert attachment. Try another location.')
   }catch(e){toast((e as Error).message)}
  };
  const enqueueFiles=(files:File[],ed:Editor,choose=false)=>{queued+=files.length;updatePending();for(const f of files){queue=queue.then(()=>insertFile(f,ed,choose)).finally(()=>{queued--;updatePending()})}}
  const ed=new Editor({element:ref.current!,extensions:[StarterKit.configure({codeBlock:false,...(toolbarMode==='basic'?{trailingNode:false as const}:{}),link:{openOnClick:false}}),TextStyleKit,Highlight.configure({multicolor:true}),TextAlign.configure({types:['heading','paragraph']}),TaskList,TaskItem.configure({nested:true}),TableKit.configure({table:{resizable:false}}),CodeBlockLowlight.configure({lowlight}),createMedia(resolveAttachment),LinkedFlowchartNode,Indent],content:clean(initial||''),parseOptions:{preserveWhitespace:'full'},editorProps:{attributes:{class:'editor tiptap'+(surfaceClassName?' '+surfaceClassName:''),role:'textbox','aria-label':accessibleLabel||'Rich text content','aria-multiline':'true'},handleDOMEvents:{copy(view,event){
   if(!event.isTrusted||!(event.target instanceof Element)||event.target.closest('input,textarea,select,[contenteditable=false]'))return false
   const selection=view.state.selection,node=(selection as import('@tiptap/pm/state').NodeSelection).node
   // Saved image refs use the explicit copy action; do not intercept OS copy.
   if(!selection.empty&&node?.type.name!=='media'){const text=view.state.doc.textBetween(selection.from,selection.to,'\n');recordNativeClipboardText(event,text)}
   return false
  }},handlePaste(_v,e){const files=Array.from(e.clipboardData?.files??[]);if(!files.length){const text=e.clipboardData?.getData('text/plain');if(text)plainPaste.current?.(text);return false}enqueueFiles(files,ed);return true},handleDrop(_v,e){const files=Array.from(e.dataTransfer?.files??[]);if(!files.length)return false;enqueueFiles(files,ed);return true},transformPastedHTML:sanitizePaste},onUpdate:({editor})=>{change.current(editor.getHTML());syncActive(editor)},onSelectionUpdate:({editor})=>syncActive(editor),onTransaction:({editor,transaction})=>{if(transaction.storedMarksSet&&!transaction.docChanged&&!transaction.selectionSet)syncColors(editor)}})
  editor.current=ed
  const unregisterPaste=storeAttachment?registerManualPasteTarget({element:ed.view.dom,label:()=>surface.closest('.window,dialog')?.getAttribute('aria-label')||'Active editor',available:()=>alive&&!ed.isDestroyed&&!queued&&ed.isEditable&&!surface.closest('[inert],[hidden],fieldset[disabled]'),insert:async(clip,guard)=>{
   guard()
   if(clip.kind==='text'){
    const lines=clip.text.split(/\r\n?|\n/),content=lines.length===1?{type:'text',text:clip.text}:lines.map(text=>({type:'paragraph',content:text?[{type:'text',text}]:[]}))
    return ed.commands.insertContentAt(ed.state.selection.to,content)
   }
   const asset=await db.assets.get(clip.assetId)
   if(!asset||!/^image\/(png|jpeg|webp|gif|avif|bmp)$/.test(asset.blob.type)||await rasterMime(asset.blob)!==asset.blob.type)throw Error('Copied image no longer available. Copy it again.')
   guard();knownAssets.add(asset.id)
   return ed.commands.insertContentAt(ed.state.selection.to,{type:'media',attrs:{asset:asset.id,media:'image',caption:asset.name,width:'90',align:'center'}})
  }}):()=>{}
  syncActive(ed);onReadHtml?.(()=>ed.getHTML());setReady(true);onReady?.(true)
  // A soft keyboard can shrink the visual viewport without changing focus.
  // Only reveal the focused, visible editor on a shrink, never on expansion.
  const vv=window.visualViewport
  let lastHeight=vv?.height??window.innerHeight,keepFrame=0
  const keepVisible=()=>{
   keepFrame=0
   const nextHeight=vv?.height??window.innerHeight,shrunk=nextHeight<lastHeight-1
   lastHeight=nextHeight
   if(!shrunk||!alive||ed.isDestroyed||!ed.isEditable||document.visibilityState==='hidden')return
   const mobileViewport=window.innerWidth<=650||!!window.matchMedia?.('(pointer: coarse)').matches||(!!vv&&vv.height<window.innerHeight-40)
   if(!mobileViewport||surface.closest('[inert],[hidden],fieldset[disabled]')||surface.offsetParent===null)return
   const focused=document.activeElement
   if(!focused||(focused!==ed.view.dom&&!ed.view.dom.contains(focused)))return
   const top=vv?.offsetTop??0,bottom=top+nextHeight,rect=ed.view.dom.getBoundingClientRect()
   if(rect.width<=0||rect.height<=0||(rect.top>=top&&rect.bottom<=bottom))return
   // A document taller than the viewport cannot be entirely visible. Avoid
   // disturbing reading/typing if its active caret is already in view.
   if(rect.height>nextHeight){
    const caret=ed.view.coordsAtPos(ed.state.selection.head)
    if(caret.top>=top&&caret.bottom<=bottom)return
    // Nearest alignment of an oversized editor that spans its scrollport
    // may scroll nothing. Reveal the caret itself within each scrollable
    // ancestor's intersection with the shrunken visual viewport.
    let caretTop=caret.top,caretBottom=caret.bottom,moved=false
    for(let parent=ed.view.dom.parentElement;parent&&parent!==document.body&&parent!==document.documentElement;parent=parent.parentElement){
     if(!/^(auto|scroll|overlay)$/.test(getComputedStyle(parent).overflowY)||parent.scrollHeight<=parent.clientHeight)continue
     const box=parent.getBoundingClientRect(),edge=box.top+parent.clientTop
     const visibleTop=Math.max(top,edge),visibleBottom=Math.min(bottom,edge+parent.clientHeight)
     if(visibleBottom<=visibleTop)continue
     const delta=caretTop<visibleTop?caretTop-visibleTop:caretBottom>visibleBottom?caretBottom-visibleBottom:0
     if(!delta)continue
     const before=parent.scrollTop
     parent.scrollTop=Math.max(0,Math.min(parent.scrollHeight-parent.clientHeight,before+delta))
     const actual=parent.scrollTop-before
     caretTop-=actual;caretBottom-=actual;moved ||= actual!==0
    }
    if(moved)return
   }
   ed.view.dom.scrollIntoView({block:'nearest',inline:'nearest'})
  }
  const scheduleKeepVisible=()=>{if(!keepFrame&&alive&&!ed.isDestroyed)keepFrame=requestAnimationFrame(keepVisible)}
  window.addEventListener('resize',scheduleKeepVisible)
  vv?.addEventListener('resize',scheduleKeepVisible)
  const evt=(e:Event)=>{const f=(e as CustomEvent<File>).detail;if(f)enqueueFiles([f],ed)}
  const chooseEvt=(e:Event)=>{const f=(e as CustomEvent<File>).detail;if(f)enqueueFiles([f],ed,true)}
  const snippet=(e:Event)=>{
   const heading=(e as CustomEvent<string>).detail;if(typeof heading!=='string'||!heading.trim())return
   const label=heading.trim().toLowerCase(),aliases=label==='meaning'?['meaning','definition','english meaning']:[label]
   let position:number|undefined
   ed.state.doc.descendants((node,pos)=>{if(position!==undefined||!node.isTextblock)return;const text=node.textContent.trim(),name=text.replace(/:.*$/,'').trim().toLowerCase();if(aliases.includes(name)&&(text.toLowerCase()===name||text.includes(':')))position=pos+node.nodeSize-1})
   if(position!==undefined){ed.chain().focus().setTextSelection(position).run();return}
   // Insert one editable paragraph; never append an empty second paragraph
   // merely to place the caret. Replace the lone initial empty paragraph.
   const doc=ed.state.doc,last=doc.lastChild,end=doc.content.size
   const at=doc.childCount===1&&last?.type.name==='paragraph'&&!last.content.size?{from:0,to:end}:end
   const block={type:'paragraph',content:[{type:'text',text:heading.trim()+':',marks:[{type:'bold'}]},{type:'text',text:' '}]}
   if(ed.commands.insertContentAt(at,block))ed.chain().focus('end').unsetMark('bold').run()
  }
  const dictionary=(e:Event)=>{
   const rows=(e as CustomEvent).detail;if(!Array.isArray(rows)||!rows.length)return
   const blocks=rows.filter(r=>r&&typeof r.label==='string'&&typeof r.text==='string'&&['Definition','Examples','Synonyms','Antonyms'].includes(r.label)).map(r=>({
    type:'paragraph',content:[{type:'text',text:r.label+':',marks:[{type:'bold'}]},
     ...r.text.split('\n').flatMap((line:string,index:number)=>[...(index?[{type:'hardBreak'}]:[]),...(line||!index?[{type:'text',text:(index?'':' ')+line}]:[])])]
   }))
   const doc=ed.state.doc,end=doc.content.size
   const at=doc.childCount===1&&doc.firstChild?.type.name==='paragraph'&&!doc.firstChild.content.size?{from:0,to:end}:end
   if(blocks.length&&ed.commands.insertContentAt(at,blocks)){e.preventDefault();ed.chain().focus('end').unsetMark('bold').run()}
  }
  surface.addEventListener('insert-study-file',evt);surface.addEventListener('choose-study-image',chooseEvt);surface.addEventListener('insert-study-snippet',snippet);surface.addEventListener('insert-study-dictionary',dictionary)
  return ()=>{alive=false;if(keepFrame)cancelAnimationFrame(keepFrame);window.removeEventListener('resize',scheduleKeepVisible);vv?.removeEventListener('resize',scheduleKeepVisible);lifetime.abort();unregisterPaste();onReadHtml?.(undefined);surface.removeEventListener('insert-study-file',evt);surface.removeEventListener('choose-study-image',chooseEvt);surface.removeEventListener('insert-study-snippet',snippet);surface.removeEventListener('insert-study-dictionary',dictionary);ed.destroy();editor.current=null}
 },[])
 useEffect(()=>{if(disabled!==undefined){editor.current?.setEditable(!disabled,false);notifyClipboardTarget()}},[disabled])
 const run=(f:(e:Editor)=>unknown)=>{if(editor.current&&!disabled)f(editor.current)}
 const button=(label:string,f:(e:Editor)=>unknown,caption:React.ReactNode=label,unavailable=false)=>{
  const mark=({'Bold':'bold','Italic':'italic','Underline':'underline','Strikethrough':'strike','Bullets':'bulletList','Numbered list':'orderedList','Checklist':'taskList','Inline code':'code','Code block':'codeBlock','Quote':'blockquote'} as Record<string,string>)[label]
  return <button type="button" key={label} title={label} aria-label={label} disabled={!ready||unavailable||(toolbarMode==='notes'&&!!disabled)} aria-pressed={mark?active.split(' ').includes(mark):undefined} className={mark&&active.split(' ').includes(mark)?'pressed':''} onMouseDown={e=>e.preventDefault()} onClick={()=>run(f)}>{caption}</button>
 }
 const addImage=()=>pick('image/*',f=>ref.current?.dispatchEvent(new CustomEvent('choose-study-image',{detail:f})))
 const addFlowchart=()=>{if(!flowchartLinkOwner)return;modal('Link saved flowchart',close=><FlowchartLinkPicker ownerId={flowchartLinkOwner} onSelect={row=>{
  const current=savedFlowchart(row.id),ed=editor.current;if(!current||!ed||ed.isDestroyed){toast('The saved diagram or note editor is unavailable.');return}
  if(ed.commands.insertContentAt(ed.state.selection.to,{type:'linkedFlowchart',attrs:{flowchart:current.id}}))close();else toast('Could not insert the linked diagram.')
 }}/>)}

 const addLink=(kind:string)=>modal(kind==='link'?'Insert hyperlink':'Insert '+kind+' URL',<label>URL<input name="url" type="url" required placeholder="https://"/></label>,'Insert',f=>{
  const href=link(field(f,'url'));if(!href||(kind!=='link'&&!href.startsWith('https:')))throw Error('Enter a valid link.')
  if(kind==='youtube'&&!videoId(href))throw Error('Enter a YouTube video URL.')
  run(e=>{
   if(kind==='link'){
    if(e.state.selection.empty)e.chain().focus().insertContent({type:'text',text:href,marks:[{type:'link',attrs:{href}}]}).run()
    else e.chain().focus().setLink({href}).run()
   }else e.chain().focus().insertContent({type:'media',attrs:{src:href,media:kind}}).run()
  })
 })
 const replace=()=>modal('Find and replace',<><label>Find<input required name="find"/></label><label>Replace with<input name="replacement"/></label></>,'Replace all',f=>{
  const needle=String(f.get('find')||''),replacement=String(f.get('replacement')||'');if(!needle)return;run(e=>{
  const matches:{from:number,to:number}[]=[]
  e.state.doc.descendants((n,p)=>{
   if(!n.isTextblock)return
   let text='',positions:number[]=[]
   n.descendants((child,offset)=>{if(child.isText){text+=child.text;for(let k=0;k<child.text!.length;k++)positions.push(p+1+offset+k)}else if(child.type.name==='hardBreak'){text+='\n';positions.push(p+1+offset)}})
   let k=0;while((k=text.indexOf(needle,k))>=0){matches.push({from:positions[k],to:positions[k+needle.length-1]+1});k+=needle.length}
   return false
  })
  let tr=e.state.tr;for(const m of matches.reverse())tr=tr.insertText(replacement,m.from,m.to);e.view.dispatch(tr);toast(matches.length+' replacements')
 })
 })

 const notesStyleSelect=<select aria-label="Text style" value={textStyle} disabled={!ready||!!disabled} onChange={ev=>run(e=>ev.target.value==='p'?e.chain().focus().setParagraph().run():e.chain().focus().setHeading({level:Number(ev.target.value) as 1|2|3|4|5|6}).run())}><option value="p">Text</option><option value="1">Heading 1</option><option value="2">Heading 2</option><option value="3">Heading 3</option><option value="4">Heading 4</option><option value="5">Heading 5</option><option value="6">Heading 6</option></select>
 const sizeOptions=['12px','14px','16px','18px','20px','24px','28px','32px']
 const mainNotes=toolbarMode==='notes'?<>
  <div className="notes-primary-format">
   {notesStyleSelect}
   <label className="notes-font-size"><span>Size</span><select aria-label="Font size" value={fontSize} disabled={!ready||!!disabled} onChange={ev=>{const value=ev.target.value;run(e=>{if(e.chain().focus().setFontSize(value).run())setFontSize(value)})}}>{(!sizeOptions.includes(fontSize)?[...sizeOptions,fontSize]:sizeOptions).map(size=><option key={size} value={size}>{size}</option>)}</select></label>
   <button type="button" className="notes-more-format" aria-label="More formatting" title="More formatting" aria-expanded={more} onClick={()=>setMore(x=>!x)}><Ellipsis aria-hidden="true"/><span>More</span></button>
  </div>
  <div className="notes-format-actions" aria-label="Common formatting">
   {button('Bold',e=>e.chain().focus().toggleBold().run(),<b>B</b>)}{button('Italic',e=>e.chain().focus().toggleItalic().run(),<i>I</i>)}{button('Underline',e=>e.chain().focus().toggleUnderline().run(),<u>U</u>)}{button('Strikethrough',e=>e.chain().focus().toggleStrike().run(),<s>S</s>)}
   {button('Bullets',e=>e.chain().focus().toggleBulletList().run(),'• List')}{button('Numbered list',e=>e.chain().focus().toggleOrderedList().run(),'1. List')}{button('Checklist',e=>e.chain().focus().toggleTaskList().run(),'☑')}
   <button type="button" className="editor-image-choice" aria-label="Insert image" title="Insert image" disabled={!ready||!!disabled||pending>0} onClick={addImage}><ImageIcon aria-hidden="true"/></button>
   {flowchartLinkOwner&&<B label="Link diagram (flowchart)" disabled={!ready||!!disabled} on={addFlowchart}><GitBranch/> Link diagram</B>}
  </div>
 </>:null
 const group=(name:string,icon:React.ReactNode,children:React.ReactNode)=><section className="notes-format-group" aria-label={name} role="group"><h3>{icon}<span>{name}</span></h3><div className="notes-format-group-actions">{children}</div></section>
 const actionCaption=(icon:React.ReactNode,caption:string)=><>{icon}<span>{caption}</span></>
 const tableCommand=(name:string,action:(e:Editor)=>unknown,caption:React.ReactNode,can:(e:Editor)=>boolean)=>button(name,action,caption,!editor.current||!can(editor.current))
 const notesAdvanced=more&&toolbarMode==='notes'?<div className="tools editor-tools extra-tools notes-advanced-tools" aria-label="Advanced formatting">
  {group('Text',<Type aria-hidden="true"/>,<>
   <label><Type aria-hidden="true"/> Text color<input type="color" aria-label="Text color" value={textColor} onChange={v=>run(e=>e.chain().focus().setColor(v.target.value).run())}/></label>
   <label><Highlighter aria-hidden="true"/> Highlight<input type="color" aria-label="Highlight color" value={highlightColor} onChange={v=>run(e=>e.chain().focus().setHighlight({color:v.target.value}).run())}/></label>
  </>)}
  {group('Paragraph',<AlignLeft aria-hidden="true"/>,<>
   {(['left','center','right','justify'] as const).map((a,index)=>{const Icon=[AlignLeft,AlignCenter,AlignRight,AlignJustify][index];return button('Align '+a,e=>e.chain().focus().setTextAlign(a).run(),actionCaption(<Icon aria-hidden="true"/>,a[0].toUpperCase()+a.slice(1)))})}
   {button('Indent',e=>{const t=e.state.selection.$from.parent.type.name==='heading'?'heading':'paragraph';e.chain().focus().updateAttributes(t,{indent:Math.min(8,(e.getAttributes(t).indent||0)+1)}).run()},actionCaption(<IndentIncrease aria-hidden="true"/>,'Indent'))}
   {button('Outdent',e=>{const t=e.state.selection.$from.parent.type.name==='heading'?'heading':'paragraph';e.chain().focus().updateAttributes(t,{indent:Math.max(0,(e.getAttributes(t).indent||0)-1)}).run()},actionCaption(<IndentDecrease aria-hidden="true"/>,'Outdent'))}
   {button('Quote',e=>e.chain().focus().toggleBlockquote().run(),actionCaption(<Quote aria-hidden="true"/>,'Quote'))}
   {button('Divider',e=>e.chain().focus().setHorizontalRule().run(),actionCaption(<Minus aria-hidden="true"/>,'Divider'))}
  </>)}
  {group('Table',<Table2 aria-hidden="true"/>,<>
   {button('Table',e=>e.chain().focus().insertTable({rows:3,cols:3,withHeaderRow:true}).run(),actionCaption(<Table2 aria-hidden="true"/>,'Insert table'))}
   {inTable?<div className="notes-context-table-actions">
    <span className="notes-format-hint">Rows and columns</span>
    {tableCommand('Add table row',e=>e.chain().focus().addRowAfter().run(),actionCaption(<Rows3 aria-hidden="true"/>,'Add row below'),e=>e.can().addRowAfter())}
    {tableCommand('Delete table row',e=>e.chain().focus().deleteRow().run(),actionCaption(<Trash2 aria-hidden="true"/>,'Delete row'),e=>e.can().deleteRow())}
    {tableCommand('Add column',e=>e.chain().focus().addColumnAfter().run(),actionCaption(<Columns3 aria-hidden="true"/>,'Add column right'),e=>e.can().addColumnAfter())}
    {tableCommand('Delete column',e=>e.chain().focus().deleteColumn().run(),actionCaption(<Trash2 aria-hidden="true"/>,'Delete column'),e=>e.can().deleteColumn())}
    {tableCommand('Delete table',e=>e.chain().focus().deleteTable().run(),actionCaption(<Trash2 aria-hidden="true"/>,'Delete table'),e=>e.can().deleteTable())}
   </div>:<p className="notes-format-hint">Select a table cell to edit rows and columns.</p>}
  </>)}
  {group('Code',<Code2 aria-hidden="true"/>,<>
   {button('Inline code',e=>e.chain().focus().toggleCode().run(),actionCaption(<Code2 aria-hidden="true"/>,'Inline code'))}
   {button('Code block',e=>e.chain().focus().toggleCodeBlock().run(),actionCaption(<Braces aria-hidden="true"/>,'Code block'))}
  </>)}
  {group('Links & media',<Link2 aria-hidden="true"/>,<>
   {(imagesOnly?['link']:['link','audio','video','youtube']).map(k=><B key={k} label={'Insert '+k+(k==='link'?'':' URL')} on={()=>addLink(k)}>{k==='link'?'Link':k==='youtube'?'YouTube URL':k[0].toUpperCase()+k.slice(1)+' URL'}</B>)}
  </>)}
  {group('Editing',<Undo2 aria-hidden="true"/>,<>
   <B label="Find and replace" on={replace}><Search aria-hidden="true"/>Find / replace</B>
   {button('Undo',e=>e.chain().focus().undo().run(),actionCaption(<Undo2 aria-hidden="true"/>,'Undo'))}
   {button('Redo',e=>e.chain().focus().redo().run(),actionCaption(<Redo2 aria-hidden="true"/>,'Redo'))}
  </>)}
 </div>:null
 return <div className={'rich-editor'+(toolbarMode==='notes'?' notes-full-editor':'')} data-attachment-busy={pending>0?'':undefined}><div className={'tools editor-tools'+(toolbarMode==='basic'?' basic-editor-tools':toolbarMode==='notes'?' notes-main-tools':'')} role="toolbar" aria-label="Formatting">
 {toolbarMode==='basic'?<CompactToolbar active={active.split(' ')} heading={textStyle} textColor={textColor} highlightColor={highlightColor} disabled={!ready||!!disabled} run={run}/>:toolbarMode==='notes'?mainNotes:<>
 {button('Bold',e=>e.chain().focus().toggleBold().run(),'B')}{button('Italic',e=>e.chain().focus().toggleItalic().run(),'I')}{button('Underline',e=>e.chain().focus().toggleUnderline().run(),'U')}{button('Strikethrough',e=>e.chain().focus().toggleStrike().run(),'S')}
 <select aria-label="Text style" value={textStyle} onChange={ev=>run(e=>ev.target.value==='p'?e.chain().focus().setParagraph().run():e.chain().focus().setHeading({level:Number(ev.target.value) as 1|2|3|4|5|6}).run())}><option value="p">Text</option><option value="1">Heading 1</option><option value="2">Heading 2</option><option value="3">Heading 3</option><option value="4">Heading 4</option><option value="5">Heading 5</option><option value="6">Heading 6</option></select>
 {button('Bullets',e=>e.chain().focus().toggleBulletList().run(),'• List')}{button('Numbered list',e=>e.chain().focus().toggleOrderedList().run(),'1. List')}{button('Checklist',e=>e.chain().focus().toggleTaskList().run(),'☑')}
 <button type="button" className="editor-image-choice" aria-label="Insert image" title="Insert image" disabled={!ready||pending>0} onClick={addImage}><ImageIcon aria-hidden="true"/></button>{flowchartLinkOwner&&<B label="Link diagram (flowchart)" disabled={!ready} on={addFlowchart}><GitBranch/> Link diagram</B>}<button type="button" aria-label="More formatting" title="More formatting" aria-expanded={more} onClick={()=>setMore(x=>!x)}>···</button>
 </>}</div>{notesAdvanced}{toolbarMode==='full'&&more&&<div className="tools editor-tools extra-tools">
 <label>Size <select aria-label="Font size" defaultValue="16px" onChange={v=>run(e=>e.chain().focus().setFontSize(v.target.value).run())}>{[12,14,16,18,20,24,28,32].map(n=><option key={n}>{n}px</option>)}</select></label>
 <label>Text <input type="color" aria-label="Text color" value={textColor} onChange={v=>run(e=>e.chain().focus().setColor(v.target.value).run())}/></label>
 <label>Highlight <input type="color" aria-label="Highlight color" value={highlightColor} onChange={v=>run(e=>e.chain().focus().setHighlight({color:v.target.value}).run())}/></label>
 {(['left','center','right','justify'] as const).map(a=>button('Align '+a,e=>e.chain().focus().setTextAlign(a).run(),a))}
 {button('Indent',e=>{const t=e.state.selection.$from.parent.type.name==='heading'?'heading':'paragraph';e.chain().focus().updateAttributes(t,{indent:Math.min(8,(e.getAttributes(t).indent||0)+1)}).run()})}
 {button('Outdent',e=>{const t=e.state.selection.$from.parent.type.name==='heading'?'heading':'paragraph';e.chain().focus().updateAttributes(t,{indent:Math.max(0,(e.getAttributes(t).indent||0)-1)}).run()})}
 {button('Quote',e=>e.chain().focus().toggleBlockquote().run())}{button('Divider',e=>e.chain().focus().setHorizontalRule().run())}{button('Inline code',e=>e.chain().focus().toggleCode().run(),'< >')}{button('Code block',e=>e.chain().focus().toggleCodeBlock().run(),'Code block')}
 {button('Table',e=>e.chain().focus().insertTable({rows:3,cols:3,withHeaderRow:true}).run())}{button('Add table row',e=>e.chain().focus().addRowAfter().run(),'+ row')}{button('Delete table row',e=>e.chain().focus().deleteRow().run(),'− row')}{button('Add column',e=>e.chain().focus().addColumnAfter().run(),'+ col')}{button('Delete column',e=>e.chain().focus().deleteColumn().run(),'− col')}{button('Delete table',e=>e.chain().focus().deleteTable().run())}
 {(imagesOnly?['link']:['link','audio','video','youtube']).map(k=><B key={k} label={'Insert '+k+(k==='link'?'':' URL')} on={()=>addLink(k)}>{k}</B>)}
 <B label="Find and replace" on={replace}>Find / replace</B>
 {button('Undo',e=>e.chain().focus().undo().run(),'↶')}{button('Redo',e=>e.chain().focus().redo().run(),'↷')}
 </div>}{toolbarMode==='basic'&&<div className="compact-editor-attachment"><button type="button" aria-label="Insert image" title="Insert image" disabled={!ready||!!disabled||pending>0} onClick={addImage}><ImageIcon aria-hidden="true" size={17}/> Add image</button></div>}{pending>0&&<p role="status" className="muted attachment-status">Preparing / optimizing {pending} attachment{pending===1?'':'s'}…</p>}<div ref={ref} className="editor-surface" aria-busy={!ready}/></div>
}
