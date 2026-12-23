import assert from 'node:assert/strict'

// Operate the live built Terms entry point and sample real computed matrices,
// not the presence of a CSS class. Existing pages-browser also exercises native
// pointer/keyboard/touch activation and details behavior.
export async function verifyFlashcardMotion(page,deck,question,answer,phone){
 const card=deck.locator('.term-flash')
 const run=async(mode,kind)=>card.evaluate(async(el,{mode,kind})=>{
  const face=el.querySelector('.term-paper'),button=el.querySelector('.term-flip-button'),root=document.documentElement
  if(mode==='setting')root.classList.add('reduce-motion')
  const samples=[],frame=()=>new Promise(r=>requestAnimationFrame(r))
  const start=performance.now()
  const sample=()=>{
   const style=getComputedStyle(face),matrix=new DOMMatrixReadOnly(style.transform==='none'?undefined:style.transform)
   samples.push({side:face.dataset.side,text:face.textContent,rotated:Math.abs(matrix.m13)>0.03||Math.abs(matrix.m31)>0.03,count:el.querySelectorAll('.term-paper').length,pressed:button.getAttribute('aria-pressed')})
  }
  button.click()
  if(kind==='rapid'){await frame();await frame();button.click()}
  while(performance.now()-start<650){await frame();sample();if(samples.length>2&&performance.now()-start>50&&face.getAnimations().length===0&&((kind==='rapid'&&face.dataset.side==='question')||(kind!=='rapid'&&face.dataset.side==='answer')))break}
  const final={side:face.dataset.side,transform:getComputedStyle(face).transform,focused:document.activeElement===button,pressed:button.getAttribute('aria-pressed')}
  if(mode==='setting')root.classList.remove('reduce-motion')
  return {samples,final}
 },{mode,kind})
 const validate=(data,side)=>{
  assert.ok(data.samples.length>0)
  for(const x of data.samples){
   assert.equal(x.count,1);assert.equal(x.pressed,String(x.side==='answer'))
   assert.ok(!x.text.includes(answer))
   if(x.side==='answer'){assert.ok(x.text.includes('Memory தமிழ்'));assert.ok(!x.text.includes(question))}
   else{assert.ok(x.text.includes(question));assert.ok(!x.text.includes('Memory தமிழ்'))}
  }
  assert.equal(data.final.side,side);assert.equal(data.final.pressed,String(side==='answer'))
  assert.equal(data.final.transform,'none')
 }
 const restore=async()=>{await card.locator('.term-flip-button').click();await card.locator('.term-paper[data-side=question]').waitFor();await page.waitForFunction(()=>document.querySelector('.term-paper')?.getAnimations().length===0)}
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
 console.log('PASS computed two-phase flashcard turn, rapid clicks, single face, and reduced motion '+(phone?'390/320':'1280'))
}
