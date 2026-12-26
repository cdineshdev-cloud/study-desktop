import {toast} from '../storage/store'
import {pronunciationOnlineAllowed} from './pronunciation-preference'

const VOICE_WAIT_MS=1400,START_WAIT_MS=2200
let generation=0,cleanupPending:(()=>void)|undefined

function findVoice(voices:SpeechSynthesisVoice[],language:'ta'|'en',allowOnline:boolean){
 const lang=(voice:SpeechSynthesisVoice)=>voice.lang.toLowerCase().replace(/_/g,'-')
 const localMatching=voices.filter(v=>v.localService===true&&lang(v).split('-')[0]===language)
 const local=localMatching.find(v=>lang(v)===language+'-in')??localMatching.find(v=>v.default)??localMatching[0]
 if(local||!allowOnline)return local
 const onlineMatching=voices.filter(v=>lang(v).split('-')[0]===language)
 return onlineMatching.find(v=>lang(v)===language+'-in')??onlineMatching.find(v=>v.default)??onlineMatching[0]
}

/** Explicit pronunciation shared by Terms and Concepts.
 * Defaults strictly to local/offline voices; online browser voices are used
 * only when explicitly opted in on this device via Settings → Display & Offline. */
export function pronounceLocal(text:string,trigger?:HTMLButtonElement,options?:{allowOnline?:boolean}){
 const id=++generation
 cleanupPending?.();cleanupPending=undefined
 const synth=(()=>{try{return window.speechSynthesis}catch{return undefined}})()
 const language=/[\u0B80-\u0BFF]/.test(text)?'ta':'en',languageName=language==='ta'?'Tamil':'English'
 const allowOnline=options?.allowOnline??pronunciationOnlineAllowed()
 if(!synth||typeof synth.getVoices!=='function'||typeof SpeechSynthesisUtterance!=='function'||!text.trim()){
  toast('Local pronunciation is unavailable in this browser. Enable offline system text-to-speech and try again.');return
 }
 const triggerLabel=trigger?.getAttribute('aria-label')
 let abandoned=false
 const current=()=>!abandoned&&generation===id&&document.visibilityState!=='hidden'&&(!trigger||trigger.isConnected&&!trigger.closest('[hidden],.window:not(.active)')&&trigger.getAttribute('aria-label')===triggerLabel)
 const unavailable=()=>{
  if(!current())return
  if(!allowOnline){
   toast('No local '+languageName+' voice available. Install or enable an offline '+languageName+' voice on your device, or enable online voices in Settings → Display & Offline.')
  }else{
   toast('No '+languageName+' voice available in this browser. Install a system voice (Linux: speech-dispatcher + espeak-ng), restart your browser, and try again.')
  }
 }
 const runtimeError=()=>{if(current())toast((allowOnline?'':'Local ')+languageName+' pronunciation did not play. Check your device speech voice and audio settings, then tap Pronounce again.')}
 const clear=(cleanup:()=>void)=>{cleanup();if(cleanupPending===cleanup)cleanupPending=undefined}
 // If the user switches away while waiting for speech to start, do not start
 // later as a surprise if the page becomes visible again.
 const hidden=()=>{if(document.visibilityState==='hidden'&&generation===id){abandoned=true;cleanupPending?.();cleanupPending=undefined;try{synth.cancel()}catch{}}}
 const speak=(voice:SpeechSynthesisVoice)=>{
  if(!current()||(!allowOnline&&voice.localService!==true))return
  let timer:number|undefined
  const cleanup=()=>{if(timer!==undefined)window.clearTimeout(timer);document.removeEventListener('visibilitychange',hidden)}
  cleanupPending=cleanup
  document.addEventListener('visibilitychange',hidden)
  try{
   const utterance=new SpeechSynthesisUtterance(text);utterance.voice=voice;utterance.lang=voice.lang
   utterance.onstart=()=>{clear(cleanup);if(generation===id&&!current()){abandoned=true;try{synth.cancel()}catch{}}}
   utterance.onend=()=>clear(cleanup)
   utterance.onerror=e=>{clear(cleanup);if(e.error!=='canceled'&&e.error!=='interrupted')runtimeError()}
   // A few speech implementations enqueue a request but report no start or
   // error. Bound that queue so it cannot speak unexpectedly much later.
   timer=window.setTimeout(()=>{clear(cleanup);if(generation===id){runtimeError();abandoned=true;try{synth.cancel()}catch{}}},START_WAIT_MS)
   synth.speak(utterance)
  }catch{clear(cleanup);runtimeError()}
 }
 try{
  synth.cancel()
  const first=findVoice(synth.getVoices(),language,allowOnline)
  if(first){speak(first);return}
  toast('Checking '+(allowOnline?'':'local ')+languageName+' pronunciation voices…')
  let timer:number|undefined,listening=false,waiting=true
  const cleanup=()=>{
   waiting=false
   if(timer!==undefined)window.clearTimeout(timer)
   if(listening)synth.removeEventListener('voiceschanged',changed)
   document.removeEventListener('visibilitychange',hidden)
  }
  const changed=()=>{
   if(!waiting)return
   if(!current()){clear(cleanup);return}
   try{const voice=findVoice(synth.getVoices(),language,allowOnline);if(voice){clear(cleanup);speak(voice)}}catch{clear(cleanup);runtimeError()}
  }
  cleanupPending=cleanup;document.addEventListener('visibilitychange',hidden)
  if(typeof synth.addEventListener==='function'&&typeof synth.removeEventListener==='function'){
   synth.addEventListener('voiceschanged',changed);listening=true
  }
  timer=window.setTimeout(()=>{
   clear(cleanup);if(!current())return
   // One final check also handles implementations that never emit the event.
   try{const voice=findVoice(synth.getVoices(),language,allowOnline);if(voice)speak(voice);else unavailable()}catch{runtimeError()}
  },VOICE_WAIT_MS)
 }catch{cleanupPending?.();cleanupPending=undefined;runtimeError()}
}

export const pronounceConcept=pronounceLocal
