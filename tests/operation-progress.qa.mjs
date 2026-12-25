import assert from 'node:assert/strict'
import {test} from 'node:test'
import {beginDelayedOperationProgress,beginOperationProgress,getOperationProgress,getServerOperationProgress,subscribeOperationProgress,reportPortableProgress,subscribeOperationActivity,hasActiveOperations} from '../src/shared/operation-progress.ts'

test('phase-specific measured progress, no invented denominator or completion',()=>{
 assert.equal(getOperationProgress(),null);assert.equal(getServerOperationProgress(),null)
 const out=beginOperationProgress('export','Preparing backup')
 try{
  assert.equal(getOperationProgress().percent,null)
  const counts={entries:3,assets:1},stats={archiveBytes:999,mediaBytes:0,counts}
  reportPortableProgress(out,'export',{phase:'Writing',stats,totalRecords:10,totalMediaBytes:200})
  assert.deepEqual(getOperationProgress(),{kind:'export',phase:'Preparing backup records',percent:40,processed:4,total:10})
  reportPortableProgress(out,'export',{phase:'Writing',stats:{...stats,mediaBytes:75},totalRecords:10,totalMediaBytes:200})
  assert.equal(getOperationProgress().phase,'Exporting media');assert.equal(getOperationProgress().percent,37)
  reportPortableProgress(out,'export',{phase:'Finishing temporary backup',totalRecords:10,totalMediaBytes:200})
  assert.equal(getOperationProgress().percent,null)
  reportPortableProgress(out,'export',{phase:'Offering file-backed download'})
  assert.equal(getOperationProgress().percent,null)
 }finally{out.end()}
 assert.equal(getOperationProgress(),null)
})
test('import bytes are named phase, verification and seal remain indeterminate',()=>{
 const job=beginOperationProgress('import','Inspecting archive')
 try{
  const stats={archiveBytes:100,mediaBytes:55,counts:{entries:3}}
  reportPortableProgress(job,'import',{phase:'Verifying and staging backup',stats,totalBytes:200})
  assert.deepEqual(getOperationProgress(),{kind:'import',phase:'Reading and staging backup file',percent:50,processed:100,total:200})
  reportPortableProgress(job,'import',{phase:'Checking stored relationships',totalBytes:200})
  assert.equal(getOperationProgress().percent,null)
  reportPortableProgress(job,'import',{phase:'Sealing verified local library',totalBytes:200})
  assert.equal(getOperationProgress().phase,'Sealing verified local library')
  assert.equal(getOperationProgress().percent,null)
 }finally{job.end()}
})
test('overlapping compression and backup are scoped; late updates and failures never erase active operation',()=>{
 let notifications=0;const off=subscribeOperationProgress(()=>notifications++)
 const bad=subscribeOperationProgress(()=>{throw Error('broken listener')})
 const a=beginOperationProgress('compress','Checking / compressing image')
 const b=beginOperationProgress('compress','Checking / compressing image')
 const backup=beginOperationProgress('export','Preparing archive')
 try{
  assert.equal(getOperationProgress().kind,'export');assert.equal(getOperationProgress().percent,null)
  a.end();a.update('Late stale callback',100,100)
  assert.equal(getOperationProgress().kind,'export')
  backup.update('Exporting media',1,4);assert.equal(getOperationProgress().percent,25)
  const count=notifications,stable=getOperationProgress()
  backup.update('Exporting media',1.01,4)
  assert.equal(notifications,count);assert.equal(getOperationProgress(),stable)
  backup.end();assert.equal(getOperationProgress().kind,'compress');assert.equal(getOperationProgress().percent,null)
  const other=beginOperationProgress('import','Validating next import')
  try{backup.end();assert.equal(getOperationProgress().kind,'import');other.update('Unknown denominator',NaN,2);assert.equal(getOperationProgress().percent,null)}
  finally{other.end()}
 }finally{a.end();b.end();backup.end();off();bad()}
 assert.equal(getOperationProgress(),null);assert.ok(notifications>=5)
})

test('delayed saving/preparing show only actual pending operations, with filenames and existing backup priority',async()=>{
 const sleep=ms=>new Promise(r=>setTimeout(r,ms)),notifications=[]
 const off=subscribeOperationProgress(()=>notifications.push(getOperationProgress()))
 const fast=beginDelayedOperationProgress('save','Saving locally','Fast.notes',15);fast.end()
 await sleep(30);assert.equal(getOperationProgress(),null);assert.deepEqual(notifications,[])
 const a=beginDelayedOperationProgress('save','Saving locally','One.notes',15),b=beginDelayedOperationProgress('save','Saving locally','Two.terms',15),prep=beginDelayedOperationProgress('prepare','Preparing highlights','Three.terms',15)
 try{
  assert.equal(getOperationProgress(),null);await sleep(30)
  assert.equal(getOperationProgress().kind,'save');assert.equal(getOperationProgress().percent,null);assert.deepEqual(getOperationProgress().savingFiles,['One.notes','Two.terms']);assert.deepEqual(getOperationProgress().preparingFiles,['Three.terms'])
  const backup=beginOperationProgress('export','Exporting media');try{assert.equal(getOperationProgress().kind,'export');assert.deepEqual(getOperationProgress().savingFiles,['One.notes','Two.terms'])}finally{backup.end()}
  a.end();assert.deepEqual(getOperationProgress().savingFiles,['Two.terms']);b.end();assert.equal(getOperationProgress().kind,'prepare');assert.equal(getOperationProgress().fileName,'Three.terms')
 }finally{a.end();b.end();prep.end();off()}
 assert.equal(getOperationProgress(),null)
})

test('all task snapshots preserve independent IDs, same-name jobs and lower-priority progress',async()=>{
 const {getOperationTasks,getServerOperationTasks}=await import('../src/shared/operation-progress.ts')
 assert.equal(getServerOperationTasks().length,0)
 const backup=beginOperationProgress('export','Exporting media','Backup.dc'),a=beginOperationProgress('compress','Converting WebP','Same.png'),b=beginOperationProgress('compress','Converting WebP','Same.png'),save=beginDelayedOperationProgress('save','Saving locally','Notes.notes',10)
 try{
  await new Promise(r=>setTimeout(r,30))
  assert.equal(getOperationTasks().length,4);assert.equal(new Set(getOperationTasks().map(x=>x.id)).size,4)
  const first=getOperationTasks(),top=getOperationProgress()
  b.update('Checking WebP');backup.setFileName('Chosen backup.dc');assert.equal(getOperationTasks()[0].fileName,'Chosen backup.dc');const updatedTop=getOperationProgress();
  assert.notEqual(getOperationTasks(),first);assert.notEqual(updatedTop,top);assert.equal(getOperationProgress(),updatedTop)
  assert.equal(getOperationTasks().filter(x=>x.kind==='compress').length,2)
  b.end();assert.equal(getOperationTasks().length,3);b.update('Late',1,1);assert.equal(getOperationTasks().length,3)
  backup.end();assert.equal(getOperationTasks()[0].kind,'save')
 }finally{save.end();backup.end();a.end();b.end()}
 assert.equal(getOperationTasks().length,0)
})

test('idle decorations receive only busy edges, even for invisible quick operations',async()=>{
 const activity=[],progress=[],off=subscribeOperationActivity(()=>activity.push(hasActiveOperations())),quiet=subscribeOperationProgress(()=>progress.push(getOperationProgress()))
 const a=beginDelayedOperationProgress('save','Saving locally','Quick.notes',1000),b=beginDelayedOperationProgress('prepare','Preparing highlights','Quick.terms',1000)
 try{
  assert.equal(hasActiveOperations(),true);assert.deepEqual(activity,[true]);assert.deepEqual(progress,[])
  a.end();assert.deepEqual(activity,[true]);b.end();assert.deepEqual(activity,[true,false]);assert.deepEqual(progress,[])
  const visible=beginOperationProgress('export','Exporting');try{assert.deepEqual(activity,[true,false,true]);visible.update('Writing',1,2);assert.deepEqual(activity,[true,false,true])}finally{visible.end()}
  assert.deepEqual(activity,[true,false,true,false])
 }finally{a.end();b.end();off();quiet()}
})
