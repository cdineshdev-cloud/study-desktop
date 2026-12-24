/** Explicit, opt-in dictionary lookups. No credentials, draft contents, cache,
 * background retry or HTML insertion. A lookup result is never a saved edit. */
export type DictionaryLookup={query:string,definition:string,examples:string[],synonyms:string[],antonyms:string[],source?:{url:string,attribution:string}}
const TAMIL=/[\u0B80-\u0BFF]/u
export const isTamilDictionaryQuery=(query:string)=>TAMIL.test(query)&&/^[\p{Script_Extensions=Tamil}\s\-’']+$/u.test(query)
const TAMIL_ORIGIN='https://en.wiktionary.org'
const LICENSE='https://creativecommons.org/licenses/by-sa/4.0/'
export const DICTIONARY_DISCLOSURE='Look up sends only the Text to the English dictionary, or to Wiktionary for Tamil-only words. AI Prompt copies locally.'
let tamilRetryAt=0
class DictionaryError extends Error{}
export const dictionaryFailure=(error:unknown,aborted:boolean)=>aborted?'Dictionary request cancelled or timed out.':error instanceof DictionaryError?error.message:'Dictionary unavailable offline or for this text. You can keep editing.'
export const dictionaryStatus=(value:DictionaryLookup)=>value.source?'Tamil dictionary suggestion (English definitions from Wiktionary). Source is included if you add it. Nothing is saved yet.':'Dictionary suggestion (English). Copy what you need into your fields. Nothing is saved yet.'
export const attributedDefinition=(value:DictionaryLookup)=>value.source?value.definition+'\n'+value.source.attribution:value.definition
export const dictionaryDetails=(value:DictionaryLookup)=>[{label:'Definition',text:attributedDefinition(value)},{label:'Examples',text:value.examples.join('\n')},{label:'Synonyms',text:value.synonyms.join(', ')},{label:'Antonyms',text:value.antonyms.join(', ')}].filter(row=>row.text)
const strings=(values:unknown[])=>[...new Set(values.filter((s):s is string=>typeof s==='string'&&s.trim().length>0).map(s=>s.slice(0,500)))].slice(0,5)
const plain=(input:unknown)=>{
 if(typeof input!=='string'||input.length>16_384)return ''
 // A template's contents remain inert; we never attach it or return markup.
 // Ignore scripts, non-text objects and hidden nodes even when they have text.
 const template=document.createElement('template')
 template.innerHTML=input
 template.content.querySelectorAll('script,style,noscript,iframe,object,embed,img,video,audio,svg,math,template,link,meta,base,form,input,[hidden],[aria-hidden="true"]').forEach(el=>el.remove())
 return (template.content.textContent||'').replace(/\s+/gu,' ').trim().slice(0,500)
}
const discardBody=(response:Response)=>{void response.body?.cancel().catch(()=>{})}
const rejectCancelled=(response:Response,signal:AbortSignal)=>{if(signal.aborted){discardBody(response);signal.throwIfAborted()}}
async function boundedJson(response:Response,signal:AbortSignal){
 const limit=256*1024
 if(signal.aborted||Number(response.headers.get('content-length'))>limit){
  discardBody(response)
  signal.throwIfAborted()
  throw new DictionaryError('Dictionary result is too large. You can keep editing.')
 }
 const reader=response.body?.getReader()
 if(!reader)throw new DictionaryError('No dictionary result. You can keep editing.')
 const decoder=new TextDecoder(),parts:string[]=[]
 let bytes=0
 const abort=()=>{void reader.cancel().catch(()=>{})}
 signal.addEventListener('abort',abort,{once:true})
 try{
  signal.throwIfAborted()
  while(true){const {done,value}=await reader.read();signal.throwIfAborted();if(done)break;bytes+=value.byteLength;if(bytes>limit)throw new DictionaryError('Dictionary result is too large. You can keep editing.');parts.push(decoder.decode(value,{stream:true}))}
  parts.push(decoder.decode())
 }catch(error){abort();throw error}
 finally{signal.removeEventListener('abort',abort);reader.releaseLock()}
 return JSON.parse(parts.join(''))
}
async function lookupTamil(query:string,signal:AbortSignal):Promise<DictionaryLookup>{
 if(Date.now()<tamilRetryAt)throw new DictionaryError('Dictionary rate limit reached. Try again later, or keep editing.')
 const page=encodeURIComponent(query.normalize('NFC'))
 // Anonymous browser GET using the browser's own User-Agent. Wikimedia's
 // User-Agent policy permits this; optional Api-User-Agent is not CORS
 // safelisted and can prevent an otherwise public GET on a preflight failure.
 // No fallback, credentials, custom request headers or policy bypass.
 const response=await fetch(TAMIL_ORIGIN+'/api/rest_v1/page/definition/'+page,{method:'GET',mode:'cors',signal,credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store',redirect:'error'})
 rejectCancelled(response,signal)
 if(response.status===429){
  discardBody(response)
  const retry=response.headers.get('retry-after')
  const seconds=retry&&/^\d+$/.test(retry)?Number(retry)*1000:retry?Date.parse(retry)-Date.now():0
  tamilRetryAt=Date.now()+Math.max(60_000,Number.isFinite(seconds)?seconds:0)
  throw new DictionaryError('Dictionary rate limit reached. Try again later, or keep editing.')
 }
 if(!response.ok){discardBody(response);throw new DictionaryError(response.status===404?'No Tamil dictionary result. You can enter your own meaning.':'Dictionary unavailable. You can keep editing.')}
 const data=await boundedJson(response,signal)
 // Select ONLY the exact Tamil language key; no cross-language guessing.
 const entries=Array.isArray(data?.ta)?data.ta.slice(0,24):[]
 const definitions=entries.flatMap((e:any)=>Array.isArray(e?.definitions)?e.definitions.slice(0,24):[])
 const definition=strings(definitions.slice(0,48).map((d:any)=>plain(d?.definition)))[0]||''
 if(!definition)throw new DictionaryError('No Tamil dictionary result. You can enter your own meaning.')
 const examples=strings(definitions.slice(0,48).flatMap((d:any)=>Array.isArray(d?.examples)?d.examples.slice(0,5).map(plain):[]))
 const url=TAMIL_ORIGIN+'/wiki/'+page
 return {query,definition,examples,synonyms:[],antonyms:[],source:{url,attribution:'Source: Wiktionary contributors, '+url+' · CC BY-SA 4.0 ('+LICENSE+'); formatted as plain text.'}}
}
export async function lookupDictionary(query:string,signal:AbortSignal):Promise<DictionaryLookup>{
 signal.throwIfAborted()
 if(!query.trim()||query.length>80)throw new DictionaryError('Enter short text to look up.')
 if(isTamilDictionaryQuery(query))return lookupTamil(query,signal)
 // Preserve the existing English dictionary service and result contract.
 const response=await fetch('https://api.dictionaryapi.dev/api/v2/entries/en/'+encodeURIComponent(query),{signal,credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store',redirect:'error'})
 rejectCancelled(response,signal)
 if(!response.ok){discardBody(response);throw new DictionaryError(response.status===404?'No dictionary result for this text.':response.status===429?'Dictionary rate limit reached. Try again later, or keep editing.':'Dictionary unavailable. You can keep editing.')}
 const data=await boundedJson(response,signal);if(!Array.isArray(data))throw new DictionaryError('No dictionary result.')
 const meanings=data.flatMap(x=>Array.isArray(x?.meanings)?x.meanings:[]),defs=meanings.flatMap(x=>Array.isArray(x?.definitions)?x.definitions:[])
 const value={query,definition:strings(defs.map(x=>x?.definition))[0]??'',examples:strings(defs.map(x=>x?.example)),synonyms:strings([...meanings,...defs].flatMap(x=>Array.isArray(x?.synonyms)?x.synonyms:[])),antonyms:strings([...meanings,...defs].flatMap(x=>Array.isArray(x?.antonyms)?x.antonyms:[]))}
 if(!value.definition)throw new DictionaryError('No definition found.')
 return value
}
