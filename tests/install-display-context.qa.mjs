/** Deterministic actual install policy listeners, no native OS install claim. */
import assert from 'node:assert/strict'
import {build} from 'esbuild'
const {outputFiles}=await build({stdin:{contents:"export {observeInstallDisplayContext} from './src/pwa/install-display-context'",resolveDir:process.cwd()},bundle:true,platform:'node',format:'esm',write:false,logLevel:'error'})
const {observeInstallDisplayContext}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'))
for(const legacy of [false,true]){
 const queries=new Map(),win=new EventTarget(),doc=new EventTarget(),nav={maxTouchPoints:5,standalone:false}
 const query=condition=>{if(queries.has(condition))return queries.get(condition);const q=new EventTarget();q.matches=condition==='(pointer: coarse)';if(legacy){const bind=q.addEventListener.bind(q);q.addListener=listener=>bind('change',listener);q.addEventListener=undefined}queries.set(condition,q);return q}
 win.matchMedia=query;doc.fullscreenElement=null
 for(const [name,value] of Object.entries({window:win,document:doc,navigator:nav}))Object.defineProperty(globalThis,name,{value,configurable:true})
 let notifications=0;const eligible=observeInstallDisplayContext(()=>notifications++)
 const set=(name,value)=>{const q=query(name);q.matches=value;const prev=notifications;q.dispatchEvent(new Event('change'));assert.equal(notifications,prev+1,`${name} event must publish`)}
 assert.equal(eligible(),true,'ordinary touch browser')
 for(const mode of ['standalone','fullscreen','minimal-ui','window-controls-overlay']){set(`(display-mode: ${mode})`,true);assert.equal(eligible(),false,mode);set(`(display-mode: ${mode})`,false);assert.equal(eligible(),true,mode+' exit')}
 set('(display-mode: standalone)',true);set('(display-mode: fullscreen)',true);set('(display-mode: standalone)',false);assert.equal(eligible(),false,'Android app fullscreen even when standalone drops');set('(display-mode: standalone)',true);set('(display-mode: fullscreen)',false);assert.equal(eligible(),false,'return installed standalone');set('(display-mode: standalone)',false)
 doc.fullscreenElement={};const previous=notifications;doc.dispatchEvent(new Event('fullscreenchange'));assert.equal(notifications,previous+1);assert.equal(eligible(),false,'actual DOM fullscreen even without media-query update');doc.fullscreenElement=null;doc.dispatchEvent(new Event('fullscreenchange'));assert.equal(eligible(),true,'ordinary tab exit returns guide')
 set('(pointer: coarse)',false);assert.equal(eligible(),false,'fine desktop');set('(pointer: coarse)',true);nav.maxTouchPoints=0;assert.equal(eligible(),false,'not touch hardware');nav.maxTouchPoints=5
 nav.standalone=true;const before=notifications;win.dispatchEvent(new Event('pageshow'));assert.equal(notifications,before+1);assert.equal(eligible(),false,'iOS standalone fallback');nav.standalone=false;win.dispatchEvent(new Event('pageshow'));assert.equal(eligible(),true)
 console.log('PASS actual install display policy and '+(legacy?'legacy addListener':'modern change listeners')+'; ordinary browser, Android fullscreen/standalone/minimal-ui, DOM fullscreen, iOS, fine pointer and pageshow')
}
