/** Mounted React Settings controls: no app store, fake files, or modal code. */
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {resolve,join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {build} from 'esbuild'

const qaDeps=process.argv[2]
if(!qaDeps)throw Error('Pass absolute test-only node_modules')
const req=createRequire(join(resolve(qaDeps),'..','package.json'))
const {JSDOM}=req('jsdom')
const dom=new JSDOM('<!doctype html><body><div id="root"></div>',{pretendToBeVisual:true,url:'https://settings-qa.invalid'})
for(const [k,v] of Object.entries({window:dom.window,document:dom.window.document,navigator:dom.window.navigator,HTMLElement:dom.window.HTMLElement,Node:dom.window.Node,MouseEvent:dom.window.MouseEvent}))Object.defineProperty(globalThis,k,{value:v,configurable:true,writable:true})
globalThis.IS_REACT_ACT_ENVIRONMENT=true
const dir=await mkdtemp(join(tmpdir(),'settings-component-qa-'))
let root,act
try{
 const bundle=join(dir,'settings.mjs')
 const result=await build({stdin:{contents:"export {default as SystemSettings} from './src/desktop/system-settings';export {createElement,act} from 'react';export {createRoot} from 'react-dom/client';",resolveDir:resolve('.'),loader:'tsx'},bundle:true,platform:'node',format:'esm',jsx:'automatic',metafile:true,outfile:bundle,logLevel:'error'})
 assert.ok(!Object.keys(result.metafile.inputs).some(path=>path.startsWith('src/storage/')||path.startsWith('src/backup/')),'Settings tile grid imports no data store or backup code')
 const module=await import(pathToFileURL(bundle).href)
 act=module.act
 const calls=[]
 const actions=['onThemes','onWallpapers','onBackup','onInfo','onShortcuts','onDisplay','onExportHtml','onSoftwareUpdate']
 const labels=['Themes','Wallpapers','Backup & Restore','Info','Shortcuts','Display & Offline','Export study content','Software Update']
 const props=Object.fromEntries(actions.map(key=>[key,()=>calls.push(key)]))
 root=module.createRoot(document.getElementById('root'))
 await act(async()=>root.render(module.createElement(module.SystemSettings,props)))
 const region=document.querySelector('section[aria-label="Settings controls"]')
 assert.ok(region)
 const tiles=[...region.querySelectorAll('button')]
 assert.equal(tiles.length,8)
 assert.deepEqual(tiles.map(t=>t.textContent),labels)
 assert.equal(region.querySelectorAll('[role="menu"],dialog,[data-file-id],a,input').length,0)
 for(const [index,tile] of tiles.entries()){
   assert.equal(tile.type,'button')
   assert.equal(tile.tabIndex,0,'native keyboard-focusable control')
   assert.equal(tile.disabled,false)
   assert.ok(tile.querySelector('.system-settings-art[aria-hidden=true] svg[focusable=false]'))
   assert.ok(tile.querySelector(index<7?'.system-settings-label':'.system-settings-update>span:nth-child(2)')||index===7&&tile.querySelector('span:nth-child(2)'))
   tile.focus()
   assert.equal(document.activeElement,tile)
   assert.equal(calls.length,index,'focus must not trigger a settings action')
   await act(async()=>tile.click())
   assert.deepEqual(calls,actions.slice(0,index+1),'one click invokes exactly the corresponding real action')
 }
 // New render should use new callbacks, no stale handler or duplicate side effect.
 await act(async()=>root.render(module.createElement(module.SystemSettings,{...props,onInfo:()=>calls.push('new-info')})))
 await act(async()=>tiles[3].click())
 assert.deepEqual(calls,[...actions,'new-info'])
 console.log('PASS mounted Settings icon grid: 8 distinct labeled native buttons, one action per click, no fake file/menu/modal/store, refreshed callbacks')
}finally{
 if(root)await act(async()=>root.unmount())
 dom.window.close()
 await rm(dir,{recursive:true,force:true})
}

process.exit(0)
