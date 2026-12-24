import assert from 'node:assert/strict'
import {build} from 'esbuild'
const result=await build({entryPoints:['src/desktop/selection-terms-position.ts'],bundle:true,format:'esm',write:false})
const {selectionActionPosition:place,actionWidth:w,actionHeight:h}=await import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].text).toString('base64'))
const bounds=(left,top,right,bottom)=>({left,top,right,bottom})
const viewport=bounds(8,8,312,560),header=bounds(8,44,312,100),toolbar=bounds(8,104,312,220)
function safe(p,view,obstacles=[]){
 assert.ok(p,'placement available')
 assert.ok(p.left>=view.left&&p.top>=view.top&&p.left+w<=view.right&&p.top+h<=view.bottom)
 for(const r of obstacles)assert.ok(p.left+w<=r.left-4||p.left>=r.right+4||p.top+h<=r.top-4||p.top>=r.bottom+4,'no overlap with toolbar or header')
}
// The previous above-selection calculation lands directly in the toolbar.
const selected=bounds(24,224,294,248),below=place(selected,viewport,[header,toolbar])
safe(below,viewport,[header,toolbar]);assert.ok(below.top>=selected.bottom+4)
const wide=bounds(8,8,1200,780),selectAll=bounds(120,260,1050,750),wideTools=bounds(100,212,1080,256)
safe(place(selectAll,wide,[wideTools]),wide,[wideTools])
// A very tall selection can consume the whole viewport. A valid side/gap
// position may still exist; if none exists hide only the automatic action.
const tiny=bounds(8,8,312,280),crowded=bounds(8,8,312,280)
assert.equal(place(selected,tiny,[crowded]),null)
safe(place(selected,tiny,[crowded],{x:150,y:130}),tiny)
const reader=place(bounds(90,160,200,176),viewport,[])
safe(reader,viewport);assert.equal(reader.top,112)
console.log('PASS selection action avoids editor toolbar/header; safe viewport, reader/explicit context, oversized selection and hide fallback')
