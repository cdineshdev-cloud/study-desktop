import React,{useEffect,useRef,useState} from 'react'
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
import {link,clean,toast,db,type Asset} from '../../storage/store'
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
const Indent=Extension.create({name:'indent',addGlobalAttributes(){return [{types:['paragraph','heading'],attributes:{indent:{default:0,parseHTML:el=>Math.max(0,Math.min(8,parseInt(el.style.marginLeft)||0)/24),renderHTML:a=>a.indent?{style:'margin-left:'+a.indent*24+'px'}:{}}}}]}})
export type RichEditorProps={initial:string,onChange:(html:string)=>void,storeAttachment?:(file:File,image:boolean)=>Promise<string>,resolveAttachment?:(id:string)=>Promise<Asset|undefined>,onAttachmentBusy?:(busy:boolean)=>void,onReady?:(ready:boolean)=>void,onReadHtml?:(read:(()=>string)|undefined)=>void}
export default function RichEditor({initial,onChange,storeAttachment,resolveAttachment,onAttachmentBusy,onReady,onReadHtml}:RichEditorProps){
 const ref=useRef<HTMLDivElement>(null), editor=useRef<Editor|null>(null),change=useRef(onChange);change.current=onChange
 const [ready,setReady]=useState(false),[more,setMore]=useState(false),[active,setActive]=useState(''),[textStyle,setTextStyle]=useState('p')
 const [pending,setPending]=useState(0)
 const marks=['bold','italic','underline','strike','bulletList','orderedList','taskList','code','codeBlock','blockquote']
 const syncActive=(e:Editor)=>{setActive(marks.filter(m=>e.isActive(m)).join(' '));const level=e.getAttributes('heading').level;setTextStyle(e.isActive('heading')&&level>=1&&level<=6?String(level):'p')}
 useEffect(()=>{
  let alive=true,queue=Promise.resolve();let queued=0
  const surface=ref.current!;const knownAssets=new Set<string>()
  void db.assets.toCollection().primaryKeys().then(ids=>ids.forEach(id=>knownAssets.add(String(id)))).catch(()=>{})
  const sanitizePaste=(html:string)=>{
   const t=document.createElement('template');t.innerHTML=clean(html)
   for(const el of t.content.querySelectorAll<HTMLElement>('figure')){
    if(el.dataset.asset&&!knownAssets.has(el.dataset.asset)){
     const p=document.createElement('p');p.textContent='[Attachment not available in this workspace]';el.replaceWith(p)
    }else if(!el.dataset.asset&&el.dataset.src){
     // Pasting a legacy remote media node creates a text link, not a new embed.
     const p=document.createElement('p'),href=link(el.dataset.src);if(href){const a=document.createElement('a');a.href=href;a.textContent=href;p.append(a)}else p.textContent='[Unsupported link]';el.replaceWith(p)
    }
   }
   return t.innerHTML
  }
  const updatePending=()=>{surface.closest('.rich-editor')?.toggleAttribute('data-attachment-busy',queued>0);if(alive){setPending(queued);onAttachmentBusy?.(queued>0)}}
  const insertFile=async(f:File,ed:Editor)=>{
   try{
    if(!f.size)throw Error('This file is empty.')
    if(!await rasterMime(f))throw Error('Only PNG, JPEG, WebP, GIF, AVIF or BMP images can be uploaded.')
    const asset=await (storeAttachment?storeAttachment(f,true):storeFile(f,true))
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
  const enqueueFiles=(files:File[],ed:Editor)=>{queued+=files.length;updatePending();for(const f of files){queue=queue.then(()=>insertFile(f,ed)).finally(()=>{queued--;updatePending()})}}
  const ed=new Editor({element:ref.current!,extensions:[StarterKit.configure({codeBlock:false,link:{openOnClick:false}}),TextStyleKit,Highlight.configure({multicolor:true}),TextAlign.configure({types:['heading','paragraph']}),TaskList,TaskItem.configure({nested:true}),TableKit.configure({table:{resizable:false}}),CodeBlockLowlight.configure({lowlight}),createMedia(resolveAttachment),Indent],content:clean(initial||''),parseOptions:{preserveWhitespace:'full'},editorProps:{attributes:{class:'editor tiptap',role:'textbox','aria-label':'Rich text content','aria-multiline':'true'},handlePaste(_v,e){const files=Array.from(e.clipboardData?.files??[]);if(!files.length)return false;enqueueFiles(files,ed);return true},handleDrop(_v,e){const files=Array.from(e.dataTransfer?.files??[]);if(!files.length)return false;enqueueFiles(files,ed);return true},transformPastedHTML:sanitizePaste},onUpdate:({editor})=>{change.current(editor.getHTML());syncActive(editor)},onSelectionUpdate:({editor})=>syncActive(editor)})
  editor.current=ed;syncActive(ed);onReadHtml?.(()=>ed.getHTML());setReady(true);onReady?.(true)
  const evt=(e:Event)=>{const f=(e as CustomEvent<File>).detail;if(f)enqueueFiles([f],ed)}
  const snippet=(e:Event)=>{const heading=(e as CustomEvent<string>).detail;if(typeof heading!=='string'||!heading.trim())return;ed.commands.insertContentAt(ed.state.doc.content.size,[{type:'paragraph',content:[{type:'text',text:heading,marks:[{type:'bold'}]}]},{type:'paragraph'}]);ed.commands.focus('end')}
  surface.addEventListener('insert-study-file',evt);surface.addEventListener('insert-study-snippet',snippet)
  return ()=>{alive=false;onReadHtml?.(undefined);surface.removeEventListener('insert-study-file',evt);surface.removeEventListener('insert-study-snippet',snippet);ed.destroy();editor.current=null}
 },[])
 const run=(f:(e:Editor)=>unknown)=>{if(editor.current)f(editor.current)}
 const button=(label:string,f:(e:Editor)=>unknown,caption=label)=>{
  const mark=({'Bold':'bold','Italic':'italic','Underline':'underline','Strikethrough':'strike','Bullets':'bulletList','Numbered list':'orderedList','Checklist':'taskList','Inline code':'code','Code block':'codeBlock','Quote':'blockquote'} as Record<string,string>)[label]
  return <button type="button" key={label} title={label} aria-label={label} disabled={!ready} aria-pressed={mark?active.split(' ').includes(mark):undefined} className={mark&&active.split(' ').includes(mark)?'pressed':''} onMouseDown={e=>e.preventDefault()} onClick={()=>run(f)}>{caption}</button>
 }
 const addImage=()=>pick('image/png,image/jpeg,image/webp,image/gif,image/avif,image/bmp,.png,.jpg,.jpeg,.webp,.gif,.avif,.bmp',f=>ref.current?.dispatchEvent(new CustomEvent('insert-study-file',{detail:f})))
 const addLink=()=>modal('Insert hyperlink',<label>URL<input name="url" type="url" required placeholder="https://"/></label>,'Insert',f=>{
  const href=link(field(f,'url'));if(!href)throw Error('Enter a valid link.')
  run(e=>{
   if(e.state.selection.empty)e.chain().focus().insertContent({type:'text',text:href,marks:[{type:'link',attrs:{href}}]}).run()
   else e.chain().focus().setLink({href}).run()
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
 return <div className="rich-editor" data-attachment-busy={pending>0?'':undefined}><div className="tools editor-tools" role="toolbar" aria-label="Formatting">
 {button('Bold',e=>e.chain().focus().toggleBold().run(),'B')}{button('Italic',e=>e.chain().focus().toggleItalic().run(),'I')}{button('Underline',e=>e.chain().focus().toggleUnderline().run(),'U')}{button('Strikethrough',e=>e.chain().focus().toggleStrike().run(),'S')}
 <select aria-label="Text style" value={textStyle} onChange={ev=>run(e=>ev.target.value==='p'?e.chain().focus().setParagraph().run():e.chain().focus().setHeading({level:Number(ev.target.value) as 1|2|3|4|5|6}).run())}><option value="p">Text</option><option value="1">Heading 1</option><option value="2">Heading 2</option><option value="3">Heading 3</option><option value="4">Heading 4</option><option value="5">Heading 5</option><option value="6">Heading 6</option></select>
 {button('Bullets',e=>e.chain().focus().toggleBulletList().run(),'• List')}{button('Numbered list',e=>e.chain().focus().toggleOrderedList().run(),'1. List')}{button('Checklist',e=>e.chain().focus().toggleTaskList().run(),'☑')}
 <B label="Insert image" on={addImage}>Image</B><button type="button" aria-label="More formatting" title="More formatting" aria-expanded={more} onClick={()=>setMore(x=>!x)}>···</button>
 </div>{more&&<div className="tools editor-tools extra-tools">
 <label>Size <select aria-label="Font size" defaultValue="16px" onChange={v=>run(e=>e.chain().focus().setFontSize(v.target.value).run())}>{[12,14,16,18,20,24,28,32].map(n=><option key={n}>{n}px</option>)}</select></label>
 <label>Text <input type="color" aria-label="Text color" onChange={v=>run(e=>e.chain().focus().setColor(v.target.value).run())}/></label>
 <label>Highlight <input type="color" aria-label="Highlight color" defaultValue="#fff090" onChange={v=>run(e=>e.chain().focus().setHighlight({color:v.target.value}).run())}/></label>
 {(['left','center','right','justify'] as const).map(a=>button('Align '+a,e=>e.chain().focus().setTextAlign(a).run(),a))}
 {button('Indent',e=>e.chain().focus().updateAttributes('paragraph',{indent:Math.min(8,(e.getAttributes('paragraph').indent||0)+1)}).run())}
 {button('Outdent',e=>e.chain().focus().updateAttributes('paragraph',{indent:Math.max(0,(e.getAttributes('paragraph').indent||0)-1)}).run())}
 {button('Quote',e=>e.chain().focus().toggleBlockquote().run())}{button('Divider',e=>e.chain().focus().setHorizontalRule().run())}{button('Inline code',e=>e.chain().focus().toggleCode().run(),'< >')}{button('Code block',e=>e.chain().focus().toggleCodeBlock().run(),'Code block')}
 {button('Table',e=>e.chain().focus().insertTable({rows:3,cols:3,withHeaderRow:true}).run())}{button('Add table row',e=>e.chain().focus().addRowAfter().run(),'+ row')}{button('Add column',e=>e.chain().focus().addColumnAfter().run(),'+ col')}{button('Delete table',e=>e.chain().focus().deleteTable().run())}
 <B label="Insert link" on={addLink}>Link</B>
 <B label="Find and replace" on={replace}>Find / replace</B>
 {button('Undo',e=>e.chain().focus().undo().run(),'↶')}{button('Redo',e=>e.chain().focus().redo().run(),'↷')}
 </div>}{pending>0&&<p role="status" className="muted attachment-status">Preparing / optimizing {pending} attachment{pending===1?'':'s'}…</p>}<div ref={ref} className="editor-surface" aria-busy={!ready}/></div>
}
