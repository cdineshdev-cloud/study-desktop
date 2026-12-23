/** Native Chromium/Firefox/WebKit optional gate integrated by caller in a
 * disposable profile with a NEW modern Note draft, unique title and no assets.
 * Native crop, existing worker, explicit persist, raw Independent IndexedDB. */
import assert from 'node:assert/strict'
import {deflateSync} from 'node:zlib'
function chunk(type,data){const body=Buffer.concat([Buffer.from(type),data]);let crc=0xffffffff;for(const b of body){crc^=b;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0)}const len=Buffer.alloc(4),tail=Buffer.alloc(4);len.writeUInt32BE(data.length);tail.writeUInt32BE((crc^0xffffffff)>>>0);return Buffer.concat([len,body,tail])}
const pixels=[255,0,0,255,12,34,56,255,0,255,0,255,0,0,255,255]
function fixture(){const hdr=Buffer.alloc(13);hdr.writeUInt32BE(2);hdr.writeUInt32BE(2,4);hdr[8]=8;hdr[9]=6;return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',hdr),chunk('IDAT',deflateSync(Buffer.from([0,...pixels.slice(0,8),0,...pixels.slice(8)]))),chunk('IEND',Buffer.alloc(0))])}
const btn=(scope,name)=>scope.getByRole('button',{name,exact:true})
async function dbAssets(page){return page.evaluate(async()=>{
 const pointer=JSON.parse(localStorage.getItem('study.desktop.active-library.v1')||'null'),name=pointer?.active.name||'study-desktop'
 const db=await new Promise((resolve,reject)=>{const r=indexedDB.open(name);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);r.onupgradeneeded=()=>{r.transaction.abort();reject(Error('Unexpected database creation'))}})
 try{const assets=await new Promise((res,rej)=>{const r=db.transaction('assets','readonly').objectStore('assets').getAll();r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)})
 const out=[];for(const a of assets.filter(a=>a.name.startsWith('crop-gate-'))){const url=URL.createObjectURL(a.blob),img=new Image();try{img.src=url;await img.decode();const c=document.createElement('canvas');c.width=img.naturalWidth;c.height=img.naturalHeight;const ctx=c.getContext('2d',{willReadFrequently:true});ctx.drawImage(img,0,0);out.push({name:a.name,mime:a.blob.type,w:c.width,h:c.height,pixels:[...ctx.getImageData(0,0,c.width,c.height).data],size:a.blob.size})}finally{URL.revokeObjectURL(url)}}return out
 }finally{db.close()}
 })}
export async function runImageChoiceGate({page,win}){
 const dialog=page.getByRole('dialog',{name:'Insert image',exact:true})
 const pick=async(name)=>{const f=page.waitForEvent('filechooser');await btn(win,'Insert image').click();await(await f).setFiles({name,mimeType:'image/png',buffer:fixture()});await dialog.waitFor();assert.equal(await dialog.getByRole('switch',{name:'HD image'}).isChecked(),false);assert.equal(await dialog.getByRole('radio',{name:/Save in File/}).isChecked(),true);assert.equal(await dialog.getByRole('radio',{name:/Save to Cloud/}).isDisabled(),true);assert.equal(await dialog.getByText('HD images may increase your backup file size.',{exact:false}).count(),0)}
 const select=async()=>{await btn(dialog,'Crop image').click();await dialog.locator('.image-crop-rect').waitFor();await dialog.getByRole('spinbutton',{name:'Left'}).fill('1');await dialog.getByRole('spinbutton',{name:'Height'}).fill('1')}
 const staged=async name=>{await win.locator('img[alt="'+name+'"]').waitFor({state:'visible'});assert.equal((await dbAssets(page)).length,0)}
 assert.equal((await dbAssets(page)).length,0)
 await pick('crop-gate-cancel.png');await select();await btn(dialog,'Confirm crop').click();await btn(dialog,'Cancel').click();assert.equal(await win.locator('img[alt="crop-gate-cancel.png"]').count(),0)
 await pick('crop-gate-full.png');await select();await btn(dialog,'Discard crop changes').click();await dialog.getByRole('switch',{name:'HD image'}).check();await dialog.getByText('HD images may increase your backup file size.',{exact:false}).waitFor();await btn(dialog,'Save').click();await staged('crop-gate-full.png')
 await pick('crop-gate-hd.png');await select();await btn(dialog,'Confirm crop').click();await dialog.getByRole('switch',{name:'HD image'}).check();await dialog.getByText('HD images may increase your backup file size.',{exact:false}).waitFor();await btn(dialog,'Save').click();await staged('crop-gate-hd.png')
 await pick('crop-gate-compressed.png');await select();await btn(dialog,'Confirm crop').click();await btn(dialog,'Save').click();await staged('crop-gate-compressed.png')
 await btn(win,'Save note').click();await btn(win,'Edit note').waitFor()
 const byName=Object.fromEntries((await dbAssets(page)).map(a=>[a.name,a]));assert.equal(Object.keys(byName).length,3)
 for(const name of ['crop-gate-hd.png','crop-gate-compressed.png']){const a=byName[name];assert.equal(a.mime,'image/webp');assert.deepEqual([a.w,a.h,a.pixels],[1,1,[12,34,56,255]])}
 assert.equal(byName['crop-gate-full.png'].mime,'image/webp');assert.deepEqual([byName['crop-gate-full.png'].w,byName['crop-gate-full.png'].h,byName['crop-gate-full.png'].pixels],[2,2,pixels])
 assert.ok(byName['crop-gate-compressed.png'].size<=300000)
 console.log('IMAGE_CHOICE_NATIVE '+JSON.stringify(byName))
}
