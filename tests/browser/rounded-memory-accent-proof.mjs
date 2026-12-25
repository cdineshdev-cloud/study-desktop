/** Actual rendered pixels, not a CSS-radius assertion. The accent's left
 * edge must turn inward at both corners rather than running square. */
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {readFile,mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
export async function proveRoundedMemoryAccent(page,bytes,cssColor){
 const rgb=cssColor.match(/\d+(?:\.\d+)?/g)?.slice(0,3).map(Number);assert.equal(rgb?.length,3)
 const proof=await page.evaluate(async({base64,rgb})=>{
  const image=await createImageBitmap(new Blob([Uint8Array.from(atob(base64),v=>v.charCodeAt(0))],{type:'image/png'})),w=image.width,h=image.height,c=new OffscreenCanvas(w,h),ctx=c.getContext('2d');ctx.drawImage(image,0,0);image.close();const data=ctx.getImageData(0,0,w,h).data
  const near=(x,y)=>{const i=(y*w+x)*4;return Math.max(Math.abs(data[i]-rgb[0]),Math.abs(data[i+1]-rgb[1]),Math.abs(data[i+2]-rgb[2]))<=12}
  let best={length:0,x:0,top:0,bottom:0}
  for(let x=0;x<w/3;x++){let start=0,run=0;for(let y=0;y<h;y++){if(near(x,y)){if(!run)start=y;run++;if(run>best.length)best={length:run,x,top:start,bottom:y}}else run=0}}
  const rows=[];for(let y=Math.max(0,best.top-Math.floor(w*.025));y<=Math.min(h-1,best.bottom+Math.floor(w*.025));y++){let left=w;for(let x=Math.max(0,best.x-Math.floor(w*.01));x<Math.min(w,best.x+Math.floor(w*.025));x++)if(near(x,y))left=Math.min(left,x);if(left<w)rows.push({y,left})}
  const middle=rows.filter(r=>r.y>=best.top+best.length*.3&&r.y<=best.top+best.length*.7),left=middle.length?Math.min(...middle.map(r=>r.left)):null
  return {width:w,height:h,...best,topInset:left===null?null:rows[0].left-left,bottomInset:left===null?null:rows.at(-1).left-left}
 },{base64:bytes.toString('base64'),rgb})
 assert.ok(proof.length>=20&&proof.topInset>=2&&proof.bottomInset>=2,'Actual accent stripe has square/missing corners: '+JSON.stringify(proof))
 return proof
}
export async function proveRoundedPdfMemoryAccent(page,path,cssColor){
 const dir=await mkdtemp(join(tmpdir(),'study-pdf-memory-corner-')),out=join(dir,'page')
 try{execFileSync('pdftoppm',['-f','1','-l','1','-r','144','-png','-singlefile',path,out],{timeout:60000});return await proveRoundedMemoryAccent(page,await readFile(out+'.png'),cssColor)}finally{await rm(dir,{recursive:true,force:true})}
}
