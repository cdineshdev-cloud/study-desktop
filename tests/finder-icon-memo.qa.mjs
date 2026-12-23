/** Actual production React Finder, disposable fake IndexedDB. Count only Icon
 * function calls; never defer semantic tiles or assert a synthetic timing SLA. */
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {readFile} from 'node:fs/promises'
import {resolve,dirname,join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {build} from 'esbuild'
const qa=process.argv[2];if(!qa)throw Error('Pass absolute test-only node_modules')
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..'),req=createRequire(join(resolve(qa),'..','package.json')),require=createRequire(join(root,'package.json'))
const {JSDOM,VirtualConsole}=req('jsdom'),fake=req('fake-indexeddb')
const dom=new JSDOM('<!doctype html><html><body><div id="root"></div><div id="warning" hidden></div><div id="toast" hidden></div></body></html>',{url:'https://qa-study-desktop.invalid/',pretendToBeVisual:true,virtualConsole:new VirtualConsole()})
const set=(k,v)=>Object.defineProperty(globalThis,k,{value:v,writable:true,configurable:true})
for(const k of ['window','document','navigator','localStorage','location'])set(k,k==='window'?dom.window:dom.window[k])
for(const k of ['HTMLElement','HTMLInputElement','HTMLSelectElement','Element','Text','Node','DOMParser','XMLSerializer','MutationObserver','CustomEvent','Event','MouseEvent','KeyboardEvent','Range','Selection','FormData','DOMRect','HTMLDialogElement'])set(k,dom.window[k])
for(const k of ['getSelection','getComputedStyle','requestAnimationFrame','cancelAnimationFrame'])set(k,dom.window[k].bind(dom.window))
for(const k of ['indexedDB','IDBKeyRange','IDBCursor','IDBDatabase','IDBIndex','IDBObjectStore','IDBRequest','IDBTransaction','IDBOpenDBRequest'])set(k,fake[k])
Object.defineProperty(navigator,'locks',{value:{request:(_name,_opts,fn)=>Promise.resolve(fn({name:_name}))}})
const media=()=>({matches:false,addEventListener(){},removeEventListener(){},addListener(){},removeEventListener(){}})
set('matchMedia',media);dom.window.matchMedia=media;set('CSS',{escape:s=>s})
set('innerWidth',1280);set('innerHeight',800);dom.window.HTMLElement.prototype.scrollIntoView=function(){};dom.window.HTMLElement.prototype.scrollTo=function(){}
set('__studyFinderIconRenders',0)
const harness=`import React from 'react';import{createRoot}from'react-dom/client';import{flushSync}from'react-dom';import Finder from './src/desktop/finder';import{init,put,db}from'./src/storage/store';export * from './src/storage/store';export async function start(){await init();const entries=Array.from({length:144},(_,i)=>({id:'folder-'+String(i).padStart(3,'0'),parentId:'',type:'folder' as const,name:'Folder '+i,order:i,slot:i,updated:i}));await put(...entries);const host=document.getElementById('root')!,root=createRoot(host);flushSync(()=>root.render(<Finder id="" desktop onOpen={()=>{}} onNavigate={()=>{}}/>));return{entries,stop:()=>{flushSync(()=>root.unmount());db.close()}}}`
const bundle=await build({stdin:{contents:harness,resolveDir:root,loader:'tsx',sourcefile:'qa-finder-icon.tsx'},platform:'node',format:'cjs',bundle:true,write:false,jsx:'automatic',logLevel:'error',define:{'process.env.NODE_ENV':'"production"'},plugins:[{name:'icon-render-counter',setup(b){b.onLoad({filter:/[\\/]src[\\/]shared[\\/]common\.tsx$/},async args=>{const original=await readFile(args.path,'utf8'),needle='export function Icon({x}:{x:Entry}){';assert.ok(original.includes(needle),'Icon instrumentation no longer matches');return{contents:original.replace(needle,needle+'(globalThis as any).__studyFinderIconRenders++;'),loader:'tsx',resolveDir:dirname(args.path)}})}}]})
const module={exports:{}}
new Function('require','module','exports','__filename','__dirname',bundle.outputFiles[0].text)(require,module,module.exports,join(root,'qa-finder-icon.cjs'),root)
const api=module.exports,fixture=await api.start()
const until=async(fn,label)=>{const end=performance.now()+5000;while(performance.now()<end){const v=fn();if(v)return v;await new Promise(r=>setTimeout(r,10))}throw Error('Timed out: '+label)}
const items=()=>[...document.querySelectorAll('.finder-item')],tile=id=>document.querySelector('[data-file-id="'+id+'"] .file-tile')
const ids=()=>items().map(x=>x.dataset.fileId),slots=()=>items().map(x=>[x.dataset.fileId,x.style.gridColumnStart,x.style.gridRowStart])
const icon=id=>tile(id).querySelector('.fileicon'),key=(el,key,extra={})=>el.dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true,...extra}))
try{
 await until(()=>items().length===144,'all 144 tiles')
 const expected=fixture.entries.map(x=>x.id),first=expected[0],last=expected.at(-1),geometry=slots(),nodes=items()
 assert.deepEqual(ids(),expected);assert.equal(document.querySelectorAll('.file-tile svg.fileicon-art').length,144)
 assert.equal(document.querySelectorAll('.file-tile[tabindex="0"]').length,1)
 assert.equal(globalThis.__studyFinderIconRenders,144,'Each artwork should render once across the cold initial Finder layout passes')
 console.log('PASS 144 complete semantic tiles and icon artwork, one roving focus target, exactly 144 cold icon renders')
 tile(first).focus();key(tile(first),'Shift');key(tile(first),'End',{shiftKey:true})
 await until(()=>document.activeElement===tile(last)&&[...document.querySelectorAll('.file-tile[aria-pressed=true]')].length===144,'range focus selection')
 assert.deepEqual(ids(),expected);assert.deepEqual(slots(),geometry);assert.ok(items().every((el,i)=>el===nodes[i]))
 assert.equal(globalThis.__studyFinderIconRenders,144,'selection and keyboard navigation must not repaint unchanged icon art')
 const data=new Map(),drag=new Event('dragstart',{bubbles:true,cancelable:true});Object.defineProperty(drag,'dataTransfer',{value:{setData:(k,v)=>data.set(k,v),effectAllowed:''}})
 tile(last).dispatchEvent(drag)
 assert.deepEqual(JSON.parse(data.get('application/x-study-desktop-entries')),expected,'drag exact ordered selection')
 tile(last).dispatchEvent(new Event('dragend',{bubbles:true}))
 assert.deepEqual(slots(),geometry);assert.ok(items().every((el,i)=>el===nodes[i]))
 console.log('PASS exact keyboard End/Shift range, DOM identity, slot geometry and drag payload')
 const source=api.get(first);await api.put({...source,name:'தமிழ் renamed',color:'-70',symbol:'📚',star:true})
 await until(()=>tile(first)?.getAttribute('aria-label')==='தமிழ் renamed — Folder'&&icon(first)?.querySelector('b')?.textContent==='📚','updated artwork')
 assert.match(icon(first).querySelector('svg.fileicon-art').getAttribute('style'),/hue-rotate\(-70deg\)/);assert.ok(icon(first).querySelector('.fav'))
 assert.equal(icon(first).dataset.iconKind,'folder');assert.deepEqual(slots(),geometry);assert.equal(globalThis.__studyFinderIconRenders,145,'only changed artwork should rerender')
 const edited=api.get(first);await api.put({...edited,color:'0',symbol:'',star:false})
 await until(()=>!icon(first).querySelector('b')&&!icon(first).querySelector('.fav')&&!icon(first).querySelector('svg.fileicon-art').getAttribute('style'),'cleared artwork')
 assert.ok(items().every((el,i)=>el===nodes[i]));assert.equal(globalThis.__studyFinderIconRenders,146)
 await assert.rejects(api.put({...api.get(first),type:'notes'}),/entry type cannot be changed/i)
 const another={...api.get(first),id:'fresh-note',type:'notes',name:'New note',order:0,slot:0,symbol:'',star:false}
 await api.put({...api.get(first),trash:Date.now()},another)
 await until(()=>!tile(first)&&tile(another.id),'new typed icon')
 assert.equal(icon(another.id).dataset.iconKind,'note');assert.equal(items().length,144);assert.equal(globalThis.__studyFinderIconRenders,147)
 assert.equal((await api.db.entries.get(another.id)).type,'notes')
 console.log('PASS rename, mutable icon metadata, removal, replacement file type and exact durable type')
}finally{fixture.stop();dom.window.close()}
