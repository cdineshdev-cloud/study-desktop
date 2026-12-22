/** Focused read-only Rich rendering and truthful preview status regression. Synthetic JSDOM + stalled-worker adapter. */
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {mkdtemp,rm,symlink} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {resolve,join,dirname} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {build} from 'esbuild'
const qa=process.argv[2];if(!qa)throw Error('Pass QA dependency directory')
const req=createRequire(join(resolve(qa),'..','package.json')),{JSDOM}=req('jsdom'),fake=req('fake-indexeddb')
const dom=new JSDOM('<!doctype html><body><div id="rich-root"></div><div id="flow-root"></div></body>',{url:'https://study-rich-test.invalid/',pretendToBeVisual:true})
const set=(k,v)=>Object.defineProperty(globalThis,k,{value:v,writable:true,configurable:true})
for(const k of ['window','document','navigator','localStorage','location','HTMLElement','Element','Node','DOMParser','XMLSerializer','MutationObserver','Event'])set(k,k==='window'?dom.window:dom.window[k])
for(const k of ['indexedDB','IDBKeyRange','IDBCursor','IDBDatabase','IDBIndex','IDBObjectStore','IDBRequest','IDBTransaction','IDBOpenDBRequest'])set(k,fake[k])
let workersStarted=0,workersTerminated=0
set('Worker',class {constructor(){workersStarted++}postMessage(){}terminate(){workersTerminated++}})
const realTimeout=globalThis.setTimeout
set('setTimeout',(f,ms,...args)=>realTimeout(f,ms===20_000?20:ms,...args))
const sleep=ms=>new Promise(ok=>realTimeout(ok,ms)),until=async(fn,label)=>{for(let i=0;i<240;i++){const x=fn();if(x)return x;await sleep(25)}throw Error('Timed out: '+label)}
const temp=await mkdtemp(join(tmpdir(),'study-rich-flow-')),checkout=resolve(dirname(fileURLToPath(import.meta.url)),'..'),target=join(temp,'test.mjs')
const cases=[]
async function test(name,fn){try{await fn();cases.push({name,status:'PASS'});console.log('PASS '+name)}catch(e){cases.push({name,status:'FAIL',error:e.message});console.log('FAIL '+name+' '+e.message)}}
try{
 await symlink(join(checkout,'node_modules'),join(temp,'node_modules'),'dir')
 await build({stdin:{contents:`import React from 'react';import{createRoot}from'react-dom/client';import{Rich}from'./src/shared/common';import{useMermaidPreview}from'./src/features/flowcharts/mermaid-preview';export{validateDiagramSource}from'./src/features/flowcharts/mermaid-policy';
 const root=createRoot(document.getElementById('rich-root')!),flow=createRoot(document.getElementById('flow-root')!);export function renderRich(html:string){root.render(<Rich html={html}/>)}function Preview({source}:{source:string}){const{preview}=useMermaidPreview(source);return <p data-state={preview.state}>{preview.state==='error'?preview.error:preview.state}</p>}export function renderPreview(source:string){flow.render(<Preview source={source}/>)}export function close(){root.unmount();flow.unmount()}`,resolveDir:checkout,loader:'tsx',sourcefile:'rich-flow-qa.tsx'},platform:'node',format:'esm',bundle:true,outfile:target,jsx:'automatic',logLevel:'error'})
 const m=await import(pathToFileURL(target).href)
 await test('Unmarked imported figures preserve explanatory Tamil text; marked attachment links are still reconstructed safely',async()=>{
  m.renderRich('<figure><p><strong>தமிழ் விளக்கம்</strong> explanatory text</p></figure><figure data-src="https://example.invalid/file" data-media="file"></figure><a href="javascript:alert(1)" onclick="alert(1)">safe visible text</a><script>alert(1)</script>')
  const root=await until(()=>document.querySelector('#rich-root .rich')?.querySelector('a[href="https://example.invalid/file"]')?.closest('.rich'),'actual media link')
  assert.equal(root.querySelector('figure:not([data-src])').textContent,'தமிழ் விளக்கம் explanatory text')
  assert.equal(root.querySelector('figure:not([data-src]) strong').textContent,'தமிழ் விளக்கம்')
  assert.equal(root.querySelector('figure[data-src] a').rel,'noopener noreferrer')
  assert.equal(root.querySelector('script'),null);assert.equal(root.querySelector('[onclick]'),null);assert.equal(root.querySelector('a[href^="javascript:"]'),null)
  assert.ok(root.textContent.includes('safe visible text'))
 })
 await test('Over-limit source validation never claims a buffer was persisted',async()=>{
  const reason=m.validateDiagramSource('x'.repeat(32001));assert.match(reason,/32,000/);assert.doesNotMatch(reason,/\bsaved\b/i);assert.match(reason,/source.*(unchanged|retained)/i)
 })
 await test('Stalled Mermaid worker times out, terminates and reports source retained without claiming a save',async()=>{
  m.renderPreview('flowchart LR\n A-->B')
  const failure=await until(()=>document.querySelector('#flow-root [data-state=error]'),'worker timeout')
  assert.match(failure.textContent,/time limit/);assert.doesNotMatch(failure.textContent,/\bsaved\b/i);assert.match(failure.textContent,/source.*(unchanged|retained)/i)
  assert.equal(workersStarted,1);assert.equal(workersTerminated,1)
 })
 m.close()
}finally{console.log(JSON.stringify({cases,workersStarted,workersTerminated},null,2));dom.window.close();set('setTimeout',realTimeout);await rm(temp,{recursive:true,force:true});process.exitCode=cases.length!==3||cases.some(x=>x.status!=='PASS')?1:0;process.exit(process.exitCode)}
