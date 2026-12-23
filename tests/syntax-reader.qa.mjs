/** Actual bundled reader syntax paint, with exact code/whitespace preservation. */
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {resolve,dirname,join} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {build} from 'esbuild'
const qa=process.argv[2];if(!qa)throw Error('Pass absolute test-only node_modules')
const req=createRequire(join(resolve(qa),'..','package.json'))
const {JSDOM}=req('jsdom'),dom=new JSDOM('<!doctype html>')
globalThis.document=dom.window.document
const folder=await mkdtemp(join(tmpdir(),'study-syntax-reader-')),out=join(folder,'syntax.mjs')
try{
 await build({entryPoints:[resolve(dirname(fileURLToPath(import.meta.url)),'../src/shared/editor/syntax.ts')],bundle:true,platform:'node',format:'esm',outfile:out,logLevel:'error'})
 const {paint,lowlight}=await import(pathToFileURL(out).href)
 const zero=document.createElement('pre');zero.innerHTML='<code>Networking</code>'
 assert.equal(lowlight.highlightAuto('Networking').children.length,0,'fixture reproduces the zero-relevance code loss')
 paint(zero);assert.equal(zero.innerHTML,'<code>Networking</code>');paint(zero);assert.equal(zero.innerHTML,'<code>Networking</code>')
 const colored=document.createElement('pre'),code=document.createElement('code');code.className='language-js';const source='const authored = 1;\n  const text = "<தமிழ்>";\n';code.textContent=source;colored.append(code)
 paint(colored);assert.equal(colored.textContent,source);assert.equal(colored.firstElementChild,code);assert.equal(code.className,'language-js');assert.ok(code.querySelector('span'));assert.equal(colored.querySelector('தமிழ்'),null)
 paint(colored);assert.equal(colored.textContent,source)
 const plain=document.createElement('pre');plain.textContent='\n   \t';paint(plain);assert.equal(plain.textContent,'\n   \t')
 console.log('PASS zero relevance, highlighted rich code, exact Tamil/whitespace, repeated render')
}finally{dom.window.close();await rm(folder,{recursive:true,force:true})}
