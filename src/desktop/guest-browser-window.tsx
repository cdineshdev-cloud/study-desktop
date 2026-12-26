import React,{useEffect,useMemo,useState} from 'react'
import {ArrowLeft,ArrowRight,ExternalLink,Flame,Home,Lock,RotateCw,Search,ShieldAlert,ShieldCheck} from 'lucide-react'
import {sanitizeGuestNavigation,canEmbedGuestUrl} from './guest-shields'

const QUICK_SITES=[
 {name:'Wikipedia',url:'https://en.wikipedia.org/wiki/Main_Page'},
 {name:'Wiktionary',url:'https://en.wiktionary.org/wiki/Wiktionary:Main_Page'},
 {name:'Wikibooks',url:'https://en.wikibooks.org/wiki/Main_Page'},
 {name:'MDN Docs',url:'https://developer.mozilla.org/'},
 {name:'OpenStreetMap',url:'https://www.openstreetmap.org/'},
 {name:'Internet Archive',url:'https://archive.org/'}
] as const

/** Ephemeral Brave-style Guest Browser with active Shields.
 * Study Desktop stores no browsing history. The iframe is sandboxed;
 * remote requests and browser storage are governed by browser policy.
 * The local session clears on Burn or window close. */
export default function GuestBrowserWindow(){
 const [online,setOnline]=useState(()=>typeof navigator==='undefined'?true:navigator.onLine)
 const [shieldsUp,setShieldsUp]=useState(true)
 const [blockedCount,setBlockedCount]=useState(0)
 const [strippedCount,setStrippedCount]=useState(0)
 const [upgradedCount,setUpgradedCount]=useState(0)
 const [history,setHistory]=useState<string[]>([])
 const [index,setIndex]=useState(-1)
 const [input,setInput]=useState('')
 const [reloadKey,setReloadKey]=useState(0)
 const [notice,setNotice]=useState('')
 const [error,setError]=useState('')

 useEffect(()=>{
  const sync=()=>setOnline(navigator.onLine)
  window.addEventListener('online',sync);window.addEventListener('offline',sync)
  return()=>{window.removeEventListener('online',sync);window.removeEventListener('offline',sync)}
 },[])

 const currentUrl=index>=0&&index<history.length?history[index]:''
 const canBack=index>0
 const canForward=index>=0&&index<history.length-1
 const hostLabel=useMemo(()=>{
  if(!currentUrl)return 'Guest Home'
  try{return new URL(currentUrl).hostname}catch{return currentUrl}
 },[currentUrl])

 function navigate(raw:string){
  const result=sanitizeGuestNavigation(raw,shieldsUp)
  if(!result.ok){
   if(result.reason==='blocked_domain')setBlockedCount(c=>c+1)
   setError(result.message)
   setNotice('')
   return
  }
  setError('')
  if(result.strippedParams.length)setStrippedCount(c=>c+result.strippedParams.length)
  if(result.upgradedHttps)setUpgradedCount(c=>c+1)
  const parts:string[]=[]
  if(result.strippedParams.length)parts.push('Stripped '+result.strippedParams.length+' tracker param'+(result.strippedParams.length>1?'s':''))
  if(result.upgradedHttps)parts.push('Upgraded to HTTPS')
  setNotice(parts.join(' · '))
  const next=history.slice(0,index+1)
  next.push(result.url)
  setHistory(next)
  setIndex(next.length-1)
  setInput(result.url)
 }

 function goBack(){
  if(!canBack)return
  const nextIdx=index-1
  setIndex(nextIdx);setInput(history[nextIdx]??'');setError('');setNotice('')
 }

 function goForward(){
  if(!canForward)return
  const nextIdx=index+1
  setIndex(nextIdx);setInput(history[nextIdx]??'');setError('');setNotice('')
 }

 function goHome(){
  setIndex(-1);setInput('');setError('');setNotice('')
 }

 function burnSession(){
  setHistory([]);setIndex(-1);setInput('');setReloadKey(k=>k+1);setError('');setNotice('');setBlockedCount(0);setStrippedCount(0);setUpgradedCount(0)
 }

 function submitAddress(e:React.FormEvent){
  e.preventDefault()
  navigate(input)
 }

 const totalProtected=blockedCount+strippedCount+upgradedCount
 // Keep the embedded document opaque and disallow popup escape in both modes.
 const sandboxPolicy='allow-scripts allow-forms'

 return <div className="guest-browser" data-guest-mode="true" data-shields={shieldsUp?'up':'down'}>
  <div className="guest-browser-bar" role="toolbar" aria-label="Guest browser controls">
   <div className="guest-browser-nav">
    <button type="button" aria-label="Back" disabled={!canBack} onClick={goBack}><ArrowLeft size={16} aria-hidden="true"/></button>
    <button type="button" aria-label="Forward" disabled={!canForward} onClick={goForward}><ArrowRight size={16} aria-hidden="true"/></button>
    <button type="button" aria-label="Reload page" disabled={!currentUrl} onClick={()=>setReloadKey(k=>k+1)}><RotateCw size={15} aria-hidden="true"/></button>
    <button type="button" aria-label="Guest home" onClick={goHome}><Home size={15} aria-hidden="true"/></button>
   </div>
   <form className="guest-browser-address" onSubmit={submitAddress} role="search" aria-label="Guest browser address bar">
    <span className="guest-browser-shield" title={shieldsUp?'Shields UP · Address filtering active':'Address filters lowered; embedded sandbox remains active'} aria-hidden="true">{currentUrl?<Lock size={14}/>:<ShieldCheck size={15}/>}</span>
    <input
     type="text"
     inputMode="url"
     autoComplete="off"
     autoCorrect="off"
     autoCapitalize="off"
     spellCheck={false}
     value={input}
     onChange={e=>setInput(e.target.value)}
     placeholder="Search or enter https:// URL (Guest Mode)"
     aria-label="Search or enter URL"
    />
    <button type="submit" className="guest-browser-go" aria-label="Go"><Search size={15} aria-hidden="true"/></button>
   </form>
   <div className="guest-browser-actions">
    <button type="button" className={'guest-browser-shields-btn'+(shieldsUp?' active':'')} aria-pressed={shieldsUp} aria-label={shieldsUp?'Shields UP':'Shields OFF'} title={shieldsUp?'Shields UP: filter entered addresses and tracking parameters':'Address filters off; embedded sandbox remains active'} onClick={()=>setShieldsUp(v=>!v)}>
     {shieldsUp?<ShieldCheck size={15} aria-hidden="true"/>:<ShieldAlert size={15} aria-hidden="true"/>}
     {totalProtected>0&&<span className="guest-browser-shield-count">{totalProtected}</span>}
    </button>
    {currentUrl&&<a className="guest-browser-ext" href={currentUrl} target="_blank" rel="noopener noreferrer" title="Open in a new browser tab" aria-label="Open in new tab"><ExternalLink size={15} aria-hidden="true"/></a>}
    <button type="button" className="guest-browser-burn" title="Burn guest session (clears history immediately)" aria-label="Clear guest session" onClick={burnSession}><Flame size={15} aria-hidden="true"/></button>
   </div>
  </div>
  <div className="guest-browser-strip" role="status">
   <span className="guest-browser-badge">{shieldsUp?<ShieldCheck size={13} aria-hidden="true"/>:<ShieldAlert size={13} aria-hidden="true"/>}{shieldsUp?'Shields UP':'Shields OFF'} · Guest{totalProtected>0?' · '+totalProtected+' filtered':''}</span>
   <span className="guest-browser-note">{notice||(currentUrl?hostLabel+' · Sandboxed embed; site may block framing. Open in tab if needed.':'Filters entered URLs. Embedded sites may still make network requests.')}</span>
  </div>
  {error&&<p className="guest-browser-error" role="alert">{error}</p>}
  {!online?<div className="guest-browser-offline" role="status">
   <ShieldCheck size={32} aria-hidden="true"/>
   <strong>Offline — Guest Browser needs an internet connection</strong>
   <p>Your Study Desktop files remain fully offline. Reconnect to browse in Guest Mode.</p>
  </div>:currentUrl&&!canEmbedGuestUrl(currentUrl)?<div className="guest-browser-offline" role="status"><strong>Open this site in your browser</strong><p>In-app frames are limited to approved study sites. Your browser handles the external page normally.</p><a href={currentUrl} target="_blank" rel="noopener noreferrer">Open site in new tab</a></div>:currentUrl?<iframe
   key={currentUrl+'|'+reloadKey+'|'+(shieldsUp?'1':'0')}
   className="guest-browser-frame"
   title={'Guest Browser: '+hostLabel}
   src={currentUrl}
   sandbox={sandboxPolicy}
   referrerPolicy="no-referrer"
   allow="fullscreen; camera 'none'; microphone 'none'; geolocation 'none'; payment 'none'; usb 'none'; browsing-topics 'none'"
  />:<div className="guest-browser-home">
   <div className="guest-browser-hero">
    <div className="guest-browser-emblem" aria-hidden="true"><ShieldCheck size={34}/></div>
    <h2>Guest Browser · {shieldsUp?'Shields UP':'Shields OFF'}</h2>
    <p>No browsing history saved by Study Desktop. Address filters strip known tracking parameters. Embedded study sites run in a restricted frame; browser policies and site requests still apply.</p>
    <form className="guest-browser-home-search" onSubmit={submitAddress}>
     <Search size={16} aria-hidden="true"/>
     <input
      type="text"
      autoComplete="off"
      spellCheck={false}
      value={input}
      onChange={e=>setInput(e.target.value)}
      placeholder="Search Wikipedia or enter any https:// site…"
      aria-label="Guest start search"
     />
     <button type="submit" className="primary">Go</button>
    </form>
   </div>
   <div className="guest-browser-shortcuts" role="group" aria-label="Quick study sites">
    {QUICK_SITES.map(site=><button key={site.url} type="button" onClick={()=>navigate(site.url)}>{site.name}</button>)}
   </div>
  </div>}
 </div>
}
