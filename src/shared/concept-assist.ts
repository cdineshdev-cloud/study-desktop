import {toast} from '../storage/store'
export type ConceptLookup={query:string,definition:string,examples:string[],synonyms:string[],antonyms:string[]}
/** Same explicit opt-in dictionary service as Terms; no draft fields other
 * than the immutable text query leave the browser. */
export async function lookupConcept(query:string,signal:AbortSignal):Promise<ConceptLookup>{
 if(!query.trim()||query.length>80)throw Error('Enter a short concept to look up.')
 const response=await fetch('https://api.dictionaryapi.dev/api/v2/entries/en/'+encodeURIComponent(query),{signal,credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store'})
 if(!response.ok)throw Error('Dictionary unavailable.')
 const data=await response.json();if(!Array.isArray(data))throw Error('No dictionary result.')
 const meanings=data.flatMap(x=>Array.isArray(x?.meanings)?x.meanings:[]),defs=meanings.flatMap(x=>Array.isArray(x?.definitions)?x.definitions:[])
 const strings=(values:unknown[])=>[...new Set(values.filter((s):s is string=>typeof s==='string'&&s.trim().length>0).map(s=>s.slice(0,500)))].slice(0,5)
 const value={query,definition:strings(defs.map(x=>x?.definition))[0]??'',examples:strings(defs.map(x=>x?.example)),synonyms:strings([...meanings,...defs].flatMap(x=>Array.isArray(x?.synonyms)?x.synonyms:[])),antonyms:strings([...meanings,...defs].flatMap(x=>Array.isArray(x?.antonyms)?x.antonyms:[]))}
 if(!value.definition)throw Error('No definition found.')
 return value
}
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
