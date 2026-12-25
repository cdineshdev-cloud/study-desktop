/** Explicit per-device flashcard-only motion choice. Never enters the
 * Study Desktop library or .dc backup. App Reduce motion always wins. */
export const FLASHCARD_MOTION_KEY='study-desktop.flashcard-motion.v1'
let always=false,loaded=false,sessionOnly=false,media:MediaQueryList|undefined
const listeners=new Set<()=>void>()
let observer:MutationObserver|undefined
function read(){if(!sessionOnly)try{always=localStorage.getItem(FLASHCARD_MOTION_KEY)==='always'}catch{/* retain current session choice */}loaded=true}
function root(){return typeof document==='undefined'?undefined:document.documentElement}
function reflect(){const el=root();if(el)el.dataset.flashcardMotion=always?'always':'system'}
function broadcast(){for(const fn of listeners)fn()}
function systemPreference(){if(!media&&typeof window!=='undefined'&&window.matchMedia)media=window.matchMedia('(prefers-reduced-motion: reduce)');return media}
export function flashcardMotionOverride(){if(!loaded)read();return always}
export function syncFlashcardMotionPreference(){read();reflect();broadcast()}
/** False means storage was blocked: session remains usable, but caller can
 * tell the user the explicit opt-in was not durably saved. */
export function setFlashcardMotionOverride(enabled:boolean){always=enabled;loaded=true;let persisted=true;try{if(enabled)localStorage.setItem(FLASHCARD_MOTION_KEY,'always');else localStorage.removeItem(FLASHCARD_MOTION_KEY)}catch{persisted=false}sessionOnly=!persisted;reflect();broadcast();return persisted}
export function flashcardMotionAllowed(){const el=root();if(!el||el.classList.contains('reduce-motion')||el.dataset.reduceMotion==='true')return false;return flashcardMotionOverride()||!systemPreference()?.matches}
function storage(event:StorageEvent){if(event.key===FLASHCARD_MOTION_KEY||event.key===null){sessionOnly=false;syncFlashcardMotionPreference()}}
/** One observer and one media listener regardless of number of mounted cards. */
export function subscribeFlashcardMotion(notify:()=>void){
 if(!listeners.size){read();reflect();window.addEventListener('storage',storage);const m=systemPreference();if(m){if(typeof m.addEventListener==='function')m.addEventListener('change',broadcast);else m.addListener?.(broadcast)};const el=root();if(el&&typeof MutationObserver!=='undefined'){observer=new MutationObserver(broadcast);observer.observe(el,{attributes:true,attributeFilter:['class','data-reduce-motion']})}}
 listeners.add(notify)
 return()=>{listeners.delete(notify);if(!listeners.size){window.removeEventListener('storage',storage);if(media){if(typeof media.removeEventListener==='function')media.removeEventListener('change',broadcast);else media.removeListener?.(broadcast)};observer?.disconnect();observer=undefined}}
}
export const flashcardServerMotion=()=>false
