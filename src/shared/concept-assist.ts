import {toast} from '../storage/store'

const VOICE_WAIT_MS=1400,START_WAIT_MS=2200
let generation=0,cleanupPending:(()=>void)|undefined

function findLocalVoice(voices:SpeechSynthesisVoice[],language:'ta'|'en'){
 const lang=(voice:SpeechSynthesisVoice)=>voice.lang.toLowerCase().replace(/_/g,'-')
 const matching=voices.filter(v=>v.localService===true&&lang(v).split('-')[0]===language)
 return matching.find(v=>lang(v)===language+'-in')??matching.find(v=>v.default)??matching[0]
}

/** Explicit, local-only pronunciation shared by Terms and Concepts.
 * The voice list may arrive after the user gesture. Wait only briefly, never
 * poll indefinitely, never fall back to a remote voice, and cancel stale taps. */
export function pronounceLocal(text:string,trigger?:HTMLButtonElement){
 const id=++generation
 cleanupPending?.();cleanupPending=undefined
 const synth=(()=>{try{return window.speechSynthesis}catch{return undefined}})()
 const language=/[\u0B80-\u0BFF]/.test(text)?'ta':'en',languageName=language==='ta'?'Tamil':'English'
 if(!synth||typeof synth.getVoices!=='function'||typeof SpeechSynthesisUtterance!=='function'||!text.trim()){
  toast('Local pronunciation is unavailable in this browser. Enable offline system text-to-speech and try again.');return
 }
 const triggerLabel=trigger?.getAttribute('aria-label')
 let abandoned=false
 const current=()=>!abandoned&&generation===id&&document.visibilityState!=='hidden'&&(!trigger||trigger.isConnected&&!trigger.closest('[hidden],.window:not(.active)')&&trigger.getAttribute('aria-label')===triggerLabel)
 const unavailable=()=>{if(current())toast('No local '+languageName+' voice available. Install or enable an offline '+languageName+' voice on your device, then tap Pronounce again.')}
 const runtimeError=()=>{if(current())toast('Local '+languageName+' pronunciation did not play. Check your device speech voice and audio settings, then tap Pronounce again.')}
 const clear=(cleanup:()=>void)=>{cleanup();if(cleanupPending===cleanup)cleanupPending=undefined}
 // If the user switches away while waiting for speech to start, do not start
 // later as a surprise if the page becomes visible again.
 const hidden=()=>{if(document.visibilityState==='hidden'&&generation===id){abandoned=true;cleanupPending?.();cleanupPending=undefined;try{synth.cancel()}catch{}}}
 const speak=(voice:SpeechSynthesisVoice)=>{
  if(!current()||voice.localService!==true)return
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
  const first=findLocalVoice(synth.getVoices(),language)
  if(first){speak(first);return}
  toast('Checking local '+languageName+' pronunciation voices…')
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
   try{const voice=findLocalVoice(synth.getVoices(),language);if(voice){clear(cleanup);speak(voice)}}catch{clear(cleanup);runtimeError()}
  }
  cleanupPending=cleanup;document.addEventListener('visibilitychange',hidden)
  if(typeof synth.addEventListener==='function'&&typeof synth.removeEventListener==='function'){
   synth.addEventListener('voiceschanged',changed);listening=true
  }
  timer=window.setTimeout(()=>{
   clear(cleanup);if(!current())return
   // One final check also handles implementations that never emit the event.
   try{const voice=findLocalVoice(synth.getVoices(),language);if(voice)speak(voice);else unavailable()}catch{runtimeError()}
  },VOICE_WAIT_MS)
 }catch{cleanupPending?.();cleanupPending=undefined;runtimeError()}
}

export const pronounceConcept=pronounceLocal
