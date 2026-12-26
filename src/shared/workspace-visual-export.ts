/** Atomic whole-library reading exports. Reuse the guarded workspace
 * snapshot, existing five card renderers and semantic PDF / PNG sheets.
 * No saved-data mutation, new media, network dependency or backup changes. */
import type {Snapshot,PlannedItem,WorkspaceVisualFormat,HtmlExportOptions} from './workspace-html-export'
import type {StudyHtmlLocation,StudyHtmlKind} from './workspace-html-renderer'
import {title} from '../storage/store'
import {prepareNoteExport,measurePreparedArticle,VISUAL_EXPORT_MAX_HEIGHT} from '../features/notes/note-export'
import {applyReadingNoteTheme,type ReadingNoteTheme} from '../features/notes/note-export-theme'
import {notesBookCard,notesBookContents,applyNotesBookLayout} from '../features/notes/notes-book-style'
import {buildTermExportRow} from '../features/terms/term-export'
import {termExportArticle,termExportCard,captureTermExportAppearance} from '../features/terms/term-visual-export'
import {buildConceptExportRow,prepareConceptCard,applyConceptExportPalette} from '../features/concepts/concept-collection-export'
import {stickyExportArticle,stickyExportCard,stickyExportAppearance} from './sticky-visual-export'
import {termVisualPages} from '../features/terms/term-export-pages'
import {exportSelectablePreparedArticle,exportReadingPages,readingCollectionPages,stickyVisualPages} from './collection-export'
import {prepareFlowchart} from '../features/flowcharts/flowchart-visual-export'

type Guard={signal:AbortSignal;check:()=>void;valid:()=>boolean;onProgress?:HtmlExportOptions['onProgress']}
const MAX_IMAGES=240,MAX_MEDIA=48*1024*1024,MAX_SHEETS=150,MAX_DIAGRAMS=150
const el=<K extends keyof HTMLElementTagNameMap>(tag:K,text?:string)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n}
const fail=(why:string)=>Error(why+' Nothing was downloaded or changed.')
const unit:Record<StudyHtmlKind,[string,string]>={notes:['Note','Notes'],terms:['Term','Terms'],concepts:['Concept','Concepts'],flowcharts:['Flowchart','Flowcharts'],sticky:['Sticky Note','Sticky Notes']}
function heading(location:StudyHtmlLocation,count:number){
 const h=el('header');h.className='workspace-visual-file-heading';h.setAttribute('data-pdf-keep-next','')
 h.append(el('h2',[...location.path,location.name].join(' → ')))
 if(location.kind==='file'){if(!location.type)throw fail('A saved file type is unavailable.');h.append(el('p',count+' '+unit[location.type][count===1?0:1]))}
 else if(location.kind==='folder')h.append(el('p','Folder'))
 else {h.append(el('p','App Group shortcuts'));for(const shortcut of location.shortcuts??[])h.append(el('p',shortcut.label))}
 return h
}
function themed(theme:ReadingNoteTheme){return applyReadingNoteTheme(el('article'),theme)}
export async function exportPreparedWorkspaceVisual(snapshot:Snapshot,theme:ReadingNoteTheme,format:WorkspaceVisualFormat,g:Guard){
 const {signal,check,valid,onProgress}=g
 check();if(!snapshot.locations.length)throw fail('The workspace has no saved study content to export.')
 const groups=new Map<string,PlannedItem[]>()
 for(const row of snapshot.rows){const rows=groups.get(row.fileId)??[];rows.push(row);groups.set(row.fileId,rows)}
 const diagramCount=snapshot.rows.filter(row=>row.kind==='flowcharts').length
 if(diagramCount>MAX_DIAGRAMS)throw fail('Too many saved diagrams for one safe visual export. Export smaller collections.')
 if(format==='png'&&snapshot.locations.length>MAX_SHEETS)throw fail('Too many folder/file groups for one PNG ZIP. Export PDF or HTML instead.')
 // Every group uses the actual file identity, not a name-based merge.
 const seen=new Set<string>(),workspace=themed(theme);workspace.classList.add('workspace-visual-export')
 const termAppearance=captureTermExportAppearance(),stickyAppearance=stickyExportAppearance(snapshot.rows.filter(r=>r.kind==='sticky').map(r=>r.entry.color))
 let images=0,media=0,done=0
 const pages:HTMLElement[]=[]
 const reserve=(n:number,b:number)=>{images+=n;media+=b;if(images>MAX_IMAGES||media>MAX_MEDIA)throw fail('Too many local images for one safe workspace visual export. Export smaller collections.')}
 onProgress?.(0,snapshot.rows.length)
 for(const location of snapshot.locations){
  check();if(seen.has(location.id))throw fail('Duplicate saved workspace location.');seen.add(location.id)
  const rows=groups.get(location.id)??[],kind=location.type
  if(rows.some(row=>location.kind!=='file'||row.kind!==kind||row.fileName!==location.name||row.breadcrumb.length!==location.path.length||row.breadcrumb.some((v,i)=>v!==location.path[i])))throw fail('A saved collection hierarchy changed.')
  const head=heading(location,rows.length)
  // Empty files and folder/alias locations are represented without inventing
  // children or duplicating aliased file bodies.
  let article=themed(theme)
  if(rows.length&&kind==='terms')article=termExportArticle(termAppearance)
  else if(rows.length&&kind==='sticky'){article=stickyExportArticle(undefined,theme);article.classList.remove('sticky-export-individual')}
  else if(rows.length&&kind==='notes'){applyNotesBookLayout(article,'book');article.append(notesBookContents('Contents',rows.map(row=>({name:title(row.entry),label:row.entry.label,hasLinkedSticky:!!row.linked.length}))))}
  else if(rows.length&&kind==='concepts'){article.classList.add('concept-export','concept-export-collection');applyConceptExportPalette(article)}
  else if(rows.length&&kind==='flowcharts')article.classList.add('flowchart-export')
  for(const [i,row] of rows.entries()){
   check()
   if(kind==='flowcharts'){
    const p=await prepareFlowchart(row.entry,theme,signal,check,format,diagramCount);check();reserve(p.images,p.bytes);article.append(p.wrapper)
   }else{
    const p=await prepareNoteExport(kind==='notes'?row.entry:{...row.entry,label:''},row.linked,signal,kind==='terms'?termAppearance.theme:theme)
    check();if(p.nonVisual)throw fail('A saved attachment or linked diagram is unavailable in '+title(row.entry)+'. Restore it before exporting.')
    reserve(p.images,p.imageBytes);const body=p.article.querySelector<HTMLElement>(':scope>section')
    if(!body)throw fail('Saved study content is unavailable.')
    if(kind==='notes')article.append(notesBookCard(Array.from(p.article.children),i))
    else if(kind==='terms'){const data=await buildTermExportRow(row.entry,{signal});check();if(data.id!==row.entry.id)throw fail('Export item identity changed.');article.append(termExportCard(data,body,termAppearance))}
    else if(kind==='concepts'){const data=await buildConceptExportRow(row.entry,{signal});check();if(data.id!==row.entry.id||!data.concept)throw fail('Saved Concept content is unavailable.');article.append(prepareConceptCard(p.article,body,data.concept))}
    else if(kind==='sticky')article.append(stickyExportCard(body,stickyAppearance(row.entry.color),row.entry))
    else throw fail('A saved study type is unavailable.')
   }
   onProgress?.(++done,snapshot.rows.length)
   if(done%8===0){await new Promise<void>(resolve=>setTimeout(resolve,0));check()}
  }
  if(format==='pdf'){workspace.append(head);if(rows.length)workspace.append(article)}
  else{
   // Preserve the exact specialized width while splitting. Only the first
   // sheet gets the path header; verify final geometry after adding it.
   const probe=article.cloneNode(false) as HTMLElement;probe.append(head.cloneNode(true))
   const headerSize=await measurePreparedArticle(probe);check()
   const max=VISUAL_EXPORT_MAX_HEIGHT-headerSize.height-64
   if(max<1000)throw fail('A workspace path is too long for a safe PNG sheet. Export PDF or HTML instead.')
   const split=!rows.length?[article]:kind==='terms'?await termVisualPages(article,'png',signal,valid,max):kind==='sticky'?await stickyVisualPages(article,signal,valid,max):await readingCollectionPages(article,signal,valid,max)
   check();if(!split.length||pages.length+split.length>MAX_SHEETS)throw fail('Too many PNG sheets for one safe workspace export. Export PDF or smaller collections.')
   split[0].prepend(head)
   for(const page of split){check();const size=await measurePreparedArticle(page);check();if(size.height>VISUAL_EXPORT_MAX_HEIGHT)throw fail('A complete workspace PNG sheet exceeds the safe image size. Export PDF or smaller collections.');pages.push(page)}
  }
 }
 check()
 if(done!==snapshot.rows.length||[...groups.keys()].some(id=>!seen.has(id)))throw fail('Some saved content has no valid workspace group.')
 if(format==='pdf'){const result=await exportSelectablePreparedArticle(workspace,snapshot.title,signal,valid);return {...result,items:done}}
 const result=await exportReadingPages(pages,snapshot.title,'png',signal,valid);return {...result,items:done}
}
