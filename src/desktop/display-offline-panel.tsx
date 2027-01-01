import React,{useEffect,useState} from 'react'
import {Grid2X2,MoveHorizontal,PanelsTopLeft,Accessibility,Rotate3D,CloudDownload,ChevronRight,Volume2,Sparkles,Droplets} from 'lucide-react'
import {prefs} from '../storage/store'
import {flashcardMotionOverride} from '../shared/flashcard-motion-preference'
import {readGlassBlur,readGlassIntensity,applyGlassVariables} from '../shared/glass-preference'
import {listSpeechVoiceSummary,pronunciationOnlineAllowed} from '../shared/pronunciation-preference'
import {pronounceLocal} from '../shared/concept-assist'
import OfflinePreparationStatus,{useOfflinePreparation} from '../pwa/offline-status'

type RangeSettings={name:'size'|'gap'|'opacity'|'glassIntensity'|'glassBlur';label:string;min:number;max:number;value:number;unit:'px'|'%';onChange:(value:number)=>void;icon:React.ReactNode;low:string;high:string}
function DisplayRange({name,label,min,max,value,unit,onChange,icon,low,high}:RangeSettings){
 return <div className="display-setting-row">
  <span aria-hidden="true" className="display-setting-icon">{icon}</span>
  <div className="display-setting-control">
   <label htmlFor={'display-'+name} className="display-setting-head"><span>{label}</span><output htmlFor={'display-'+name} aria-live="off">{value}{unit==='px'?' px':'%'}</output></label>
   <input id={'display-'+name} type="range" name={name} min={min} max={max} value={value} aria-label={label} aria-valuetext={value+(unit==='px'?' pixels':' percent')} onChange={event=>onChange(Number(event.target.value))}/>
   <div className="display-range-endpoints" aria-hidden="true"><span>{low}</span><span>{high}</span></div>
  </div>
 </div>
}

/** Settings form controls stage the values until the existing Apply action.
 * Offline UI reads the verified PWA state; it never downloads or restarts
 * automatically and does not alter the app's backup/storage contract. */
export default function DisplayOfflinePanel({onSoftwareUpdate}:{onSoftwareUpdate:()=>void}){
 const [size,setSize]=useState(prefs.size),[gap,setGap]=useState(prefs.gap),[opacity,setOpacity]=useState(prefs.opacity),[glassIntensity,setGlassIntensity]=useState(readGlassIntensity),[glassBlur,setGlassBlur]=useState(readGlassBlur),[reduce,setReduce]=useState(prefs.reduce),[rotate,setRotate]=useState(flashcardMotionOverride),[onlineVoices,setOnlineVoices]=useState(pronunciationOnlineAllowed)
 useEffect(()=>()=>applyGlassVariables(),[])
 const [voices,setVoices]=useState(listSpeechVoiceSummary)
 useEffect(()=>{
  const refresh=()=>setVoices(listSpeechVoiceSummary())
  refresh()
  const synth=(()=>{try{return window.speechSynthesis}catch{return undefined}})()
  if(!synth||typeof synth.addEventListener!=='function')return
  synth.addEventListener('voiceschanged',refresh)
  return()=>synth.removeEventListener('voiceschanged',refresh)
 },[])
 const state=useOfflinePreparation()
 const changed=size!==prefs.size||gap!==prefs.gap||opacity!==prefs.opacity||glassIntensity!==readGlassIntensity()||glassBlur!==readGlassBlur()||reduce!==prefs.reduce||rotate!==flashcardMotionOverride()||onlineVoices!==pronunciationOnlineAllowed()
 const status={ready:'Ready offline',preparing:'Preparing','update-waiting':'Update ready','not-ready':'Not verified',unsupported:'Unavailable'}[state]
 const isLinux=typeof navigator!=='undefined'&&/linux/i.test(navigator.userAgent||'')&&!/android/i.test(navigator.userAgent||'')
 return <div className="display-offline-settings">
  <section aria-labelledby="display-desktop-heading" className="display-setting-section">
   <h3 id="display-desktop-heading">Desktop</h3>
   <div className="display-setting-card">
    <DisplayRange name="size" label="Icon size" unit="px" min={45} max={100} value={size} onChange={setSize} icon={<Grid2X2/>} low="Small" high="Large"/>
    <DisplayRange name="gap" label="Grid spacing" unit="px" min={4} max={28} value={gap} onChange={setGap} icon={<MoveHorizontal/>} low="Compact" high="Spacious"/>
   </div>
  </section>
  <section aria-labelledby="display-windows-heading" className="display-setting-section">
   <h3 id="display-windows-heading">Windows & motion</h3>
   <div className="display-setting-card">
    <DisplayRange name="opacity" label="Window opacity" unit="%" min={85} max={100} value={opacity} onChange={setOpacity} icon={<PanelsTopLeft/>} low="More transparent" high="Opaque"/>
    <DisplayRange name="glassIntensity" label="Glass intensity" unit="%" min={0} max={100} value={glassIntensity} onChange={v=>{setGlassIntensity(v);applyGlassVariables(v,glassBlur,true)}} icon={<Sparkles/>} low="Subtle" high="Crystal"/>
    <DisplayRange name="glassBlur" label="Glass blur" unit="px" min={0} max={40} value={glassBlur} onChange={v=>{setGlassBlur(v);applyGlassVariables(glassIntensity,v,true)}} icon={<Droplets/>} low="Sharp" high="Frosted"/>
    <label className="display-setting-row display-reduce-row">
     <span aria-hidden="true" className="display-setting-icon"><Accessibility/></span>
     <span className="display-motion-copy"><strong>Reduce motion</strong><small>Limit interface animations.</small></span>
     <input type="checkbox" name="reduce" aria-label="Reduce motion" checked={reduce} onChange={e=>setReduce(e.target.checked)}/>
    </label>
    <label className="display-setting-row display-reduce-row">
     <span aria-hidden="true" className="display-setting-icon"><Rotate3D/></span>
     <span className="display-motion-copy"><strong>Always rotate flashcards</strong><small>{reduce?'Paused by Reduce motion. Turn it off to rotate cards.':'Animate Terms and Concepts even when your system requests reduced motion. Other animations are unchanged.'}</small></span>
     <input type="checkbox" name="flashcardMotion" aria-label="Always rotate flashcards" checked={rotate} onChange={e=>setRotate(e.target.checked)} aria-describedby="flashcard-motion-local"/>
    </label>
    <small id="flashcard-motion-local" className="display-update-help muted">This device only. Reduce motion always takes priority.</small>
   </div>
  </section>
  <section aria-labelledby="display-pronunciation-heading" className="display-setting-section">
   <h3 id="display-pronunciation-heading">Pronunciation</h3>
   <div className="display-setting-card">
    <label className="display-setting-row display-reduce-row">
     <span aria-hidden="true" className="display-setting-icon"><Volume2/></span>
     <span className="display-motion-copy"><strong>Allow online browser voices</strong><small>Use browser online voices when no offline English or Tamil voice is installed on this device.</small></span>
     <input type="checkbox" name="onlineVoices" aria-label="Allow online browser voices" checked={onlineVoices} onChange={e=>setOnlineVoices(e.target.checked)} aria-describedby="pronunciation-voice-status"/>
    </label>
    <div className="display-setting-row" style={{justifyContent:'space-between',alignItems:'center',gap:'10px',flexWrap:'wrap'}}>
     <small id="pronunciation-voice-status" className="display-update-help muted" style={{margin:0}}>
      {!voices.supported?'Speech synthesis is unavailable in this browser.':
       voices.total===0?'No system voices detected in this browser yet.':
       `Detected voices — English: ${voices.localEnglish} offline, ${voices.onlineEnglish} online · Tamil: ${voices.localTamil} offline, ${voices.onlineTamil} online.`}
     </small>
     <button type="button" className="btn" onClick={e=>pronounceLocal('Hello',e.currentTarget,{allowOnline:onlineVoices})}>Test voice</button>
    </div>
    {voices.supported&&voices.localEnglish===0&&<small className="display-update-help muted">{isLinux?'Linux offline voices: install speech-dispatcher and espeak-ng, then restart your browser.':'To pronounce offline, install an English or Tamil voice in your device Text-to-Speech settings.'}</small>}
   </div>
  </section>
  <section aria-labelledby="display-offline-heading" className="display-setting-section">
   <h3 id="display-offline-heading">Offline & updates</h3>
   <div className="display-setting-card display-offline-card">
    <div className="display-offline-head"><span aria-hidden="true" className="display-setting-icon"><CloudDownload/></span><strong>Offline files</strong><span className="display-offline-status" data-state={state}>{status}</span></div>
    <OfflinePreparationStatus/>
    <button type="button" className="display-update-link" onClick={onSoftwareUpdate} disabled={changed} title={changed?'Apply or cancel your display changes first':undefined}><span>Software Update</span><ChevronRight aria-hidden="true"/></button>
    {changed&&<p className="display-update-help muted">Apply or cancel display changes before opening Software Update.</p>}
   </div>
  </section>
 </div>
}
