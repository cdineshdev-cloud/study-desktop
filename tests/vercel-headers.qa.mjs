/** Local-only HTTP fixture/metadata contract, no native browser claim. */
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {createServer} from 'node:http'
import {assertVercelFrameHeaders,vercelFixtureHeaders} from './browser/vercel-header-fixture.mjs'
const manifest=JSON.parse(await readFile(new URL('../vercel.json',import.meta.url),'utf8'))
const index=await readFile(new URL('../public/index.html',import.meta.url),'utf8')
const worker=vercelFixtureHeaders('sw.js'),header=vercelFixtureHeaders('index.html')
assertVercelFrameHeaders(header);assertVercelFrameHeaders(worker)
assert.equal(worker['Cache-Control'],'no-cache, no-store, must-revalidate')
assert.equal(header['Cache-Control'],undefined)
assert.equal(manifest.git.deploymentEnabled.main,true)
assert.equal(manifest.git.deploymentEnabled['*'],false)
console.log('PASS wildcard and service-worker configured header contract')
const csp=index.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)">/)?.[1]
assert.ok(csp);assert.match(csp,/connect-src 'self' https:\/\/api\.dictionaryapi\.dev https:\/\/en\.wiktionary\.org;/);assert.match(csp,/default-src 'self'/);assert.match(csp,/script-src 'self' 'wasm-unsafe-eval'/);assert.deepEqual(csp.split(';').map(x=>x.trim()).find(x=>x.startsWith('frame-src '))?.split(/\s+/),['frame-src','https://www.youtube-nocookie.com','https://dc-podcast-streaming-app-hygu.vercel.app','https://en.wikipedia.org','https://en.wiktionary.org','https://en.wikibooks.org','https://developer.mozilla.org','https://www.openstreetmap.org','https://archive.org']);assert.ok(!csp.includes('https://dc-podcast-streaming-app.vercel.app'));assert.match(csp,/object-src 'none'/);assert.doesNotMatch(csp,/frame-ancestors/)
console.log('PASS embedded CSP keeps narrow dictionary origins, frame-ancestors exclusively HTTP')
const server=createServer((req,res)=>{const leaf=req.url==='/sw.js'?'sw.js':'index.html';res.writeHead(200,{'Content-Type':leaf==='sw.js'?'application/javascript':'text/html; charset=utf-8',...vercelFixtureHeaders(leaf)});res.end(leaf==='sw.js'?'/* synthetic worker */':index)})
await new Promise((ok,bad)=>server.listen(0,'127.0.0.1',ok).once('error',bad))
try{
 const url='http://127.0.0.1:'+server.address().port
 for(const path of ['/','/sw.js']){
  const response=await fetch(url+path);assert.ok(response.ok)
  assertVercelFrameHeaders(Object.fromEntries(response.headers))
  const body=await response.text()
  if(path==='/'){assert.equal(body,index);assert.equal(response.headers.get('cache-control'),null)}
  else{assert.equal(body,'/* synthetic worker */');assert.equal(response.headers.get('cache-control'),'no-cache, no-store, must-revalidate')}
 }
 console.log('PASS actual localhost HTTP headers and exact app HTML, original worker caching retained')
}finally{server.closeAllConnections?.();await new Promise(ok=>server.close(ok))}
