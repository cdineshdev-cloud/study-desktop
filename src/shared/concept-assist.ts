import {toast} from '../storage/store'
export {lookupDictionary as lookupConcept,type DictionaryLookup as ConceptLookup} from './dictionary-assist'
export const conceptPrompt=(text:string)=>'Concept: '+text.trim()+'\n\nExplain this concept in simple, accurate language. Return only:\nMemory Trick: One short memorable phrase.\nExtra: What it means, why it matters, one practical example, and related concepts where useful.\nKeep it beginner-friendly and concise. Do not add a separate Tamil Meaning field, introductory chatter, or follow-up questions.'
/** Pronunciation is local-service only, matching Terms. Never fall back to
 * a cloud voice. */
export function pronounceConcept(text:string){
 try{
  if(!('speechSynthesis' in window)||!text.trim()){toast('Pronunciation is unavailable.');return}
  const tamil=/[\u0B80-\u0BFF]/.test(text),voice=speechSynthesis.getVoices().find(v=>v.localService&&v.lang.toLowerCase().startsWith(tamil?'ta':'en'))
  if(!voice){toast('Offline pronunciation voice unavailable on this device.');return}
  speechSynthesis.cancel();const u=new SpeechSynthesisUtterance(text);u.voice=voice;u.lang=voice.lang;speechSynthesis.speak(u)
 }catch{toast('Pronunciation is unavailable.')}
}
