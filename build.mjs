import {build} from 'esbuild'
import {execFileSync} from 'node:child_process'
import fs from 'node:fs'
import {createHash} from 'node:crypto'
import {gzipSync} from 'node:zlib'
import path from 'node:path'
console.log('Type checking...');
execFileSync('node_modules/.bin/tsc',[],{stdio:'inherit'})
// The source of static assets is public/, never stale prior dist output.
fs.rmSync('dist',{recursive:true,force:true});fs.cpSync('public','dist',{recursive:true})
// Explicit same-origin WASM paths for image worker; no CDN/runtime npm fetch.
for(const [from,to] of [
 ['@jsquash/webp/codec/enc/webp_enc.wasm','image-webp_enc.wasm'],
 ['@jsquash/webp/codec/enc/webp_enc_simd.wasm','image-webp_enc_simd.wasm'],
 ['@jsquash/webp/codec/dec/webp_dec.wasm','image-webp_dec.wasm'],
 ['@jsquash/png/codec/pkg/squoosh_png_bg.wasm','image-squoosh_png_bg.wasm']
])fs.copyFileSync(path.join('node_modules',from),path.join('dist',to))
const imageLicenses=[
 ['jSquash WebP package','@jsquash/webp/LICENSE'],['WebP codec notice','@jsquash/webp/codec/LICENSE.codec.md'],
 ['jSquash PNG package','@jsquash/png/LICENSE'],['PNG codec notice','@jsquash/png/codec/LICENSE.codec.md'],
 ['WASM feature detection','wasm-feature-detect/LICENSE']
].map(([name,file])=>name+'\n'+fs.readFileSync(path.join('node_modules',file),'utf8')).join('\n\n')
fs.writeFileSync('dist/image-codec-licenses.txt',imageLicenses)

console.log('Compiling styles...');
execFileSync('node_modules/.bin/tailwindcss',['-i','src/styles/style.css','-o','dist/style.css','--content','./src/**/*.tsx','--minify'],{stdio:'inherit'})
for(const name of fs.readdirSync('dist'))if(/^part-.*\.js$/.test(name))fs.unlinkSync('dist/'+name)
console.log('Bundling application...');
const bundled=await build({metafile:true,entryPoints:{app:'src/app/main.tsx','flow-worker':'src/workers/flow-worker.ts','backup-worker':'src/workers/backup-worker.ts','opfs-writer-worker':'src/workers/opfs-writer-worker.ts','image-optimizer-worker':'src/workers/image-optimizer-worker.ts'},outdir:'dist',minify:true,jsx:'automatic',bundle:true,format:'esm',splitting:true,chunkNames:'part-[hash]',target:'es2022',legalComments:'none'})
// Measure app's eager JS graph separately from lazy editor, Mermaid and backup assets.
const eager=new Set()
const visit=(file)=>{if(eager.has(file))return;eager.add(file);for(const imp of bundled.metafile.outputs[file]?.imports??[])if(!imp.external&&imp.kind==='import-statement'&&bundled.metafile.outputs[imp.path])visit(imp.path)}
visit('dist/app.js')
const js=[...eager].filter(file=>file.endsWith('.js'))
const eagerRaw=js.reduce((n,file)=>n+fs.statSync(file).size,0)
const eagerGzip=js.reduce((n,file)=>n+gzipSync(fs.readFileSync(file)).length,0)
console.log('Initial static JavaScript graph:',js.length,'files,',eagerRaw,'raw bytes,',eagerGzip,'gzip bytes individually (no runtime timing claim).')
// A deterministic manifest of the actual runtime output, including future
// nested worker/WASM assets. Hash the generated release, not the wall clock.
const walk=(dir)=>fs.readdirSync(dir,{withFileTypes:true}).flatMap(entry=>{
 const child=path.join(dir,entry.name)
 if(entry.name.startsWith('.'))return []
 return entry.isDirectory()?walk(child):entry.isFile()?[child]:[]
})
const shell=walk('dist').map(file=>path.relative('dist',file).split(path.sep).join('/')).filter(file=>file!=='sw.js'&&/\.(?:html|css|svg|js|mjs|png|jpe?g|gif|webp|avif|ico|webmanifest|wasm|woff2?|json|bin|txt)$/i.test(file)).sort().map(file=>{
 const bytes=fs.readFileSync(path.join('dist',file))
 return {path:'./'+file,bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')}
})
if(!shell.some(entry=>entry.path==='./index.html'))throw Error('Missing offline index.html')
const template=fs.readFileSync('src/pwa/service.txt','utf8')
const revision=createHash('sha256').update(template).update('\0').update(JSON.stringify(shell)).digest('hex').slice(0,24)
fs.writeFileSync('dist/sw.js',template.replace("ASSETS.map",JSON.stringify(shell)+".map").replace('REVISION',revision))
