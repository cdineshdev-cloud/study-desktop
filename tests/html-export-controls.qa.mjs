/** UI-only StrictMode lifecycle check. The injected exporter here is a test
 * seam to count starts/cancellation; native html-export-ui.mjs separately
 * verifies the real saved HTML files, not this fixture transport. */
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {resolve,join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {build} from 'esbuild'
const qaDeps=process.argv[2];if(!qaDeps)throw Error('Pass absolute test-only node_modules')
const req=createRequire(join(resolve(qaDeps),'..','package.json')),{JSDOM}=req('jsdom')
const dom=new JSDOM('<!doctype html><body><div id="root"></div>',{pretendToBeVisual:true,url:'https://html-controls-qa.invalid'})
for(const [k,v] of Object.entries({window:dom.window,document:dom.window.document,navigator:dom.window.navigator,HTMLElement:dom.window.HTMLElement,Node:dom.window.Node,MouseEvent:dom.window.MouseEvent}))Object.defineProperty(globalThis,k,{value:v,configurable:true,writable:true})
globalThis.IS_REACT_ACT_ENVIRONMENT=true
globalThis.__htmlTestCalls=[]
const dir=await mkdtemp(join(tmpdir(),'html-controls-qa-'));let root,act
try{
 const bundle=join(dir,'controls.mjs'),plugin={name:'html-controls-transport-test-only',setup(b){b.onResolve({filter:/^(\.\/workspace-html-export|\.\.\/storage\/store|\.\/common)$/},args=>args.importer.endsWith('html-export-action.tsx')?{path:args.path,namespace:'fixture'}:undefined);b.onLoad({filter:/.*/,namespace:'fixture'},args=>{
  if(args.path==='../storage/store')return {contents:'export const get=()=>undefined,trashed=()=>false,toast=()=>{}'}
  if(args.path==='./common')return {contents:'import React from "react"; export function B({label,children,on,disabled}){return React.createElement("button",{"aria-label":label,onClick:on,disabled},children)} export function modal(){}',resolveDir:resolve('.')}
  return {contents:`export function exportWorkspaceHtml({signal,onProgress}){return new Promise((resolve,reject)=>{const call={signal,onProgress,resolve};globalThis.__htmlTestCalls.push(call);onProgress(1,4);signal.addEventListener('abort',()=>reject(signal.reason),{once:true})})} export const exportItemHtml=exportWorkspaceHtml,exportCollectionHtml=exportWorkspaceHtml`}
 })}}
 await build({stdin:{contents:"export {HtmlExportControls} from './src/shared/html-export-action';export {hasActiveOperations} from './src/shared/operation-progress';export {createElement,StrictMode,act} from 'react';export {createRoot} from 'react-dom/client';",resolveDir:resolve('.'),loader:'tsx'},bundle:true,platform:'node',format:'esm',jsx:'automatic',outfile:bundle,plugins:[plugin],logLevel:'error'})
 const m=await import(pathToFileURL(bundle).href);act=m.act;root=m.createRoot(document.getElementById('root'))
 const render=()=>m.createElement(m.StrictMode,null,m.createElement(m.HtmlExportControls,{scope:{kind:'workspace'},autoStart:true}))
 await act(async()=>root.render(render()))
 await act(async()=>new Promise(ok=>setTimeout(ok,20)))
 assert.equal(globalThis.__htmlTestCalls.length,1,'StrictMode effect replay must start once');assert.equal(m.hasActiveOperations(),true);assert.equal(document.querySelector('progress').value,1);assert.equal(document.querySelector('progress').max,4)
 const cancel=document.querySelector('[aria-label="Cancel HTML export"]');assert.ok(cancel)
 await act(async()=>cancel.click());assert.equal(globalThis.__htmlTestCalls[0].signal.aborted,true);assert.equal(m.hasActiveOperations(),false);assert.match(document.body.textContent,/HTML export cancelled/)
 await act(async()=>document.querySelector('[aria-label="Download HTML"]').click());assert.equal(globalThis.__htmlTestCalls.length,2)
 await act(async()=>globalThis.__htmlTestCalls[1].resolve({items:4,bytes:1200}));assert.match(document.body.textContent,/HTML download prepared/);assert.equal(m.hasActiveOperations(),false)
 await act(async()=>document.querySelector('[aria-label="Download HTML"]').click());assert.equal(globalThis.__htmlTestCalls.length,3)
 await act(async()=>root.unmount());root=null;assert.equal(globalThis.__htmlTestCalls[2].signal.aborted,true);assert.equal(m.hasActiveOperations(),false)
 console.log('PASS HTML controls StrictMode starts once, actual progress, cancel, retry, success and unmount cancellation (test transport seam)')
}catch(error){console.error(error);process.exitCode=1}finally{if(root)await act(async()=>root.unmount());dom.window.close();await rm(dir,{recursive:true,force:true});delete globalThis.__htmlTestCalls}

// React scheduler may keep a Node MessagePort alive after all checks and teardown.
process.exit(process.exitCode??0)
