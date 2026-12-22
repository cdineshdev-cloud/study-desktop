import React,{useEffect,useState,useRef,useMemo,useCallback,lazy,Suspense} from 'react'
import {createRoot} from 'react-dom/client'
import {ArrowLeft,ChevronLeft,ChevronRight,Search,Settings,Trash2,FileText,Layers3,Folder,Plus,X,Maximize2,Minus,Copy,Download,Upload,PanelsTopLeft,Monitor,ChevronUp,ArrowUpRight,ArrowUpLeft} from 'lucide-react'
import {type Entry,type Position,items,groups,positions,prefs,db,init,get,kids,title,path,chain,find,put,fresh,pos,unsaved,toast,warning,changed,trashed,backup,readBackup,exportBackupReceipt,verifyBackupReceipt,clearWorkspace,type BackupReceipt,patch,setPrefs,purge,topIds,tree,link} from './store'
import {B,Icon,modal,field,pick,storeFile,wallpaper} from './common'
import Finder from './finder'
import Deck from './deck'
import {ConceptDocument,FlowchartDocument} from './study-files'
import {draft,schedule,saveDraft,flushAll} from './drafts'
import SaveStatus from './save-status'
import {prepareOffline} from './pwa'
import OfflinePreparationStatus from './offline-status'
const Editor=lazy(()=>import('./editor'))
const mobile=()=>matchMedia('(max-width:650px), (max-height:480px) and (pointer:coarse)').matches
type Win={key:string,id:string,back:string[],forward:string[],min:boolean,p:Position,z:number}
let serial=10
function initialPos(key:string,i:number):Position{
 const old=positions.get(key),w=Math.min(innerWidth-24,Math.max(340,Math.min(880,innerWidth*.72))),h=Math.min(innerHeight-90,Math.max(310,innerHeight*.76))
 return old?{...old,x:Math.max(0,Math.min(old.x,innerWidth-150)),y:Math.max(0,Math.min(old.y,innerHeight-80)),w:Math.min(old.w,innerWidth-8),h:Math.min(old.h,innerHeight)}:{id:key,x:Math.max(8,(innerWidth-w)/2+(i%5)*18),y:Math.max(8,(innerHeight-h)/2-20+(i%5)*12),w,h,max:false}
}
// Fit only the displayed window to the current viewport; keep its saved
// geometry so a temporary resize/orientation change is reversible.
function fitPosition(p:Position,width:number,height:number):Position{
 const maxW=Math.max(1,width),maxH=Math.max(1,height),w=Math.max(1,Math.min(p.w,maxW)),h=Math.max(1,Math.min(p.h,maxH))
 return {...p,w,h,x:Math.max(0,Math.min(p.x,maxW-w)),y:Math.max(0,Math.min(p.y,maxH-h))}
}
const availableFolder=(id:string)=>id===''||(get(id)?.type==='folder'&&!trashed(id))
function historyIndex(ids:string[]){for(let i=ids.length-1;i>=0;i--)if(availableFolder(ids[i]))return i;return -1}
function historyTarget(ids:string[]){const index=historyIndex(ids);return index<0?undefined:ids[index]}
let wallpaperUrl=''
function appearance(){
 const root=document.documentElement,theme=prefs.theme
 root.dataset.theme=theme;root.classList.toggle('dark',theme==='Dark'||theme==='Focus'||(theme==='System'&&matchMedia('(prefers-color-scheme:dark)').matches));root.classList.toggle('reduce-motion',prefs.reduce)
 root.style.setProperty('--icon-size',prefs.size+'px');root.style.setProperty('--grid-gap',prefs.gap+'px');root.style.setProperty('--window-opacity',String(prefs.opacity/100))
 const backgrounds:Record<string,string>={Lake:'url("lake.svg")',Midnight:'linear-gradient(145deg,#111a38,#30365d 50%,#151825)',Ocean:'linear-gradient(155deg,#0b3460,#237aab 60%,#40c7bf)',Sand:'linear-gradient(155deg,#9a7862,#b8997e 45%,#d5c1a0)',Paper:'linear-gradient(155deg,#bcc2ca,#e9edf2)'}
 document.body.style.backgroundImage=backgrounds[prefs.wall]??backgrounds.Lake
 if(wallpaperUrl){URL.revokeObjectURL(wallpaperUrl);wallpaperUrl=''}
 if(prefs.wall==='Custom')void wallpaper().then(url=>{if(prefs.wall!=='Custom'){if(url)URL.revokeObjectURL(url);return}wallpaperUrl=url;if(url)document.body.style.backgroundImage='url("'+url+'")'})
}
function preferences(){
 modal('Appearance',close=><><label>Theme<select name="theme" defaultValue={prefs.theme}>{['System','Light','Dark','Focus','Retro','Sketch','Notebook'].map(x=><option key={x}>{x}</option>)}</select></label>
 <label>Wallpaper<select name="wall" defaultValue={prefs.wall}>{['Lake','Midnight','Ocean','Sand','Paper',...(prefs.custom?['Custom']:[])].map(x=><option key={x}>{x}</option>)}</select></label>
 <B label="Upload wallpaper" on={()=>pick('image/*',async f=>{const id=await storeFile(f,true);Object.assign(prefs,{wall:'Custom',custom:id});await setPrefs();appearance();changed();close();toast('Custom wallpaper saved')})}>Upload wallpaper</B>
 <label>Icon size<input type="range" name="size" min="45" max="100" defaultValue={prefs.size}/></label>
 <label>Grid spacing<input type="range" name="gap" min="4" max="28" defaultValue={prefs.gap}/></label>
 <label>Window opacity<input type="range" name="opacity" min="85" max="100" defaultValue={prefs.opacity}/></label>
 <label className="row"><input type="checkbox" name="reduce" defaultChecked={prefs.reduce}/> Reduce motion</label><OfflinePreparationStatus/></>,'Apply',async f=>{Object.assign(prefs,{theme:field(f,'theme'),wall:field(f,'wall'),size:Number(f.get('size')),gap:Number(f.get('gap')),opacity:Number(f.get('opacity')),reduce:f.has('reduce')});await setPrefs();appearance();changed()})
}
let lastBackup:BackupReceipt|undefined
function BackupPanel({close}:{close:()=>void}){
 const [receipt,setReceipt]=useState(lastBackup),[busy,setBusy]=useState(false)
 const exportNow=async(format:'json'|'parquet')=>{
  if(busy)return
  if(document.querySelector('[data-attachment-busy]')){toast('Wait for attachments to finish before exporting.');return}
  setBusy(true);try{await flushAll().catch(()=>{});if(document.querySelector('[data-attachment-busy]'))throw Error('Wait for attachments to finish before exporting.');const r=await exportBackupReceipt(format);lastBackup=r;setReceipt(r);toast('Backup prepared. Save the downloaded file.')}catch(e){toast((e as Error).message)}finally{setBusy(false)}
 }
 const restore=(accept:string,reader:(file:File)=>Promise<{count:number,restore:()=>Promise<void>}>)=>pick(accept,async file=>{
  if(document.querySelector('[data-attachment-busy]'))throw Error('Wait for attachments to finish before importing.')
  const candidate=await reader(file);close();modal('Replace this desktop?',<><p>This backup contains {candidate.count} items. Import replaces the current local workspace, including Trash and study progress.</p><B label="Export current data" on={()=>void flushAll().catch(()=>{}).then(()=>{if(document.querySelector('[data-attachment-busy]'))throw Error('Wait for attachments to finish before exporting.');return backup()}).catch(e=>toast(e.message))}>Export current backup</B></>,'Replace',async()=>{if(document.querySelector('[data-attachment-busy]'))throw Error('Wait for attachments to finish before importing.');await flushAll();if(document.querySelector('[data-attachment-busy]'))throw Error('Wait for attachments to finish before importing.');await candidate.restore()},true)
 })
 const clear=()=>{if(!receipt)return;pick('.'+receipt.format,async file=>{
  await flushAll();const verified=await verifyBackupReceipt(file,receipt);close()
  modal('Clear local Study Desktop data?',<><p>Backup verified. This removes all {verified.count} local items, attachments, progress and preferences from this browser. Nothing is cleared from your downloaded backup. Keep it safe: import it later to recover.</p><label>Type CLEAR to confirm<input name="confirmation" required autoComplete="off" placeholder="CLEAR"/></label></>,'Clear local data',async f=>{
   if(field(f,'confirmation')!=='CLEAR')throw Error('Type CLEAR exactly to confirm.')
   if(document.querySelector('[data-attachment-busy]'))throw Error('Wait for attachments to finish.')
   await flushAll();await clearWorkspace(verified)
  },true)
 })}
 return <><p>Your folders, notes, cards and attachments stay in this browser. Keep a backup before clearing browser data or switching devices.</p><div className="row flex-wrap"><B label="Export Parquet backup" disabled={busy} cls="primary" on={()=>void exportNow('parquet')}><Download/> Export Parquet</B>
 <B label="Import Parquet backup" disabled={busy} on={()=>restore('.parquet',async file=>(await import('./parquet')).readParquet(file))}><Upload/> Import Parquet</B>
 <B label="Export JSON backup" disabled={busy} on={()=>void exportNow('json')}><Download/> Export JSON</B>
 <B label="Import JSON backup" disabled={busy} on={()=>restore('.json,application/json',readBackup)}><Upload/> Import JSON</B></div>
 <p className="muted">{busy?'Preparing backup…':'Parquet is compressed. JSON is readable and compatible with older Study Desktop exports. Both include images and attachments.'}</p>
 {receipt&&<section className="backup-receipt"><p><strong>Last export</strong><br/>{receipt.filename}<br/><small>{(receipt.bytes/1024).toFixed(1)} KB · reselect the saved file to verify before clearing.</small></p><B label="Verify backup and clear local data" disabled={busy} cls="danger" on={clear}><Trash2/> Verify backup & clear local data</B></section>}</>
}
function backups(){
 if(document.querySelector('[data-attachment-busy]')){toast('Wait for the attachment to finish.');return}
 modal('Backups & storage',close=><BackupPanel close={close}/>)
}
function TrashDialog(){
 const [v,setV]=useState(0);useEffect(()=>{const f=()=>setV(n=>n+1);window.addEventListener('study-change',f);return()=>window.removeEventListener('study-change',f)},[])
 const rows=[...items.values()].filter(x=>x.trash&&!chain(x.parentId).some(p=>p.trash)).sort((a,b)=>(b.trash??0)-(a.trash??0))
 return <><p className="muted">Trash stays here until you permanently delete it. Restoring a folder restores its contents.</p>{!rows.length?<p>No items in Trash.</p>:rows.map(x=><div className="trash-row row" key={x.id}><Icon x={x}/><div className="grow"><strong>{title(x)}</strong><small>{path(x.parentId)}</small></div><B label={'Restore '+title(x)} on={()=>void flushAll().then(()=>patch(x.id,{trash:undefined})).catch(e=>toast(e.message))}>Restore</B><B label={'Permanently delete '+title(x)} on={()=>modal('Permanently delete?',<p>{title(x)} and {tree([x.id]).length-1} nested items will be removed permanently.</p>,'Delete permanently',async()=>{await flushAll();await purge(x.id)},true)}>Delete</B></div>)}</>
}
function spotlight(open:(id:string)=>void){
 function Results({close}:{close:()=>void}){const [q,setQ]=useState(''),[query,setQuery]=useState('');useEffect(()=>{const t=setTimeout(()=>setQuery(q),110);return()=>clearTimeout(t)},[q]);const entries=useMemo(()=>query.trim()?find(query,100):[],[query])
 return <><input type="search" autoFocus value={q} placeholder="Search folders, notes and flashcards" aria-label="Search Study Desktop" onChange={e=>setQ(e.target.value)} /><div id="results">{entries.map(x=><B key={x.id} cls="match" label={'Open '+title(x)} on={()=>{close();open(x.id)}}><Icon x={x}/><span><strong>{title(x)}</strong><small>{path(x.parentId)}</small></span></B>)}{query&&!entries.length&&<p className="muted">No matching items.</p>}</div></>}
 modal('Spotlight',close=><Results close={close}/>,undefined,undefined,false,'spotlight')
}
function Document({id}:{id:string}){
 const x=get(id)!,isCard=x.type==='card',existing=draft.get(id),[name,setName]=useState(existing?.name??x.name),[answer,setAnswer]=useState(existing?.answer??x.answer??''),[trick,setTrick]=useState(existing?.trick??x.trick??'')
 useEffect(()=>{if(!draft.has(id)&&!(document.activeElement?.closest('[aria-label="Note title"],[aria-label="Card title"]')))setName(x.name)},[x.name,id])
 return <article className="scroll document" key={id}>
 <label className="doc-title-label">{isCard?'Title (required for study)':'Note title'}<input className="document-title" aria-label={isCard?'Card title':'Note title'} placeholder={isCard?'Enter question or term':'Untitled note'} value={name} onChange={e=>{setName(e.target.value);schedule(id,{name:e.target.value})}} onBlur={()=>void saveDraft(id).catch(()=>{})}/></label>
 {isCard&&<div className="doc-fields"><label>Meaning / Answer<textarea rows={3} value={answer} onChange={e=>{setAnswer(e.target.value);schedule(id,{answer:e.target.value})}} onBlur={()=>void saveDraft(id).catch(()=>{})}/></label><label>Memory Trick<textarea rows={2} value={trick} onChange={e=>{setTrick(e.target.value);schedule(id,{trick:e.target.value})}} onBlur={()=>void saveDraft(id).catch(()=>{})}/></label><h3>Extra</h3></div>}
 <Suspense fallback={<p className="muted">Opening editor…</p>}><Editor initial={existing?.html??x.html??''} onChange={html=>schedule(id,{html})}/></Suspense>
 <SaveStatus id={id} detail={isCard&&!name.trim()?'Untitled draft (not included in study)':'This browser only'}/></article>
}
function App(){
 const [wins,setWins]=useState<Win[]>([]),[tick,setTick]=useState(0),[phone,setPhone]=useState(mobile),[error,setError]=useState(''),[ready,setReady]=useState(false),[dockOpen,setDockOpen]=useState(false),[quickSide,setQuickSide]=useState<'left'|'right'|null>(null),[viewport,setViewport]=useState(()=>({width:innerWidth,height:innerHeight}))
 const cornerGesture=useRef<{id:number,x:number,y:number,side:'left'|'right'}|null>(null),lastSwipe=useRef(-Infinity)
 const latest=useRef(wins);latest.current=wins
 useEffect(()=>{const cleanupOffline=prepareOffline(),refresh=()=>setTick(n=>n+1),resize=()=>{setPhone(mobile());setViewport(v=>v.width===innerWidth&&v.height===innerHeight?v:{width:innerWidth,height:innerHeight})};window.addEventListener('study-change',refresh);window.addEventListener('resize',resize);const dark=matchMedia('(prefers-color-scheme:dark)');dark.addEventListener('change',appearance)
  init().then(()=>{appearance();setReady(true)}).catch(e=>setError(e.message||'Unable to open local workspace'))
  return()=>{cleanupOffline();window.removeEventListener('study-change',refresh);window.removeEventListener('resize',resize);dark.removeEventListener('change',appearance)}
 },[])
 const raise=(key:string)=>{setQuickSide(null);setDockOpen(false);setWins(a=>a.map(w=>w.key===key?{...w,min:false,z:++serial}:w))}
 const showDesktop=()=>{void flushAll().catch(()=>{});setQuickSide(null);setDockOpen(phone);setWins(a=>a.map(w=>w.min?w:{...w,min:true}))}
 const focusActiveWindow=()=>requestAnimationFrame(()=>document.querySelector<HTMLElement>('.window.active:not([hidden])>header')?.focus({preventScroll:true}))
 const open=useCallback((id:string)=>{if(id&&(!get(id)||trashed(id)))return;setQuickSide(null);setDockOpen(false);void flushAll().catch(()=>{});setWins(a=>{
  const found=a.find(w=>w.id===id);if(found)return a.map(w=>w.key===found.key?{...w,min:false,z:++serial}:w)
  return [...a,{key:crypto.randomUUID(),id,back:[],forward:[],min:false,z:++serial,p:initialPos(id||'desktop',a.length)}]
 })},[])
 const nav=(key:string,to:string,kind:'direct'|'back'|'forward'='direct')=>{
  if(document.querySelector('[data-win="'+key+'"] [data-attachment-busy]')){toast('Wait for the attachment to finish.');return}
  const current=latest.current.find(w=>w.key===key)
  if(!current)return
  const destination=kind==='back'?historyTarget(current.back):kind==='forward'?historyTarget(current.forward):to
  if(destination===undefined){if(kind==='back'&&phone)showDesktop();return}
  if(!availableFolder(destination)){toast('This folder is no longer available.');return}
  void flushAll().then(()=>{setQuickSide(null);setDockOpen(false)
  setWins(a=>{
   const existing=a.find(w=>w.id===destination&&w.key!==key)
   // One document/folder per open window: a history destination already
   // open elsewhere must raise that window rather than silently doing nothing.
   if(existing)return a.map(w=>w.key===existing.key?{...w,min:false,z:++serial}:w)
   return a.map(w=>{
    if(w.key!==key||w.id===destination)return w
    const backIndex=historyIndex(w.back),forwardIndex=historyIndex(w.forward)
    return {...w,id:destination,back:kind==='back'?w.back.slice(0,backIndex):[...w.back,w.id],forward:kind==='forward'?w.forward.slice(0,forwardIndex):kind==='back'?[...w.forward,w.id]:[]}
   })
  })}).catch(()=>toast('Save failed. Retry before changing files.'))
 }
 const close=(key:string)=>{if(document.querySelector('[data-win="'+key+'"] [data-attachment-busy]')){toast('Wait for the attachment to finish.');return}void flushAll().then(()=>setWins(a=>a.filter(w=>w.key!==key))).catch(e=>toast('Save failed. Keep the window open and export a backup.'))}
 const toggleMax=(key:string)=>{setDockOpen(false);setWins(a=>a.map(w=>{if(w.key!==key)return w;const p={...w.p,max:!w.p.max};pos({...p,id:w.id||'desktop'});return {...w,p}}))}
 const minimize=(key:string)=>{void flushAll().catch(()=>{});setWins(a=>a.map(w=>w.key===key?{...w,min:true}:w))}
 const drag=(e:React.PointerEvent,win:Win,resize=false)=>{
  if(phone||win.p.max||e.button!==0||(e.target as HTMLElement).closest('button,input,select'))return
  const el=e.currentTarget.closest('.window') as HTMLElement;if(!el)return;e.preventDefault();raise(win.key);const p=fitPosition(win.p,innerWidth,innerHeight),sx=e.clientX,sy=e.clientY;let next={...p};const node=e.currentTarget as HTMLElement;node.setPointerCapture(e.pointerId)
  const move=(ev:PointerEvent)=>{const dx=ev.clientX-sx,dy=ev.clientY-sy;next=resize?{...p,w:Math.max(Math.min(320,innerWidth-p.x),Math.min(innerWidth-p.x,p.w+dx)),h:Math.max(Math.min(250,innerHeight-p.y),Math.min(innerHeight-p.y,p.h+dy))}:{...p,x:Math.max(0,Math.min(innerWidth-p.w,p.x+dx)),y:Math.max(0,Math.min(innerHeight-p.h,p.y+dy))};Object.assign(el.style,{left:next.x+'px',top:next.y+'px',width:next.w+'px',height:next.h+'px'})}
  const up=()=>{node.removeEventListener('pointermove',move);node.removeEventListener('pointerup',up);node.removeEventListener('pointercancel',up);pos({...next,id:win.id||'desktop'});setWins(a=>a.map(w=>w.key===win.key?{...w,p:next}:w))}
  node.addEventListener('pointermove',move);node.addEventListener('pointerup',up);node.addEventListener('pointercancel',up)
 }
 const search=()=>{void flushAll().catch(()=>{});spotlight(open)},trash=()=>{void flushAll().catch(()=>{});modal('Trash',<TrashDialog/>)}
 useEffect(()=>{const key=(e:KeyboardEvent)=>{if((e.ctrlKey||e.metaKey)&&(e.key.toLowerCase()==='k'||e.code==='Space')){e.preventDefault();search()}};window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key)},[open])
 useEffect(()=>{if(!ready)return;setWins(a=>{const b=a.filter(w=>!w.id||(get(w.id)&&!trashed(w.id)));return a.length===b.length?a:b})},[tick,ready])
 const top=wins.filter(w=>!w.min).sort((a,b)=>b.z-a.z)[0]
 const openQuick=(side:'left'|'right')=>{setDockOpen(false);setQuickSide(side)}
 const closeQuick=(restoreFocus=false)=>{if(restoreFocus&&quickSide)document.getElementById('corner-'+quickSide)?.focus({preventScroll:true});setQuickSide(null)}
 const startCorner=(e:React.PointerEvent<HTMLButtonElement>,side:'left'|'right')=>{if(e.button!==0)return;cornerGesture.current={id:e.pointerId,x:e.clientX,y:e.clientY,side};try{e.currentTarget.setPointerCapture(e.pointerId)}catch{}}
 const finishCorner=(e:React.PointerEvent<HTMLButtonElement>)=>{const g=cornerGesture.current;cornerGesture.current=null;if(!g||e.pointerId!==g.id)return;const inward=(e.clientX-g.x)*(g.side==='left'?1:-1),up=g.y-e.clientY;if(Math.hypot(inward,up)>=28&&((inward>=18&&up>=-8)||(up>=18&&inward>=-8))){lastSwipe.current=performance.now();e.preventDefault();openQuick(g.side)}}
 useEffect(()=>{if(!quickSide)return;const pointer=(e:PointerEvent)=>{if(!(e.target instanceof Element)||!e.target.closest('.corner-gesture,.corner-switcher'))setQuickSide(null)};const escape=(e:KeyboardEvent)=>{if(e.key==='Escape'&&!document.querySelector('dialog[open]')){document.getElementById('corner-'+quickSide)?.focus({preventScroll:true});setQuickSide(null);e.preventDefault()}};window.addEventListener('pointerdown',pointer);window.addEventListener('keydown',escape);return()=>{window.removeEventListener('pointerdown',pointer);window.removeEventListener('keydown',escape)}},[quickSide])
 useEffect(()=>{if(!phone||!wins.length)setQuickSide(null)},[phone,wins.length])
 const dockCollapsible=phone||!!top?.p.max,dockShown=!dockCollapsible||dockOpen
 useEffect(()=>{if(!dockOpen)return;const pointer=(e:PointerEvent)=>{if(!(e.target instanceof Element)||!e.target.closest('#dock-shell,.window-switch-button'))setDockOpen(false)};const escape=(e:KeyboardEvent)=>{if(e.key==='Escape'&&!document.querySelector('dialog[open]')){setDockOpen(false);(document.querySelector<HTMLElement>('.window.active .window-switch-button')??document.querySelector<HTMLElement>('#dock-trigger'))?.focus({preventScroll:true});e.preventDefault()}};window.addEventListener('pointerdown',pointer);window.addEventListener('keydown',escape);return()=>{window.removeEventListener('pointerdown',pointer);window.removeEventListener('keydown',escape)}},[dockOpen,phone])
 if(error)return <div className="startup"><h2>Study Desktop</h2><p>{error}</p><B label="Retry" cls="primary" on={()=>location.reload()}>Retry</B><p>Existing data has not been replaced.</p></div>
 if(!ready)return <div className="startup" role="status">Opening Study Desktop…</div>
 const callbacks={onTrash:trash,onAppearance:preferences,onBackup:backups,onSpotlight:search}
 return <>
 <div id="desktop" inert={!!top&&(phone||top.p.max)}><Finder id="" desktop onOpen={open} onNavigate={open} {...callbacks}/></div>
 <div id="windows">{wins.map(w=>{const x=get(w.id),active=top?.key===w.key,folder=!x||x.type==='folder',fitted=fitPosition(w.p,viewport.width,viewport.height),back=historyTarget(w.back),forward=historyTarget(w.forward)
  return <section key={w.key} data-win={w.key} data-entry-id={w.id} className={'window '+(active?'active':'')+(w.p.max?' maximized':'')} aria-label={x?title(x):'Desktop folder'} hidden={w.min||(phone&&!active)} style={{zIndex:w.z,left:w.p.max?0:fitted.x,top:w.p.max?0:fitted.y,width:w.p.max?'100%':fitted.w,height:w.p.max?'100%':fitted.h}} onPointerDown={()=>{if(!active)raise(w.key)}}>
 <header tabIndex={-1} onPointerDown={e=>drag(e,w)}><div className="lights"><B label="Close window" on={()=>close(w.key)}><b>×</b></B><B label="Minimize window" on={()=>minimize(w.key)}><b>−</b></B><B label="Maximize / restore window" on={()=>toggleMax(w.key)}><b>+</b></B></div>
 <B cls="phone" label="Back" on={()=>back!==undefined?nav(w.key,back,'back'):showDesktop()}><ChevronLeft/></B>
 <strong className="truncate">{x?title(x):'Desktop'}</strong><button type="button" className="phone window-switch-button" aria-label="Show open windows" title="Show open windows" aria-expanded={dockShown} aria-controls="dock" onClick={()=>{setQuickSide(null);setDockOpen(v=>!v)}}><PanelsTopLeft/><span aria-hidden="true" className="window-count">{wins.length}</span></button><B cls="phone phone-minimize" label="Minimize window" on={showDesktop}><Minus/></B><B cls="phone" label="Close window" on={()=>close(w.key)}><X/></B></header>
 <div className="panel">
 {folder?<Finder key={w.id} id={w.id} onOpen={open} onNavigate={to=>nav(w.key,to)} onBack={()=>{if(back!==undefined)nav(w.key,back,'back')}} onForward={()=>{if(forward!==undefined)nav(w.key,forward,'forward')}} canBack={back!==undefined} canForward={forward!==undefined} {...callbacks}/>:x?.type==='deck'?<Deck key={w.id} id={w.id} onOpenCard={open}/>:x?.type==='concept'?<ConceptDocument key={x.id} id={x.id}/>:x?.type==='flowchart'?<FlowchartDocument key={x.id} id={x.id}/>:x?<Document key={x.id} id={x.id}/>:null}</div>
 {!w.p.max&&<div className="resize" aria-hidden onPointerDown={e=>drag(e,w,true)}/>}</section>
 })}</div>

 {phone&&wins.length>0&&<>
 {(['left','right'] as const).map(side=><button key={side} id={'corner-'+side} type="button" className={'corner-gesture corner-gesture-'+side} aria-label={'Quick windows ('+side+' corner)'} aria-expanded={quickSide===side} aria-controls={quickSide===side?'corner-switcher':undefined} title="Swipe upward or inward for open windows" onPointerDown={e=>startCorner(e,side)} onPointerUp={finishCorner} onPointerCancel={()=>{cornerGesture.current=null}} onClick={e=>{if(performance.now()-lastSwipe.current<500)return;if(quickSide===side)closeQuick();else{openQuick(side);if(e.detail===0)requestAnimationFrame(()=>document.querySelector<HTMLElement>('.corner-switcher button')?.focus({preventScroll:true}))}}}>{side==='left'?<ArrowUpRight/>:<ArrowUpLeft/>}</button>)}
 {quickSide&&<aside id="corner-switcher" className={'corner-switcher corner-'+quickSide} aria-label="Quick open windows">
 <button type="button" className="corner-fan-close" aria-label="Close quick windows" title="Close quick windows" onClick={()=>closeQuick(true)}><X/></button>
 <button type="button" className="corner-fan-item" style={{'--fan-x':'24%','--fan-y':'19%'} as React.CSSProperties} aria-label="Show desktop" title="Show desktop" onClick={showDesktop}><span className="corner-icon"><Monitor/></span><span>Desktop</span></button>
 <button type="button" className="corner-fan-item" style={{'--fan-x':'40%','--fan-y':'42%'} as React.CSSProperties} aria-label="All open windows" title="All open windows" onClick={()=>{setQuickSide(null);setDockOpen(true);requestAnimationFrame(()=>document.querySelector<HTMLElement>('#dock .dock-items button')?.focus({preventScroll:true}))}}><span className="corner-icon"><PanelsTopLeft/><small>{wins.length}</small></span><span>All windows</span></button>
 {[...wins].sort((a,b)=>b.z-a.z).slice(0,4).map((w,i)=>{const x=get(w.id),label=x?title(x):'Desktop folder',active=top?.key===w.key,[cx,cy]=[[76,15],[66,44],[44,67],[16,76]][i];return <button key={w.key} type="button" className={'corner-fan-item '+(active?'current ':'')+(w.min?'corner-min':'')} style={{'--fan-x':cx+'%','--fan-y':cy+'%'} as React.CSSProperties} aria-label={'Show '+label} aria-current={active?'true':undefined} aria-description={active?'Active window':w.min?'Minimized window':'Open window'} title={label} onClick={e=>{raise(w.key);if(e.detail===0)focusActiveWindow()}}>{x?<Icon x={x}/>:<span className="corner-icon"><Folder/></span>}<span>{label}</span></button>})}
 </aside>}</>}
 {wins.length>0&&<div id="dock-shell" className={(dockCollapsible?'collapsible ':'')+(phone?'mobile-dock':'')} onPointerEnter={e=>{if(dockCollapsible&&!phone&&e.pointerType==='mouse')setDockOpen(true)}} onPointerLeave={e=>{if(dockCollapsible&&!phone&&e.pointerType==='mouse'&&!e.currentTarget.contains(document.activeElement))setDockOpen(false)}}>
 <nav id="dock" aria-label="Open windows" hidden={!dockShown}>
 <div className="dock-heading"><strong>Open windows</strong><span>{wins.length}</span><button type="button" className="dock-dismiss" aria-label="Hide open windows" title="Hide open windows" onClick={()=>{setDockOpen(false);(document.querySelector<HTMLElement>('.window.active .window-switch-button')??document.querySelector<HTMLElement>('#dock-trigger'))?.focus({preventScroll:true})}}><X/></button></div>
 <div className="dock-items">
 <button type="button" className="dock-desktop" aria-label="Show desktop" title="Show desktop" onClick={showDesktop}><span className="dock-system-icon"><Monitor/></span><span className="dock-label">Desktop</span></button>
 {wins.map(w=>{const x=get(w.id),label=x?title(x):'Desktop folder',active=top?.key===w.key;return <button type="button" key={w.key} className={'dock-window '+(active?'current ':'')+(w.min?'min':'')} aria-label={'Show '+label} title={label} aria-current={active?'true':undefined} aria-description={active?'Active window':w.min?'Minimized window':'Open window'} onClick={e=>{raise(w.key);if(e.detail===0)focusActiveWindow()}}>{x?<Icon x={x}/>:<span className="dock-system-icon"><Folder/></span>}<span className="dock-label">{label}</span><span className="dock-state" aria-hidden="true">{active?'Active':w.min?'Minimized':'Open'}</span></button>})}
 </div></nav>
 {dockCollapsible&&(!phone||!top)&&<button id="dock-trigger" type="button" aria-label="Show open windows" title="Show open windows" aria-expanded={dockShown} aria-controls="dock" onClick={e=>{if(phone||e.detail===0)setDockOpen(v=>!v);else setDockOpen(true)}}>{phone?<PanelsTopLeft/>:<ChevronUp/>}<span>{wins.length}</span></button>}
 </div>}
 </>
}
createRoot(document.getElementById('root')!).render(<App/>)
