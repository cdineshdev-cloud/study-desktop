import {get,trashed,title,type Entry,type StudyChange} from '../../storage/store'
import type {RawDiagram,DiagramPalette} from './mermaid-policy'
import {diagramPalette,paletteKey} from './diagram-theme'

export const LINKED_FLOWCHART_SELECTOR='figure[data-flowchart]:not([data-asset]):not([data-src])'
export function linkedFlowchartIds(html:string):string[]{
 // Verified portable archives retain DOM-equivalent raw HTML, including
 // upper/mixed-case attribute spelling. Match the actual HTML parser.
 if(!/data-flowchart/i.test(html))return []
 const template=document.createElement('template');template.innerHTML=html
 return [...new Set(Array.from(template.content.querySelectorAll(LINKED_FLOWCHART_SELECTOR),f=>f.getAttribute('data-flowchart')||''))]
}
export function savedFlowchart(id:string):Entry|undefined{
 if(!/^[\w-]{1,100}$/.test(id))return
 const row=get(id),owner=row&&get(row.parentId)
 return row?.type==='flowchart'&&owner?.type==='flowcharts'&&!trashed(id)?row:undefined
}
// A linked note preview is an independent local render of the committed
// source, not an asset or a snapshot of a potentially unsaved editor.
let tail=Promise.resolve()
export function renderLinkedFlowchart(source:string,signal:AbortSignal,palette?:DiagramPalette):Promise<RawDiagram>{
 const job=tail.then(async()=>{signal.throwIfAborted();const {renderForExport}=await import('./flowchart-collection-export');signal.throwIfAborted();return renderForExport(source,signal,palette)})
 tail=job.then(()=>{},()=>{})
 return job
}
export function mountLinkedFlowchart(el:HTMLElement,id:string,remove?:()=>void){
 let live=true,visible=typeof IntersectionObserver==='undefined',target:Entry|undefined,controller:AbortController|undefined,url='',generation=0,renderedPalette=''
 el.className='embed linked-flowchart';el.contentEditable='false';el.replaceChildren()
 const caption=document.createElement('strong'),status=document.createElement('p'),body=document.createElement('div')
 status.setAttribute('role','status');body.className='linked-flowchart-preview';el.append(caption,status,body)
 if(remove){const b=document.createElement('button');b.type='button';b.textContent='Remove linked flowchart';b.setAttribute('aria-label','Remove linked flowchart');b.addEventListener('click',e=>{e.stopPropagation();remove()});el.append(b)}
 const clear=()=>{generation++;renderedPalette='';controller?.abort();controller=undefined;if(url){URL.revokeObjectURL(url);url=''}body.replaceChildren()}
 function refresh(force=false){
  if(!live)return
  const next=savedFlowchart(id),source=next?.answer??'',previous=target
  caption.textContent=next?'Linked flowchart: '+title(next):'Linked flowchart unavailable'
  if(!next){target=undefined;clear();status.textContent='Saved diagram missing, moved to Trash, or unavailable.';return}
  target=next
  if(!visible){clear();status.textContent='Diagram preview loads when visible.';return}
  const palette=diagramPalette(),key=paletteKey(palette)
  if(!force&&previous?.answer===source&&renderedPalette===key&&(controller||url)){const img=body.querySelector('img');if(img)img.alt=title(next)+' diagram';return}
  clear();status.textContent='Rendering saved diagram locally…'
  const current=++generation,request=new AbortController();controller=request;renderedPalette=key
  void renderLinkedFlowchart(source,request.signal,palette).then(diagram=>{
   if(!live||!visible||generation!==current||request.signal.aborted||savedFlowchart(id)?.answer!==source)return
   controller=undefined
   const img=document.createElement('img');url=URL.createObjectURL(new Blob([diagram.svg],{type:'image/svg+xml;charset=utf-8'}));img.src=url;img.alt=title(savedFlowchart(id)!)+ ' diagram';img.style.maxWidth='100%';img.style.height='auto'
   img.addEventListener('error',()=>{if(live&&current===generation){clear();status.textContent='Linked diagram preview unavailable.'}})
   body.replaceChildren(img);status.textContent=''
  }).catch(()=>{if(live&&generation===current&&!request.signal.aborted){controller=undefined;status.textContent='Linked diagram preview unavailable. Open the original flowchart to review it.'}})
 }
 const changed=(event:Event)=>{const detail=(event as CustomEvent<StudyChange>).detail;if(!detail||detail.kind==='entries'&&(detail.structure||detail.ids.includes(id)))refresh()}
 let observer:IntersectionObserver|undefined
 if(typeof IntersectionObserver!=='undefined'){observer=new IntersectionObserver(entries=>{const hit=entries.find(e=>e.target===el);if(!hit||hit.isIntersecting===visible)return;visible=hit.isIntersecting;refresh(true)});observer.observe(el)}
 // Same palette source as standalone Mermaid, but only this linked preview
 // reacts. Authored styles remain in the original source and renderer.
 const themeObserver=typeof MutationObserver==='function'?new MutationObserver(()=>{if(visible&&renderedPalette!==paletteKey(diagramPalette()))refresh()}):undefined
 themeObserver?.observe(document.documentElement,{attributes:true,attributeFilter:['class','data-theme']})
 window.addEventListener('study-change',changed);refresh(true)
 return ()=>{live=false;window.removeEventListener('study-change',changed);observer?.disconnect();themeObserver?.disconnect();clear()}
}
