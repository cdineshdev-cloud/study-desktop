import React,{useEffect,useRef,useState} from 'react'
import {Code2,Download,X} from 'lucide-react'
import {B,modal} from './common'
import {get,trashed,toast,type Entry} from '../storage/store'
import {beginOperationProgress,hasActiveOperations} from './operation-progress'

export type HtmlExportScope={kind:'workspace'}|{kind:'collection';ownerId:string}|{kind:'item';row:Entry}
type Options={signal?:AbortSignal;onProgress?:(done:number,total:number)=>void}
/** Keep HTML independent from the PDF/PNG and portable .dc code. Import the
 * renderer only after an explicit export action; never flush or save drafts. */
export async function runHtmlExport(scope:HtmlExportScope,{signal=new AbortController().signal,onProgress}:Options={}){
 const valid=()=>{signal.throwIfAborted();if(scope.kind==='item'&&(get(scope.row.id)!==scope.row||trashed(scope.row.id)))throw Error('This saved item changed or is unavailable. Reopen it and try again.')}
 valid();if(hasActiveOperations())throw Error('Wait for the current operation to finish before exporting HTML.')
 const operation=beginOperationProgress('export','Preparing read-only HTML',scope.kind==='item'?scope.row.name:scope.kind==='collection'?get(scope.ownerId)?.name:undefined)
 try{
  const mod=await import('./workspace-html-export');valid()
  const options={signal,onProgress:(done:number,total:number)=>{valid();operation.update('Preparing HTML items',done,total);onProgress?.(done,total)}}
  return scope.kind==='workspace'?await mod.exportWorkspaceHtml(options):scope.kind==='collection'?await mod.exportCollectionHtml(scope.ownerId,options):await mod.exportItemHtml(scope.row.id,options)
 }finally{operation.end()}
}
const formatBytes=(n:number)=>n<1024?n+' bytes':n<1024**2?(n/1024).toFixed(1)+' KiB':(n/1024**2).toFixed(2)+' MiB'
export function HtmlExportControls({scope,autoStart=false,disabled=false}:{scope:HtmlExportScope;autoStart?:boolean;disabled?:boolean}){
 const active=useRef<AbortController|null>(null),alive=useRef(true)
 const [busy,setBusy]=useState(false),[progress,setProgress]=useState<{done:number;total:number}|null>(null),[status,setStatus]=useState(''),[error,setError]=useState('')
 async function start(){
  if(active.current||disabled)return
  const controller=new AbortController();active.current=controller;setBusy(true);setProgress(null);setStatus('');setError('')
  try{
   const result=await runHtmlExport(scope,{signal:controller.signal,onProgress:(done,total)=>{if(alive.current&&active.current===controller)setProgress({done,total})}})
   if(alive.current&&active.current===controller)setStatus('HTML download prepared · '+result.items+' '+(result.items===1?'item':'items')+' · '+formatBytes(result.bytes)+'.')
  }catch(e){if(alive.current&&active.current===controller){if(controller.signal.aborted)setStatus('HTML export cancelled.');else setError(e instanceof Error?e.message:'Unable to export HTML.')}}
  finally{if(active.current===controller){active.current=null;if(alive.current)setBusy(false)}}
 }
 // Defer the initial action by one task. React StrictMode's setup/cleanup
 // replay cancels the first timer, so the committed mount starts exactly once.
 useEffect(()=>{alive.current=true;const timer=autoStart?setTimeout(()=>{if(alive.current)void start()},0):undefined;return()=>{if(timer!==undefined)clearTimeout(timer);alive.current=false;active.current?.abort();active.current=null}},[])
 return <section className="html-export-controls" aria-label="Read-only HTML export">
  <p>One standalone .html file, readable offline in a browser. It contains saved study content and is not an editable library or a replacement for .dc backup.</p>
  <div className="row flex-wrap"><B label="Download HTML" cls="primary" disabled={disabled||busy} on={()=>void start()}><Download size={16}/> Save HTML</B>{busy&&<B label="Cancel HTML export" on={()=>active.current?.abort()}><X size={16}/> Cancel</B>}</div>
  {busy&&<div className="html-export-progress" role="status" aria-live="polite"><small>{progress&&progress.total>0?'Preparing '+progress.done+' of '+progress.total+' saved items…':'Preparing HTML…'}</small><progress aria-label="HTML export progress" max={progress?.total||undefined} value={progress&&progress.total>0?progress.done:undefined}/></div>}
  {status&&<p role="status">{status}</p>}{error&&<p role="alert" className="delete">{error}</p>}
 </section>
}
export function openWorkspaceHtmlExport(){modal('Export HTML',<HtmlExportControls scope={{kind:'workspace'}}/>,undefined,undefined,false,'html-export-dialog')}
export function openItemHtmlExport(row:Entry){
 if(get(row.id)!==row||trashed(row.id)){toast('This saved item changed. Reopen it and try again.');return}
 modal('Save as HTML',<HtmlExportControls scope={{kind:'item',row}} autoStart/>,undefined,undefined,false,'html-export-dialog')
}
export function HtmlItemExportButton({row,disabled=false}:{row:Entry;disabled?:boolean}){return <B label="Save as HTML" disabled={disabled} on={()=>openItemHtmlExport(row)}><Code2 size={16}/> HTML</B>}
