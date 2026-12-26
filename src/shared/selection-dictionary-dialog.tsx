import React,{useEffect,useRef,useState} from 'react'
import {modal} from './common'
import {lookupDictionary,dictionaryDetails,dictionaryFailure,dictionaryStatus,DICTIONARY_DISCLOSURE,type DictionaryLookup} from './dictionary-assist'

/** Explicit app action only. No typing-time lookup, private surrounding
 * content, auto-save or insertion into the user’s note. */
function Meaning({word}:{word:string}){
 const [looking,setLooking]=useState(false),[value,setValue]=useState<DictionaryLookup>(),[status,setStatus]=useState('')
 const request=useRef<AbortController|null>(null)
 useEffect(()=>()=>{request.current?.abort();request.current=null},[])
 const start=async()=>{
  if(request.current)return
  const controller=new AbortController();request.current=controller;setLooking(true);setValue(undefined);setStatus('')
  const timer=window.setTimeout(()=>controller.abort(),12000)
  const current=()=>request.current===controller
  try{const result=await lookupDictionary(word,controller.signal);if(current()&&!controller.signal.aborted){setValue(result);setStatus(dictionaryStatus(result))}}
  catch(error){if(current())setStatus(dictionaryFailure(error,controller.signal.aborted))}
  finally{clearTimeout(timer);if(current()){request.current=null;setLooking(false)}}
 }
 return <section className="selection-dictionary" data-study-readable>
  <h3>{word}</h3><p className="muted">{DICTIONARY_DISCLOSURE}</p>
  <button type="button" disabled={looking} onClick={()=>void start()}>{looking?'Looking up…':'Look up meaning'}</button>
  {looking&&<button type="button" onClick={()=>request.current?.abort()}>Cancel lookup</button>}
  {status&&<p role="status">{status}</p>}
  {value&&<dl>{dictionaryDetails(value).map(row=><React.Fragment key={row.label}><dt><strong>{row.label}</strong></dt><dd>{row.text}</dd></React.Fragment>)}</dl>}
 </section>
}
export function openSelectionDictionary(word:string){modal('Meaning / Dictionary',<Meaning word={word}/>)}
