/** Synthetic local browser speech engine only; no real audio or network. */
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {resolve,join,dirname} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {build} from 'esbuild'
const qaDeps=process.argv[2];if(!qaDeps)throw Error('Pass absolute test-only node_modules')
const req=createRequire(join(resolve(qaDeps),'..','package.json')),{JSDOM}=req('jsdom'),fake=req('fake-indexeddb')
const dom=new JSDOM('<!doctype html><html><body><div id="toast" hidden></div><button id="trigger" aria-label="Pronounce word">Pronounce</button></body></html>',{url:'https://local-pronunciation.invalid/',pretendToBeVisual:true})
const set=(k,v)=>Object.defineProperty(globalThis,k,{value:v,writable:true,configurable:true})
for(const k of ['window','document','navigator','localStorage','location'])set(k,k==='window'?dom.window:dom.window[k])
for(const k of ['HTMLElement','Element','Node','CustomEvent','Event','DOMParser','MutationObserver','DOMRect'])set(k,dom.window[k])
for(const k of ['indexedDB','IDBKeyRange','IDBCursor','IDBDatabase','IDBIndex','IDBObjectStore','IDBRequest','IDBTransaction','IDBOpenDBRequest'])set(k,fake[k])
const sleep=ms=>new Promise(r=>setTimeout(r,ms)),dir=await mkdtemp(join(tmpdir(),'study-pronunciation-qa-')),target=join(dir,'module.mjs')
const voice=(lang,localService=true,extra={})=>({lang,localService,...extra})
const localEnglish=voice('en-IN'),localTamil=voice('ta-IN'),remoteEnglish=voice('en-IN',false),remoteTamil=voice('ta-IN',false)
class Speech extends dom.window.EventTarget{
 voices=[];spoken=[];cancelled=0;autoStart=true;fail=false
 getVoices(){return this.voices}
 cancel(){this.cancelled++}
 speak(u){if(this.fail)throw Error('synthetic device unavailable');this.spoken.push(u);if(this.autoStart)u.onstart?.({})}
 update(v){this.voices=v;this.dispatchEvent(new Event('voiceschanged'))}
}
const speech=new Speech();Object.defineProperty(dom.window,'speechSynthesis',{value:speech,configurable:true})
set('SpeechSynthesisUtterance',class{constructor(text){this.text=text}})
try{
 const root=resolve(dirname(fileURLToPath(import.meta.url)),'..')
 await build({stdin:{contents:"export {pronounceLocal,pronounceConcept} from './src/shared/concept-assist'",resolveDir:root,loader:'tsx'},platform:'node',format:'esm',bundle:true,outfile:target,logLevel:'error'})
 const {pronounceLocal,pronounceConcept}=await import(pathToFileURL(target).href),trigger=document.querySelector('#trigger')
 const latest=()=>speech.spoken.at(-1),toast=()=>document.querySelector('#toast').textContent
 speech.voices=[remoteEnglish,voice('en-US',true,{default:true}),localEnglish,remoteTamil,localTamil]
 pronounceLocal('Network',trigger);assert.equal(latest().voice,localEnglish);assert.equal(latest().lang,'en-IN')
 pronounceConcept('தமிழ் concept',trigger);assert.equal(latest().voice,localTamil);assert.equal(latest().text,'தமிழ் concept')
 console.log('PASS immediate local voice, language and shared Terms/Concepts routing; remote voices excluded')
 speech.voices=[];const before=speech.spoken.length
 pronounceLocal('Delayed',trigger);assert.equal(speech.spoken.length,before)
 speech.update([remoteEnglish,localEnglish]);assert.equal(speech.spoken.length,before+1);assert.equal(latest().text,'Delayed')
 speech.update([localEnglish]);assert.equal(speech.spoken.length,before+1)
 console.log('PASS initially empty voices, one delayed local voiceschanged playback, no duplicate')
 speech.voices=[];const prior=speech.spoken.length
 pronounceLocal('Older',trigger);pronounceConcept('புதிய தமிழ்',trigger)
 speech.update([localEnglish,localTamil]);assert.equal(speech.spoken.length,prior+1);assert.equal(latest().text,'புதிய தமிழ்')
 console.log('PASS cross-collection newest click cancels prior pending request')
 speech.voices=[remoteEnglish,localTamil];let n=speech.spoken.length
 pronounceLocal('No English',trigger);await sleep(1480);assert.equal(speech.spoken.length,n);assert.match(toast(),/No local English voice.*offline English voice/)
 speech.update([localEnglish]);assert.equal(speech.spoken.length,n)
 speech.voices=[];pronounceConcept('தமிழ்',trigger);await sleep(1480);assert.equal(speech.spoken.length,n);assert.match(toast(),/No local Tamil voice/)
 console.log('PASS remote/wrong-language and absent voices produce actionable messages; no late surprise playback')
 speech.voices=[];pronounceLocal('Removed trigger',trigger);trigger.remove();speech.update([localEnglish]);assert.equal(speech.spoken.length,n)
 document.body.append(trigger);speech.voices=[];pronounceLocal('Hidden tab',trigger)
 Object.defineProperty(document,'visibilityState',{value:'hidden',configurable:true});document.dispatchEvent(new Event('visibilitychange'))
 Object.defineProperty(document,'visibilityState',{value:'visible',configurable:true});speech.update([localEnglish]);assert.equal(speech.spoken.length,n)
 console.log('PASS disconnected card and hidden page cancel delayed requests')
 speech.voices=[localEnglish];pronounceLocal('Playback error',trigger);latest().onerror({error:'audio-hardware'});assert.match(toast(),/pronunciation did not play/)
 const old=latest();pronounceLocal('Fresh',trigger);old.onerror({error:'audio-hardware'});assert.equal(latest().text,'Fresh')
 speech.fail=true;pronounceLocal('Failed start',trigger);assert.match(toast(),/pronunciation did not play/);speech.fail=false
 speech.autoStart=false;pronounceLocal('Late start on removed card',trigger);trigger.remove();let cancelled=speech.cancelled;latest().onstart({});assert.equal(speech.cancelled,cancelled+1);document.body.append(trigger)
 cancelled=speech.cancelled;pronounceLocal('Silent queue',trigger);await sleep(2250);assert.ok(speech.cancelled>=cancelled+2);assert.match(toast(),/pronunciation did not play/)
 console.log('PASS runtime errors, stale error isolation and bounded silent queue cancellation')
 Object.defineProperty(dom.window,'speechSynthesis',{value:undefined,configurable:true});pronounceLocal('Unavailable',trigger);assert.match(toast(),/Local pronunciation is unavailable/)
 console.log('PASS missing speech API fails honestly without fallback')
}finally{dom.window.close();await rm(dir,{recursive:true,force:true})}
