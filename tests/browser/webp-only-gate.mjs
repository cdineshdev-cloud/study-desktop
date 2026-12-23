import {legacyCommitted,saveLegacyDraft} from './manual-legacy-save.mjs'
/** Actual browser focused gate. Caller supplies booted Study Desktop note window.
 * All fixture uploads go through real file picker, actual worker & normal save.
 * Read-only independent IndexedDB and browser decoding. No production data. */
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {deflateSync} from 'node:zlib'
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
const fixture=filename=>readFile(new URL('../fixtures/'+filename,import.meta.url))
const sha=async bytes=>Buffer.from(await crypto.subtle.digest('SHA-256',bytes)).toString('hex')
function chunk(type,data){const body=Buffer.concat([Buffer.from(type),data]);let crc=0xffffffff;for(const b of body){crc^=b;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0)}const len=Buffer.alloc(4),tail=Buffer.alloc(4);len.writeUInt32BE(data.length);tail.writeUInt32BE((crc^0xffffffff)>>>0);return Buffer.concat([len,body,tail])}
function metadataPNG(){const hdr=Buffer.alloc(13);hdr.writeUInt32BE(1);hdr.writeUInt32BE(1,4);hdr[8]=8;hdr[9]=6;return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',hdr),chunk('tEXt',Buffer.from('Description\\0metadata')),chunk('IDAT',deflateSync(Buffer.from([0,20,110,180,255]))),chunk('IEND',Buffer.alloc(0))])}
function entropyPNG(){
 const w=384,h=384,hdr=Buffer.alloc(13);hdr.writeUInt32BE(w);hdr.writeUInt32BE(h,4);hdr[8]=8;hdr[9]=6
 const raw=Buffer.alloc(h*(w*4+1));let seed=0x28105
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){const p=y*(w*4+1)+1+x*4;for(let k=0;k<3;k++){seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;raw[p+k]=seed>>>24}raw[p+3]=255}
 return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',hdr),chunk('IDAT',deflateSync(raw)),chunk('IEND',Buffer.alloc(0))])
}
async function independentlyRead(page,filename,source,mime){
 return page.evaluate(async({filename,base64,mime})=>{
  const pointer=JSON.parse(localStorage.getItem('study.desktop.active-library.v1')||'null'),name=pointer?.active.name||'study-desktop'
  const db=await new Promise((resolve,reject)=>{const r=indexedDB.open(name);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);r.onupgradeneeded=()=>{r.transaction.abort();reject(Error('Unexpected database creation'))}})
  const all=table=>new Promise((resolve,reject)=>{const r=db.transaction(table,'readonly').objectStore(table).getAll();r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)})
  const raster=async blob=>{const url=URL.createObjectURL(blob),img=new Image();try{img.src=url;await img.decode();const canvas=document.createElement('canvas');canvas.width=img.naturalWidth;canvas.height=img.naturalHeight;const ctx=canvas.getContext('2d',{willReadFrequently:true});ctx.drawImage(img,0,0);return {w:canvas.width,h:canvas.height,p:ctx.getImageData(0,0,canvas.width,canvas.height).data}}finally{URL.revokeObjectURL(url)}}
  try{
   const assets=await all('assets'),rows=await all('entries'),matches=assets.filter(a=>a.name===filename)
   if(!matches.length)return {count:assets.length,found:0}
   if(matches.length!==1)throw Error('Duplicate fixture name unexpectedly stored')
   const a=matches[0],bytes=new Uint8Array(await a.blob.arrayBuffer()),original=Uint8Array.from(atob(base64),c=>c.charCodeAt(0))
   const refs=rows.some(e=>e.html&&new DOMParser().parseFromString(e.html,'text/html').querySelector('figure[data-asset="'+a.id+'"]'))
   if(!refs)return {count:assets.length,found:0}
   const pixels=await raster(new Blob([original],{type:mime})),stored=await raster(a.blob)
   let paper=null
   if(filename==='webp-scan-paper.png'&&pixels.w===stored.w&&pixels.h===stored.h){
    const w=pixels.w,h=pixels.h,src=pixels.p,dst=stored.p,mask=new Uint8Array(w*h),prefix=new Uint32Array((w+1)*(h+1))
    const edge=(i,j)=>Math.max(Math.abs(src[4*i]-src[4*j]),Math.abs(src[4*i+1]-src[4*j+1]),Math.abs(src[4*i+2]-src[4*j+2]))>=18
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=y*w+x,rgb=[src[4*i],src[4*i+1],src[4*i+2]];if(src[4*i+3]!==255||Math.min(...rgb)<205||Math.max(...rgb)-Math.min(...rgb)>20)mask[i]=1;if(x+1<w&&edge(i,i+1))mask[i]=mask[i+1]=1;if(y+1<h&&edge(i,i+w))mask[i]=mask[i+w]=1}
    for(let y=1;y<=h;y++)for(let x=1;x<=w;x++){const i=y*(w+1)+x;prefix[i]=mask[(y-1)*w+x-1]+prefix[i-1]+prefix[i-w-1]-prefix[i-w-2]}
    let changed=0,protectedCount=0,sum=0,sq=0,max=0,valid=true
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=4*(y*w+x),x0=Math.max(0,x-2),x1=Math.min(w,x+3),y0=Math.max(0,y-2),y1=Math.min(h,y+3),protectedArea=prefix[y1*(w+1)+x1]-prefix[y0*(w+1)+x1]-prefix[y1*(w+1)+x0]+prefix[y0*(w+1)+x0],delta=dst[i]-src[i];if(protectedArea)protectedCount++;if(src[i+3]!==dst[i+3]||dst[i+1]-src[i+1]!==delta||dst[i+2]-src[i+2]!==delta||Math.abs(delta)>2||(protectedArea&&delta))valid=false;if(delta)changed++;max=Math.max(max,Math.abs(delta));sum+=Math.abs(delta);sq+=delta*delta}
    paper={valid,changed,protectedCount,maxChannelDelta:max,mae:sum/(w*h),psnr:sq===0?99:10*Math.log10(255*255*w*h/sq),dimensions:[w,h]}
   }
   return {count:assets.length,found:1,mime:a.blob.type,webp:String.fromCharCode(...bytes.slice(0,4))==='RIFF'&&String.fromCharCode(...bytes.slice(8,12))==='WEBP',pixelExact:pixels.w===stored.w&&pixels.h===stored.h&&pixels.p.every((v,i)=>v===stored.p[i]),paper,base64:btoa(Array.from({length:Math.ceil(bytes.length/32768)},(_,i)=>String.fromCharCode(...bytes.slice(i*32768,(i+1)*32768))).join('')),bytes:bytes.length}
  }finally{db.close()}
 },{filename,base64:source.toString('base64'),mime})
}
async function waitProof(page,name,source,mime){const deadline=Date.now()+60000;let last,toast='';while(Date.now()<deadline){last=await independentlyRead(page,name,source,mime);if(last.found)return last;const status=page.locator('#toast');if(await status.isVisible()){toast=await status.innerText();if(/Nothing was saved/.test(toast))throw Error('Upload rejected '+name+': '+toast)}await sleep(150)}throw Error('Missing committed image '+name+'; last proof '+JSON.stringify(last)+'; toast '+toast)}
async function choose(page,win,name,bytes,mime){const p=page.waitForEvent('filechooser');await win.getByRole('button',{name:'Insert image',exact:true}).click();await(await p).setFiles({name,mimeType:mime,buffer:bytes});await page.getByRole('dialog',{name:'Insert image',exact:true}).getByRole('button',{name:'Save',exact:true}).click()}
export async function runWebpOnlyGate({page,win}){
 const jpeg=await fixture('webp-only-compact-whiteboard.jpg'),png=await fixture('adaptive-tamil-study.png')
 const profile=await fixture('chromium-srgb-456.icc')
 assert.equal(profile.length,456);assert.equal(await sha(profile),'12afb4d9953adee0607d347daee5b78b18d6b3cab2d572b88970703f5edb37bc')
 const app2=(payload=profile,sequence=1,count=1)=>{const header=Buffer.alloc(4);header[0]=255;header[1]=226;header.writeUInt16BE(payload.length+16,2);return Buffer.concat([header,Buffer.from('ICC_PROFILE\0'),Buffer.from([sequence,count]),payload])}
 const withProfile=(jpg,...segments)=>Buffer.concat([jpg.subarray(0,20),...segments,jpg.subarray(20)])
 const checks=[]
 for(const [name,source,mime] of [['webp-native-jpeg.jpg',jpeg,'image/jpeg'],['webp-native-known-srgb.jpg',withProfile(jpeg,app2()),'image/jpeg'],['webp-native-tamil.png',png,'image/png']]){
  const before=await legacyCommitted(win);await choose(page,win,name,source,mime);await saveLegacyDraft(win,before);const proof=await waitProof(page,name,source,mime)
  assert.equal(proof.mime,'image/webp');assert.ok(proof.bytes<=300000&&proof.webp&&proof.pixelExact,'Study screenshot/JPEG must decode pixel-identically')
  checks.push({name,sourceBytes:source.length,webpBytes:proof.bytes})
  if(mime==='image/png'){
   const prior=Buffer.from(proof.base64,'base64'),name='webp-existing.webp'
   const before=await legacyCommitted(win);await choose(page,win,name,prior,'image/webp');await saveLegacyDraft(win,before);const existing=await waitProof(page,name,prior,'image/webp')
   assert.equal(await sha(Buffer.from(existing.base64,'base64')),await sha(prior));assert.ok(existing.pixelExact)
  }
 }
 const scan=await fixture('paper-scan-reference.png'),scanName='webp-scan-paper.png',beforeScan=await legacyCommitted(win);await choose(page,win,scanName,scan,'image/png');await saveLegacyDraft(win,beforeScan);const scanProof=await waitProof(page,scanName,scan,'image/png')
 assert.equal(scanProof.mime,'image/webp');assert.ok(scanProof.webp&&scanProof.bytes<=300000)
 assert.ok(scanProof.paper?.valid&&scanProof.paper.changed>0&&scanProof.paper.protectedCount>0&&scanProof.paper.maxChannelDelta<=2&&scanProof.paper.mae<=1.2&&scanProof.paper.psnr>=45,JSON.stringify(scanProof.paper))
 assert.deepEqual(scanProof.paper.dimensions,[768,640]);checks.push({name:scanName,sourceBytes:scan.length,webpBytes:scanProof.bytes,paper:scanProof.paper})
 const changed=Buffer.from(profile);changed[300]^=1
 for(const [name,source] of [['webp-reject-unknown-icc.jpg',withProfile(jpeg,app2(changed))],['webp-reject-duplicate-icc.jpg',withProfile(jpeg,app2(),app2())]]){
  const before=await independentlyRead(page,name,source,'image/jpeg');await choose(page,win,name,source,'image/jpeg');await page.locator('#toast').filter({hasText:'Nothing was saved'}).waitFor({state:'visible',timeout:30000});const after=await independentlyRead(page,name,source,'image/jpeg');assert.equal(after.found,0);assert.equal(after.count,before.count);await page.locator('#toast').filter({hasText:'Nothing was saved'}).waitFor({state:'hidden',timeout:10000})
 }
 const before=await independentlyRead(page,'webp-reject.png',metadataPNG(),'image/png')
 await choose(page,win,'webp-reject.png',metadataPNG(),'image/png')
 await page.locator('#toast').filter({hasText:'Nothing was saved'}).waitFor({state:'visible',timeout:30000})
 const after=await independentlyRead(page,'webp-reject.png',metadataPNG(),'image/png');assert.equal(after.found,0);assert.equal(after.count,before.count)
 // The previous 1280x800 synthetic whiteboard JPEG is deliberately too
 // complex for the required pixel-exact 300KB budget.  Keep it as a real
 // refusal case, rather than weakening the cap or the exact study-pixel gate.
 const largeJpeg=await fixture('webp-only-whiteboard.jpg'),largeName='webp-large-study-jpeg.jpg',largeBefore=await independentlyRead(page,largeName,largeJpeg,'image/jpeg')
 await choose(page,win,largeName,largeJpeg,'image/jpeg')
 await page.locator('#toast').filter({hasText:'300 KB'}).waitFor({state:'visible',timeout:30000})
 const largeAfter=await independentlyRead(page,largeName,largeJpeg,'image/jpeg');assert.equal(largeAfter.found,0);assert.equal(largeAfter.count,largeBefore.count)
 assert.equal(await win.locator('img[alt="'+largeName+'"]').count(),0)
 await page.locator('#toast').filter({hasText:'300 KB'}).waitFor({state:'hidden',timeout:10000})
 const profiledLarge=withProfile(largeJpeg,app2()),profiledName='webp-large-profiled-study-jpeg.jpg',profiledBefore=await independentlyRead(page,profiledName,profiledLarge,'image/jpeg')
 await choose(page,win,profiledName,profiledLarge,'image/jpeg');await page.locator('#toast').filter({hasText:'300 KB'}).waitFor({state:'visible',timeout:30000});const profiledAfter=await independentlyRead(page,profiledName,profiledLarge,'image/jpeg');assert.equal(profiledAfter.found,0);assert.equal(profiledAfter.count,profiledBefore.count)
 await page.locator('#toast').filter({hasText:'300 KB'}).waitFor({state:'hidden',timeout:10000})
 const entropy=entropyPNG(),capName='webp-cap-refusal.png',capBefore=await independentlyRead(page,capName,entropy,'image/png')
 await choose(page,win,capName,entropy,'image/png')
 await page.locator('#toast').filter({hasText:'300 KB'}).waitFor({state:'visible',timeout:30000})
 const capAfter=await independentlyRead(page,capName,entropy,'image/png');assert.equal(capAfter.found,0);assert.equal(capAfter.count,capBefore.count)
 assert.equal(await win.locator('img[alt="'+capName+'"]').count(),0)
 console.log('WEBP_ONLY_NATIVE '+JSON.stringify({checks,largeJpegCapRefused:true,largeJpegSourceBytes:largeJpeg.length,capRefused:true,capSourceBytes:entropy.length}))
 return checks
}
