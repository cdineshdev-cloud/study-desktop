import {build} from 'esbuild'
import {execFileSync} from 'node:child_process'
import fs from 'node:fs'
import {createHash} from 'node:crypto'
import path from 'node:path'
console.log('Type checking...');
execFileSync('node_modules/.bin/tsc',[],{stdio:'inherit'})
// The source of static assets is public/, never stale prior dist output.
fs.rmSync('dist',{recursive:true,force:true});fs.cpSync('public','dist',{recursive:true})
console.log('Compiling styles...');
execFileSync('node_modules/.bin/tailwindcss',['-i','src/style.css','-o','dist/style.css','--content','./src/*.tsx','--minify'],{stdio:'inherit'})
for(const name of fs.readdirSync('dist'))if(/^part-.*\.js$/.test(name))fs.unlinkSync('dist/'+name)
console.log('Bundling application...');
await build({entryPoints:{app:'src/main.tsx','flow-worker':'src/flow-worker.ts'},outdir:'dist',minify:true,jsx:'automatic',bundle:true,format:'esm',splitting:true,chunkNames:'part-[hash]',target:'es2022',legalComments:'none'})
// A deterministic manifest of the actual runtime output, including future
// nested worker/WASM assets. Hash the generated release, not the wall clock.
const walk=(dir)=>fs.readdirSync(dir,{withFileTypes:true}).flatMap(entry=>{
 const child=path.join(dir,entry.name)
 if(entry.name.startsWith('.'))return []
 return entry.isDirectory()?walk(child):entry.isFile()?[child]:[]
})
const shell=walk('dist').map(file=>path.relative('dist',file).split(path.sep).join('/')).filter(file=>file!=='sw.js'&&/\.(?:html|css|svg|js|mjs|png|jpe?g|gif|webp|avif|ico|webmanifest|wasm|woff2?|json|bin)$/i.test(file)).sort().map(file=>{
 const bytes=fs.readFileSync(path.join('dist',file))
 return {path:'./'+file,bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')}
})
if(!shell.some(entry=>entry.path==='./index.html'))throw Error('Missing offline index.html')
const template=fs.readFileSync('src/service.txt','utf8')
const revision=createHash('sha256').update(template).update('\0').update(JSON.stringify(shell)).digest('hex').slice(0,24)
fs.writeFileSync('dist/sw.js',template.replace("ASSETS.map",JSON.stringify(shell)+".map").replace('REVISION',revision))
