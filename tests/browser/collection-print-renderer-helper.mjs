import assert from 'node:assert/strict'
import {readdir,readFile} from 'node:fs/promises'
import {join} from 'node:path'
// The collection UI intentionally has only PDF/PNG/HTML. Exercise the
// existing *built* native collection Print renderer separately, without adding
// a public test hook or exposing a redundant fourth action. Existing native
// frame/print interception in callers still verifies the real renderer.
export async function printCollectionRenderer(page,dist,ownerId){
 const candidates=[]
 for(const file of await readdir(dist))if(/^part-[A-Z0-9]+\.js$/.test(file)){
  const source=await readFile(join(dist,file),'utf8')
  if(/export\{[^}]*\bas exportCollectionVisual\b[^}]*\}/.test(source))candidates.push(file)
 }
 assert.equal(candidates.length,1,'exact built exportCollectionVisual module')
 const target=ownerId??await page.locator('.window.active:not([hidden])[data-entry-id]').getAttribute('data-entry-id')
 assert.ok(target,'active synthetic collection')
 await page.evaluate(async({moduleFile,target})=>{
  const mod=await import(new URL(moduleFile,location.href).href)
  const snap=mod.snapshotCollectionExportRows(target),owner=snap.owner
  // Synthetic authored rows retain every field. Production UI builders are
  // independently covered by the real PDF/PNG/HTML download tests.
  const buildRow=async(row,{signal})=>{
   signal.throwIfAborted()
   const base={id:row.id,title:row.name,richHtml:row.html??''}
   if(owner.type==='notes')return base
   if(owner.type==='concepts')return {...base,concept:{topic:row.label??'',memory:row.trick??'',explanation:row.answer??''}}
   if(owner.type==='deck'){
    const topic=(row.label?.trim()||owner.name?.trim()||'').replace(/\.terms$/i,'').trim()
    const group=topic&&topic.toLocaleLowerCase()!==row.name.trim().toLocaleLowerCase()?topic:undefined
    return {...base,...(group?{group,termCategory:true}:{}),fields:[{label:'Meaning',value:row.answer??''},{label:'Memory Trick',value:row.trick??''}]}
   }
   throw Error('Unexpected synthetic collection type: '+owner.type)
  }
  await mod.exportCollectionVisual(target,'print',{buildRow})
 },{moduleFile:candidates[0],target})
}
