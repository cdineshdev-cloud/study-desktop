/** Test-only fixture conversion, using the exact production SDESK01 archive
 * encoder. Legacy fixture objects are merely convenient synthetic input; no
 * legacy importer or direct database mutation is used in the browser. */
import assert from 'node:assert/strict'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,resolve,dirname} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {build} from 'esbuild'
import {Zstd} from '@hpcc-js/wasm-zstd'
const checkout=resolve(dirname(fileURLToPath(import.meta.url)),'../..')
let encoder
async function loadEncoder(){
 const dir=await mkdtemp(join(tmpdir(),'study-browser-portable-fixture-')),bundle=join(dir,'sdesk.mjs')
 try{
  await build({entryPoints:[join(checkout,'src/backup/sdesk.ts')],bundle:true,platform:'node',format:'esm',outfile:bundle,logLevel:'error'})
  return {module:await import(pathToFileURL(bundle).href),codec:await Zstd.load()}
 }finally{await rm(dir,{recursive:true,force:true})}
}
const byId=(a,b)=>a.id<b.id?-1:a.id>b.id?1:0
export async function portableFixture(fixture,name='synthetic.dc'){
 const {module,codec}=await (encoder??=loadEncoder())
 const rows={entries:fixture.entries,progress:fixture.progress,history:fixture.history,positions:fixture.positions,preferences:[fixture.prefs]}
 const assets=fixture.assets.map(a=>({id:a.id,name:a.name,blob:new Blob([Buffer.from(a.data,'base64')],{type:a.mime})})).sort(byId)
 const counts=Object.fromEntries(Object.entries(rows).map(([key,values])=>[key,values.length]));counts.assets=assets.length
 const manifest={schema:'study-desktop-v2',counts,mediaBytes:assets.reduce((n,a)=>n+a.blob.size,0)},parts=[]
 const report=await module.exportSdesk({manifest,records:table=>rows[table].slice().sort(byId),assets:()=>assets},{write:bytes=>parts.push(Buffer.from(bytes))},{codec})
 const buffer=Buffer.concat(parts);assert.equal(buffer.subarray(0,8).toString(),'SDESK01\n');assert.equal(buffer.length,report.archiveBytes)
 return {name:name.replace(/\.json$/i,'.dc'),mimeType:'application/octet-stream',buffer}
}
export async function activateVerifiedFixture(page,backup=page.getByRole('dialog',{name:'Backups & storage'})){
 await backup.getByText('Backup file verified.',{exact:true}).waitFor({state:'visible',timeout:120000})
 const replace=backup.getByRole('button',{name:'Replace with verified backup',exact:true})
 assert.equal(await replace.isEnabled(),false)
 await backup.getByRole('textbox',{name:'Confirm verified backup replacement'}).fill('REPLACE')
 const navigation=page.waitForEvent('framenavigated',{predicate:f=>f===page.mainFrame(),timeout:120000})
 await replace.click();await navigation
 await page.locator('#desktop .finder-desktop[role="region"]').waitFor({state:'visible',timeout:120000})
}
