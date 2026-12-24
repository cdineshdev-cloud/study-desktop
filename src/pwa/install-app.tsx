import React,{useSyncExternalStore} from 'react'
import {Download,Share} from 'lucide-react'
import {modal} from '../shared/common'
import {toast} from '../storage/store'

type InstallPrompt=Event&{prompt:()=>Promise<unknown>;userChoice:Promise<{outcome:'accepted'|'dismissed'}>}
type Availability='hidden'|'guide'|'prompt'
const coarse=window.matchMedia('(pointer: coarse)')
const standalone=window.matchMedia('(display-mode: standalone)')
let deferred:InstallPrompt|undefined,installed=false,prompting=false
const listeners=new Set<()=>void>()
const publish=()=>{for(const listener of listeners)listener()}
const subscribe=(listener:()=>void)=>{listeners.add(listener);return()=>{listeners.delete(listener)}}
const available=():Availability=>{
 const iosStandalone=(navigator as Navigator&{standalone?:boolean}).standalone
 if(installed||standalone.matches||iosStandalone||!coarse.matches||!(navigator.maxTouchPoints>0))return 'hidden'
 return deferred&&!prompting?'prompt':'guide'
}
// Registered when the shell module loads, before workspace initialization.
// The event is one-use; do not call prompt() until the user's own action.
window.addEventListener('beforeinstallprompt',event=>{
 const candidate=event as InstallPrompt
 if(typeof candidate.prompt!=='function'||!candidate.userChoice)return
 if(available()==='hidden')return
 event.preventDefault();deferred=candidate;publish()
})
window.addEventListener('appinstalled',()=>{installed=true;deferred=undefined;publish()})
for(const query of [coarse,standalone]){
 if(typeof query.addEventListener==='function')query.addEventListener('change',publish)
 else if(typeof query.addListener==='function')query.addListener(publish)
}
window.addEventListener('pageshow',publish)
export const useInstallAvailability=()=>useSyncExternalStore(subscribe,available,()=> 'hidden' as Availability)

function installGuide(){
 const ios=/iPhone|iPad|iPod/i.test(navigator.userAgent)||navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1
 modal('Install App',<div className="install-app-guide">
  <p>Install Study Desktop from your browser to open it like an app.</p>
  {ios?<ol><li>Open this page in Safari if needed.</li><li>Tap Share <Share size={16} aria-hidden="true"/> in Safari.</li><li>Choose <strong>Add to Home Screen</strong> and confirm Add.</li></ol>:<ol><li>Open your browser menu (⋮ or equivalent).</li><li>Choose <strong>Install app</strong> or <strong>Add to Home screen</strong>, if offered.</li><li>Follow the browser’s confirmation.</li></ol>}
  <p className="muted">If the option is unavailable, this browser may not support installation or the app may already be installed. Keep using Study Desktop here; no download is required. Offline readiness is checked separately.</p>
 </div>)
}
export async function requestAppInstall(){
 if(available()==='hidden'||prompting)return
 const prompt=deferred
 if(!prompt){installGuide();return}
 deferred=undefined;prompting=true;publish()
 try{
  await prompt.prompt()
  const choice=await prompt.userChoice
  if(choice.outcome==='dismissed')toast('Installation cancelled.')
 }catch{if(available()!=='hidden')installGuide()}
 finally{prompting=false;publish()}
}
/** Compact mobile-only affordance; browser guidance remains in Home actions. */
export function InstallAppButton({availability}:{availability:Availability}){
 return availability==='hidden'?null:<button className="desktop-install-app" type="button" aria-label="Install App" title="Install App" onClick={()=>void requestAppInstall()}><Download aria-hidden="true"/></button>
}
