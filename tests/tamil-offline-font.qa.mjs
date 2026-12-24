/** Synthetic loader regression; no network, storage or user data. */
import assert from 'node:assert/strict'
import {readFile,mkdtemp,rm} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {tmpdir} from 'node:os'
import {resolve,join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {build} from 'esbuild'

const font=await readFile('public/study-noto-sans-tamil.woff2')
assert.equal(font.length,50468)
assert.equal(font.subarray(0,4).toString(),'wOF2')
assert.equal(createHash('sha256').update(font).digest('hex'),'98e5b968b0e64d56a5833e1f8059453784190564ceeeda96613fd87282d3d8a1')
const license=await readFile('public/noto-sans-tamil-OFL.txt','utf8')
assert.match(license,/Copyright 2022 The Noto Project Authors/);assert.match(license,/SIL OPEN FONT LICENSE Version 1.1/)
const css=await readFile('src/styles/style.css','utf8')
assert.match(css,/@font-face\s*\{[^}]+Study Desktop Tamil[^}]+100 900[^}]+study-noto-sans-tamil\.woff2[^}]+U\+0B82-0BFA/s)
assert.match(css,/font-family:"Study Desktop Tamil",-apple-system,BlinkMacSystemFont/)
const temp=await mkdtemp(join(tmpdir(),'study-tamil-font-')),originalFetch=globalThis.fetch
try{
 const file=join(temp,'loader.mjs')
 await build({entryPoints:[resolve('src/shared/tamil-font.ts')],platform:'node',format:'esm',bundle:true,outfile:file,logLevel:'error'})
 const {tamilExportFontCss}=await import(pathToFileURL(file).href)
 let calls=0
 const corrupt=Buffer.from(font);corrupt[corrupt.length-1]^=1
 let response=corrupt
 globalThis.fetch=async(url,opts)=>{
  calls++;assert.equal(new URL(url).pathname.endsWith('/study-noto-sans-tamil.woff2'),true)
  assert.equal(opts.mode,'same-origin');assert.equal(opts.credentials,'same-origin');assert.ok(opts.signal)
  return new Response(response)
 }
 assert.equal(await tamilExportFontCss('English only, ₹500'),'');assert.equal(calls,0)
 // A same-size corrupted asset must not be embedded. A later call retries.
 await assert.rejects(tamilExportFontCss('தமிழ்'),/Tamil export font unavailable/)
 assert.equal(calls,1)
 response=Buffer.concat([font,Buffer.from([0])])
 await assert.rejects(tamilExportFontCss('தமிழ்'),/Tamil export font unavailable/)
 assert.equal(calls,2)
 response=font
 const a=tamilExportFontCss('தமிழ்மொழி'),b=tamilExportFontCss('தமிழ் + English')
 assert.equal(a,b);const style=await a;assert.equal(await b,style);assert.equal(calls,3)
 const data=style.match(/data:font\/woff2;base64,([\w+/=]+)/);assert.ok(data)
 assert.deepEqual(Buffer.from(data[1],'base64'),font)
 assert.match(style,/U\+0B82-0BFA,U\+200C-200D/)
 assert.equal(await tamilExportFontCss('தமிழ்'),style);assert.equal(calls,3)
 console.log('TAMIL_FONT_LOCAL_VERIFIED '+JSON.stringify({woff2Bytes:font.length,inlineCssChars:style.length,englishFetches:0,failedFetches:2,successfulSharedFetches:1,exactBytes:true}))
}finally{globalThis.fetch=originalFetch;await rm(temp,{recursive:true,force:true})}
