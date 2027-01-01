/** Actual mounted React backup Settings components, synthetic API mocks only.
 * No IndexedDB/OPFS/network/import/export/clear/delete/active user data.
 * Regression for misleading empty-state/error UI, safe Retry and selection guards. */
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {resolve,join,dirname} from "node:path";
import {pathToFileURL,fileURLToPath} from "node:url";
const checkout=resolve(dirname(fileURLToPath(import.meta.url)),"..");
const qaDeps=resolve(process.argv[2]??join(checkout,"qa/node_modules"));
const localRequire=createRequire(join(checkout,"package.json"));
const {build}=localRequire("esbuild");
const {JSDOM}=createRequire(join(qaDeps,"../package.json"))("jsdom");
const dom=new JSDOM("<!doctype html><body><div id=root></div>",{pretendToBeVisual:true,url:"https://retained-read-qa.invalid/"});
for(const [key,value] of Object.entries({window:dom.window,document:dom.window.document,navigator:dom.window.navigator,HTMLElement:dom.window.HTMLElement,Node:dom.window.Node,Event:dom.window.Event}))Object.defineProperty(globalThis,key,{value,writable:true,configurable:true});
globalThis.IS_REACT_ACT_ENVIRONMENT=true;
const active={name:"active-synthetic",transcript:"a".repeat(64)};
const good={name:"retained-synthetic-good",transcript:"b".repeat(64)};
const failed={name:"retained-synthetic-failed",transcript:"c".repeat(64)};
const state={refs:[],fail:new Set(),tempError:false,raw:"selection1",calls:[],mutations:[],onDescribe:null};
globalThis.__retainedReadFixture=state;
const dir=await mkdtemp(join(tmpdir(),"retained-read-ui-qa-"));
let root,react;
const results=[];
const mock={
 "../shared/common":`import {createElement} from "react";const s=globalThis.__retainedReadFixture;export const B=({label,children,on,disabled,cls})=>createElement("button",{type:"button","aria-label":label,disabled,className:cls,onClick:on},children??label);export const pick=()=>{s.mutations.push("pick");throw Error("Unexpected pick")};export const modal=(...args)=>{s.mutations.push("modal");throw Error("Unexpected mutation confirmation")};`,
 "../shared/operation-progress":`export const beginOperationProgress=()=>{throw Error("Unexpected operation")};export const reportPortableProgress=()=>{throw Error("Unexpected progress")};`,
 "./portable-name":`export const PORTABLE_IMPORT_ACCEPT=".dc";`,
 "./portable-backup":`const s=globalThis.__retainedReadFixture;const stop=()=>{s.mutations.push("backup");throw Error("Unexpected backup mutation")};export const choosePortableDestination=stop,exportPortable=stop,preparePortableImport=stop,confirmPortableReplace=stop,verifyPortableClearFile=stop,clearAfterPortableExport=stop;export const supportsDirectSave=()=>false,readLastPortableBackup=()=>null,invalidatePortableClearReceipt=()=>{};`,
 "../storage/library-pointer":`const s=globalThis.__retainedReadFixture;export const DEFAULT_LIBRARY="study-desktop";export const selectionRaw=()=>s.raw;export const currentSelection=()=>({active:{name:"active-synthetic"}});export async function discoverRetainedLibraries(){s.calls.push("discover");return s.refs;}export async function describeLibrary(r){s.calls.push("describe:"+r.name);if(s.onDescribe)await s.onDescribe(r);if(s.fail.has(r.name))throw Error("Synthetic description temporarily unavailable");return {ref:r,entries:3,createdAt:null,lastUpdatedAt:null,folderCount:0,noteCount:3,cardCount:0,folderNames:[],sampleTitles:[],previewItems:[]};}`,
 "../storage/store":`const s=globalThis.__retainedReadFixture;const stop=()=>{s.mutations.push("store");throw Error("Unexpected storage mutation")};export const openRetainedLibrary=stop,recoverLibraryAtStartup=stop,deleteRetainedLibrary=stop,deleteRetainedLibraryAtStartup=stop,toast=stop;`,
 "../shared/editor/drafts":`export const flushAll=()=>{throw Error("Unexpected draft flush")};`,
 "./opfs-download":`const s=globalThis.__retainedReadFixture;export const opfsPotentiallyAvailable=()=>true;export async function listTemporaryBackups(){s.calls.push("temporary");if(s.tempError)throw Error("Synthetic temporary backup listing unavailable");return [];}const stop=()=>{s.mutations.push("temporary");throw Error("Unexpected temporary operation")};export const offerTemporaryDownload=stop,removeTemporaryBackup=stop,storageOverview=async()=>({persistent:false}),persistentRequestAvailable=()=>false,requestPersistentStorage=stop;`
};
try{
 const file=join(dir,"fixture.mjs");
 await build({stdin:{contents:`export {LibraryRecovery,PortableBackupPanel} from './src/backup/portable-backup-panel';export {createElement,act} from 'react';export {createRoot} from 'react-dom/client';`,resolveDir:checkout,loader:"tsx"},bundle:true,platform:"node",format:"esm",jsx:"automatic",outfile:file,logLevel:"error",plugins:[{name:"synthetic-read-boundaries",setup(b){b.onResolve({filter:/.*/},args=>Object.hasOwn(mock,args.path)&&args.importer.endsWith("portable-backup-panel.tsx")?{path:args.path,namespace:"read-fixture"}:null);b.onLoad({filter:/.*/,namespace:"read-fixture"},args=>({contents:mock[args.path],loader:"js",resolveDir:checkout}));}}]});
 react=await import(pathToFileURL(file).href);
 async function reset(Component,params={}){
  if(root)await react.act(async()=>root.unmount());
  state.calls=[];state.mutations=[];state.refs=params.refs??[];state.fail=new Set(params.fail??[]);state.tempError=!!params.tempError;state.raw="selection1";state.onDescribe=params.onDescribe??null;
  root=react.createRoot(document.getElementById("root"));
  await react.act(async()=>root.render(react.createElement(Component,Component===react.PortableBackupPanel?{disabled:false,onBusy:()=>{}}:{startup:false,disabled:false})));
 }
 function region(){const r=document.querySelector('section[aria-label="Saved Workspaces (Old Data)"]');assert.ok(r);return r;}
 function retry(r){return Array.from(r.querySelectorAll("button")).find(b=>/retry|refresh/i.test((b.getAttribute("aria-label")??"")+" "+b.textContent)&&!b.disabled);}
 function warn(r){return Array.from(r.querySelectorAll('[role="alert"],[role="status"]')).find(e=>/unavailable|could not|unable|failed|couldn.t/i.test(e.textContent))}
 function row(name){return Array.from(region().querySelectorAll("[data-library-key]")).find(e=>e.getAttribute("data-library-key")===name)}
 async function test(name,fn){try{await fn();results.push({name,pass:true});console.log("PASS",name)}catch(e){results.push({name,pass:false,error:e.message});console.log("FAIL",name,e.message)}}
 await test("verified partial library description failure must preserve good row and show unavailable + Retry",async()=>{
  await reset(react.LibraryRecovery,{refs:[active,good,failed],fail:[failed.name]});
  const r=region();assert.ok(row(good.name));assert.equal(row(active.name),undefined);assert.equal(row(failed.name),undefined);
  assert.ok(row(good.name).querySelector('button[aria-label^="Delete "]'),"verified inactive row retains identity-gated deletion control");
  assert.ok(!r.textContent.includes("No old saved workspaces."));
  assert.ok(warn(r),"missing partial-read warning");const button=retry(r);assert.ok(button,"missing retry");
  state.fail.clear();await react.act(async()=>button.click());
  assert.ok(row(good.name));assert.ok(row(failed.name));assert.equal(warn(r),undefined);
  assert.deepEqual(state.mutations,[]);
 });
 await test("all verified descriptions unavailable is not an empty library list",async()=>{
  await reset(react.LibraryRecovery,{refs:[active,failed],fail:[failed.name]});
  const r=region();assert.equal(row(active.name),undefined);assert.equal(row(failed.name),undefined);
  assert.ok(!r.textContent.includes("No old saved workspaces."),r.textContent);
  assert.ok(warn(r));assert.ok(retry(r));assert.deepEqual(state.mutations,[]);
 });
 await test("genuinely empty verified list still shows empty and no failure",async()=>{
  await reset(react.LibraryRecovery,{refs:[active]});
  const r=region();assert.ok(r.textContent.includes("No old saved workspaces."));assert.equal(warn(r),undefined);assert.equal(retry(r),undefined);
  assert.deepEqual(state.mutations,[]);
 });
 await test("stale active selection still cannot expose a destructive control",async()=>{
  await reset(react.LibraryRecovery,{refs:[active,good],onDescribe:async()=>{state.raw="selection2"}});
  const goodRow=row(good.name);assert.ok(goodRow);
  assert.equal(goodRow.querySelector('button[aria-label^="Delete "]'),null);
  assert.deepEqual(state.mutations,[]);
 });
 await test("temporary backup listing failure has an error and Retry, never contradictory empty status",async()=>{
  await reset(react.PortableBackupPanel,{refs:[active],tempError:true});
  const r=Array.from(document.querySelectorAll("section")).find(e=>e.querySelector(":scope > header h3")?.textContent==="Temporary backup downloads");assert.ok(r);
  assert.ok(warn(r),"missing temporary error");
  assert.ok(!r.textContent.includes("No temporary backup copies."),r.textContent);const button=retry(r);assert.ok(button,"missing retry");
  state.tempError=false;await react.act(async()=>button.click());
  assert.ok(r.textContent.includes("No temporary backup copies."));assert.equal(warn(r),undefined);assert.deepEqual(state.mutations,[]);
 });
 assert.equal(results.length,5);
 console.log(JSON.stringify({environment:"Actual mounted React backup panel, mocked read APIs; no data/network/mutation",results,passed:results.filter(r=>r.pass).length,failed:results.filter(r=>!r.pass).length},null,2));
 if(results.some(r=>!r.pass))process.exitCode=1;
}finally{
 if(root&&react)await react.act(async()=>root.unmount());
 dom.window.close();await rm(dir,{recursive:true,force:true});
 delete globalThis.__retainedReadFixture;
}

process.exit(process.exitCode ?? 0);
