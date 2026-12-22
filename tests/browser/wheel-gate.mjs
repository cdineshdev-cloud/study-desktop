import {assertFileScroll} from './wheel-helpers.mjs'
// Fresh dedicated synthetic profile only; avoids modifying either backup test library.
export async function runWheelGate({page,url,phone,openTile,activeNamed,click,closeWindow}){
 await page.goto(url,{waitUntil:'domcontentloaded'})
 await page.getByRole('button',{name:'Create or manage desktop',exact:true}).waitFor()
 await page.evaluate(async()=>{
  if(localStorage.getItem('study.desktop.active-library.v1'))throw Error('Expected disposable empty standard library')
  const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('study-desktop');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);r.onupgradeneeded=()=>{r.transaction.abort();reject(Error('Expected initialized schema'))}})
  try{
   const tx=db.transaction('entries','readonly'),count=await new Promise((resolve,reject)=>{const r=tx.objectStore('entries').count();r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)})
   if(count!==0)throw Error('Refusing to seed non-empty profile')
   let n=0;const entry=(id,parentId,type,name,more={})=>({id,parentId,type,name,updated:1700000000000+n,order:n++,...more})
   const data=[entry('wheel-folder','','folder','Wheel Fixture'),entry('wheel-note','wheel-folder','note','Wheel Long Note',{html:Array.from({length:80},(_,i)=>'<p>தமிழ் long note section '+i+' · scroll inside this file window.</p>').join('')}),entry('wheel-deck','wheel-folder','deck','Wheel Long Deck')]
   for(let i=0;i<90;i++)data.push(entry('wheel-doc-'+i,'wheel-folder','note','Folder item '+String(i).padStart(3,'0'),{html:'<p>QA only</p>'}))
   for(let i=0;i<40;i++)data.push(entry('wheel-card-'+i,'wheel-deck','card','Wheel card '+String(i).padStart(3,'0'),{answer:'தமிழ் answer content '+i,trick:'Memory trick '+i,html:'<p>Extra</p>'}))
   await new Promise((resolve,reject)=>{const t=db.transaction('entries','readwrite'),store=t.objectStore('entries');for(const e of data)store.add(e);t.oncomplete=resolve;t.onerror=()=>reject(t.error);t.onabort=()=>reject(t.error||Error('Fixture transaction aborted'))})
  }finally{db.close()}
 })
 await page.reload({waitUntil:'domcontentloaded'})
 await openTile(page,'Wheel Fixture — Folder',phone)
 let folder=await activeNamed(page,'Wheel Fixture')
 await click(folder,'Switch to list view')
 await assertFileScroll(page,folder,{owner:'.finder-list.scroll',target:'.finder-list.scroll',phone})
 await openTile(folder,'Wheel Long Note — Note',phone)
 const note=await activeNamed(page,'Wheel Long Note')
 await assertFileScroll(page,note,{owner:'.document.scroll',target:'.editor.tiptap',phone})
 await closeWindow(note)
 folder=await activeNamed(page,'Wheel Fixture')
 await openTile(folder,'Wheel Long Deck.terms — Terms File',phone)
 const deck=await activeNamed(page,'Wheel Long Deck.terms')
 await deck.locator('.term-scroll[aria-busy=false]').waitFor({state:'visible'})
 await assertFileScroll(page,deck,{owner:'.term-scroll',target:'.term-list',phone})
 console.log('PASS long folder, note and flashcard windows native '+(phone?'touch':'mouse wheel')+' scroll only inside file')
}
