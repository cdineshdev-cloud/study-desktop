/** Actual mounted React backup Settings components, synthetic API mocks only.
 * Real discovery against isolated fake IndexedDB; no live browser database, OPFS, network, import/export, clear/delete, or active user data.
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
const qaRequire=createRequire(join(qaDeps,"../package.json")),{JSDOM}=qaRequire("jsdom"),fake=qaRequire("fake-indexeddb");
const dom=new JSDOM("<!doctype html><body><div id=root></div>",{pretendToBeVisual:true,url:"https://retained-read-qa.invalid/"});
for(const [key,value] of Object.entries({window:dom.window,document:dom.window.document,navigator:dom.window.navigator,HTMLElement:dom.window.HTMLElement,Node:dom.window.Node,Event:dom.window.Event}))Object.defineProperty(globalThis,key,{value,writable:true,configurable:true});
globalThis.IS_REACT_ACT_ENVIRONMENT=true;
Object.defineProperty(globalThis,'localStorage',{value:dom.window.localStorage,configurable:true});
for(const k of ['indexedDB','IDBKeyRange','IDBCursor','IDBDatabase','IDBIndex','IDBObjectStore','IDBRequest','IDBTransaction','IDBOpenDBRequest'])Object.defineProperty(globalThis,k,{value:fake[k],configurable:true});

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
 "../storage/store":`const s=globalThis.__retainedReadFixture;const stop=()=>{s.mutations.push("store");throw Error("Unexpected storage mutation")};export const openRetainedLibrary=stop,recoverLibraryAtStartup=stop,deleteRetainedLibrary=stop,deleteRetainedLibraryAtStartup=stop,toast=stop;`,
 "../shared/editor/drafts":`export const flushAll=()=>{throw Error("Unexpected draft flush")};`,
 "./opfs-download":`const s=globalThis.__retainedReadFixture;export const opfsPotentiallyAvailable=()=>true;export async function listTemporaryBackups(){s.calls.push("temporary");if(s.tempError)throw Error("Synthetic temporary backup listing unavailable");return [];}const stop=()=>{s.mutations.push("temporary");throw Error("Unexpected temporary operation")};export const offerTemporaryDownload=stop,removeTemporaryBackup=stop,storageOverview=async()=>({persistent:false}),persistentRequestAvailable=()=>false,requestPersistentStorage=stop;`
};
try{
 const file=join(dir,"fixture.mjs");
 await build({stdin:{contents:`export * from './src/storage/library-pointer';export {LibraryRecovery,PortableBackupPanel} from './src/backup/portable-backup-panel';export {createElement,act} from 'react';export {createRoot} from 'react-dom/client';`,resolveDir:checkout,loader:"tsx"},bundle:true,platform:"node",format:"esm",jsx:"automatic",outfile:file,logLevel:"error",plugins:[{name:"synthetic-read-boundaries",setup(b){b.onResolve({filter:/.*/},args=>Object.hasOwn(mock,args.path)&&args.importer.endsWith("portable-backup-panel.tsx")?{path:args.path,namespace:"read-fixture"}:null);b.onLoad({filter:/.*/,namespace:"read-fixture"},args=>({contents:mock[args.path],loader:"js",resolveDir:checkout}));}}]});
 react=await import(pathToFileURL(file).href);
 const selectionKey=react.SELECTION_KEY,activeName=react.DEFAULT_LIBRARY;
 const good={name:'study-desktop-library-11111111-1111-4111-8111-111111111111',transcript:'a'.repeat(64)};
 const bad={name:'study-desktop-library-22222222-2222-4222-8222-222222222222',transcript:'b'.repeat(64)};
 const missing={name:'study-desktop-library-33333333-3333-4333-8333-333333333333',transcript:'c'.repeat(64)};
 async function seed(name,transcript){
  const r=indexedDB.open(name,1);
  await new Promise((ok,bad)=>{r.onupgradeneeded=()=>{const db=r.result;for(const [table,desc] of Object.entries(transcript?react.PORTABLE_SCHEMA:react.CONTENT_SCHEMA)){const [keyPath,...indexes]=desc.split(',');const store=db.createObjectStore(table,{keyPath});for(const k of indexes)store.createIndex(k,k);if(table==='preferences')store.put({id:'prefs',theme:'Light',migrated:true});if(table==='entries')store.put({id:'fixture-row-'+name,type:'note',parentId:'',updated:1,name:'Synthetic only'});if(table==='workspaceMeta')store.put({id:'activation',status:'verified',report:{verified:true,transcript},createdAt:1})}};r.onsuccess=()=>{r.result.close();ok()};r.onerror=()=>bad(r.error)});
 }
 await seed(activeName,null);await seed(bad.name,bad.transcript);
 const realOpen=indexedDB.open.bind(indexedDB);let refused=new Set();indexedDB.open=(name,...options)=>{if(refused.has(name))throw Error('Synthetic transient read failure, DB still exists');return realOpen(name,...options)};
 const names=async()=> (await indexedDB.databases()).map(r=>r.name).sort();
 let expectedNames=await names();assert.ok(expectedNames.includes(bad.name));assert.ok(!expectedNames.includes(missing.name));
 async function render(retained){if(root)await react.act(async()=>root.unmount());const raw=JSON.stringify({version:1,generation:1,active:{name:activeName,transcript:null},retained});localStorage.setItem(selectionKey,raw);root=react.createRoot(document.getElementById('root'));await react.act(async()=>root.render(react.createElement(react.LibraryRecovery,{startup:false,disabled:false})));for(let i=0;i<60&&document.body.textContent.includes('Checking your saved workspaces');i++)await react.act(async()=>{await new Promise(r=>setTimeout(r,10))});assert.equal(localStorage.getItem(selectionKey),raw);}
 const region=()=>document.querySelector('section[aria-label="Saved Workspaces (Old Data)"]');
 const row=name=>region().querySelector(`[data-library-key="${name}"]`);
 const warn=()=>[...region().querySelectorAll('[role="alert"]')].find(el=>/unavailable|could not/i.test(el.textContent));
 const retry=()=>region().querySelector('button[aria-label="Retry saved workspace listing"]');
 const test=async(name,fn)=>{try{await fn();console.log('PASS',name);results.push({name,pass:true})}catch(e){console.log('FAIL',name,e.message);results.push({name,pass:false,error:e.message})}};
 await test('Transient discovery failure on actual known retained DB is not an empty retained list',async()=>{refused=new Set([bad.name]);await render([bad]);console.log('ACTUAL_DISCOVERY_UI',region().textContent);assert.ok(warn(),'Missing truthful warning while retained DB still exists');assert.ok(retry());assert.ok(!region().textContent.includes('No old saved workspaces.'));assert.deepEqual(await names(),expectedNames);refused.clear();await react.act(async()=>retry().click());for(let i=0;i<60&&!row(bad.name);i++)await react.act(async()=>{await new Promise(r=>setTimeout(r,10))});assert.ok(row(bad.name));assert.equal(warn(),undefined);assert.deepEqual(await names(),expectedNames)});
 await test('Partial discovery preserves readable library and warns with Retry for unavailable known retained DB',async()=>{await seed(good.name,good.transcript);expectedNames=await names();refused=new Set([bad.name]);await render([good,bad]);assert.ok(row(good.name));assert.ok(!row(bad.name));assert.ok(warn());assert.ok(retry());assert.deepEqual(await names(),expectedNames)});
 await test('Definitely missing retained pointer is deliberately omitted without false unavailable warning or DB recreation',async()=>{refused.clear();for(const name of [good.name,bad.name])await new Promise((ok,fail)=>{const r=indexedDB.deleteDatabase(name);r.onsuccess=ok;r.onerror=()=>fail(r.error);r.onblocked=()=>fail(Error('synthetic deletion blocked'))});expectedNames=await names();await render([missing]);assert.ok(!row(missing.name));assert.equal(warn(),undefined);assert.ok(region().textContent.includes('No old saved workspaces.'));assert.deepEqual(await names(),expectedNames)});
 await test('No mutation or pointer rewrites during list and retry',async()=>{assert.deepEqual(state.mutations,[]);assert.deepEqual(await names(),expectedNames);assert.equal(JSON.parse(localStorage.getItem(selectionKey)).retained[0].name,missing.name)});
 console.log(JSON.stringify({environment:'actual mounted React LibraryRecovery, real discovery and description implementation, synthetic fake IndexedDB, retained read failure injection only',passed:results.filter(x=>x.pass).length,failed:results.filter(x=>!x.pass).length,results},null,2));if(results.some(x=>!x.pass))process.exitCode=1;
}finally{
 if(root&&react)await react.act(async()=>root.unmount());
 dom.window.close();await rm(dir,{recursive:true,force:true});
 delete globalThis.__retainedReadFixture;
}

process.exit(process.exitCode ?? 0);
