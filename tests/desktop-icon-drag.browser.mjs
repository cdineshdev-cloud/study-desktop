import assert from 'node:assert/strict'
// Call with a disposable Chromium page at desktop home, one synthetic folder
// and Manual sort, before any windows/menus open. This test uses trusted CDP
// touch input, not dispatchEvent or DOM scroll injection.
export async function verifyMobileDesktopIconDrag(page,folderId){
 const tile=page.locator('[data-file-id='+JSON.stringify(folderId)+']')
 await tile.waitFor({state:'visible'})
 const geometry=await tile.evaluate(el=>{
  const grid=el.parentElement,button=el.querySelector('.file-tile'),r=grid.getBoundingClientRect(),t=button.getBoundingClientRect(),css=getComputedStyle(grid)
  const widths=css.gridTemplateColumns.split(/\s+/).map(parseFloat).filter(n=>n>0),gap=parseFloat(css.columnGap)||0,rowGap=parseFloat(css.rowGap)||0,row=parseFloat(css.gridTemplateRows)||parseFloat(css.gridAutoRows)
  const left=r.right-(parseFloat(css.paddingRight)||0)-widths.reduce((a,b)=>a+b,0)-Math.max(0,widths.length-1)*gap,top=r.top+(parseFloat(css.paddingTop)||0)
  const col=Number(el.style.gridColumnStart)-1,oldRow=Number(el.style.gridRowStart)-1
  const y=top+(oldRow+1)*(row+rowGap)+row/2,x=left+widths.slice(0,col).reduce((a,b)=>a+b+gap,0)+widths[col]/2
  const fromX=t.x+t.width/2,fromY=t.y+t.height/2,sourceHit=document.elementFromPoint(fromX,fromY),destHit=document.elementFromPoint(x,y)
  const identify=hit=>hit?{tag:hit.tagName,classes:String(hit.className?.baseVal??hit.className??''),aria:hit.closest('button')?.getAttribute('aria-label')??null}:null
  return {fromX,fromY,toX:x,toY:y,expectedRow:oldRow+2,oldRow:oldRow+1,col:col+1,valid:y<Math.min(r.bottom,innerHeight-60)&&x>=0&&x<innerWidth,sourceHit:identify(sourceHit),destHit:identify(destHit),sourceHitsTile:!!sourceHit&&button.contains(sourceHit),destinationHitsGrid:!!destHit&&grid.contains(destHit),touchAction:getComputedStyle(button).touchAction}
 })
 assert.ok(geometry.valid,'Fixture needs a visible blank cell away from Dock '+JSON.stringify(geometry))
 assert.ok(geometry.sourceHitsTile,'Trusted touch start is intercepted before reaching the file button '+JSON.stringify(geometry))
 assert.ok(geometry.destinationHitsGrid,'Trusted drop target is not within the actual desktop grid '+JSON.stringify(geometry))
 assert.equal(geometry.touchAction,'none','Desktop slot drag must own the touch gesture')
 console.log('DESKTOP_DRAG_GEOMETRY '+JSON.stringify(geometry))
 const cdp=await page.context().newCDPSession(page)
 try{
  const {fromX:x,fromY:y,toX,toY}=geometry
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]})
  await page.waitForTimeout(400)
  for(let i=1;i<=8;i++){await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x+(toX-x)*i/8,y:y+(toY-y)*i/8}]});await page.waitForTimeout(25)}
  await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})
  const released=Date.now()
  try{await page.waitForFunction(({id,row,col})=>{const e=document.querySelector('[data-file-id='+JSON.stringify(id)+']');return e?.style.gridRowStart===String(row)&&e.style.gridColumnStart===String(col)},{id:folderId,row:geometry.expectedRow,col:geometry.col})}catch(error){const diagnosis=await page.evaluate(id=>{const e=document.querySelector('[data-file-id='+JSON.stringify(id)+']');return {actualRow:e?.style.gridRowStart,actualColumn:e?.style.gridColumnStart,desktopScroll:document.querySelector('#desktop')?.scrollTop,toast:document.querySelector('#toast')?.textContent,active:document.querySelector('.window.active')?.getAttribute('aria-label')}},folderId);console.error('DESKTOP_DRAG_FAILED '+JSON.stringify({geometry,diagnosis}));throw error}
  assert.ok(await tile.isVisible())
  assert.equal(await page.locator('.window.active:not([hidden])').count(),0,'Drag must not open folder')
  // A NEW trusted pointerdown immediately after the completed drag must not
  // be swallowed by the previous gesture's trailing-click token.
  const tap=await tile.locator('.file-tile').boundingBox()
  assert.ok(tap,'Moved icon has a tap target')
  const trace=await page.evaluate(({id,x,y})=>{
   const expected=document.querySelector('[data-file-id='+JSON.stringify(id)+'] .file-tile'),hit=document.elementFromPoint(x,y)
   const identify=node=>node instanceof Element?{tag:node.tagName,aria:node.closest('button')?.getAttribute('aria-label'),id:node.closest('[data-file-id]')?.getAttribute('data-file-id'),className:String(node.className?.baseVal??node.className??'')}:null
   const rows=[]
   const handler=e=>{if(rows.length<40)rows.push({type:e.type,trusted:e.isTrusted,pointerType:e.pointerType,pointerId:e.pointerId,detail:e.detail,time:e.timeStamp,button:e.button,target:identify(e.target),x:e.clientX,y:e.clientY})}
   const events=['pointerdown','gotpointercapture','pointermove','pointerup','pointercancel','lostpointercapture','touchstart','touchend','click','contextmenu']
   for(const type of events)document.addEventListener(type,handler,true)
   window.__studyFreshTouchTrace={rows,stop:()=>{for(const type of events)document.removeEventListener(type,handler,true)}}
   return {hitsExpected:!!hit&&!!expected&&expected.contains(hit),hit:identify(hit),focus:identify(document.activeElement)}
  },{id:folderId,x:tap.x+tap.width/2,y:tap.y+tap.height/2})
  assert.ok(trace.hitsExpected,'Fresh touch must hit moved file tile '+JSON.stringify(trace))
  console.log('DESKTOP_FRESH_TAP_HIT '+JSON.stringify(trace))
  assert.ok(Date.now()-released<1000,'Regression needs a new tap inside the old one-second suppression interval')
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:tap.x+tap.width/2,y:tap.y+tap.height/2}]})
  await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})
  try{await page.locator('.window.active[data-entry-id='+JSON.stringify(folderId)+']').waitFor({state:'visible'})}
  finally{
   const actual=await page.evaluate(()=>{const t=window.__studyFreshTouchTrace;t?.stop();delete window.__studyFreshTouchTrace;return {events:t?.rows,windows:[...document.querySelectorAll('.window')].map(w=>({id:w.getAttribute('data-entry-id'),active:w.classList.contains('active')})),toast:document.querySelector('#toast')?.textContent}})
   console.log('DESKTOP_FRESH_TAP_TRACE '+JSON.stringify(actual))
   assert.ok(actual.events?.some(e=>e.type==='pointerdown'&&e.trusted&&e.pointerType==='touch'&&e.target?.id===folderId),'Fresh trusted pointerdown reaches moved tile')
   assert.ok(actual.events?.some(e=>e.type==='pointerup'&&e.trusted&&e.pointerType==='touch'&&e.target?.id===folderId),'Fresh trusted pointerup completes moved tile gesture')
  }
  await page.reload();await tile.waitFor({state:'visible'})
  await page.waitForFunction(({id,row})=>document.querySelector('[data-file-id='+JSON.stringify(id)+']')?.style.gridRowStart===String(row),{id:folderId,row:geometry.expectedRow})
  console.log('PASS trusted touch drag to blank cell, immediate fresh tap opens folder, and position survives reload')
 }finally{await cdp.detach()}
}

// Caller seeds the three sparse icons described in desktop-grid.test.mjs:
// start slot 0, off-axis slot columns+2, aligned slot columns*2 (3+ cols).
// The first row contains only start; old rendered-row counting navigated to
// off-axis icon instead of nearest real directional cell.
export async function verifySparseDesktopKeyboard(page,startId,alignedId){
 const tile=id=>page.locator('#desktop [data-file-id='+JSON.stringify(id)+'] .file-tile')
 await tile(startId).focus()
 await page.keyboard.press('ArrowDown')
 assert.equal(await page.evaluate(()=>document.activeElement?.closest('[data-file-id]')?.getAttribute('data-file-id')),alignedId)
 await page.keyboard.press('ArrowUp')
 assert.equal(await page.evaluate(()=>document.activeElement?.closest('[data-file-id]')?.getAttribute('data-file-id')),startId)
 console.log('PASS trusted sparse ArrowDown/Up focus nearest occupied actual slots')
}
