import {readFileSync,readdirSync,statSync,lstatSync} from 'node:fs'
import {parseOfflinePacks,verifyPackBytes} from './offline-packs.mjs'
import {createHash} from 'node:crypto'
import {join,relative,sep} from 'node:path'
const root='dist',subpath=new URL('https://example.github.io/study-desktop/')
const walk=d=>readdirSync(d,{withFileTypes:true}).flatMap(e=>{const p=join(d,e.name);if(e.isSymbolicLink())throw Error('Unexpected symlink '+p);return e.isDirectory()?walk(p):[p]})
const files=walk(root)
const html=readFileSync(join(root,'index.html'),'utf8')
const manifest=JSON.parse(readFileSync(join(root,'manifest.webmanifest'),'utf8'))
function check(path){
 const resolved=new URL(path,subpath)
 if(resolved.origin!==subpath.origin||!resolved.pathname.startsWith(subpath.pathname))throw Error('Asset escapes project scope: '+path)
 const local=join(root,decodeURIComponent(resolved.pathname.slice(subpath.pathname.length))||'index.html')
 if(!statSync(local).isFile()||lstatSync(local).isSymbolicLink())throw Error('Missing local file '+path)
 return local
}
for(const match of html.matchAll(/(?:src|href)="([^"]+)"/g))check(match[1])
for(const field of ['start_url','scope','id']){if(new URL(manifest[field],subpath).href!==subpath.href)throw Error('Wrong manifest '+field)}
for(const icon of manifest.icons)check(icon.src)
const worker=readFileSync(join(root,'sw.js'),'utf8')
const start=worker.indexOf('const assets='),end=worker.indexOf('.map(entry',start)
if(start<0||end<0)throw Error('Offline manifest not found')
const assets=JSON.parse(worker.slice(start+'const assets='.length,end))
const transport=parseOfflinePacks(worker,assets)
const names=new Set()
for(const asset of assets){
 if(names.has(asset.path))throw Error('Duplicated cached asset '+asset.path)
 names.add(asset.path);const data=readFileSync(check(asset.path))
 if(data.length!==asset.bytes||createHash('sha256').update(data).digest('hex')!==asset.sha256)throw Error('Asset digest mismatch '+asset.path)
}
for(const pack of transport.packs){verifyPackBytes(pack,readFileSync(check(pack.path)),transport.byName);names.add(pack.path)}
for(const p of files){const rel=relative(root,p).split(sep).join('/');if(rel==='sw.js')continue;if(!names.has('./'+rel))throw Error('Runtime asset absent from offline manifest: '+rel)}
for(const required of ['./index.html','./app.js','./flow-worker.js','./backup-worker.js','./opfs-writer-worker.js','./manifest.webmanifest'])if(!names.has(required))throw Error('Required runtime missing '+required)
console.log('PASS GitHub Pages scoped assets, manifest, offline SHA-256 integrity:',assets.length,'files')
console.log('PASS offline pack distribution:',transport.packs.length,'packs;',transport.installRequests,'precache requests')
