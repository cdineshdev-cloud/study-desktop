/** Local study math/symbol font loader, synthetic fetch only. */
import assert from 'node:assert/strict'
import {readFile,mkdtemp,rm} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {tmpdir} from 'node:os'
import {resolve,join,basename} from 'node:path'
import {pathToFileURL} from 'node:url'
import {build} from 'esbuild'
const math=await readFile('public/semantic-math-regular.ttf'),symbols=await readFile('public/semantic-symbols-regular.ttf')
assert.equal(math.length,64792);assert.equal(symbols.length,45396)
assert.equal(createHash('sha256').update(math).digest('hex'),'d3f61f27c231bba09a95843bf915c594bebb30587230061e4d29805c102ae1f6')
assert.equal(createHash('sha256').update(symbols).digest('hex'),'963f877027159f88115b36d788d2c1b26a3db7e239cd1610eecf3ac49bc4e126')
const temp=await mkdtemp(join(tmpdir(),'study-symbol-font-')),originalFetch=globalThis.fetch
try{
 const file=join(temp,'loader.mjs');await build({entryPoints:[resolve('src/shared/export-symbol-font.ts')],platform:'node',format:'esm',bundle:true,outfile:file,logLevel:'error'})
 const {exportSymbolFontCss}=await import(pathToFileURL(file).href),calls=[];let corrupt=true
 globalThis.fetch=async(url,options)=>{const name=basename(new URL(url).pathname);calls.push(name);assert.equal(options.mode,'same-origin');assert.equal(options.credentials,'same-origin');assert.ok(options.signal);assert.ok(['semantic-math-regular.ttf','semantic-symbols-regular.ttf'].includes(name));const fixture=Buffer.from(name.includes('math')?math:symbols);if(corrupt)fixture[fixture.length-1]^=1;return new Response(fixture)}
 assert.equal(await exportSymbolFontCss('English only தமிழ் ₹500'),'');assert.equal(calls.length,0)
 await assert.rejects(exportSymbolFontCss('↗↘'),/Study symbol export font unavailable/);assert.equal(calls.length,1);corrupt=false
 const a=exportSymbolFontCss('↗↘ ✓'),b=exportSymbolFontCss('√★');const [one,two]=await Promise.all([a,b]);assert.equal(one,two);assert.deepEqual(calls,['semantic-math-regular.ttf','semantic-math-regular.ttf','semantic-symbols-regular.ttf'])
 const data=[...one.matchAll(/data:font\/ttf;base64,([\w+/=]+)/g)];assert.equal(data.length,2);assert.deepEqual(Buffer.from(data[0][1],'base64'),math);assert.deepEqual(Buffer.from(data[1][1],'base64'),symbols)
 assert.match(one,/Study Export Math/);assert.match(one,/Study Export Symbols/);assert.equal(await exportSymbolFontCss('↗↘ ✓'),one);assert.equal(calls.length,3)
 console.log('EXPORT_SYMBOL_FONT_LOCAL_VERIFIED '+JSON.stringify({plainFetches:0,failedFetches:1,successfulSharedFetches:2,mathBytes:math.length,symbolBytes:symbols.length,exactBytes:true}))
}finally{globalThis.fetch=originalFetch;await rm(temp,{recursive:true,force:true})}
