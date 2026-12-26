// Test-only fixture for the previously supported staged image workflow.
// New Terms/Concepts media ingestion is disabled by the owner's latest UI
// contract, but older recovery drafts must retain exact media and atomic Save.
import assert from 'node:assert/strict'
export async function legacyImageRecovery(module,owner,{offer,row},file){
 const edit=offer?await module.restoreStudyRecovery(offer):{row,html:row.html??'',assets:new Map(),queued:[]}
 const asset=await module.prepareStagedAttachment(file,true)
 assert.equal(asset.blob.type,'image/webp')
 const html=edit.html+'<figure data-asset="'+asset.id+'" data-media="image" data-width="90" data-align="center" data-caption="'+file.name+'"></figure>'
 edit.assets.set(asset.id,asset);edit.row={...edit.row,html};edit.html=html
 let status=''
 const journal=module.createStudyRecoveryJournal(owner.id,module.get(owner.id),()=>edit,s=>status=s,offer?.summary.revision,edit.reservation)
 try{assert.equal(await journal.checkpoint(),true,status)}finally{journal.abandon()}
 const result=await module.studyRecoveryOffer(owner.id)
 assert.ok(result?.restorable,result?.reason)
 assert.equal(result.summary.childId,edit.row.id)
 return result
}
