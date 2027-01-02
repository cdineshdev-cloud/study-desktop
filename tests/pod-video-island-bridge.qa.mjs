/** Mount actual Study host Pod window with a synthetic cross-origin frame.
 * No remote media/network; geometry and document visibility are controlled. */
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {build} from 'esbuild'
const deps=process.argv[2]
if(!deps)throw Error('Pass absolute QA node_modules')
const require=createRequire(join(resolve(deps),'..','package.json'))
const {JSDOM}=require('jsdom')
const parent='https://study-desktop-dc.vercel.app',pod='https://dc-podcast-streaming-app-hygu.vercel.app'
const dom=new JSDOM('<main id="root"></main>',{url:parent+'/',pretendToBeVisual:true})
const set=(key,value)=>Object.defineProperty(globalThis,key,{configurable:true,writable:true,value})
for(const key of ['window','document','navigator','HTMLElement','Element','HTMLIFrameElement','Node','Event','MessageEvent','DOMRect'])set(key,key==='window'?dom.window:dom.window[key])
set('innerWidth',1280);set('innerHeight',800)
let visibility='visible',width=620,height=480
Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>visibility})
dom.window.HTMLIFrameElement.prototype.getBoundingClientRect=()=>new DOMRect(100,100,width,height)
let resize,intersection
set('ResizeObserver',class{constructor(callback){resize=callback}observe(){}disconnect(){}})
set('IntersectionObserver',class{constructor(callback){intersection=callback}observe(){}disconnect(){}})
const dir=await mkdtemp(join(tmpdir(),'study-visible-pod-'))
let app,root
const assertNoVideo=()=>assert.notEqual(app.getPodPlayback()?.source,'youtube')
const wait=()=>new Promise(ok=>setTimeout(ok,0))
const audio={type:'study-desktop-pod-state',v:1,playing:true,loading:false,failed:false,hasTrack:true,title:'Synthetic Pod audio',canPrevious:true,canNext:true,canSeek:true,elapsedSeconds:5,durationSeconds:50}
const video={...audio,type:'study-desktop-pod-video-state',title:'Synthetic visible video',rate:1,rates:[.5,1,1.5,2],playbackEpoch:7}
try{
 const out=join(dir,'app.mjs')
 await build({stdin:{contents:`
 import React from 'react';import {createRoot} from 'react-dom/client';import {flushSync} from 'react-dom';
 import PodWindow,{readPodMessage} from './src/desktop/pod-window';export {readPodMessage};export * from './src/desktop/pod-playback';
 export const create=()=>createRoot(document.getElementById('root'));
 export const render=(root,active)=>flushSync(()=>root.render(React.createElement('section',{hidden:!active},React.createElement(PodWindow,{active}))));
 export const unmount=root=>flushSync(()=>root.unmount());`,resolveDir:process.cwd(),loader:'tsx'},bundle:true,format:'esm',platform:'node',jsx:'automatic',outfile:out,logLevel:'error'})
 app=await import(pathToFileURL(out));root=app.create();app.render(root,true);await wait()
 const frame=document.querySelector('iframe'),source=frame.contentWindow,commands=[]
 assert.equal(frame.getAttribute('src'),pod+'/embed/study-desktop')
 assert.match(frame.getAttribute('allow'),/autoplay 'none'/)
 const emit=(data,origin=pod,from=source)=>window.dispatchEvent(new MessageEvent('message',{data,origin,source:from}))
 source.postMessage=(data,origin)=>commands.push({data,origin})
 frame.dispatchEvent(new Event('load'));emit({type:'study-desktop-pod-ready',v:1});await wait()
 assert.equal(document.querySelector('.pod-system-window').dataset.connected,'true')
 for(const bad of [{...video,rate:Infinity},{...video,rates:[1,1]},{...video,rates:[NaN]},{...video,rates:Array(17).fill(1)},{...video,url:'https://invalid.example'},{...video,hasTrack:false},{...video,v:2},{...video,playbackEpoch:0},{...video,playbackEpoch:4294967296},{...video,playbackEpoch:1.5},{...video,playbackEpoch:undefined}]){
  assert.equal(app.readPodMessage({data:bad,origin:pod,source},source),null)
 }
 emit(video,'https://invalid.example');emit(video,pod,window);assert.equal(app.getPodPlayback(),null)
 emit(video);assert.equal(app.getPodPlayback()?.source,'youtube')
 app.sendPodCommand({action:'pause'},'youtube',7);app.sendPodCommand({action:'seek',seconds:12},'youtube',7)
 assert.deepEqual(commands.slice(-2),[{data:{type:'study-desktop-pod-video-command',v:1,playbackEpoch:7,action:'pause'},origin:pod},{data:{type:'study-desktop-pod-video-command',v:1,playbackEpoch:7,action:'seek',seconds:12},origin:pod}])
 console.log('PASS visible video exact schema and bounded command roundtrip; foreign/extra/malformed refused')
 // A new visible video with identical title/time still invalidates old controls.
 emit({...video,playbackEpoch:8});assert.equal(app.getPodPlayback()?.playbackEpoch,8)
 const staleCount=commands.length;assert.equal(app.sendPodCommand({action:'play'},'youtube',7),false);assert.equal(commands.length,staleCount)
 app.render(root,false);assertNoVideo();assert.equal(document.querySelector('iframe'),frame)
 assert.deepEqual(commands.at(-1),{data:{type:'study-desktop-pod-video-command',v:1,playbackEpoch:8,action:'pause'},origin:pod})
 emit(video);assertNoVideo();const hiddenCommands=commands.length
 assert.equal(app.sendPodCommand({action:'play'},'youtube',7),false);assert.equal(commands.length,hiddenCommands)
 emit(audio);assert.equal(app.getPodPlayback()?.title,audio.title);assert.equal(app.getPodPlayback()?.source,undefined)
 assert.equal(app.sendPodCommand({action:'pause'},'youtube',7),false)
 assert.equal(app.sendPodCommand({action:'pause'},'audio'),true)
 assert.deepEqual(commands.at(-1),{data:{type:'study-desktop-pod-command',v:1,action:'pause'},origin:pod})
 console.log('PASS minimized video cleared/refused; same iframe and original audio controls remain')
 app.render(root,true);emit(video);assert.equal(app.getPodPlayback()?.source,'youtube')
 visibility='hidden';document.dispatchEvent(new Event('visibilitychange'));assertNoVideo();emit(video);assertNoVideo()
 emit(audio);assert.equal(app.getPodPlayback()?.title,audio.title)
 visibility='visible';document.dispatchEvent(new Event('visibilitychange'));emit(video);assert.equal(app.getPodPlayback()?.source,'youtube')
 width=180;resize();assertNoVideo();emit(video);assertNoVideo()
 width=620;emit(video);assert.equal(app.getPodPlayback()?.source,'youtube')
 intersection([{intersectionRatio:.3}]);assertNoVideo();emit(video);assertNoVideo()
 intersection([{intersectionRatio:.8}]);emit(video);assert.equal(app.getPodPlayback()?.source,'youtube')
 window.dispatchEvent(new Event('pagehide'));assertNoVideo();emit(video);assertNoVideo()
 window.dispatchEvent(new Event('pageshow'));emit(video);assert.equal(app.getPodPlayback()?.source,'youtube')
 console.log('PASS document hide, frame resize, intersection and pagehide clear video independently of audio')
 app.unmount(root);root=null;assert.equal(app.getPodPlayback(),null);assert.equal(app.sendPodCommand({action:'play'},'audio'),false)
 console.log('PASS cleanup releases frame and commands')
}finally{
 if(root)app?.unmount(root)
 dom.window.close();await rm(dir,{recursive:true,force:true})
}
