import assert from 'node:assert/strict'

// Operate the live built Terms entry point and sample real computed matrices,
// not the presence of a CSS class. Existing pages-browser also exercises native
// pointer/keyboard/touch activation and details behavior.
export async function verifyFlashcardMotion(page,deck,question,answer,phone,options={}){
 const {card=deck.locator('.term-flash'),faceSelector='.term-paper',flipSelector='.term-flip-button',memory='Memory தமிழ்',detailsLabel,concept=false}=options
 const face=card.locator(faceSelector),button=card.locator(flipSelector)
 // WAAPI completion and the React edge-on side swap can cross different frame
 // boundaries. Require the requested face, no running animation and a flat
 // computed transform on two consecutive frames; never merely wait a fixed
 // duration or inspect only one snapshot of getAnimations().
 const settle=async side=>{await card.locator(faceSelector+'[data-side='+side+']').waitFor();await face.evaluate(async(el,side)=>{
  const deadline=performance.now()+3000;let stable=0
  while(performance.now()<deadline){
   await new Promise(r=>requestAnimationFrame(r))
   stable=el.dataset.side===side&&el.getAnimations().length===0&&getComputedStyle(el).transform==='none'?stable+1:0
   if(stable>=2)return
  }
  throw Error('Flashcard did not settle: '+JSON.stringify({side:el.dataset.side,target:side,transform:getComputedStyle(el).transform,animations:el.getAnimations().map(a=>a.playState)}))
 },side)}
 const rootMotion=await page.evaluate(()=>({setting:document.documentElement.classList.contains('reduce-motion'),data:document.documentElement.dataset.reduceMotion}))
 const osMotion=await page.evaluate(()=>matchMedia('(prefers-reduced-motion: reduce)').matches)
 await page.evaluate(()=>{document.documentElement.classList.remove('reduce-motion');delete document.documentElement.dataset.reduceMotion})
 await settle('question')
 const geometry=()=>face.evaluate(el=>({width:el.offsetWidth,height:el.offsetHeight,client:el.clientWidth,scroll:el.scrollWidth,clientHeight:el.clientHeight,scrollHeight:el.scrollHeight}))
 const baseline=await geometry(),windowRect=await deck.boundingBox()
 if(detailsLabel)assert.ok(baseline.scroll<=baseline.client+1&&baseline.scrollHeight<=baseline.clientHeight+1,'Front text clipped')
 try{
 const run=async(mode,kind)=>card.evaluate(async(el,{mode,kind,faceSelector,flipSelector})=>{
  const face=el.querySelector(faceSelector),button=el.querySelector(flipSelector),root=document.documentElement
  if(mode==='setting')root.classList.add('reduce-motion')
  const samples=[],frame=()=>new Promise(r=>requestAnimationFrame(r))
  const start=performance.now(),expected=kind==='rapid'?'question':'answer';let stable=0
  const sample=()=>{
   const style=getComputedStyle(face),matrix=new DOMMatrixReadOnly(style.transform==='none'?undefined:style.transform)
   samples.push({side:face.dataset.side,text:face.textContent,rotated:Math.abs(matrix.m13)>0.03||Math.abs(matrix.m31)>0.03,count:el.querySelectorAll(faceSelector).length,pressed:button.getAttribute('aria-pressed'),width:face.offsetWidth,height:face.offsetHeight,clipped:face.scrollWidth>face.clientWidth+1||face.scrollHeight>face.clientHeight+1,images:el.querySelectorAll('img,figure[data-asset]').length})
  }
  button.click()
  if(kind==='rapid'){await frame();await frame();button.click()}
  // The animation's own duration is 320 ms; scheduling between its two
  // halves can be delayed by a busy renderer/test host. Observe real
  // completion, with a finite watchdog rather than a fixed 650 ms cutoff.
  while(performance.now()-start<3000){
   await frame();sample()
   stable=face.dataset.side===expected&&face.getAnimations().length===0&&getComputedStyle(face).transform==='none'?stable+1:0
   if(samples.length>2&&performance.now()-start>50&&stable>=2)break
  }
  if(stable<2)throw Error('Flashcard animation did not finish: '+JSON.stringify({expected,side:face.dataset.side,elapsed:performance.now()-start,transform:getComputedStyle(face).transform,animations:face.getAnimations().map(a=>a.playState)}))
  const final={side:face.dataset.side,transform:getComputedStyle(face).transform,focused:document.activeElement===button,pressed:button.getAttribute('aria-pressed')}
  if(mode==='setting')root.classList.remove('reduce-motion')
  return {samples,final}
 },{mode,kind,faceSelector,flipSelector})
 const validate=(data,side)=>{
  assert.ok(data.samples.length>0)
  const sizes=new Map()
  for(const x of data.samples){
   assert.equal(x.count,1);assert.equal(x.pressed,String(x.side==='answer'));assert.equal(x.images,0,'Details image exposed on flashcard')
   if(detailsLabel){
    assert.ok(!x.clipped,'Flashcard content overflow '+JSON.stringify({side:x.side,width:x.width,height:x.height}))
    if(sizes.has(x.side))assert.deepEqual([x.width,x.height],sizes.get(x.side),'Layout changed during transform on '+x.side)
    else sizes.set(x.side,[x.width,x.height])
   }
   assert.ok(!x.text.includes(answer))
   if(x.side==='answer'){assert.ok(x.text.includes(memory));assert.ok(!x.text.includes(question))}
   else{assert.ok(x.text.includes(question));assert.ok(!x.text.includes(memory))}
  }
  assert.equal(data.final.side,side);assert.equal(data.final.pressed,String(side==='answer'))
  assert.equal(data.final.transform,'none')
 }
 const restore=async()=>{await button.click();await settle('question')}
 const normal=async()=>{
  const data=await run('normal','single');validate(data,'answer')
  assert.ok(data.samples.some(x=>x.side==='question'&&x.rotated),'outgoing question must visibly rotate')
  assert.ok(data.samples.some(x=>x.side==='answer'&&x.rotated),'incoming answer must visibly rotate')
  await restore()
  const rapid=await run('normal','rapid');validate(rapid,'question')
 }
 const original=page.viewportSize()
 await page.emulateMedia({reducedMotion:'no-preference'})
 await normal()
 if(phone){await page.setViewportSize({width:320,height:original.height});await normal();await page.setViewportSize(original)}
 await page.emulateMedia({reducedMotion:'reduce'})
 const system=await run('system','single');validate(system,'answer');assert.ok(system.samples.every(x=>!x.rotated),'OS reduced-motion must not rotate')
 await restore();await page.emulateMedia({reducedMotion:'no-preference'})
 const setting=await run('setting','single');validate(setting,'answer');assert.ok(setting.samples.every(x=>!x.rotated),'app reduce-motion must not rotate')
 await restore()
 if(detailsLabel)assert.deepEqual(await geometry(),baseline,'Returning to front changed intrinsic geometry')
 if(detailsLabel)assert.deepEqual(await deck.boundingBox(),windowRect,'Flip resized or moved owner window')
 if(detailsLabel){
  // Actual native keyboard activation; button remains the focus target.
  await button.focus();await button.press('Space');await settle('answer')
  assert.ok(await button.evaluate(el=>document.activeElement===el),'Space lost flip focus')
  const back=await geometry();assert.ok(back.scroll<=back.client+1&&back.scrollHeight<=back.clientHeight+1,'Back text clipped')
  const detailsButton=card.getByRole('button',{name:detailsLabel,exact:true})
  await detailsButton.click()
  const details=page.locator('dialog[open]'),image=details.locator('img')
  await image.waitFor();const raster=await image.evaluate(async el=>{
   await el.decode();const c=document.createElement('canvas');c.width=el.naturalWidth;c.height=el.naturalHeight
   const g=c.getContext('2d');g.drawImage(el,0,0);return {width:c.width,height:c.height,pixel:[...g.getImageData(10,10,1,1).data]}
  })
  assert.deepEqual(raster,{width:32,height:32,pixel:[240,32,64,255]},'Restored Details raster altered')
  assert.ok((await details.textContent()).includes(answer),'Details loses full explanation')
  await details.getByRole('button',{name:'Close dialog',exact:true}).click()
  await button.focus();await button.press('Enter');await settle('question')
  assert.ok(await button.evaluate(el=>document.activeElement===el),'Enter lost flip focus')
  assert.equal(await card.locator('img,figure[data-asset]').count(),0)
  assert.deepEqual(await geometry(),baseline)
 }
 console.log('PASS computed two-phase flashcard turn, rapid clicks, single face, and reduced motion '+(phone?'390/320':String(page.viewportSize().width))+(concept?' Concepts':' Terms'))
 }finally{
  await page.emulateMedia({reducedMotion:osMotion?'reduce':'no-preference'})
  await page.evaluate(old=>{document.documentElement.classList.toggle('reduce-motion',old.setting);if(old.data!==undefined)document.documentElement.dataset.reduceMotion=old.data;else delete document.documentElement.dataset.reduceMotion},rootMotion)
 }
}
