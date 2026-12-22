/**
 * Linux-only fallback cleanup for one verified disposable Chromium profile.
 * Never scan/kill by generic process name. PID + start ticks + UID + executable
 * + exact profile arg + ancestry must match the browser captured at launch.
 */
import {readFile,readlink,readdir,realpath,lstat,unlink} from 'node:fs/promises'
import {basename,dirname,join,resolve} from 'node:path'
import assert from 'node:assert/strict'
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))
const read=async p=>{try{return await readFile(p,'utf8')}catch{return null}}
const link=async p=>{try{return await readlink(p)}catch{return null}}
function parseStat(text){
 if(!text)return null
 const right=text.lastIndexOf(')');if(right<0)return null
 const pid=Number(text.slice(0,text.indexOf(' '))),fields=text.slice(right+2).trim().split(/\s+/)
 if(!Number.isInteger(pid)||fields.length<20)return null
 return {pid,state:fields[0],ppid:Number(fields[1]),startTicks:fields[19]}
}
async function processIdentity(pid){
 const parsed=parseStat(await read('/proc/'+pid+'/stat'));if(!parsed)return null
 const status=await read('/proc/'+pid+'/status'),uid=status?.match(/^Uid:\s*(\d+)/m)?.[1]
 return {...parsed,uid:uid===undefined?null:Number(uid),exe:await link('/proc/'+pid+'/exe'),args:(await read('/proc/'+pid+'/cmdline')||'').split('\0').filter(Boolean)}
}
function profileArg(args,profile){return args.includes('--user-data-dir='+profile)||args.some((a,i)=>a==='--user-data-dir'&&args[i+1]===profile)}
function chromiumExe(exe){return !!exe&&/^(chrome|chromium|chrome-headless-shell|headless_shell)(?:-beta|-stable)?$/.test(basename(exe))}
function sameProcess(a,b){return !!a&&!!b&&a.pid===b.pid&&a.startTicks===b.startTicks&&a.uid===b.uid&&a.exe===b.exe}
function live(p){return !!p&&p.state!=='Z'&&p.state!=='X'}
async function checkScratch(scratch,profile){
 assert.equal(process.platform,'linux','Owned-browser fallback is Linux only')
 assert.equal(resolve(profile),join(resolve(scratch),'profile'))
 assert.ok(basename(scratch).startsWith('study-practical-bench-'),'Refuse nonbenchmark scratch directory')
 assert.equal(await realpath(scratch),resolve(scratch),'Scratch directory must not be a symlink')
 assert.equal(await realpath(profile),resolve(profile),'Profile directory must not be a symlink')
}
async function exactRoots(profile){
 const all=await readdir('/proc'),matches=[]
 for(const n of all){
  if(!/^\d+$/.test(n))continue
  // First test exact profile argument; no generic-name matching or signalling.
  const args=(await read('/proc/'+n+'/cmdline')||'').split('\0').filter(Boolean)
  if(!profileArg(args,profile)||args.some(x=>x.startsWith('--type=')))continue
  const id=await processIdentity(Number(n))
  if(live(id)&&profileArg(id.args,profile))matches.push(id)
 }
 return matches
}
async function lineageToOwner(p,owner){
 const seen=new Set()
 while(p&&p.pid>1&&!seen.has(p.pid)){
  if(p.pid===owner)return true
  seen.add(p.pid);p=await processIdentity(p.ppid)
 }
 return false
}
async function verifiedDescendants(root){
 const all=await readdir('/proc'),rows=[]
 for(const n of all)if(/^\d+$/.test(n)){const p=parseStat(await read('/proc/'+n+'/stat'));if(p)rows.push(p)}
 const ids=new Set([root.pid]);for(let more=true;more;){more=false;for(const p of rows)if(ids.has(p.ppid)&&!ids.has(p.pid)){ids.add(p.pid);more=true}}
 const result=[]
 for(const pid of ids){
  const p=await processIdentity(pid);if(!live(p))continue
  // Only a Chromium child from the same verified installation. Unknown
  // descendants are reported/awaited, never sent a signal.
  const allowed=p.uid===root.uid&&(p.exe===root.exe||p.exe&&basename(p.exe)==='chrome_crashpad_handler'&&dirname(p.exe)===dirname(root.exe))
  result.push({pid:p.pid,ppid:p.ppid,startTicks:p.startTicks,uid:p.uid,exe:p.exe,allowed})
 }
 return result
}
export async function captureOwnedBrowser(scratch,profile,owner=process.pid){
 await checkScratch(scratch,profile)
 const matches=await exactRoots(profile)
 assert.equal(matches.length,1,'Expected exactly one active browser with this disposable profile')
 const root=matches[0]
 assert.equal(root.uid,process.getuid(),'Browser UID must match executing user')
 assert.ok(chromiumExe(root.exe),'Profile owner is not known Chromium executable')
 assert.ok(await lineageToOwner(root,owner),'Profile owner is not a descendant of this benchmark process')
 return {root:{pid:root.pid,ppid:root.ppid,startTicks:root.startTicks,uid:root.uid,exe:root.exe},profile,scratch,owner,children:await verifiedDescendants(root)}
}
async function stillLive(tracked){
 const alive=[]
 for(const old of tracked){const now=await processIdentity(old.pid);if(live(now)&&now.startTicks===old.startTicks){
  // Same PID+starttime but missing/mismatched identity: never signal.
  alive.push({...old,identityStillMatches:sameProcess(old,now)})
 }}
 return alive
}
async function waitGone(tracked,deadlineMs){
 let remaining=await stillLive(tracked)
 while(remaining.length&&Date.now()<deadlineMs){await sleep(125);remaining=await stillLive(tracked)}
 return remaining
}
async function signalVerified(old,signal,owned){
 const now=await processIdentity(old.pid)
 if(!live(now)||now.startTicks!==old.startTicks)return {pid:old.pid,signal,result:'already-exited-or-reused'}
 if(!old.allowed||!sameProcess(old,now))throw Error('Uncertain isolated process identity; refusing signal PID '+old.pid)
 if(old.pid===owned.root.pid&&(!profileArg(now.args,owned.profile)||!chromiumExe(now.exe)))throw Error('Exact root profile ownership changed; refusing signal')
 try{process.kill(old.pid,signal)}catch(e){if(e.code==='ESRCH')return {pid:old.pid,signal,result:'already-exited'};throw e}
 return {pid:old.pid,signal,result:'sent'}
}
async function boundedWait(promise,ms){
 let timer
 try{return await Promise.race([promise,new Promise(resolve=>{timer=setTimeout(()=>resolve({status:'timeout'}),ms)})])}
 finally{clearTimeout(timer)}
}
/** If graceful close hangs, signal only the previously captured isolated browser tree.
 * Return only after no tracked execution or exact-profile owner remains.
 */
export async function closeOwnedCrashedBrowser({owned,context,cdp,record}){
 assert.ok(owned?.root,'No verified isolated Chromium root identity; refuse PID fallback')
 await checkScratch(owned.scratch,owned.profile)
 const before=await processIdentity(owned.root.pid)
 const tracked=[...owned.children]
 if(live(before)&&before.startTicks===owned.root.startTicks){
  assert.ok(sameProcess(owned.root,before)&&profileArg(before.args,owned.profile),'Captured browser root no longer matches exact profile')
  for(const p of await verifiedDescendants(before))if(!tracked.some(x=>x.pid===p.pid&&x.startTicks===p.startTicks))tracked.push(p)
 }
 if(!tracked.some(p=>p.pid===owned.root.pid&&p.startTicks===owned.root.startTicks))tracked.push({...owned.root,allowed:true})
 record.rootPid=owned.root.pid;record.trackedPids=tracked.map(({pid,startTicks,allowed})=>({pid,startTicks,allowed}))
 // Detaching a CDP session from an already-crashed renderer can itself hang;
 // do not block the independent context.close behind it.
 if(cdp)record.cdpDetach=await boundedWait(cdp.detach().then(()=>({status:'ok'})).catch(e=>({status:'error',message:String(e.message||e).slice(0,180)})),500)
 const closing=context?context.close().then(()=>({status:'ok'})).catch(e=>({status:'error',message:String(e.message||e).slice(0,180)})):Promise.resolve({status:'no-context'})
 record.gracefulClose=await boundedWait(closing,4000)
 let living=await waitGone(tracked,Date.now()+1500);record.signals=[]
 if(living.length){
  for(const p of living.filter(p=>p.allowed))record.signals.push(await signalVerified(p,'SIGTERM',owned))
  living=await waitGone(tracked,Date.now()+3000)
 }
 if(living.length){
  for(const p of living.filter(p=>p.allowed))record.signals.push(await signalVerified(p,'SIGKILL',owned))
  living=await waitGone(tracked,Date.now()+3000)
 }
 record.remainingPids=living.map(({pid,allowed,identityStillMatches})=>({pid,allowed,identityStillMatches}))
 assert.equal(living.length,0,'Isolated browser process/tree shutdown not confirmed; refuse reopening profile')
 assert.equal((await exactRoots(owned.profile)).length,0,'Another browser claims exact profile; refuse reopening')
 record.closeTransport=await boundedWait(closing,1000)
 // Chromium normally removes SingletonLock on graceful exit. Following SIGKILL
 // a stale symlink can remain. Unlink ONLY the lock INSIDE verified scratch,
 // never its target, only if it references the captured dead root PID.
 const lock=join(owned.profile,'SingletonLock')
 let st=null
 try{st=await lstat(lock)}catch(e){if(e.code!=='ENOENT')throw e}
 if(st){
  assert.ok(st.isSymbolicLink(),'Unknown non-symlink singleton lock; refuse reopening')
  const target=await readlink(lock)
  assert.ok(target.endsWith('-'+owned.root.pid),'Singleton lock not tied to verified dead root; refuse reopening')
  const owner=await processIdentity(owned.root.pid)
  assert.ok(!live(owner)||owner.startTicks!==owned.root.startTicks,'Original lock owner still alive')
  assert.equal((await exactRoots(owned.profile)).length,0,'Profile unexpectedly claimed during lock check')
  await unlink(lock);record.profileLock='removed verified stale own SingletonLock symlink only'
 }else record.profileLock='absent after process shutdown'
 record.confirmedShutdown=true
}
