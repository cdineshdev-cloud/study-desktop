export type OfflinePreparation='preparing'|'ready'|'not-ready'|'update-waiting'|'unsupported'
let current:OfflinePreparation='preparing'
let activeRevision:string|undefined
let manualCheck:undefined|(()=>Promise<string>)
type UpdateGuard={blocked:()=>string|undefined;recovery:()=>Promise<string|undefined>;isCurrent:()=>boolean;mode?:'close-only'|'close-window'|'reload';onSafeToClose?:()=>void}
let waitingCheck:undefined|(()=>Promise<string|undefined>)
let safeReload:undefined|((guard:UpdateGuard)=>Promise<string>)
const closeToUpdate='Save your work, close every Study Desktop tab and installed app window, then reopen online. A waiting update cannot be activated safely by reloading this tab.'
const versionPrefix='study-desktop-shell-'
const validVersion=(value:unknown):value is string=>typeof value==='string'&&/^study-desktop-shell-[a-f0-9]{24}$/.test(value)
function workerRequest(worker:ServiceWorker,data:Record<string,unknown>,type:string){
 return new Promise<Record<string,unknown>|undefined>(resolve=>{
  if(typeof MessageChannel==='undefined'){resolve(undefined);return}
  const channel=new MessageChannel()
  let done=false
  const finish=(value?:Record<string,unknown>)=>{if(done)return;done=true;clearTimeout(timer);channel.port1.close();resolve(value)}
  const timer=window.setTimeout(()=>finish(),3000)
  channel.port1.onmessage=event=>{if(event.data?.type===type)finish(event.data)}
  try{worker.postMessage(data,[channel.port2])}catch{channel.port2.close();finish()}
 })
}
const completeShell=(status?:Record<string,unknown>)=>!!status&&validVersion(status.version)&&status.ready===true&&typeof status.expected==='number'&&Number.isSafeInteger(status.expected)&&status.expected>0&&status.cached===status.expected
export const verifiedWaitingRevision=()=>waitingCheck?.()??Promise.resolve(undefined)
export const requestSafeOfflineReload=(guard:UpdateGuard)=>safeReload?.(guard)??Promise.resolve('Safe reload is unavailable. '+closeToUpdate)

export const activeOfflineRevision=()=>activeRevision
export const checkOfflineUpdate=()=>manualCheck?.()??Promise.resolve('Offline update check is not available yet.')
const waitingMessage='Update ready. Save your work and close all Study Desktop windows before reopening.'
const publishRevision=(revision:string|undefined)=>{if(activeRevision!==revision){activeRevision=revision;window.dispatchEvent(new Event('study-offline-status'))}}
export const offlinePreparation=()=>current
export const offlinePreparationLabel=(state:OfflinePreparation)=>({
 preparing:'Preparing offline app files. Keep this page open and online until ready.',
 ready:'Offline app files ready on this device. Keep separate backups of your saved data.',
 'not-ready':'Offline app files not verified yet. Reconnect and open Study Desktop again. Saved data is unchanged.',
 'update-waiting':'Offline update prepared. Save changes first, then close all Study Desktop tabs and installed app windows, then reopen online.',
 unsupported:'Offline app installation is unavailable in this browser. Local data is separate.'
}[state])
const publish=(state:OfflinePreparation)=>{
 if(current===state)return
 current=state;document.documentElement.dataset.studyOffline=state;window.dispatchEvent(new Event('study-offline-status'))
}
export function prepareOffline(){
 document.documentElement.dataset.studyOffline=current
 let sw:ServiceWorkerContainer|undefined
 try{sw=navigator.serviceWorker}catch{}
 if(!sw){publish('unsupported');return()=>{}}
 const serviceWorker=sw
 let disposed=false,registration:ServiceWorkerRegistration|undefined,sequence=0,deadline:number|undefined,port:MessagePort|undefined
 const observed=new Set<ServiceWorker>()
 let lastUpdateCheck=-Infinity,checking=false,lastWaiting:ServiceWorker|null|undefined
 const clean=()=>{clearTimeout(deadline);port?.close();port=undefined}
 const inspect=()=>{
  const seq=++sequence;clean()
  if(disposed)return
  const workerWaiting=registration?.waiting,waiting=!!workerWaiting
  if(waiting)publish('update-waiting')
  if(workerWaiting!==lastWaiting){lastWaiting=workerWaiting;window.dispatchEvent(new Event('study-offline-status'))}
  const controller=serviceWorker.controller
  if(!controller){publishRevision(undefined);if(!waiting){publish('preparing');deadline=window.setTimeout(()=>{if(!disposed&&seq===sequence)publish('not-ready')},20000)}return}
  if(typeof MessageChannel==='undefined'){if(!waiting)publish('not-ready');return}
  const channel=new MessageChannel();port=channel.port1
  deadline=window.setTimeout(()=>{if(disposed||seq!==sequence)return;clean();if(!registration?.waiting)publish('not-ready')},4000)
  channel.port1.onmessage=(event:MessageEvent)=>{
   if(disposed||seq!==sequence||event.data?.type!=='study-shell-status')return
   clean();if(controller!==serviceWorker.controller)return
   const match=typeof event.data.version==='string'&&/^study-desktop-shell-([a-f0-9]{24})$/.exec(event.data.version)
   publishRevision(match?match[1]:undefined)
   publish(registration?.waiting?'update-waiting':event.data.ready===true&&Number.isSafeInteger(event.data.expected)&&event.data.expected>0&&event.data.cached===event.data.expected?'ready':'not-ready')
  }
  try{controller.postMessage({type:'study-shell-status'},[channel.port2])}catch{clean();if(!registration?.waiting)publish('not-ready')}
 }
 const controllerChange=()=>{publishRevision(undefined);inspect()}
 const workerState=()=>inspect()
 const observe=()=>{
  if(!registration)return
  for(const worker of [registration.installing,registration.waiting,registration.active])if(worker&&!observed.has(worker)){observed.add(worker);worker.addEventListener('statechange',workerState)}
  inspect()
 }
 const register=()=>{void Promise.resolve().then(()=>serviceWorker.register(new URL('sw.js',document.baseURI).href,{scope:new URL('./',document.baseURI).href,updateViaCache:'none'})).then(reg=>{
  if(disposed)return
  registration=reg;registration.addEventListener('updatefound',observe);observe()
 }).catch(()=>{if(!disposed){if(serviceWorker.controller)inspect();else publish('not-ready')}})}
 // Browser navigation already performs its own update checks. Foreground
 // returns and reconnection additionally check, at most once per minute.
 // Never force waiting-worker activation or reload an editing client.
 const requestUpdate=async(manual:boolean)=>{
  if(disposed||!registration||navigator.onLine===false)return 'Connect to the internet to check for updates.'
  if(registration.waiting){inspect();return waitingMessage}
  if(registration.installing||checking)return 'An update check or offline preparation is already in progress.'
  const reg=registration,now=performance.now()
  if(!reg||document.visibilityState!=='visible')return 'Open Study Desktop to check for updates.'
  if(!manual&&now-lastUpdateCheck<60000)return ''
  lastUpdateCheck=now;checking=true
  try{await reg.update();return reg.waiting?waitingMessage:reg.installing?'Preparing update. Keep this page open online.':'Update check complete. Your active version is unchanged.'}
  catch{return 'Update check could not finish. Reconnect and try again.'}
  finally{checking=false;if(!disposed&&registration===reg)observe()}
 }
 const readWaiting=async()=>{
  const reg=registration,worker=reg?.waiting
  if(!worker||disposed)return undefined
  const status=await workerRequest(worker,{type:'study-shell-status'},'study-shell-status')
  return !disposed&&reg===registration&&reg?.waiting===worker&&completeShell(status)?String(status!.version).slice(versionPrefix.length):undefined
 }
 const reloadSafely=async(guard:UpdateGuard)=>{
  const isOnline=()=>navigator.onLine!==false
  const stop=()=>!guard.isCurrent()?'The restart prompt is no longer open.':guard.blocked()
  const before=stop();if(before)return before
  if(disposed||!registration||!isOnline()||document.visibilityState!=='visible')return 'Open Study Desktop online to review a safe reload.'
  const recovery=await guard.recovery();if(recovery)return recovery
  const afterRecovery=stop();if(afterRecovery)return afterRecovery
  const reg=registration,waiting=reg.waiting,controller=serviceWorker.controller,worker=waiting??reg.active
  if(!worker||!controller||reg.installing||checking)return 'Offline preparation or another update check is still running. Try again after it finishes.'
  const status=await workerRequest(worker,{type:'study-shell-status'},'study-shell-status')
  if(!completeShell(status))return 'The release could not be verified. '+closeToUpdate
  const expected=status!.version
  const recoveryAgain=await guard.recovery();if(recoveryAgain)return recoveryAgain
  const audit=await workerRequest(worker,{type:'study-update-safety',expectedVersion:expected},'study-update-safety')
  if(!audit||audit.version!==expected||audit.ready!==true||audit.sourcePresent!==true||typeof audit.clients!=='number'||!Number.isSafeInteger(audit.clients)||audit.clients<1)
   return 'This release cannot verify which Study Desktop windows are open. '+closeToUpdate
  if(audit.clients!==1)return 'Another Study Desktop tab or app window is open. Save and close it before continuing. '+(waiting?closeToUpdate:'Then check again.')
  const blocker=stop();if(blocker)return blocker
  if(disposed||registration!==reg||reg.waiting!==waiting||serviceWorker.controller!==controller||reg.installing||checking||document.visibilityState!=='visible'||!isOnline())return 'The update state changed during the check. Check again.'
  // A waiting release never activates through this route: the browser cannot
  // atomically guarantee that another old client does not open before its
  // activation. The supported path is close-all/reopen, including old workers.
  if(waiting){
   guard.onSafeToClose?.()
   if(guard.mode==='close-window'){
    // Closing is an explicit second user action, checked afresh above. This
    // may work for a script-opened window, but normal browser/PWA windows
    // can refuse it. Never claim an OS close or activate the worker ourselves.
    try{window.close()}catch{/* browser denied script closure */}
    return 'If Study Desktop is still open, the browser did not close it. Close it manually, then reopen online.'
   }
   return 'This window is safe to close. Close Study Desktop, then reopen online.'
  }
  // Checking whether to close is deliberately read-only. If the waiting
  // state changed while that review was open, never turn it into a reload.
  if(guard.mode==='close-only'||guard.mode==='close-window')return 'No waiting update remains. Close this dialog to continue. You can choose Restart separately.'
  if(reg.active!==worker||controller!==worker||!activeRevision||expected!==versionPrefix+activeRevision)return 'The active release changed. Check again.'
  // Reload only the user-selected current document. No controllerchange
  // reloads, no content saves, no cache/data deletion, no worker activation.
  window.location.reload()
  return 'Reloading the verified active release…'
 }
 waitingCheck=readWaiting;safeReload=reloadSafely
 const checkUpdate=()=>{void requestUpdate(false)}
 const requestManual=()=>new Promise<string>(resolve=>{let timer:number|undefined;const finish=(message:string)=>{clearTimeout(timer);resolve(message)};timer=window.setTimeout(()=>finish('Update check is still running. Your active app has not changed.'),15000);void requestUpdate(true).then(finish,()=>finish('Update check could not finish.'))})
 manualCheck=requestManual
 const online=()=>{if(!registration)register();else{inspect();checkUpdate()}}
 const visible=()=>{if(document.visibilityState==='visible'){inspect();checkUpdate()}}
 serviceWorker.addEventListener('controllerchange',controllerChange)
 window.addEventListener('online',online);window.addEventListener('focus',visible);window.addEventListener('pageshow',visible);document.addEventListener('visibilitychange',visible)
 inspect();register()
 void serviceWorker.ready.then(()=>{if(!disposed)observe()}).catch(()=>{})
 return()=>{
  disposed=true;++sequence;clean();if(manualCheck===requestManual)manualCheck=undefined;if(waitingCheck===readWaiting)waitingCheck=undefined;if(safeReload===reloadSafely)safeReload=undefined;registration?.removeEventListener('updatefound',observe)
  for(const worker of observed)worker.removeEventListener('statechange',workerState)
  serviceWorker.removeEventListener('controllerchange',controllerChange);window.removeEventListener('online',online);window.removeEventListener('focus',visible);window.removeEventListener('pageshow',visible);document.removeEventListener('visibilitychange',visible)
 }
}
