/** Exact configured Vercel HTTP response headers for disposable local tests.
 * Do not emulate arbitrary deployment routing: the known wildcard rule and
 * specific /sw.js rule are read from the real source manifest. */
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const config=JSON.parse(readFileSync(new URL('../../vercel.json',import.meta.url),'utf8'))
const headersFor=source=>{
 const rows=config.headers.filter(r=>r.source===source);assert.equal(rows.length,1,'Missing/duplicate configured header rule '+source)
 return Object.fromEntries(rows[0].headers.map(x=>[x.key,x.value]))
}
const wildcard=headersFor('/(.*)'),sw=headersFor('/sw.js')
export function assertVercelFrameHeaders(headers){const h=Object.fromEntries(Object.entries(headers).map(([k,v])=>[k.toLowerCase(),v]))
 assert.equal(h['content-security-policy'],"frame-ancestors 'none'")
 assert.equal(h['x-frame-options'],'DENY')
 assert.equal(h['x-content-type-options'],'nosniff')
 assert.equal(h['referrer-policy'],'no-referrer')
}
assertVercelFrameHeaders(wildcard)
export function vercelFixtureHeaders(leaf){return {...wildcard,...(leaf==='sw.js'?sw:{})}}
