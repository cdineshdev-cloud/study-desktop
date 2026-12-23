export type OfflinePreparation='preparing'|'ready'|'not-ready'|'update-waiting'|'unsupported'
let current:OfflinePreparation='preparing'
let activeRevision:string|undefined
let manualCheck:undefined|(()=>Promise<string>)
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
 let lastUpdateCheck=-Infinity,checking=false
 const clean=()=>{clearTimeout(deadline);port?.close();port=undefined}
 const inspect=()=>{
  const seq=++sequence;clean()
  if(disposed)return
  const waiting=!!registration?.waiting
  if(waiting)publish('update-waiting')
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
 const checkUpdate=()=>{void requestUpdate(false)}
 const requestManual=()=>new Promise<string>(resolve=>{let timer:number|undefined;const finish=(message:string)=>{clearTimeout(timer);resolve(message)};timer=window.setTimeout(()=>finish('Update check is still running. Your active app has not changed.'),15000);void requestUpdate(true).then(finish,()=>finish('Update check could not finish.'))})
 manualCheck=requestManual
 const online=()=>{if(!registration)register();else{inspect();checkUpdate()}}
 const visible=()=>{if(document.visibilityState==='visible'){inspect();checkUpdate()}}
 serviceWorker.addEventListener('controllerchange',controllerChange)
 window.addEventListener('online',online);window.addEventListener('focus',visible);document.addEventListener('visibilitychange',visible)
 inspect();register()
 void serviceWorker.ready.then(()=>{if(!disposed)observe()}).catch(()=>{})
 return()=>{
  disposed=true;++sequence;clean();if(manualCheck===requestManual)manualCheck=undefined;registration?.removeEventListener('updatefound',observe)
  for(const worker of observed)worker.removeEventListener('statechange',workerState)
  serviceWorker.removeEventListener('controllerchange',controllerChange);window.removeEventListener('online',online);window.removeEventListener('focus',visible);document.removeEventListener('visibilitychange',visible)
 }
}
