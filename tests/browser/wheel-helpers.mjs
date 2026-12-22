import assert from 'node:assert/strict'
// Test real trusted input, not synthetic WheelEvent (which has no default
// scroll action). Pass active file window and selectors identifying a visible
// descendant and actual scroll container. No changes to product source/data.
export async function assertFileScroll(page,win,{owner,target,phone=false}){
 const scroller=win.locator(owner)
 await scroller.waitFor({state:'visible'})
 const content=win.locator(target).first()
 await content.waitFor({state:'visible'})
 const dimensions=await scroller.evaluate(el=>{
  el.scrollTop=0
  return {height:el.clientHeight,scrollHeight:el.scrollHeight}
 })
 assert.ok(dimensions.scrollHeight>dimensions.height+30,'Fixture must overflow '+owner+': '+JSON.stringify(dimensions))
 const before=await page.evaluate(()=>({root:document.scrollingElement.scrollTop,desktop:document.querySelector('#desktop')?.scrollTop}))
 const [p,c]=await Promise.all([scroller.boundingBox(),content.boundingBox()])
 assert.ok(p&&c,'Scroll owner and target must have visible layout')
 const left=Math.max(p.x,c.x,0),top=Math.max(p.y,c.y,0),right=Math.min(p.x+p.width,c.x+c.width,page.viewportSize().width),bottom=Math.min(p.y+p.height,c.y+c.height,page.viewportSize().height)
 assert.ok(right-left>10&&bottom-top>10,'Target must intersect scroll viewport')
 const x=Math.round((left+right)/2),y=phone?Math.round(top+(bottom-top)*.7):Math.round((top+bottom)/2)
 assert.ok(await content.evaluate((el,{x,y})=>{const hit=document.elementFromPoint(x,y);return hit===el||el.contains(hit)},{x,y}),'Native pointer must hit intended scroll target')
 const id=await win.getAttribute('data-win')
 if(phone){
  // Chromium CDP trusted touch gesture. No preventDefault or DOM scroll calls.
  const client=await page.context().newCDPSession(page)
  const end=Math.max(Math.round(top+8),y-180)
  assert.ok(y-end>20,'Touch gesture target too short')
  try{
   await client.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]})
   for(let i=1;i<=7;i++){
    await client.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y:Math.round(y+(end-y)*i/7)}]})
    await page.waitForTimeout(16)
   }
   await client.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})
  }finally{await client.detach()}
 }else{
  await page.mouse.move(x,y)
  await page.mouse.wheel(0,500)
 }
 await page.waitForFunction(({id,owner})=>{const w=[...document.querySelectorAll('[data-win]')].find(w=>w.getAttribute('data-win')===id);return w?.querySelector(owner)?.scrollTop>0},{id,owner},{timeout:10000})
 assert.deepEqual(await page.evaluate(()=>({root:document.scrollingElement.scrollTop,desktop:document.querySelector('#desktop')?.scrollTop})),before,'File scrolling must not scroll body/desktop')
 console.log('PASS trusted '+(phone?'touch':'wheel')+' on '+target+' → '+owner)
}
