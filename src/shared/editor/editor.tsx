import React,{useEffect,useRef,useState} from 'react'
import {Image as ImageIcon,GitBranch,Type,AlignLeft,AlignCenter,AlignRight,AlignJustify,Table2,Code2,Braces,Link2,Ellipsis,IndentIncrease,IndentDecrease,Quote,Minus,Rows3,Columns3,Trash2,Undo2,Redo2,Search,Highlighter,Eraser,Copy,Clipboard,CornerDownLeft,Unlink2,Eye,StickyNote,Pencil} from 'lucide-react'
import {CompactToolbar,EditorColorControl,selectedEditorColors} from './compact-toolbar'
import {captureFormatSelection,restoreFormatSelection,editorColorMarks,type FormatSelection} from './format-selection'
import {prepareClipboardHtml,clipboardContainsMedia,clipboardContainsUnsupportedMedia} from './clipboard-html'
import {Editor,Node,mergeAttributes,Extension} from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import {TextStyleKit} from '@tiptap/extension-text-style'
import Highlight from '@tiptap/extension-highlight'
import TextAlign from '@tiptap/extension-text-align'
import {TaskList,TaskItem} from '@tiptap/extension-list'
import {TableKit} from '@tiptap/extension-table'
import CodeBlockLowlight from '@tiptap/extension-code-block-lowlight'
import {lowlight} from './syntax'
import {mountMedia,attrs,modal,pick,storeFile,rasterMime,field,B,type MediaAttrs} from '../common'
import {recordNativeClipboardText,registerManualPasteTarget,notifyClipboardTarget,clipboard,copyText} from '../../desktop/clipboard'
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
export type RichEditorProps={initial:string,toolbarMode?:'full'|'basic'|'notes',allowImages?:boolean,allowTables?:boolean,accessibleLabel?:string,surfaceClassName?:string,imagesOnly?:boolean,disabled?:boolean,flowchartLinkOwner?:string,allowHd?:boolean,onChange:(html:string)=>void,storeAttachment?:(file:File,image:boolean,quality?:ImageQuality)=>Promise<string>,resolveAttachment?:(id:string)=>Promise<Asset|undefined>,onAttachmentBusy?:(busy:boolean)=>void,onReady?:(ready:boolean)=>void,onReadHtml?:(read:(()=>string)|undefined)=>void,onPlainTextPaste?:(text:string)=>void,onPreviewDraft?:()=>void,previewDraft?:boolean,previewContent?:React.ReactNode,previewDraftDisabled?:boolean,onAddQueuedSticky?:()=>void,queuedStickyDisabled?:boolean}
export default function RichEditor({initial,toolbarMode='full',allowImages=true,allowTables=false,accessibleLabel,surfaceClassName,imagesOnly,disabled,flowchartLinkOwner,allowHd,onChange,storeAttachment,resolveAttachment,onAttachmentBusy,onReady,onReadHtml,onPlainTextPaste,onPreviewDraft,previewDraft,previewContent,previewDraftDisabled,onAddQueuedSticky,queuedStickyDisabled}:RichEditorProps){
 const ref=useRef<HTMLDivElement>(null), editor=useRef<Editor|null>(null),change=useRef(onChange);change.current=onChange
 const formatSelection=useRef<FormatSelection|undefined>(undefined),lastEditorSelection=useRef<FormatSelection|undefined>(undefined),formattingGesture=useRef<object|null>(null)
 const clipboardInteraction=useRef(0)
 const trackFocusedSelection=(ed:Editor)=>{if(ed.view.hasFocus()){const current={doc:ed.state.doc,selection:ed.state.selection};if(!formattingGesture.current){lastEditorSelection.current=current;formatSelection.current=current}}}
 const plainPaste=useRef(onPlainTextPaste);plainPaste.current=onPlainTextPaste
 const imagesAllowed=useRef(allowImages);imagesAllowed.current=allowImages
 const [ready,setReady]=useState(false),[more,setMore]=useState(false),[active,setActive]=useState(''),[textStyle,setTextStyle]=useState('p')
 const notesMore=useRef<HTMLButtonElement>(null)
 // The main Notes bar is sticky only while collapsed. Opening the larger
 // advanced grid must not strand More above a short, previously scrolled pane.
 // Keep native scroll at natural top when More is already reachable.
 useEffect(()=>{
  if(!more||toolbarMode!=='notes')return
  const frame=requestAnimationFrame(()=>{
   const button=notesMore.current,host=button?.closest('.notes-collection')
   if(!button||!host)return
   const b=button.getBoundingClientRect(),h=host.getBoundingClientRect()
   const top=h.top+host.clientTop,bottom=top+host.clientHeight
   if(b.top<top)host.scrollTop+=b.top-top
   else if(b.bottom>bottom)host.scrollTop+=b.bottom-bottom
  })
  return()=>cancelAnimationFrame(frame)
 },[more,toolbarMode])

 const [textColor,setTextColor]=useState(toolbarMode==='basic'?'#222222':'#000000'),[highlightColor,setHighlightColor]=useState('#fff090')
 const [colorMarks,setColorMarks]=useState({clearTextColor:false,clearHighlight:false})
 const [pending,setPending]=useState(0),[fontSize,setFontSize]=useState('default'),[inTable,setInTable]=useState(false),[inLink,setInLink]=useState(false),[inExitBlock,setInExitBlock]=useState(false)

 const marks=['bold','italic','underline','strike','bulletList','orderedList','taskList','code','codeBlock','blockquote','highlight']
 const syncColors=(e:Editor)=>{const colors=selectedEditorColors(e,toolbarMode==='basic'?'#222222':'#000000');setTextColor(colors.textColor);setHighlightColor(colors.highlightColor);const found=editorColorMarks(e);setColorMarks(previous=>previous.clearTextColor===found.clearTextColor&&previous.clearHighlight===found.clearHighlight?previous:found)}
 const syncActive=(e:Editor)=>{syncColors(e);setActive(marks.filter(m=>e.isActive(m)).join(' '));const level=e.getAttributes('heading').level;setTextStyle(e.isActive('heading')&&level>=1&&level<=6?String(level):'p');setInLink(e.isActive('link'));setInExitBlock(e.isActive('blockquote')||e.isActive('codeBlock'));if(toolbarMode!=='basic'){const size=e.getAttributes('textStyle').fontSize;setFontSize(typeof size==='string'&&/^\d+(?:\.\d+)?px$/.test(size)?size:'default');}if(toolbarMode!=='basic'||allowTables)setInTable(e.isActive('table'))}
 useEffect(()=>{
  let alive=true,queue=Promise.resolve();let queued=0;const lifetime=new AbortController()
  const surface=ref.current!;const knownAssets=new Set<string>()
  void db.assets.toCollection().primaryKeys().then(ids=>ids.forEach(id=>knownAssets.add(String(id)))).catch(()=>{})
  const sanitizePaste=(html:string)=>prepareClipboardHtml(html,clean,imagesAllowed.current,knownAssets)
  const updatePending=()=>{surface.closest('.rich-editor')?.toggleAttribute('data-attachment-busy',queued>0);if(alive){setPending(queued);onAttachmentBusy?.(queued>0);notifyClipboardTarget()}}
  const insertFile=async(f:File,ed:Editor,choose=false)=>{
   try{
    if(!imagesAllowed.current)throw Error('Images are not available in this text editor.')
    // New binary ingestion is image-only, including OS paste/drop and the
    // internal insertion event. Sniff bytes, not the supplied file extension
    // or MIME. Reject before opening a chooser or invoking any write/stage
    // callback. Existing generic asset references and URL media are separate.
    if(!await rasterMime(f))throw Error('Choose a supported raster image: PNG, JPEG, WebP, GIF or BMP. Nothing was saved.')
    if(!alive||ed.isDestroyed)return
    let quality:ImageQuality='compressed'
    if(choose){const chosen=await (await import('../../features/media/image-choice')).chooseImageFile(f,lifetime.signal,allowHd??!!storeAttachment);if(!chosen)return;f=chosen.file;quality=chosen.quality}
    if(!alive||ed.isDestroyed||!imagesAllowed.current)return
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
  const enqueueFiles=(files:File[],ed:Editor,choose=false)=>{if(!imagesAllowed.current){toast('Images are not available in this text editor.');return}queued+=files.length;updatePending();for(const f of files){queue=queue.then(()=>insertFile(f,ed,choose)).finally(()=>{queued--;updatePending()})}}
  const ed=new Editor({element:ref.current!,extensions:[StarterKit.configure({codeBlock:false,...(toolbarMode==='basic'?{trailingNode:false as const}:{}),link:{openOnClick:false}}),TextStyleKit,Highlight.configure({multicolor:true}),TextAlign.configure({types:['heading','paragraph']}),TaskList,TaskItem.configure({nested:true}),TableKit.configure({table:{resizable:false}}),CodeBlockLowlight.configure({lowlight}),createMedia(resolveAttachment),LinkedFlowchartNode,Indent],content:clean(initial||''),parseOptions:{preserveWhitespace:'full'},editorProps:{attributes:{class:'editor tiptap'+(surfaceClassName?' '+surfaceClassName:''),role:'textbox','aria-label':accessibleLabel||'Rich text content','aria-multiline':'true'},handleDOMEvents:{copy(view,event){
   if(!event.isTrusted||!(event.target instanceof Element)||event.target.closest('input,textarea,select,[contenteditable=false]'))return false
   const selection=view.state.selection,node=(selection as import('@tiptap/pm/state').NodeSelection).node
   // Saved image refs use the explicit copy action; do not intercept OS copy.
   if(!selection.empty&&node?.type.name!=='media'){const text=view.state.doc.textBetween(selection.from,selection.to,'\n');recordNativeClipboardText(event,text)}
   return false
  }},handlePaste(view,e,slice){
   const rawFiles=Array.from(e.clipboardData?.files??[])
   const itemFiles=Array.from(e.clipboardData?.items??[]).filter(item=>item.kind==='file').map(item=>item.getAsFile()).filter((f):f is File=>!!f)
   const seenFile=new Set<string>(),files:File[]=[]
   for(const f of [...rawFiles,...itemFiles]){const k=`${f.name}:${f.size}:${f.type}:${f.lastModified}`;if(!seenFile.has(k)){seenFile.add(k);files.push(f)}}
   const text=e.clipboardData?.getData('text/plain')??''
   const clipboardHtml=e.clipboardData?.getData('text/html')??'',unsupportedMedia=clipboardContainsUnsupportedMedia(clipboardHtml)
   // Mixed clipboard offers can advertise an unsupported binary next to
   // useful sanitized text. Preserve that text rather than queueing the
   // forbidden file and swallowing the whole paste. Image-only clipboard
   // ingestion retains its existing byte-sniffed path.
   const safeText=!!slice.content.textBetween(0,slice.content.size,'\n').trim()
   const hasImageFile=files.some(f=>f.type.startsWith('image/'))
   const outsideImage=files.some(f=>!f.type.startsWith('image/'))
   const hasUsefulText=safeText||!!text.trim()
   // Real raster images copied from OS/browser should always paste when images
   // are allowed, even if the browser also adds <img src="https://..."> HTML
   // or the image URL in text/plain alongside the image bytes.
   const onlyUrlOrEmptyText=!text.trim()||/^https?:\/\/\S+$/i.test(text.trim())
   if(imagesAllowed.current&&hasImageFile&&!outsideImage&&(!safeText||onlyUrlOrEmptyText)){enqueueFiles(files,ed);return true}
   const restrictedMedia=!imagesAllowed.current&&(files.length>0||clipboardContainsMedia(clipboardHtml))||unsupportedMedia&&(!files.length||hasUsefulText)||outsideImage&&hasUsefulText

   if(restrictedMedia){
    // Rich clipboard items can contain both a raster file and useful text.
    // The actual PM slice has already gone through sanitizePaste, including
    // removal of new attachment references. Let its safe text/marks paste
    // normally without enqueuing, staging or decoding any binary file.
    if(safeText||imagesAllowed.current&&(()=>{let accepted=false;slice.content.descendants(n=>{if(n.type.name==='media'&&n.attrs.asset&&n.attrs.media==='image')accepted=true});return accepted})()){if(text)plainPaste.current?.(text);return false}
    // Some clipboards advertise image-only HTML alongside plain text. Paste
    // that text through PM's own plain-text parser with no binary event;
    // the nested handlePaste sees no files and cannot re-enter this branch.
    if(text.trim()){plainPaste.current?.(text);view.pasteText(text);return true}
    toast(imagesAllowed.current?'Only new text and images can be pasted here.':'Images are not available in this text editor.');return true
   }
   if(!files.length&&imagesAllowed.current&&!hasUsefulText&&clipboardHtml){
    const match=clipboardHtml.match(/<img\b[^>]*\bsrc=(["'])(data:image\/(?:png|jpeg|webp|gif|bmp);base64,[A-Za-z0-9+/=\s]+)\1/i)
    if(match){
     try{
      const uri=match[2],comma=uri.indexOf(','),mime=uri.slice(5,uri.indexOf(';')).toLowerCase()
      const bin=atob(uri.slice(comma+1).replace(/\s+/g,'')),bytes=new Uint8Array(bin.length)
      for(let i=0;i<bin.length;i++)bytes[i]=bin.charCodeAt(i)
      const ext=mime.split('/')[1]||'png'
      files.push(new File([bytes],'pasted-image.'+ext,{type:mime}))
     }catch{/* ignore malformed data URI */}
    }
   }
   if(!files.length){if(text)plainPaste.current?.(text);return false}
   enqueueFiles(files,ed);return true
  },handleDrop(_v,e){const files=Array.from(e.dataTransfer?.files??[]);if(!files.length)return false;enqueueFiles(files,ed);return true},transformPastedHTML:sanitizePaste},onUpdate:({editor})=>{trackFocusedSelection(editor);change.current(editor.getHTML());syncActive(editor)},onSelectionUpdate:({editor})=>{trackFocusedSelection(editor);syncActive(editor)},onTransaction:({editor,transaction})=>{if(transaction.storedMarksSet&&!transaction.docChanged&&!transaction.selectionSet)syncActive(editor)}})
  editor.current=ed
  const ownToolbar=(node:EventTarget|null)=>node instanceof Element&&!!node.closest('.editor-tools')&&node.closest('.rich-editor')===surface.closest('.rich-editor')
  // A genuinely new gesture elsewhere invalidates this editor's private
  // toolbar snapshot. Native popup focus itself is not a document gesture.
  const abandonFormat=(event:PointerEvent|KeyboardEvent)=>{clipboardInteraction.current++;if(!ownToolbar(event.target)){formattingGesture.current=null;formatSelection.current=undefined;if(!(event.target instanceof globalThis.Node&&ed.view.dom.contains(event.target)))lastEditorSelection.current=undefined}}
  const abandonFocus=(event:FocusEvent)=>{clipboardInteraction.current++;const target=event.target;if(target instanceof HTMLElement&&target!==document.body&&target!==document.documentElement&&!ownToolbar(target)&&!ed.view.dom.contains(target)){formattingGesture.current=null;formatSelection.current=undefined;lastEditorSelection.current=undefined}}
  // Until the toolbar's pointer action completes, do not replace its held
  // range with a transient native selection collapse. New focused TipTap
  // selection transactions outside this short gesture replace it immediately.
  const endFormattingGesture=()=>{const token=formattingGesture.current;if(token)setTimeout(()=>{if(formattingGesture.current===token)formattingGesture.current=null},0)}
  document.addEventListener('pointerup',endFormattingGesture,true);document.addEventListener('pointercancel',endFormattingGesture,true)
  document.addEventListener('pointerdown',abandonFormat,true);document.addEventListener('keydown',abandonFormat,true);document.addEventListener('focusin',abandonFocus,true)
  // A delayed clipboard result must not survive leaving/hiding this page.
  // Keep formatting range behavior separate from the async paste fence.
  const abandonClipboard=()=>{clipboardInteraction.current++}
  const clipboardVisibility=()=>{if(document.visibilityState==='hidden')abandonClipboard()}
  window.addEventListener('blur',abandonClipboard);window.addEventListener('pagehide',abandonClipboard);document.addEventListener('visibilitychange',clipboardVisibility)
  const unregisterPaste=registerManualPasteTarget({element:ed.view.dom,get accepts(){return imagesAllowed.current?(['text','image'] as const):(['text'] as const)},label:()=>surface.closest('.window,dialog')?.getAttribute('aria-label')||'Active editor',available:()=>alive&&!ed.isDestroyed&&!queued&&ed.isEditable&&!surface.closest('[inert],[hidden],fieldset[disabled]'),insert:async(clip,guard)=>{
   guard()
   if(clip.kind==='text'){
    const lines=clip.text.split(/\r\n?|\n/),content=lines.length===1?{type:'text',text:clip.text}:lines.map(text=>({type:'paragraph',content:text?[{type:'text',text}]:[]}))
    return ed.commands.insertContentAt(ed.state.selection.to,content)
   }
   if(!imagesAllowed.current)return false
   const expectedState=ed.state,expectedInteraction=clipboardInteraction.current
   const asset=await db.assets.get(clip.assetId)
   if(!asset||!/^image\/(png|jpeg|webp|gif|avif|bmp)$/.test(asset.blob.type)||await rasterMime(asset.blob)!==asset.blob.type)throw Error('Copied image no longer available. Copy it again.')
   guard()
   if(ed.state!==expectedState||clipboardInteraction.current!==expectedInteraction||!imagesAllowed.current)throw Error('The editor or selection changed. Paste again.')
   knownAssets.add(asset.id)
   return ed.commands.insertContentAt(expectedState.selection.to,{type:'media',attrs:{asset:asset.id,media:'image',caption:asset.name,width:'90',align:'center'}})
  }})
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
   const viewportTop=vv?.offsetTop??0,viewportBottom=viewportTop+nextHeight,rect=ed.view.dom.getBoundingClientRect()
   const notesHost=surface.closest<HTMLElement>('.notes-collection[data-note-editor-mode]')
   // Notes has its own clipped writing scrollport above the real Dock and
   // activity bands. A caret can be inside the visual viewport yet hidden by
   // that scrollport. Check the actual intersection before early containment.
   const hostEdge=notesHost?notesHost.getBoundingClientRect().top+notesHost.clientTop:viewportTop
   const visibleTop=Math.max(viewportTop,hostEdge),bottom=Math.min(viewportBottom,notesHost?hostEdge+notesHost.clientHeight:viewportBottom)
   if(bottom<=visibleTop)return
   const stickyBottom=notesHost?Array.from(notesHost.querySelectorAll('.notes-editor-header,.notes-main-tools')).reduce((edge,bar)=>{const box=bar.getBoundingClientRect();return getComputedStyle(bar).position==='sticky'&&box.height&&box.top<bottom?Math.max(edge,Math.min(box.bottom,bottom-24)):edge},visibleTop):visibleTop
   const top=stickyBottom
   if(rect.width<=0||rect.height<=0||(rect.top>=top&&rect.bottom<=bottom))return
   // A document taller than the viewport cannot be entirely visible. Avoid
   // disturbing reading/typing if its active caret is already in view.
   if(rect.height>bottom-top||notesHost){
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
  return ()=>{alive=false;formattingGesture.current=null;document.removeEventListener('pointerup',endFormattingGesture,true);document.removeEventListener('pointercancel',endFormattingGesture,true);document.removeEventListener('pointerdown',abandonFormat,true);document.removeEventListener('keydown',abandonFormat,true);document.removeEventListener('focusin',abandonFocus,true);window.removeEventListener('blur',abandonClipboard);window.removeEventListener('pagehide',abandonClipboard);document.removeEventListener('visibilitychange',clipboardVisibility);formatSelection.current=undefined;lastEditorSelection.current=undefined;if(keepFrame)cancelAnimationFrame(keepFrame);window.removeEventListener('resize',scheduleKeepVisible);vv?.removeEventListener('resize',scheduleKeepVisible);lifetime.abort();unregisterPaste();onReadHtml?.(undefined);surface.removeEventListener('insert-study-file',evt);surface.removeEventListener('choose-study-image',chooseEvt);surface.removeEventListener('insert-study-snippet',snippet);surface.removeEventListener('insert-study-dictionary',dictionary);ed.destroy();editor.current=null}
 },[])
 useEffect(()=>{if(disabled!==undefined){editor.current?.setEditable(!disabled,false);notifyClipboardTarget()}},[disabled])
 const rememberFormatting=()=>{const ed=editor.current;if(ed&&!ed.isDestroyed&&ed.isEditable&&!disabled)formatSelection.current=captureFormatSelection(ed,formatSelection.current??lastEditorSelection.current)}
 const toolbarTarget=(target:EventTarget|null)=>target instanceof Element&&!!target.closest('.editor-tools')
 const startFormatting=(event:React.PointerEvent<HTMLDivElement>)=>{
  if(!toolbarTarget(event.target))return
  if(event.button!==0||event.isPrimary===false)return
  rememberFormatting();formattingGesture.current={}
  // Keep native selection/focus for button taps. Color and heading inputs
  // must still receive their normal click/focus and open the native picker.
  if(event.target instanceof Element&&event.target.closest('button')&&formatSelection.current)event.preventDefault()
 }
 const focusFormatting=(event:React.FocusEvent<HTMLDivElement>)=>{if(toolbarTarget(event.target)&&!formatSelection.current)rememberFormatting()}
 const blurFormatting=(event:React.FocusEvent<HTMLDivElement>)=>{if(toolbarTarget(event.relatedTarget)&&!formatSelection.current)rememberFormatting()}
 const run=(f:(e:Editor)=>unknown)=>{
  const ed=editor.current;if(!ed||ed.isDestroyed||disabled||!ed.isEditable)return
  const held=formatSelection.current??captureFormatSelection(ed,lastEditorSelection.current)
  if(!restoreFormatSelection(ed,held)){formatSelection.current=undefined;toast('Text selection changed. Select the text again.');return}
  formatSelection.current={doc:ed.state.doc,selection:ed.state.selection}
  f(ed)
  // Mark commands preserve the selection through document edits. Fence the
  // resulting selection against the new document, so a second toggle or
  // picker change affects the same range rather than a collapsed caret.
  formatSelection.current={doc:ed.state.doc,selection:ed.state.selection};lastEditorSelection.current=formatSelection.current;syncActive(ed)
 }
 const button=(label:string,f:(e:Editor)=>unknown,caption:React.ReactNode=label,unavailable=false)=>{
  const mark=({'Bold':'bold','Italic':'italic','Underline':'underline','Strikethrough':'strike','Bullets':'bulletList','Numbered list':'orderedList','Checklist':'taskList','Inline code':'code','Code block':'codeBlock','Quote':'blockquote','Highlight':'highlight'} as Record<string,string>)[label]
  return <button type="button" key={label} title={label} aria-label={label} disabled={!ready||unavailable||!!disabled} aria-pressed={mark?active.split(' ').includes(mark):undefined} className={mark&&active.split(' ').includes(mark)?'pressed':''} onMouseDown={e=>e.preventDefault()} onClick={()=>run(f)}>{caption}</button>
 }
 const addImage=()=>{if(allowImages)pick('image/*',f=>ref.current?.dispatchEvent(new CustomEvent('choose-study-image',{detail:f})))}
 const addFlowchart=()=>{if(!flowchartLinkOwner)return;modal('Link saved flowchart',close=><FlowchartLinkPicker ownerId={flowchartLinkOwner} onSelect={row=>{
  const current=savedFlowchart(row.id),ed=editor.current;if(!current||!ed||ed.isDestroyed){toast('The saved diagram or note editor is unavailable.');return}
  if(ed.commands.insertContentAt(ed.state.selection.to,{type:'linkedFlowchart',attrs:{flowchart:current.id}}))close();else toast('Could not insert the linked diagram.')
 }}/>)}

 const addLink=()=>{
  const ed=editor.current;if(!ed||ed.isDestroyed||!ed.isEditable)return
  const held=formatSelection.current??captureFormatSelection(ed,lastEditorSelection.current)
  const selectedHref=ed.getAttributes('link').href,hrefValue=typeof selectedHref==='string'?selectedHref:''
  modal(hrefValue?'Edit hyperlink':'Insert hyperlink',<label>URL<input name="url" type="text" inputMode="url" required placeholder="https:// or example.com" defaultValue={hrefValue}/></label>,hrefValue?'Save link':'Insert',f=>{
   let raw=field(f,'url'),href=link(raw)
   if(!href&&/^(?:[\p{L}\p{N}-]+\.)+[\p{L}\p{N}-]{2,}(?:[/:?#][^\s]*)?$/u.test(raw))href=link('https://'+raw)
   if(!href)throw Error('Enter a valid http, https or email link.')
   if(ed!==editor.current||!restoreFormatSelection(ed,held))throw Error('Text selection changed. Select the text again.')
   if(ed.state.selection.empty&&hrefValue)ed.chain().focus().extendMarkRange('link').setLink({href}).run()
   else if(ed.state.selection.empty)ed.chain().focus().insertContent({type:'text',text:href,marks:[{type:'link',attrs:{href}}]}).run()
   else ed.chain().focus().setLink({href}).run()
   formatSelection.current={doc:ed.state.doc,selection:ed.state.selection};lastEditorSelection.current=formatSelection.current;syncActive(ed)
  })
 }
 const copySelection=(ed:Editor)=>{
  const {selection,doc}=ed.state,text=doc.textBetween(selection.from,selection.to,'\n')
  if(selection.empty||!text){toast('Select the text to copy first.');return}
  const copied=copyText(text)
  if(!navigator.clipboard?.writeText){toast(copied?'Copied to Study Clipboard.':'Clipboard unavailable.');return}
  void navigator.clipboard.writeText(text).then(()=>toast('Copied')).catch(()=>toast(copied?'Copied to Study Clipboard.':'Clipboard unavailable.'))
 }
 const pasteSelection=(ed:Editor)=>{
  const expected={doc:ed.state.doc,selection:ed.state.selection,state:ed.state,interaction:++clipboardInteraction.current}
  clipboard.resetIfLibraryChanged();const fallbackHistory=clipboard.snapshot()
  void (async()=>{
   let text:string|undefined,readOS=false
   try{if(navigator.clipboard?.readText){text=await navigator.clipboard.readText();readOS=true}}catch{/* explicit tool action may require clipboard permission */}
   if(!text&&imagesAllowed.current&&typeof navigator.clipboard?.read==='function'){
    try{
     const clipItems=await navigator.clipboard.read()
     const pastedImages:File[]=[]
     for(const item of clipItems){
      const imgType=item.types.find(t=>/^image\/(png|jpeg|webp|gif|bmp)$/i.test(t))
      if(!imgType)continue
      const blob=await item.getType(imgType)
      const ext=imgType.toLowerCase().split('/')[1]||'png'
      pastedImages.push(new File([blob],'pasted-image.'+ext,{type:imgType.toLowerCase()}))
     }
     if(pastedImages.length){
      const held=formatSelection.current,scope=ref.current?.closest('.rich-editor'),focus=document.activeElement
      if(ed!==editor.current||ed.isDestroyed||!ed.isEditable||ed.state!==expected.state||clipboardInteraction.current!==expected.interaction||!held||held.doc!==expected.doc||!held.selection.eq(expected.selection)||ed.state.doc!==expected.doc||!ed.state.selection.eq(expected.selection)||!scope||focus&&focus!==document.body&&!scope.contains(focus)||!ed.view.dom.isConnected||ed.view.dom.closest('[hidden],[inert],fieldset[disabled]')){toast('The editor or selection changed. Paste again.');return}
      for(const f of pastedImages)ref.current?.dispatchEvent(new CustomEvent('insert-study-file',{detail:f}));return
     }
    }catch{/* clipboard.read may be unavailable or denied */}
   }
   if(readOS&&!text){toast('Clipboard is empty.');return}
   if(!readOS){
    clipboard.resetIfLibraryChanged()
    if(clipboard.snapshot()!==fallbackHistory){toast('Study Clipboard changed. Paste again.');return}
    const saved=fallbackHistory.find(clip=>clip.kind==='text');if(saved?.kind==='text')text=saved.text
   }
   if(!text){toast('Clipboard access unavailable. Use Ctrl+V or Command+V to paste.');return}
   if(text.length>65536){toast('Clipboard text is large. Use Ctrl+V or Command+V for this paste.');return}
   // No stale async paste or focus stealing after another editor/gesture.
   const held=formatSelection.current,scope=ref.current?.closest('.rich-editor'),focus=document.activeElement
   if(ed!==editor.current||ed.isDestroyed||!ed.isEditable||ed.state!==expected.state||clipboardInteraction.current!==expected.interaction||!held||held.doc!==expected.doc||!held.selection.eq(expected.selection)||ed.state.doc!==expected.doc||!ed.state.selection.eq(expected.selection)||!scope||focus&&focus!==document.body&&!scope.contains(focus)||!ed.view.dom.isConnected||ed.view.dom.closest('[hidden],[inert],fieldset[disabled]')){toast('The editor or selection changed. Paste again.');return}
   const lines=text.split(/\r\n?|\n/),content=lines.length===1?{type:'text',text:lines[0]}:lines.map(line=>({type:'paragraph',content:line?[{type:'text',text:line}]:[]}))
   if(!ed.chain().focus().insertContent(content).run()){toast('Could not paste text.');return}
   formatSelection.current={doc:ed.state.doc,selection:ed.state.selection};lastEditorSelection.current=formatSelection.current;syncActive(ed)
  })().catch(e=>toast(e instanceof Error?e.message:'Could not paste text.'))
 }
 const exitBlock=(ed:Editor)=>{
  const {selection,doc}=ed.state,$from=selection.$from
  for(let depth=$from.depth;depth>0;depth--){
   if(!['blockquote','codeBlock'].includes($from.node(depth).type.name))continue
   const pos=$from.after(depth),next=doc.resolve(pos).nodeAfter
   if(next?.type.name==='paragraph')ed.chain().focus().setTextSelection(pos+1).run()
   else ed.chain().focus().insertContentAt(pos,{type:'paragraph'},{updateSelection:false}).setTextSelection(pos+1).run()
   return
  }
 }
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
 const sizeOptions=['default','12px','14px','16px','18px','20px','24px','28px','32px']
 const mainNotes=toolbarMode==='notes'?<>
  <div className="notes-inline-row notes-toolbar-row" aria-label="Common text formatting">
   {button('Bold',e=>e.chain().focus().toggleBold().run(),<b>B</b>)}{button('Italic',e=>e.chain().focus().toggleItalic().run(),<i>I</i>)}{button('Underline',e=>e.chain().focus().toggleUnderline().run(),<u>U</u>)}{button('Strikethrough',e=>e.chain().focus().toggleStrike().run(),<s>S</s>)}
   {button('Highlight',e=>e.chain().focus().toggleHighlight({color:highlightColor}).run(),<Highlighter aria-hidden="true"/>)}
   {button('Bullets',e=>e.chain().focus().toggleBulletList().run(),'• List')}{button('Numbered list',e=>e.chain().focus().toggleOrderedList().run(),'1. List')}{button('Checklist',e=>e.chain().focus().toggleTaskList().run(),'☑')}
   {notesStyleSelect}
   <label className="notes-font-size"><span>Size</span><select aria-label="Font size" value={fontSize} disabled={!ready||!!disabled} onChange={ev=>{const value=ev.target.value;run(e=>{if((value==='default'?e.chain().focus().unsetFontSize().run():e.chain().focus().setFontSize(value).run()))setFontSize(value)})}}>{(!sizeOptions.includes(fontSize)?[...sizeOptions,fontSize]:sizeOptions).map(size=><option key={size} value={size}>{size==='default'?'Default':size}</option>)}</select></label>
   <B label="Insert link" disabled={!ready||!!disabled} on={addLink}><Link2 aria-hidden="true"/></B>{button('Inline code',e=>e.chain().focus().toggleCode().run(),<Code2 aria-hidden="true"/>)}
  </div>
  <div className="notes-insert-row">
   <div className="notes-format-actions notes-toolbar-row" aria-label="Common formatting">
   {allowImages&&<button type="button" className="editor-image-choice" aria-label="Insert image" title="Insert image" disabled={!ready||!!disabled||pending>0} onClick={addImage}><ImageIcon aria-hidden="true"/></button>}
   {flowchartLinkOwner&&<B label="Link diagram (flowchart)" disabled={!ready||!!disabled} on={addFlowchart}><GitBranch/> Link diagram</B>}
    {button('Table',e=>e.chain().focus().insertTable({rows:3,cols:3,withHeaderRow:true}).run(),<Table2 aria-hidden="true"/>)}{button('Quote',e=>e.chain().focus().toggleBlockquote().run(),<Quote aria-hidden="true"/>)}{button('Code block',e=>e.chain().focus().toggleCodeBlock().run(),<Braces aria-hidden="true"/>)}{button('Undo',e=>e.chain().focus().undo().run(),<Undo2 aria-hidden="true"/>)}{button('Redo',e=>e.chain().focus().redo().run(),<Redo2 aria-hidden="true"/>)}{button('Copy selected text',copySelection,<Copy aria-hidden="true"/>)}{button('Paste text',pasteSelection,<Clipboard aria-hidden="true"/>)}
   </div>
   <div className="notes-primary-format">
    {onPreviewDraft&&<button type="button" aria-label={previewDraft?'Edit draft':'Preview draft'} title={previewDraft?'Edit draft':'Preview draft'} disabled={previewDraftDisabled} onClick={onPreviewDraft}>{previewDraft?<Pencil aria-hidden="true"/>:<Eye aria-hidden="true"/>}<span>{previewDraft?'Edit':'Preview'}</span></button>}
    {onAddQueuedSticky&&<button type="button" aria-label="Add sticky (queued linked draft)" title="Add sticky" disabled={queuedStickyDisabled} onClick={onAddQueuedSticky}><StickyNote aria-hidden="true"/><span>Add sticky</span></button>}
   <button ref={notesMore} type="button" className="notes-more-format" aria-label="More formatting" title="More formatting" aria-expanded={more} onClick={()=>setMore(x=>!x)}><Ellipsis aria-hidden="true"/><span>More</span></button>
   </div>
  </div>
 </>:null
 const group=(name:string,icon:React.ReactNode,children:React.ReactNode)=><section className="notes-format-group" aria-label={name} role="group"><h3>{icon}<span>{name}</span></h3><div className="notes-format-group-actions">{children}</div></section>
 const actionCaption=(icon:React.ReactNode,caption:string)=><>{icon}<span>{caption}</span></>
 const tableCommand=(name:string,action:(e:Editor)=>unknown,caption:React.ReactNode,can:(e:Editor)=>boolean)=>button(name,action,caption,!editor.current||!can(editor.current))
 // Extra tables are explicitly enabled only by Terms/Concepts; their
 // existing TableKit and HTML schema are unchanged. Keep row/column controls
 // contextual, and never insert nested tables from this compact toolbar.
 const compactTableActions=toolbarMode==='basic'&&allowTables&&inTable?<div className="tools editor-tools basic-editor-tools compact-table-actions" role="group" aria-label="Table actions">
  {tableCommand('Add table row',e=>e.isActive('table')&&e.chain().focus().addRowAfter().run(),<>+ Row</>,e=>e.can().addRowAfter())}
  {tableCommand('Delete table row',e=>e.isActive('table')&&e.chain().focus().deleteRow().run(),<>− Row</>,e=>e.can().deleteRow())}
  {tableCommand('Add column',e=>e.isActive('table')&&e.chain().focus().addColumnAfter().run(),<>+ Col</>,e=>e.can().addColumnAfter())}
  {tableCommand('Delete column',e=>e.isActive('table')&&e.chain().focus().deleteColumn().run(),<>− Col</>,e=>e.can().deleteColumn())}
  {tableCommand('Delete table',e=>e.isActive('table')&&e.chain().focus().deleteTable().run(),<>Delete table</>,e=>e.can().deleteTable())}
 </div>:null
 const notesAdvanced=more&&toolbarMode==='notes'?<div className="tools editor-tools extra-tools notes-advanced-tools" aria-label="Advanced formatting">
  {group('Text',<Type aria-hidden="true"/>,<>
   <EditorColorControl kind="text" value={textColor} clearable={colorMarks.clearTextColor} disabled={!ready||!!disabled} run={run} caption={<><Type aria-hidden="true"/> Text color</>}/>
   <EditorColorControl kind="highlight" value={highlightColor} clearable={colorMarks.clearHighlight} disabled={!ready||!!disabled} run={run} caption={<><Highlighter aria-hidden="true"/> Highlight</>}/>
  </>)}
  {group('Paragraph',<AlignLeft aria-hidden="true"/>,<>
   {(['left','center','right','justify'] as const).map((a,index)=>{const Icon=[AlignLeft,AlignCenter,AlignRight,AlignJustify][index];return button('Align '+a,e=>e.chain().focus().setTextAlign(a).run(),actionCaption(<Icon aria-hidden="true"/>,a[0].toUpperCase()+a.slice(1)))})}
   {button('Indent',e=>{const t=e.state.selection.$from.parent.type.name==='heading'?'heading':'paragraph';e.chain().focus().updateAttributes(t,{indent:Math.min(8,(e.getAttributes(t).indent||0)+1)}).run()},actionCaption(<IndentIncrease aria-hidden="true"/>,'Indent'))}
   {button('Outdent',e=>{const t=e.state.selection.$from.parent.type.name==='heading'?'heading':'paragraph';e.chain().focus().updateAttributes(t,{indent:Math.max(0,(e.getAttributes(t).indent||0)-1)}).run()},actionCaption(<IndentDecrease aria-hidden="true"/>,'Outdent'))}
   {button('Divider',e=>e.chain().focus().setHorizontalRule().run(),actionCaption(<Minus aria-hidden="true"/>,'Divider'))}
  </>)}
  {group('Table',<Table2 aria-hidden="true"/>,<>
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
   {inExitBlock?button('Exit quote or code',exitBlock,actionCaption(<CornerDownLeft aria-hidden="true"/>,'Exit quote or code')):<p className="notes-format-hint">Inline code and code blocks are in the main toolbar.</p>}
  </>)}
  {group('Links & media',<Link2 aria-hidden="true"/>,<>
   {inLink?button('Remove link',e=>e.chain().focus().unsetLink().run(),actionCaption(<Unlink2 aria-hidden="true"/>,'Remove link')):<p className="notes-format-hint">Select a link to remove it.</p>}
  </>)}
  {group('Editing',<Undo2 aria-hidden="true"/>,<>
   <B label="Find and replace" on={replace}><Search aria-hidden="true"/>Find / replace</B>
   {button('Clear formatting',e=>e.chain().focus().unsetAllMarks().run(),actionCaption(<Eraser aria-hidden="true"/>,'Clear formatting'))}
  </>)}
 </div>:null
 return <div className={'rich-editor'+(toolbarMode==='notes'?' notes-full-editor':'')} data-attachment-busy={pending>0?'':undefined} data-notes-preview={previewDraft?'true':undefined} onPointerDownCapture={startFormatting} onFocusCapture={focusFormatting} onBlurCapture={blurFormatting}><div className={'tools editor-tools'+(toolbarMode==='basic'?' basic-editor-tools':toolbarMode==='notes'?' notes-main-tools':'')} role="toolbar" aria-label="Formatting">
 {toolbarMode==='basic'?<><CompactToolbar active={active.split(' ')} heading={textStyle} textColor={textColor} highlightColor={highlightColor} {...colorMarks} disabled={!ready||!!disabled} run={run}/>{allowTables&&button('Table',e=>!e.isActive('table')&&e.chain().focus().insertTable({rows:3,cols:3,withHeaderRow:true}).run(),<Table2 aria-hidden="true"/>,inTable)}</>:toolbarMode==='notes'?mainNotes:<>
 {button('Bold',e=>e.chain().focus().toggleBold().run(),'B')}{button('Italic',e=>e.chain().focus().toggleItalic().run(),'I')}{button('Underline',e=>e.chain().focus().toggleUnderline().run(),'U')}{button('Strikethrough',e=>e.chain().focus().toggleStrike().run(),'S')}
 <select aria-label="Text style" value={textStyle} onChange={ev=>run(e=>ev.target.value==='p'?e.chain().focus().setParagraph().run():e.chain().focus().setHeading({level:Number(ev.target.value) as 1|2|3|4|5|6}).run())}><option value="p">Text</option><option value="1">Heading 1</option><option value="2">Heading 2</option><option value="3">Heading 3</option><option value="4">Heading 4</option><option value="5">Heading 5</option><option value="6">Heading 6</option></select>
 {button('Bullets',e=>e.chain().focus().toggleBulletList().run(),'• List')}{button('Numbered list',e=>e.chain().focus().toggleOrderedList().run(),'1. List')}{button('Checklist',e=>e.chain().focus().toggleTaskList().run(),'☑')}
 {allowImages&&<button type="button" className="editor-image-choice" aria-label="Insert image" title="Insert image" disabled={!ready||!!disabled||pending>0} onClick={addImage}><ImageIcon aria-hidden="true"/></button>}{flowchartLinkOwner&&<B label="Link diagram (flowchart)" disabled={!ready} on={addFlowchart}><GitBranch/> Link diagram</B>}<button type="button" aria-label="More formatting" title="More formatting" aria-expanded={more} onClick={()=>setMore(x=>!x)}>···</button>
 </>}</div>{compactTableActions}{notesAdvanced}{toolbarMode==='full'&&more&&<div className="tools editor-tools extra-tools">
 <label>Size <select aria-label="Font size" value={fontSize} onChange={v=>{const size=v.target.value;run(e=>size==='default'?e.chain().focus().unsetFontSize().run():e.chain().focus().setFontSize(size).run())}}>{(!sizeOptions.includes(fontSize)?[...sizeOptions,fontSize]:sizeOptions).map(size=><option key={size} value={size}>{size==='default'?'Default':size}</option>)}</select></label>
 <EditorColorControl kind="text" value={textColor} clearable={colorMarks.clearTextColor} disabled={!ready||!!disabled} run={run}/>
 <EditorColorControl kind="highlight" value={highlightColor} clearable={colorMarks.clearHighlight} disabled={!ready||!!disabled} run={run}/>
 {(['left','center','right','justify'] as const).map(a=>button('Align '+a,e=>e.chain().focus().setTextAlign(a).run(),a))}
 {button('Indent',e=>{const t=e.state.selection.$from.parent.type.name==='heading'?'heading':'paragraph';e.chain().focus().updateAttributes(t,{indent:Math.min(8,(e.getAttributes(t).indent||0)+1)}).run()})}
 {button('Outdent',e=>{const t=e.state.selection.$from.parent.type.name==='heading'?'heading':'paragraph';e.chain().focus().updateAttributes(t,{indent:Math.max(0,(e.getAttributes(t).indent||0)-1)}).run()})}
 {button('Quote',e=>e.chain().focus().toggleBlockquote().run())}{button('Divider',e=>e.chain().focus().setHorizontalRule().run())}{button('Inline code',e=>e.chain().focus().toggleCode().run(),'< >')}{button('Code block',e=>e.chain().focus().toggleCodeBlock().run(),'Code block')}
 {button('Table',e=>e.chain().focus().insertTable({rows:3,cols:3,withHeaderRow:true}).run())}{button('Add table row',e=>e.chain().focus().addRowAfter().run(),'+ row')}{button('Delete table row',e=>e.chain().focus().deleteRow().run(),'− row')}{button('Add column',e=>e.chain().focus().addColumnAfter().run(),'+ col')}{button('Delete column',e=>e.chain().focus().deleteColumn().run(),'− col')}{button('Delete table',e=>e.chain().focus().deleteTable().run())}
 <B label="Insert link" disabled={!ready||!!disabled} on={addLink}>Link</B>{inLink&&button('Remove link',e=>e.chain().focus().unsetLink().run(),<Unlink2 aria-hidden="true"/>)}{button('Clear formatting',e=>e.chain().focus().unsetAllMarks().run(),<Eraser aria-hidden="true"/>)}{inExitBlock&&button('Exit quote or code',exitBlock,<CornerDownLeft aria-hidden="true"/>)}
 <B label="Find and replace" on={replace}>Find / replace</B>
 {button('Undo',e=>e.chain().focus().undo().run(),'↶')}{button('Redo',e=>e.chain().focus().redo().run(),'↷')}
 </div>}{toolbarMode==='basic'&&allowImages&&<div className="compact-editor-attachment"><button type="button" aria-label="Insert image" title="Insert image" disabled={!ready||!!disabled||pending>0} onClick={addImage}><ImageIcon aria-hidden="true" size={17}/> Add image</button></div>}{pending>0&&<p role="status" className="muted attachment-status">Preparing / optimizing {pending} attachment{pending===1?'':'s'}…</p>}<div ref={ref} className="editor-surface" aria-busy={!ready} hidden={previewDraft}/>{previewContent}</div>
}
