import {assertCompactToolbar} from './compact-toolbar-helper.mjs'
/** Actual React UI integration with synthetic JSDOM + fake IndexedDB. */
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {resolve,join,dirname} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {build} from 'esbuild'
import {installWebpFixture,pngFixture} from './webp-ui-fixture.mjs'
const qaDeps=process.argv[2];if(!qaDeps)throw Error('Pass absolute test-only node_modules')
const req=createRequire(join(resolve(qaDeps),'..','package.json'))
const {JSDOM,VirtualConsole}=req('jsdom')
const fake=req('fake-indexeddb')
const dom=new JSDOM('<!doctype html><html><body><div id="root"></div><div id="warning" hidden></div><div id="toast" hidden></div></body></html>',{url:'https://qa-study-desktop.invalid/',pretendToBeVisual:true,virtualConsole:new VirtualConsole()})
const set=(k,v)=>Object.defineProperty(globalThis,k,{value:v,writable:true,configurable:true})
set('window',dom.window);set('document',dom.window.document);set('navigator',dom.window.navigator);set('localStorage',dom.window.localStorage);set('location',dom.window.location)
for(const k of ['HTMLElement','HTMLInputElement','HTMLSelectElement','Element','Text','Node','DOMParser','MutationObserver','CustomEvent','Event','MouseEvent','KeyboardEvent','Range','Selection','FormData','DOMRect','HTMLDialogElement'])set(k,dom.window[k])
for(const k of ['getSelection','getComputedStyle','requestAnimationFrame','cancelAnimationFrame'])set(k,dom.window[k].bind(dom.window))
for(const k of ['indexedDB','IDBKeyRange','IDBCursor','IDBDatabase','IDBIndex','IDBObjectStore','IDBRequest','IDBTransaction','IDBOpenDBRequest'])set(k,fake[k])
Object.defineProperty(navigator,'locks',{value:{request:(_name,_opts,fn)=>Promise.resolve(fn({name:_name}))}})
dom.window.HTMLElement.prototype.scrollIntoView=function(){}
if(!dom.window.Range.prototype.getClientRects)dom.window.Range.prototype.getClientRects=function(){return []}
if(!dom.window.Range.prototype.getBoundingClientRect)dom.window.Range.prototype.getBoundingClientRect=function(){return new DOMRect()}
if(!dom.window.document.elementFromPoint)dom.window.document.elementFromPoint=()=>document.body
if(!dom.window.HTMLDialogElement.prototype.showModal)dom.window.HTMLDialogElement.prototype.showModal=function(){this.setAttribute('open','')}
if(!dom.window.HTMLDialogElement.prototype.close)dom.window.HTMLDialogElement.prototype.close=function(){this.removeAttribute('open');this.dispatchEvent(new Event('close'))}
set('FileReader',class{ async readAsDataURL(blob){try{this.result='data:'+blob.type+';base64,'+Buffer.from(await blob.arrayBuffer()).toString('base64');this.onload?.()}catch(e){this.error=e;this.onerror?.()}}})
set('innerWidth',1280);set('innerHeight',800)
const media=()=>({matches:false,addEventListener(){},removeEventListener(){},addListener(){},removeListener(){}})
set('matchMedia',media);dom.window.matchMedia=media
set('CSS',{escape:s=>String(s).replace(/[^a-zA-Z0-9_-]/g,'\\$&')})
dom.window.HTMLElement.prototype.scrollTo=function(){}
const blobs=new Map();let downloaded
const createUrl=URL.createObjectURL.bind(URL);URL.createObjectURL=blob=>{const url=createUrl(blob);blobs.set(url,blob);return url}
dom.window.HTMLAnchorElement.prototype.click=function(){if(this.download)downloaded={blob:blobs.get(this.href),filename:this.download}}
const originalClick=dom.window.HTMLInputElement.prototype.click
dom.window.HTMLInputElement.prototype.click=function(){if(this.type!=='file')originalClick.call(this)}
const bundleDir=await mkdtemp(join(tmpdir(),'linked-sticky-proto-')),checkout=resolve(dirname(fileURLToPath(import.meta.url)),'..'),target=join(bundleDir,'app.mjs')
const sleep=ms=>new Promise(r=>setTimeout(r,ms)),until=async(fn,label)=>{const start=Date.now();while(Date.now()-start<30000){const result=fn();if(result)return result;await sleep(20)}throw Error('Timeout '+label+' '+document.body.textContent.slice(-500))}
const click=async(scope,label)=>{const b=await until(()=>{const b=scope.querySelector('button[aria-label="'+label+'"]');return b&&!b.disabled&&b},label);b.click();await sleep(40)}
const input=async(el,value)=>{Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype,'value').set.call(el,value);el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));await sleep(40)}
const select=async(el,value)=>{el.value=value;el.dispatchEvent(new Event('change',{bubbles:true}));await sleep(40)}
const submit=async(scope,text)=>{const b=await until(()=>[...scope.querySelectorAll('button')].find(x=>x.textContent.trim()===text&&!x.disabled),text);b.click();await sleep(40)}
dom.window.confirm=()=>true
try{
 const exact=await installWebpFixture(checkout),png=pngFixture()
 await build({stdin:{contents:`import React,{useState} from 'react';import {createRoot} from 'react-dom/client';import Notes from './src/features/notes/notes-collection';import Sticky from './src/features/sticky/sticky-collection';import * as store from './src/storage/store';export {store};export * from './src/backup/parquet';export * from './src/backup/sdesk';export {IdbSdeskStage} from './src/backup/idb-stage';export {sourceFromFrozenIdb} from './src/backup/idb-source';export {prepareNoteExport} from './src/features/notes/note-export';export const opened=[];export function mount(n,s){function File({id,Component}){const [child,setChild]=useState();return React.createElement('div',{'data-owner':id},React.createElement(Component,{id,childId:child,onOpenChild:setChild,onOpenFile:id=>opened.push(id)}))}const root=createRoot(document.querySelector('#root'));root.render(React.createElement(React.Fragment,null,React.createElement(File,{id:n,Component:Notes}),React.createElement(File,{id:s,Component:Sticky})));return ()=>root.unmount()}`,resolveDir:checkout,loader:'tsx'},bundle:true,platform:'node',format:'esm',outfile:target,logLevel:'error'})
 const m=await import(pathToFileURL(target).href),s=m.store
 await s.init()
 const root=s.fresh('folder','','Study'),notes=s.fresh('notes',root.id,'Notes'),stickies=s.fresh('stickies',root.id,'Notes'),outside=s.fresh('notes','','Other notes')
 const note={...s.fresh('note',notes.id,'Same title'),html:'<p>Original note</p>'},external={...s.fresh('note',outside.id,'Same title'),html:'<p>External note</p>'}
 await s.put(root,notes,stickies,outside,note,external)
 const newSticky=(name,target)=>({...s.fresh('note',stickies.id,name),label:s.STICKY_LABEL,html:'<p>'+name+'</p>',...(target?{trick:s.stickyNoteMarker(target)}:{})})
 const local=await s.saveCollectionItemManual(newSticky('Local linked',note.id)),foreign=await s.saveCollectionItemManual(newSticky('External linked',external.id)),standalone=await s.saveCollectionItemManual(newSticky('Standalone'))
 assert.equal(s.linkedNote(local).id,note.id);assert.equal(s.linkedNote(foreign).id,external.id);assert.equal(s.linkedNote(standalone),undefined)
 assert.deepEqual(s.linkedStickyRows(note.id).map(x=>x.id),[local.id])
 const count=await s.db.entries.count()
 await assert.rejects(s.saveCollectionItemManual(newSticky('Bad missing','missing-id')),/saved note/)
 await assert.rejects(s.saveCollectionItemManual(newSticky('Bad sticky',local.id)),/saved note/)
 await s.patch(external.id,{trash:Date.now()});await assert.rejects(s.saveCollectionItemManual(newSticky('Bad trash',external.id)),/saved note/);assert.equal(await s.db.entries.count(),count);await s.restoreTrash(external.id)
 const custom={...newSticky('Unknown metadata'),trick:'legacy-custom-value'};await s.put(custom)
 await assert.rejects(s.saveCollectionItemManual({...s.get(custom.id),trick:s.stickyNoteMarker(note.id)},[],s.get(custom.id)),/legacy metadata/)
 assert.equal(s.get(custom.id).trick,'legacy-custom-value')
 console.log('PASS optional saved links resolve immutable IDs, invalid/missing/trashed target refused atomically, unknown metadata preserved')
 // Simulate durable ancestor change invisible to the committed in-memory map.
 await s.db.entries.put({...root,trash:Date.now()})
 try{await assert.rejects(s.saveCollectionItemManual(newSticky('Bad durable trash',note.id)),/linked note is no longer available/)}finally{await s.db.entries.put(root)}
 await s.db.entries.delete(root.id)
 try{await assert.rejects(s.saveCollectionItemManual(newSticky('Bad durable missing',note.id)),/linked note is no longer available/)}finally{await s.db.entries.add(root)}
 assert.equal(await s.db.entries.count(),count+1)
 console.log('PASS new/relink target requires durable live ancestor chain')

 // Global multi-root and folder-copy remap; external note remains original.
 const copies=await s.transfer([notes.id,stickies.id],'',true),cn=copies.find(x=>s.isLinkableNote(x)),cl=copies.find(x=>x.name==='Local linked'),cf=copies.find(x=>x.name==='External linked')
 assert.notEqual(cn.id,note.id);assert.equal(s.stickyLinkedNoteId(cl),cn.id);assert.equal(s.stickyLinkedNoteId(cf),external.id);assert.equal(s.stickyLinkedNoteId(s.get(local.id)),note.id)
 const folderCopies=await s.transfer([root.id],'',true),fn=folderCopies.find(x=>s.isLinkableNote(x)),fl=folderCopies.find(x=>x.name==='Local linked')
 assert.equal(s.stickyLinkedNoteId(fl),fn.id)
 const only=await s.transfer([local.id],stickies.id,true);assert.equal(s.stickyLinkedNoteId(only[0]),note.id)
 const beforeCopy=await s.db.entries.count(),originalPut=s.db.entries.bulkPut.bind(s.db.entries)
 s.db.entries.bulkPut=()=>Promise.reject(new Error('synthetic quota failure'))
 try{await assert.rejects(s.transfer([root.id],'',true),/quota/)}finally{s.db.entries.bulkPut=originalPut}
 assert.equal(await s.db.entries.count(),beforeCopy);assert.equal(s.stickyLinkedNoteId(s.get(local.id)),note.id)
 console.log('PASS copied linked note remaps across same folder and separate roots; external/sole sticky keeps original ID; failed copy no partial rows')
 // Saved note rename/move/Trash/restore: link follows ID, not name or path.
 await s.patch(note.id,{name:'Renamed note'});await s.transfer([note.id],outside.id)
 assert.equal(s.linkedNote(s.get(local.id)).id,note.id);assert.equal(s.linkedNote(s.get(local.id)).parentId,outside.id)
 await s.patch(outside.id,{trash:Date.now()});assert.equal(s.linkedNote(s.get(local.id)),undefined);assert.ok(s.linkedStickyRows(note.id).some(x=>x.id===local.id))
 await s.restoreTrash(outside.id);assert.equal(s.linkedNote(s.get(local.id)).id,note.id)
 await s.patch(note.id,{trash:Date.now()});await s.purge(note.id);assert.equal(s.get(note.id),undefined)
 assert.equal(s.stickyLinkedNoteId(s.get(local.id)),note.id);assert.equal(s.linkedNote(s.get(local.id)),undefined)
 const orphan=s.get(local.id);await s.saveCollectionItemManual({...orphan,html:'<p>Orphan sticky retained</p>'},[],orphan)
 assert.equal(s.stickyLinkedNoteId(s.get(local.id)),note.id)
 console.log('PASS immutable association survives rename/move, ancestor Trash/restore; purge leaves orphan sticky editable')
 // No pre-existing companion; failed child write must roll back companion too.
 const autoNotes=s.fresh('notes',root.id,'தமிழ் networking.notes'),autoNote={...s.fresh('note',autoNotes.id,'தமிழ் networking entry'),html:'<p>Original</p>'}
 await s.put(autoNotes,autoNote)
 const auto=(name,source=autoNote)=>({...s.fresh('note','',name),label:s.STICKY_LABEL,trick:s.stickyNoteMarker(source.id),html:'<p>தமிழ் <strong>body</strong></p>',color:'mint'})
 const nBefore=await s.db.entries.count(),failed=auto('rollback'),oldAdd=s.db.entries.add.bind(s.db.entries)
 let injected=0;s.db.entries.add=(row,...args)=>{if(row.id===failed.id){injected++;return Promise.reject(Error('synthetic sticky failure'))}return oldAdd(row,...args)}
 try{await assert.rejects(s.saveCollectionItemManual(failed,[],undefined,[],{note:autoNote}),/synthetic sticky failure/)}finally{s.db.entries.add=oldAdd}
 assert.equal(injected,1);assert.equal(await s.db.entries.count(),nBefore);assert.equal(s.get(failed.id),undefined);assert.equal(s.kids(root.id).filter(x=>x.type==='stickies'&&x.name==='தமிழ் networking.sticky').length,0)
 const [first,second]=await Promise.all([s.saveCollectionItemManual(failed,[],undefined,[],{note:autoNote}),s.saveCollectionItemManual(auto('second'),[],undefined,[],{note:autoNote})])
 assert.equal(first.parentId,second.parentId);assert.equal(s.get(first.parentId).name,'தமிழ் networking.sticky');assert.equal(await s.db.entries.count(),nBefore+3)
 await s.patch(first.parentId,{name:'Migrated Sticky'});await s.transfer([first.parentId],'')
 const next=await s.saveCollectionItemManual(auto('stable'),[],undefined,[],{note:autoNote});assert.equal(next.parentId,first.parentId)
 const clash=s.fresh('notes',root.id,'Duplicate'),clashNote=s.fresh('note',clash.id,'Collision'),a=s.fresh('stickies',root.id,'Duplicate'),b=s.fresh('stickies',root.id,'Duplicate.sticky')
 await s.put(clash,clashNote,a,b)
 const beforeClash=await s.db.entries.count()
 await assert.rejects(s.saveCollectionItemManual(auto('ambiguous',clashNote),[],undefined,[],{note:clashNote}),/Multiple linked or same-name/)
 assert.equal(await s.db.entries.count(),beforeClash)
 console.log('PASS atomic companion creation rollback, concurrent Save reuse, stable moved association, duplicate ambiguity refusal')
 // Actual saved note Reader and Sticky editor: Cancel no data; link/relink/detach.
 const uiNote={...s.fresh('note',notes.id,'UI saved note'),html:'<p>Saved note content</p>'};await s.put(uiNote)
 const unmount=m.mount(notes.id,stickies.id),nr=await until(()=>document.querySelector('[data-owner="'+notes.id+'"]'),'Notes'),sr=await until(()=>document.querySelector('[data-owner="'+stickies.id+'"]'),'Sticky')
 await click(nr,'Open note UI saved note');await until(()=>nr.querySelector('.notes-reading'),'saved note reader')
 const addLinked=nr.querySelector('button[aria-label="Add sticky (linked to this note)"]');assert.equal(addLinked.textContent.trim(),'Add sticky')
 assert.ok(addLinked.getAttribute('aria-label').startsWith(addLinked.textContent.trim()),'Voice access must match Add sticky caption')
 const sameRemote=s.fresh('stickies','','Notes');await s.put(sameRemote)
 const beforeUI=await s.db.entries.count()
 await click(nr,'Add sticky (linked to this note)')
 const simpleDialog=await until(()=>document.querySelector('dialog[open][aria-label="Add linked sticky"]'),'simplified automatic linked dialog')
 assert.equal(simpleDialog.querySelector('[aria-label="Find sticky files"]'),null);assert.equal(simpleDialog.querySelector('[aria-label="Sticky file"]'),null);assert.equal(simpleDialog.querySelector('[aria-label="Linked sticky title"]'),null);assert.deepEqual([...simpleDialog.querySelectorAll('select')].map(x=>x.getAttribute('aria-label')),['Heading'])
 assertCompactToolbar(simpleDialog,{linked:true});assert.ok(simpleDialog.querySelector('.linked-sticky-close svg'));assert.equal(await s.db.entries.count(),beforeUI)
 await submit(simpleDialog,'Cancel');await until(()=>!document.querySelector('dialog[open]'),'cancel automatic link');assert.equal(await s.db.entries.count(),beforeUI);assert.equal(s.linkedStickyRows(uiNote.id).length,0)
 console.log('PASS simplified dialog hides destination and color pickers; cancel zero writes')
 async function openDialog(){
  await click(nr,'Add sticky (linked to this note)')
  const dialog=await until(()=>document.querySelector('dialog[open][aria-label="Add linked sticky"]'),'linked modal')
  const ed=await until(()=>dialog.querySelector('.sticky-collection-editor')?.editor,'sticky format editor')
  ed.commands.setContent('<p>தமிழ் <strong>linked</strong></p>')
  return dialog
 }
 let dlg=await openDialog();assert.ok(s.unsaved());assert.equal(await s.db.entries.count(),beforeUI);
 // Quick linked Sticky uses the same compact commands and its own text-only
 // TipTap schema; exercise the actual controls without committing any draft.
 const quick=dlg.querySelector('.sticky-collection-editor').editor,toolbar=assertCompactToolbar(dlg,{linked:true})
 quick.commands.setContent('<p>தமிழ் format</p>');quick.commands.focus();quick.commands.setTextSelection({from:1,to:5})
 for(const mark of ['Bold','Italic','Underline','Strikethrough'])await click(toolbar,mark)
 assert.match(quick.getHTML(),/<strong>/);assert.match(quick.getHTML(),/<em>/);assert.match(quick.getHTML(),/<u>/);assert.match(quick.getHTML(),/<s>/)
 for(const [label,value,expected] of [['Text color','#123456',/color: rgb\(18, 52, 86\)|color: #123456/i],['Highlight color','#abcdef',/data-color="#abcdef"|background-color: rgb\(171, 205, 239\)|background-color: #abcdef/i]]){
  const control=toolbar.querySelector('[aria-label="'+label+'"]');Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype,'value').set.call(control,value);control.dispatchEvent(new Event('input',{bubbles:true}));control.dispatchEvent(new Event('change',{bubbles:true}));await until(()=>expected.test(quick.getHTML()),label+' applied')
 }
 for(const [label,pattern] of [['Quote',/<blockquote>/],['Checklist',/data-type="taskList"/],['Bullets',/<ul[ >]/],['Numbered list',/<ol[ >]/]]){
  await click(toolbar,label);assert.match(quick.getHTML(),pattern);await click(toolbar,label)
 }
 const heading=toolbar.querySelector('select[aria-label="Heading"]');heading.value='2';heading.dispatchEvent(new Event('change',{bubbles:true}));await until(()=>/<h2[ >]/.test(quick.getHTML()),'linked heading applied')
 quick.commands.setContent('<p>தமிழ் <strong>linked</strong></p>');assert.equal(await s.db.entries.count(),beforeUI)

 let confirms=0;window.confirm=()=>{confirms++;return false}
 await click(dlg,'Close dialog');assert.ok(dlg.open);assert.equal(confirms,1)
 const esc=new Event('cancel',{cancelable:true});dlg.dispatchEvent(esc);assert.ok(esc.defaultPrevented);assert.ok(dlg.open);assert.equal(confirms,2)
 window.confirm=()=>true
 console.log('PASS dirty linked modal X/Escape refusal retains draft; explicit Cancel discards')
await submit(dlg,'Cancel');await until(()=>!document.querySelector('dialog[open]'),'dialog canceled')
 assert.equal(await s.db.entries.count(),beforeUI);assert.equal(s.unsaved(),false);assert.equal(s.linkedStickyRows(uiNote.id).length,0)
 console.log('PASS saved-note linked sticky dialog Cancel writes neither note nor sticky')
 dlg=await openDialog();assert.equal(dlg.querySelector('[aria-label="Linked sticky title"]'),null);dlg.querySelector('.sticky-collection-editor').editor.commands.setContent('<h2>Direct linked sticky</h2><p>தமிழ் <strong>linked</strong></p>');await submit(dlg,'Save sticky')
 await until(()=>s.linkedStickyRows(uiNote.id).length===1,'linked commit')
 const uiSticky=s.linkedStickyRows(uiNote.id)[0];assert.equal(s.stickyLinkedNoteId(uiSticky),uiNote.id);assert.equal(s.get(uiNote.id).html,uiNote.html)
 await until(()=>nr.querySelector('[aria-label="Open linked sticky Direct linked sticky"]'),'linked note section update')
 assert.match(nr.querySelector('.notes-linked-destination').textContent,/Linked.*Study.*Notes\.sticky/)
 assert.equal(uiSticky.parentId,stickies.id);assert.equal(s.kids(sameRemote.id).length,0);assert.ok(['yellow','pink','mint','blue','lavender'].includes(uiSticky.color))
 await s.patch(stickies.id,{name:'Revised Stickies'});await until(()=>nr.querySelector('.notes-linked-destination')?.textContent.includes('Revised Stickies.sticky'),'linked path updated on rename')
 await s.patch(stickies.id,{name:'Notes'});await until(()=>nr.querySelector('.notes-linked-destination')?.textContent.includes('Notes.sticky'),'linked path restored')
 console.log('PASS current exact child linked indicator uses actual Sticky destination, rename visible, same names not false links')
 await click(nr,'Open linked sticky Direct linked sticky');assert.equal(m.opened.at(-1),uiSticky.id)
 const exported=await m.prepareNoteExport(s.get(uiNote.id),s.linkedStickyRows(uiNote.id));assert.match(exported.article.textContent,/Sticky Notes/);assert.match(exported.article.textContent,/தமிழ் linked/)
 console.log('PASS saved-note Add explicitly commits one linked sticky; reader/open route and local export preparation include linked text')
 const importedImage={id:'linked-imported-image',name:'original.png',blob:new Blob([Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6D6YAAAAASUVORK5CYII=','base64')],{type:'image/png'})}
 await s.saveAsset(importedImage)
 const importedHtml='<figure><p>Ordinary imported figure</p></figure><figure data-asset="'+importedImage.id+'" data-media="image"></figure>'
 await s.patch(uiSticky.id,{html:importedHtml})
 const loaded=await until(()=>nr.querySelector('.notes-linked-paper img[src^="blob:"]'),'linked local raster preview');assert.ok(loaded)
 assert.match(nr.querySelector('.notes-linked-paper').textContent,/Ordinary imported figure/)
 const visual=await m.prepareNoteExport({...s.get(uiNote.id),html:'<figure><p>Note ordinary figure</p></figure>'},s.linkedStickyRows(uiNote.id))
 assert.match(visual.article.textContent,/Note ordinary figure/);assert.match(visual.article.textContent,/Ordinary imported figure/)
 assert.equal(visual.images,1);assert.equal(visual.nonVisual,0);assert.equal(visual.article.querySelector('img').dataset.exportSource,'data:image/png;base64,'+Buffer.from(await importedImage.blob.arrayBuffer()).toString('base64'))
 await s.patch(uiSticky.id,{html:uiSticky.html})
 console.log('PASS imported ordinary figures retained and linked local image rendered/exported exact bytes')

 await until(()=>sr.querySelector('[aria-label="Open linked note UI saved note"]'),'group note route')
 await click(sr,'Open linked note UI saved note');assert.equal(m.opened.at(-1),uiNote.id)
 console.log('PASS Sticky group Open Note route')
 await click(sr,'Edit sticky: Direct linked sticky');await click(sr,'Choose linked note')
 const folderTree=()=>sr.querySelector('[role=tree][aria-label="Saved note tree"]'),treeItem=id=>folderTree()?.querySelector('[data-tree-id='+JSON.stringify(id)+']'),noteLeaf=id=>folderTree()?.querySelector('[data-note-id='+JSON.stringify(id)+']')
 const rowClick=el=>el.querySelector(':scope > .saved-note-tree-row').click()
 const treePath=el=>{const names=[];while(el){names.unshift(el.getAttribute('aria-label'));el=el.parentElement?.closest('[role=treeitem]')}return names}
 const externalBranch=await until(()=>treeItem(outside.id),'root Other notes branch');assert.equal(externalBranch.getAttribute('aria-expanded'),'false');externalBranch.focus();externalBranch.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true,cancelable:true}));await until(()=>noteLeaf(external.id),'external saved note leaf')
 assert.deepEqual(treePath(noteLeaf(external.id)),['Desktop','Other notes.notes','Same title']);noteLeaf(external.id).focus();noteLeaf(external.id).dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));await until(()=>noteLeaf(external.id)?.getAttribute('aria-selected')==='true','explicit linked leaf selected')
 assert.equal(s.stickyLinkedNoteId(s.get(uiSticky.id)),uiNote.id,'selection does not autosave');await submit(sr,'Save sticky')
 await until(()=>s.stickyLinkedNoteId(s.get(uiSticky.id))===external.id&&!s.unsaved(),'relinked and recovery cleaned')
 assert.equal(s.linkedStickyRows(uiNote.id).length,0)
 await until(()=>nr.querySelector('.notes-linked-heading h2')?.textContent.includes('(0)'),'old note removes relinked sticky')
 await click(sr,'Edit sticky: Direct linked sticky');await click(sr,'Choose linked note')
 await click(sr,'No linked note');await submit(sr,'Save sticky');await until(()=>s.stickyLinkedNoteId(s.get(uiSticky.id))===undefined&&!s.unsaved(),'detached')
 assert.equal(s.get(uiSticky.id).html,'<h2>Direct linked sticky</h2><p>தமிழ் <strong>linked</strong></p>')
 console.log('PASS optional Sticky editor relink/detach updates old note live and retains standalone text')
 // Same title in two local Notes files and remote file; display paths and immutable IDs.
 const remoteFolder=s.fresh('folder','','Remote Subject'),remoteFile=s.fresh('notes',remoteFolder.id,'Remote Lessons'),remoteNote={...s.fresh('note',remoteFile.id,'Same topic title'),html:'<p>remote</p>'}
 const localFile=s.fresh('notes',root.id,'Local Lessons B'),localOne={...s.fresh('note',notes.id,'Same topic title'),html:'<p>local A</p>'},localTwo={...s.fresh('note',localFile.id,'Same topic title'),html:'<p>local B</p>'}
 const deep=s.fresh('folder',remoteFolder.id,'உள்ளுறை'),deepFile=s.fresh('notes',deep.id,'தமிழ் பாடங்கள்'),tamilNote=s.fresh('note',deepFile.id,'தமிழ் நினைவகம்'),trashedFolder={...s.fresh('folder','','Trash folder'),trash:Date.now()},hiddenFile=s.fresh('notes',trashedFolder.id,'Hidden'),hiddenNote=s.fresh('note',hiddenFile.id,'தமிழ் நினைவகம்')
 await s.put(remoteFolder,remoteFile,remoteNote,localFile,localOne,localTwo,deep,deepFile,tamilNote,trashedFolder,hiddenFile,hiddenNote)
 await click(sr,'Edit sticky: Direct linked sticky');await click(sr,'Choose linked note')
 if(sr.querySelector('[aria-label="Open find saved notes"]'))await click(sr,'Open find saved notes');await until(()=>sr.querySelector('input[aria-label="Find saved notes"]'),'expanded note search');await input(sr.querySelector('[aria-label="Find saved notes"]'),'Desktop / Remote Subject › உள்ளுறை / தமிழ் பாடங்கள்.notes / தமிழ் நினைவகம்');await until(()=>noteLeaf(tamilNote.id),'Tamil nested path search');assert.deepEqual(treePath(noteLeaf(tamilNote.id)),['Desktop','Remote Subject','உள்ளுறை','தமிழ் பாடங்கள்.notes','தமிழ் நினைவகம்']);assert.equal(noteLeaf(hiddenNote.id),null);assert.equal(noteLeaf(tamilNote.id).getAttribute('aria-selected'),'false')
 await input(sr.querySelector('[aria-label="Find saved notes"]'),'Same topic title')
 const exactTree=await until(()=>[remoteNote.id,localOne.id,localTwo.id].every(id=>noteLeaf(id))&&folderTree(),'three same-title tree leaves')
 const leaves=[...exactTree.querySelectorAll('[data-note-id]')];assert.equal(leaves.length,3);assert.ok(leaves.every(n=>n.getAttribute('aria-selected')==='false'),'search never auto-links')
 assert.deepEqual(treePath(noteLeaf(localOne.id)),['Desktop','Study','Notes.notes','Same topic title'])
 assert.deepEqual(treePath(noteLeaf(localTwo.id)),['Desktop','Study','Local Lessons B.notes','Same topic title'])
 assert.deepEqual(treePath(noteLeaf(remoteNote.id)),['Desktop','Remote Subject','Remote Lessons.notes','Same topic title'])
 rowClick(noteLeaf(localTwo.id));await submit(sr,'Save sticky');await until(()=>s.stickyLinkedNoteId(s.get(uiSticky.id))===localTwo.id&&!s.unsaved(),'exact selection and recovery cleaned')
 await s.patch(localFile.id,{name:'Renamed B'});await s.transfer([localFile.id],remoteFolder.id)
 await click(sr,'Edit sticky: Direct linked sticky');await click(sr,'Choose linked note')
 await until(()=>noteLeaf(localTwo.id)&&treePath(noteLeaf(localTwo.id)).join(' | ')==='Desktop | Remote Subject | Renamed B.notes | Same topic title','renamed and moved tree');assert.equal(noteLeaf(localTwo.id).getAttribute('aria-selected'),'true')
 await click(sr,'No linked note');await submit(sr,'Save sticky');await until(()=>s.stickyLinkedNoteId(s.get(uiSticky.id))===undefined&&!s.unsaved(),'explicit detach and recovery cleaned')
 console.log('PASS same-title exact tree hierarchy, extension names, rename/move stable link, standalone detach')

 await click(nr,'All notes');await click(nr,'New note')
 async function queueUi(name){
  const addQueued=nr.querySelector('button[aria-label="Add sticky (queued linked draft)"]');assert.equal(addQueued.textContent.trim(),'Add sticky')
 assert.ok(addQueued.getAttribute('aria-label').startsWith(addQueued.textContent.trim()),'Voice access must match queued Add sticky caption')
 await click(nr,'Add sticky (queued linked draft)')
  const form=await until(()=>nr.querySelector('[aria-label="Queue linked sticky"]'),'queue editor')
  assert.deepEqual([...form.querySelectorAll('select')].map(x=>x.getAttribute('aria-label')),['Heading']);assert.equal(form.querySelector('[aria-label="Queued sticky title"]'),null);assertCompactToolbar(form,{linked:true})
  const ed=await until(()=>form.querySelector('.sticky-collection-editor')?.editor,'queued body')
  ed.commands.setContent('<h2>'+name+'</h2><p>தமிழ் queued content</p>');await click(form,'Queue sticky')
  await until(()=>!nr.querySelector('[aria-label="Queue linked sticky"]'),'queue closed')
 }
 const oldCount=await s.db.entries.count()
 await input(await until(()=>nr.querySelector('[aria-label="Note title"]'),'new note title'),'Canceled note')
 const noteEd=await until(()=>nr.querySelector('.editor.tiptap')?.editor,'draft note editor')
 noteEd.commands.setContent('<p>தமிழ் preview draft</p>',{emitUpdate:true})
 nr.querySelector('.editor-surface').dispatchEvent(new CustomEvent('insert-study-file',{detail:new File([png],'preview.png',{type:'image/png'})}))
 await until(()=>noteEd.getHTML().includes('preview.png'),'staged image');assert.equal((await s.db.assets.toArray()).filter(x=>x.name==='preview.png').length,0)
 await click(nr,'Preview draft');const image=await until(()=>nr.querySelector('[aria-label="Note draft preview"] img[src^="blob:"]'),'staged preview image')
 await exact(png,blobs.get(image.src));assert.equal((await s.db.assets.toArray()).filter(x=>x.name==='preview.png').length,0)
 await click(nr,'Edit draft');assert.match(noteEd.getHTML(),/தமிழ் preview draft/)
 console.log('PASS draft preview renders staged WebP and returns to original editor without persistent writes')
 await queueUi('Canceled sticky')
 assert.equal(await s.db.entries.count(),oldCount);assert.ok(s.unsaved());await click(nr,'Cancel note editing')
 await until(()=>!nr.querySelector('.notes-edit'),'discard all');assert.equal(await s.db.entries.count(),oldCount);assert.equal(s.unsaved(),false)
 await click(nr,'New note');await input(await until(()=>nr.querySelector('[aria-label="Note title"]'),'new note title'),'Queued note')
 await queueUi('Queued sticky one');await queueUi('Queued sticky two')
 await until(()=>{const b=nr.querySelector('[aria-label="Save note"]');return b&&!b.disabled},'note save ready')
 const originalAdd=s.db.entries.bulkAdd.bind(s.db.entries);s.db.entries.bulkAdd=()=>Promise.reject(new Error('synthetic queued sticky failure'))
 try{await click(nr,'Save note');await until(()=>nr.querySelector('[role="alert"]')?.textContent.includes('synthetic queued sticky failure'),'failed save')}finally{s.db.entries.bulkAdd=originalAdd}
 assert.equal(await s.db.entries.count(),oldCount);assert.ok(s.unsaved());assert.equal(nr.querySelectorAll('.notes-linked-paper').length,2)
 await click(nr,'Save note');const qn=await until(()=>s.kids(notes.id).find(x=>x.name==='Queued note'),'committed note')
 await until(()=>s.linkedStickyRows(qn.id).length===2,'both queued saved')
 assert.equal(await s.db.entries.count(),oldCount+3);assert.equal(s.unsaved(),false)
 const exportedQueued=await m.prepareNoteExport(qn,s.linkedStickyRows(qn.id));assert.match(exportedQueued.article.textContent,/தமிழ் queued content/)
 // Multiple collection roots have valid original hierarchy on duplicate.
 const copiedQueued=await s.transfer([root.id],'',true),qnc=copiedQueued.find(x=>x.name==='Queued note');assert.equal(copiedQueued.filter(x=>s.stickyLinkedNoteId(x)===qnc.id).length,2)
 console.log('PASS queued note UI Cancel zero writes; injected final bulk failure rolls back note and two stickies; retry saves all, copy remaps and export includes linked text')
 // Existing note+new image+queued sticky must roll back together.
 const expected=s.get(qn.id),img={id:'queued-image-fixture',name:'pixel.png',blob:new Blob([Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6D6YAAAAASUVORK5CYII=','base64')],{type:'image/png'})}
 const edit={...expected,html:'<p>Edited note with image</p><figure data-asset="'+img.id+'" data-media="image"></figure>'},third=newSticky('Queued sticky three',qn.id)
 const oldBulk=s.db.entries.bulkAdd.bind(s.db.entries);s.db.entries.bulkAdd=()=>Promise.reject(new Error('synthetic edit failure'))
 try{await assert.rejects(s.saveCollectionItemManual(edit,[img],expected,[third]),/synthetic edit failure/)}finally{s.db.entries.bulkAdd=oldBulk}
 assert.equal(s.get(qn.id),expected);assert.deepEqual(await s.db.entries.get(qn.id),expected);assert.equal(await s.db.assets.get(img.id),undefined);assert.equal(await s.db.entries.get(third.id),undefined)
 await s.saveCollectionItemManual(edit,[img],expected,[third]);assert.equal(s.linkedStickyRows(qn.id).length,3);assert.deepEqual(new Uint8Array(await (await s.db.assets.get(img.id)).blob.arrayBuffer()),new Uint8Array(await img.blob.arrayBuffer()))
 console.log('PASS editing saved note + staged exact PNG + queued sticky atomic rollback and retry')

 unmount()
 // Actual mounted reader with no matching destination: title optional, save creates one companion.
 const noMatch=s.fresh('notes','','தமிழ் no companion'),noNote={...s.fresh('note',noMatch.id,'No companion note'),html:'<p>Saved exact</p>'}
 await s.put(noMatch,noNote)
 const noMount=m.mount(noMatch.id,stickies.id),noReader=await until(()=>document.querySelector('[data-owner="'+noMatch.id+'"]'),'fresh reader')
 await click(noReader,'Open note No companion note')
 const noModal=()=>document.querySelector('dialog[open][aria-label="Add linked sticky"]')
 const openNoMatch=async text=>{await click(noReader,'Add sticky (linked to this note)');const d=await until(noModal,'new dialog');const ed=await until(()=>d.querySelector('.sticky-collection-editor')?.editor,'new text editor');ed.commands.setContent('<p>'+text+'</p>');assert.equal(d.querySelector('[aria-label="Linked sticky title"]'),null);assert.deepEqual([...d.querySelectorAll('select')].map(x=>x.getAttribute('aria-label')),['Heading']);return d}
 const beforeNoMatch=await s.db.entries.count()
 let simple=await openNoMatch('தமிழ் canceled content');await submit(simple,'Cancel');await until(()=>!noModal(),'new modal canceled');assert.equal(await s.db.entries.count(),beforeNoMatch)
 simple=await openNoMatch('தமிழ் new content');await submit(simple,'Save sticky');await until(()=>!noModal(),'new modal saved')
 const savedNoMatch=s.linkedStickyRows(noNote.id)[0],newFile=s.get(savedNoMatch.parentId)
 assert.equal(newFile.name,'தமிழ் no companion.sticky');assert.equal(await s.db.entries.count(),beforeNoMatch+2);assert.equal(savedNoMatch.name,'தமிழ் new content')
 simple=await openNoMatch('Next linked');await submit(simple,'Save sticky');await until(()=>!noModal(),'second modal saved');assert.equal(await s.db.entries.count(),beforeNoMatch+3);assert.equal(s.linkedStickyRows(noNote.id).length,2);assert.ok(s.linkedStickyRows(noNote.id).every(x=>x.parentId===newFile.id))
 noMount();console.log('PASS mounted real simplified reader no matching file: Cancel zero writes, blank optional title saves automatically, Tamil exact, second Save reuses companion')
 // Existing JSON/Parquet/SDESK carry marker without codec/schema changes.
 const backup=await s.makeBackup(),parquet=await m.decodeParquet(new Blob([m.encodeParquet(backup)]))
 assert.equal(parquet.entries.find(x=>x.id===local.id).trick,s.stickyNoteMarker(note.id))
 const frozen=await s.freezePortableSnapshot(),source=await m.sourceFromFrozenIdb(frozen.connection,frozen.check),writer={chunks:[],write(x){this.chunks.push(new Uint8Array(x))},close(){},abort(){this.chunks=[]}}
 try{await m.exportSdesk(source,writer)}finally{frozen.release()}
 const stage=new m.IdbSdeskStage({htmlRefs:()=>[],enforceQuota:false})
 try{await m.importSdesk(new Blob(writer.chunks),stage);const rows=[];for await(const row of stage.rows('entries'))rows.push(row);assert.equal(rows.find(x=>x.id===local.id).trick,s.stickyNoteMarker(note.id));assert.equal(rows.find(x=>x.id===cl.id).trick,s.stickyNoteMarker(cn.id))}finally{await stage.dispose()}
 await s.patch(local.id,{trick:undefined})
 const restore=await s.readBackup(new File([JSON.stringify(backup)],'linked.json',{type:'application/json'}));await restore.restore()
 assert.equal((await s.db.entries.get(local.id)).trick,s.stickyNoteMarker(note.id));assert.equal((await s.db.entries.get(cl.id)).trick,s.stickyNoteMarker(cn.id));assert.equal((await s.db.entries.toArray()).filter(x=>s.stickyLinkedNoteId(x)===qn.id).length,3)
 console.log('PASS unchanged JSON/Parquet/raw SDESK preserve orphan and remapped associations; actual JSON restore')
 s.db.close()
}finally{await rm(bundleDir,{recursive:true,force:true});dom.window.close()}
