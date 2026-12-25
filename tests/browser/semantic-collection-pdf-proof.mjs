/** Native actual download verification independent of the renderer. Poppler
 * extracts Unicode text and paints the generated PDF itself. No DOM text or
 * mock PDF can satisfy this gate, and a hidden text layer over raster pages
 * cannot pass the source-image-size check. All fixtures are synthetic. */
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtemp,readdir,readFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {PDFDocument,PDFName,PDFRawStream} from 'pdf-lib'
export const normalizePdfText=value=>value.normalize('NFC').replace(/\s+/gu,' ').trim()
const run=(tool,args)=>execFileSync(tool,args,{encoding:'utf8',maxBuffer:32*1024*1024,timeout:120000})
function parsePPM(bytes){
 let offset=0
 const token=()=>{while(offset<bytes.length&&bytes[offset]<=32)offset++;while(bytes[offset]===35){while(bytes[offset]!==10&&offset<bytes.length)offset++;while(bytes[offset]<=32)offset++}let start=offset;while(offset<bytes.length&&bytes[offset]>32)offset++;return bytes.toString('ascii',start,offset)}
 assert.equal(token(),'P6');const width=Number(token()),height=Number(token());assert.equal(token(),'255');assert.ok(bytes[offset++]<=32);const pixels=bytes.subarray(offset);assert.equal(pixels.length,width*height*3);return {pixels,width,height}
}
const rgb=value=>value.match(/\d+(?:\.\d+)?/g)?.slice(0,3).map(Number)
export async function proveSemanticCollectionPdf(path,{required,forbidden=[],uri,image=true,ink,paper,hook,minimumPages=1,ordered,exactSequence,keepTogether=[],imageWidthRatio}){
 const bytes=await readFile(path);assert.equal(bytes.subarray(0,5).toString(),'%PDF-');const pdf=await PDFDocument.load(bytes),pages=pdf.getPageCount()
 assert.ok(pages>=minimumPages,`Missing pages: ${pages}`)
 const extracted=run('pdftotext',['-enc','UTF-8',path,'-']),pageTexts=extracted.split('\f').map(normalizePdfText),text=normalizePdfText(extracted);assert.ok(text.length>0,'No selectable text');assert.ok(!text.includes('\ufffd'),'Unicode replacement characters in PDF')
 for(const t of required)assert.ok(text.includes(normalizePdfText(t)),`Missing exact PDF text: ${t}`)
 for(const t of forbidden)assert.ok(!text.includes(t),`Unexpected PDF content: ${t}`)
 if(ordered){let cursor=-1;for(const part of ordered){const next=text.indexOf(normalizePdfText(part),cursor+1);assert.ok(next>cursor,`Missing or reordered PDF content: ${part}`);cursor=next}}
 if(exactSequence)assert.deepEqual([...text.matchAll(exactSequence.pattern)].map(x=>x[1]),exactSequence.expected)
 for(const group of keepTogether)assert.ok(pageTexts.some(page=>group.every(part=>page.includes(normalizePdfText(part)))),`Short card or heading was split across pages: ${group.join(' / ')}`)
 const fonts=run('pdffonts',[path]).trimEnd().split('\n').slice(2);assert.ok(fonts.some(x=>/\byes\s+(?:yes|no)\s+yes\s+\d+\s+\d+\s*$/.test(x)),'PDF lacks embedded font with Unicode mapping')
 const images=pdf.context.enumerateIndirectObjects().map(([,o])=>o).filter(o=>o instanceof PDFRawStream&&o.dict.get(PDFName.of('Subtype'))?.toString()==='/Image');
 assert.ok(image?images.length>=1:images.length===0,'Missing real authored image or unexpected raster in text-only document')
 for(const stream of images){const w=stream.dict.get(PDFName.of('Width'))?.asNumber(),h=stream.dict.get(PDFName.of('Height'))?.asNumber();assert.ok(w<=64&&h<=64,`PDF contains a raster beyond the 32×32 authored fixture: ${w}×${h}`)}
 if(uri){assert.ok(pdf.getPages().some(p=>p.node.Annots()?.size()>0),'Saved link annotation absent');assert.ok(run('pdfinfo',['-url',path]).includes(uri),'Actual safe PDF link URI absent')}
 const detailed=run('pdftotext',['-bbox-layout','-enc','UTF-8',path,'-']);let current=0
 for(const p of detailed.matchAll(/<page width="([\d.]+)" height="([\d.]+)">([\s\S]*?)<\/page>/g)){
  current++;const W=Number(p[1]),H=Number(p[2]),words=[...p[3].matchAll(/<word xMin="(-?[\d.]+)" yMin="(-?[\d.]+)" xMax="(-?[\d.]+)" yMax="(-?[\d.]+)">([\s\S]*?)<\/word>/g)];assert.ok(words.length>0,`Blank PDF page ${current}`)
  for(const [,xs,ys,xe,ye,word] of words){const [x0,y0,x1,y1]=[xs,ys,xe,ye].map(Number);assert.ok(x0>=-.5&&y0>=-.5&&x1<=W+.5&&y1<=H+.5&&x1>x0&&y1>y0,`Clipped PDF text ${word} on page ${current}: ${[x0,y0,x1,y1]}`)}
 }
 assert.equal(current,pages,'No complete text bbox for PDF pages')
 let inkCount=0,bgCount=0,hookCount=0,red=0;const redBoxes=[]
 const fg=ink&&rgb(ink),bg=paper&&rgb(paper),memory=hook&&rgb(hook)
 if(fg||bg||memory||image){const temp=await mkdtemp(join(tmpdir(),'study-pdf-render-'));try{
  run('pdftoppm',['-scale-to','900',path,join(temp,'page')]);const files=(await readdir(temp)).filter(n=>n.endsWith('.ppm'));assert.equal(files.length,pages)
  const near=(p,r,g,b,t)=>p?.length===3&&Math.max(Math.abs(r-p[0]),Math.abs(g-p[1]),Math.abs(b-p[2]))<=t
  for(const file of files){const {pixels,width,height}=parsePPM(await readFile(join(temp,file)));let minX=width,minY=height,maxX=-1,maxY=-1,redPage=0
   for(let i=0;i<pixels.length;i+=3){const [r,g,b]=[pixels[i],pixels[i+1],pixels[i+2]];if(near(fg,r,g,b,35))inkCount++;if(near(bg,r,g,b,25))bgCount++;if(near(memory,r,g,b,9))hookCount++;if(r>200&&g<80&&b<110){red++;redPage++;const index=i/3,x=index%width,y=Math.floor(index/width);minX=Math.min(minX,x);maxX=Math.max(maxX,x);minY=Math.min(minY,y);maxY=Math.max(maxY,y)}}
   if(redPage)redBoxes.push({width:maxX-minX+1,height:maxY-minY+1,pageWidth:width,pageHeight:height,redPixels:redPage})
  }
 }finally{await rm(temp,{recursive:true,force:true})}}
 if(fg)assert.ok(inkCount>100,`Themed ink missing: ${inkCount}`);if(bg)assert.ok(bgCount>500,`Themed card/page fill missing: ${bgCount}`);if(memory)assert.ok(hookCount>300,`Themed memory section missing: ${hookCount}`);if(image)assert.ok(red>300,`Authored photo not visibly rendered: ${red}`)
 if(imageWidthRatio){const largest=redBoxes.sort((a,b)=>b.redPixels-a.redPixels)[0];assert.ok(largest,'No authored image placement bounds');const ratio=largest.width/largest.pageWidth,aspect=largest.width/largest.height;assert.ok(ratio>=imageWidthRatio[0]&&ratio<=imageWidthRatio[1],`Saved image display width not preserved: ${ratio.toFixed(4)} vs ${imageWidthRatio}`);assert.ok(aspect>=.94&&aspect<=1.06,`Square source image stretched/clipped: ${aspect.toFixed(4)}`);assert.ok(largest.redPixels>=largest.width*largest.height*.9,'Authored raster has unexpected holes/clipping')}
 return {bytes:bytes.length,pages,fonts:fonts.length,imageObjects:images.length,selectableCharacters:text.length,inkCount,bgCount,hookCount,red,redBoxes}
}
