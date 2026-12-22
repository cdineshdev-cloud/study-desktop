import assert from 'node:assert/strict'
// Call with a disposable Chromium page at desktop home, one synthetic folder
// and Manual sort, before any windows/menus open. This test uses trusted CDP
// touch input, not dispatchEvent or DOM scroll injection.
export async function verifyMobileDesktopIconDrag(page,folderId){
 const tile=page.locator('[data-file-id='+JSON.stringify(folderId)+']')
 await tile.waitFor({state:'visible'})
 const geometry=await tile.evaluate(el=>{
  const grid=el.parentElement,r=grid.getBoundingClientRect(),t=el.getBoundingClientRect(),css=getComputedStyle(grid)
  const widths=css.gridTemplateColumns.split(/\s+/).map(parseFloat).filter(n=>n>0),gap=parseFloat(css.columnGap)||0,rowGap=parseFloat(css.rowGap)||0,row=parseFloat(css.gridTemplateRows)||parseFloat(css.gridAutoRows)
  const left=r.right-(parseFloat(css.paddingRight)||0)-widths.reduce((a,b)=>a+b,0)-Math.max(0,widths.length-1)*gap,top=r.top+(parseFloat(css.paddingTop)||0)
  const col=Number(el.style.gridColumnStart)-1,oldRow=Number(el.style.gridRowStart)-1
  const y=top+(oldRow+1)*(row+rowGap)+row/2,x=left+widths.slice(0,col).reduce((a,b)=>a+b+gap,0)+widths[col]/2
  return {fromX:t.x+t.width/2,fromY:t.y+t.height/2,toX:x,toY:y,expectedRow:oldRow+2,oldRow:oldRow+1,col:col+1,valid:y<Math.min(r.bottom,innerHeight-60)&&x>=0&&x<innerWidth}
 })
 assert.ok(geometry.valid,'Fixture needs a visible blank cell away from Dock')
 const cdp=await page.context().newCDPSession(page)
 try{
  const {fromX:x,fromY:y,toX,toY}=geometry
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]})
  await page.waitForTimeout(400)
  for(let i=1;i<=8;i++){await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x+(toX-x)*i/8,y:y+(toY-y)*i/8}]});await page.waitForTimeout(25)}
  await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})
  await page.waitForFunction(({id,row,col})=>{const e=document.querySelector('[data-file-id='+JSON.stringify(id)+']');return e?.style.gridRowStart===String(row)&&e.style.gridColumnStart===String(col)},{id:folderId,row:geometry.expectedRow,col:geometry.col})
  assert.ok(await tile.isVisible())
  assert.equal(await page.locator('.window.active:not([hidden])').count(),0,'Drag must not open folder')
  await page.reload();await tile.waitFor({state:'visible'})
  await page.waitForFunction(({id,row})=>document.querySelector('[data-file-id='+JSON.stringify(id)+']')?.style.gridRowStart===String(row),{id:folderId,row:geometry.expectedRow})
  console.log('PASS trusted touch drag to actual blank desktop cell and persisted position after reload')
 }finally{await cdp.detach()}
}
