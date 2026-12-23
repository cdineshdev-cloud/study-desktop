import {createHash} from 'node:crypto'
import {gunzipSync} from 'node:zlib'
const sha=bytes=>createHash('sha256').update(bytes).digest('hex')
export const directPath=path=>/^\.\/(?:index\.html|style\.css|manifest\.webmanifest|app\.js|[^/]+-worker\.js)$/.test(path)
export const RAW_LIMIT=512*1024,WIRE_LIMIT=576*1024
export function parseOfflinePacks(workerText,assets){
 const match=workerText.match(/const packs=(\[.*?\]);/s)
 if(!match)throw Error('Offline pack manifest not found')
 const packs=JSON.parse(match[1]),byName=new Map(assets.map(a=>[a.path,a])),paths=new Set(),covered=new Set()
 if(!Array.isArray(packs)||!packs.length||byName.size!==assets.length)throw Error('Invalid offline pack manifest')
 for(const p of packs){
  if(!p||!Array.isArray(p.entries)||!p.entries.length||!Number.isSafeInteger(p.bytes)||p.bytes<=0||p.bytes>WIRE_LIMIT||!Number.isSafeInteger(p.rawBytes)||p.rawBytes<=0||p.rawBytes>RAW_LIMIT||!/^[a-f0-9]{64}$/.test(p.sha256)||p.path!=='./offline-pack-'+p.sha256.slice(0,24)+'.bin'||paths.has(p.path)||byName.has(p.path))throw Error('Invalid offline pack '+p?.path)
  paths.add(p.path);let total=0
  for(const name of p.entries){const a=byName.get(name);if(!a||covered.has(name)||directPath(name)||!Number.isSafeInteger(a.bytes)||a.bytes<0)throw Error('Invalid packed asset '+name);covered.add(name);total+=a.bytes}
  if(total!==p.rawBytes)throw Error('Offline pack raw size mismatch '+p.path)
 }
 const installRequests=packs.length+assets.length-covered.size
 if(installRequests>25)throw Error('Offline precache request budget exceeded: '+installRequests)
 return {packs,byName,paths,covered,installRequests}
}
export function verifyPackBytes(p,bytes,byName){
 if(bytes.length!==p.bytes||sha(bytes)!==p.sha256)throw Error('Offline pack digest mismatch '+p.path)
 const raw=gunzipSync(bytes,{maxOutputLength:p.rawBytes})
 if(raw.length!==p.rawBytes)throw Error('Offline pack decoded size mismatch '+p.path)
 let pos=0
 for(const name of p.entries){const a=byName.get(name);if(!a||pos+a.bytes>raw.length||sha(raw.subarray(pos,pos+a.bytes))!==a.sha256)throw Error('Offline pack entry digest mismatch '+name);pos+=a.bytes}
 if(pos!==raw.length)throw Error('Offline pack trailing data '+p.path)
}
