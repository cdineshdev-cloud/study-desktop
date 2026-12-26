/** Explicit per-device pronunciation preference. Never enters the Study Desktop
 * library or .dc backup. Local/offline voices are always preferred first;
 * online browser voices are used only when explicitly opted in on this device. */
export const PRONUNCIATION_ONLINE_KEY='study-desktop.pronunciation-online-voices.v1'

let allowOnline=false,loaded=false,sessionOnly=false

function read(){
 if(!sessionOnly){
  try{allowOnline=localStorage.getItem(PRONUNCIATION_ONLINE_KEY)==='allow'}catch{/* keep session choice */}
 }
 loaded=true
}

export function pronunciationOnlineAllowed(){
 if(!loaded)read()
 return allowOnline
}

export function setPronunciationOnlineAllowed(enabled:boolean){
 allowOnline=enabled;loaded=true
 let persisted=true
 try{
  if(enabled)localStorage.setItem(PRONUNCIATION_ONLINE_KEY,'allow')
  else localStorage.removeItem(PRONUNCIATION_ONLINE_KEY)
 }catch{persisted=false}
 sessionOnly=!persisted
 return persisted
}

export interface SpeechVoiceSummary {
 supported:boolean
 localEnglish:number
 onlineEnglish:number
 localTamil:number
 onlineTamil:number
 total:number
}

export function listSpeechVoiceSummary():SpeechVoiceSummary{
 const synth=(()=>{try{return typeof window!=='undefined'?window.speechSynthesis:undefined}catch{return undefined}})()
 if(!synth||typeof synth.getVoices!=='function'||typeof SpeechSynthesisUtterance!=='function'){
  return {supported:false,localEnglish:0,onlineEnglish:0,localTamil:0,onlineTamil:0,total:0}
 }
 let voices:SpeechSynthesisVoice[]=[]
 try{voices=synth.getVoices()}catch{voices=[]}
 let localEnglish=0,onlineEnglish=0,localTamil=0,onlineTamil=0
 for(const v of voices){
  const base=(v.lang||'').toLowerCase().replace(/_/g,'-').split('-')[0]
  if(base==='en'){if(v.localService===true)localEnglish++;else onlineEnglish++}
  else if(base==='ta'){if(v.localService===true)localTamil++;else onlineTamil++}
 }
 return {supported:true,localEnglish,onlineEnglish,localTamil,onlineTamil,total:voices.length}
}
