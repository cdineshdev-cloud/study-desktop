import {PDFDocument,PDFHexString} from 'pdf-lib'
import {MAX_PDF_LINKS_PER_PAGE,safePdfLinkUrl,type VisualPdfLink} from './pdf-note-links'

const WIDTH=800,MAX_HEIGHT=12000,MAX_PAGE_PIXELS=12_000_000,MAX_NOTE_PIXELS=40_000_000
const MAX_PNG_BYTES=48*1024*1024,MAX_PDF_BYTES=160*1024*1024
const PAGE_WIDTH=595.28,PAGE_HEIGHT=841.89,MARGIN=12
/** Shared assembler for the same-origin worker and the compatibility path.
 * It accepts only bounded local visual PNG pages, never user PDF or HTML. */
export class ImagePdfNote{
 private pixels=0
 private finished=false
 private constructor(private readonly doc:PDFDocument){}
 static async create(title:string){
  const doc=await PDFDocument.create()
  doc.setTitle(title);doc.setSubject('Image-based note export');doc.setProducer('Study Desktop')
  return new ImagePdfNote(doc)
 }
 async addPage(buffer:ArrayBuffer,links:readonly VisualPdfLink[]=[]){
  if(this.finished)throw Error('Image-based PDF is already finished.')
  if(buffer.byteLength<24||buffer.byteLength>MAX_PNG_BYTES)throw Error('A PDF image page is too large or incomplete.')
  const bytes=new Uint8Array(buffer,0,8)
  if(![137,80,78,71,13,10,26,10].every((v,i)=>bytes[i]===v))throw Error('A PDF page is not a valid local PNG.')
  const header=new DataView(buffer,0,24),width=header.getUint32(16),height=header.getUint32(20)
  if(width!==WIDTH||height<1||height>MAX_HEIGHT||width*height>MAX_PAGE_PIXELS)throw Error('A PDF image page exceeds the safe dimensions.')
  this.pixels+=width*height
  if(this.pixels>MAX_NOTE_PIXELS)throw Error('One note is too large for a safe image-based PDF. Use full-file Print / Save as PDF.')
  const image=await this.doc.embedPng(buffer)
  if(image.width!==width||image.height!==height)throw Error('A PDF image page changed dimensions during decoding.')
  const w=PAGE_WIDTH-2*MARGIN,h=image.height*w/image.width,actualHeight=Math.max(PAGE_HEIGHT,h+2*MARGIN)
  const page=this.doc.addPage([PAGE_WIDTH,actualHeight]);page.drawImage(image,{x:MARGIN,y:actualHeight-MARGIN-h,width:w,height:h})
  if(!Array.isArray(links)||links.length>MAX_PDF_LINKS_PER_PAGE)throw Error('Too many PDF link annotations.')
  const scale=w/width
  for(const link of links){
   const uri=safePdfLinkUrl(link?.uri??''),{x,y,width:rw,height:rh}=link||{} as VisualPdfLink
   if(!uri||![x,y,rw,rh].every(Number.isFinite)||x<0||y<0||rw<=0||rh<=0||x+rw>width+.001||y+rh>height+.001)throw Error('A PDF link annotation is invalid.')
   const left=MARGIN+x*scale,right=MARGIN+(x+rw)*scale,top=actualHeight-MARGIN-y*scale,bottom=actualHeight-MARGIN-(y+rh)*scale
   // Hex byte string safely preserves URI punctuation and avoids PDF string
   // escaping/injection. The only action type is URI, never JavaScript/Launch.
   const encoded=Array.from(new TextEncoder().encode(uri),byte=>byte.toString(16).padStart(2,'0')).join('')
   const annotation=this.doc.context.obj({Type:'Annot',Subtype:'Link',Rect:[left,bottom,right,top],Border:[0,0,0],A:{Type:'Action',S:'URI',URI:PDFHexString.of(encoded)}})
   page.node.addAnnot(this.doc.context.register(annotation))
  }
 }
 async finish():Promise<ArrayBuffer>{
  if(this.finished||!this.doc.getPageCount())throw Error('Image-based PDF has no pending pages.')
  this.finished=true
  const data=await this.doc.save({addDefaultPage:false,objectsPerTick:20})
  if(data.byteLength>MAX_PDF_BYTES)throw Error('One image-based PDF is too large for a safe ZIP.')
  // Transfer an exact ArrayBuffer, not a view into a larger backing store.
  if(data.buffer instanceof ArrayBuffer&&data.byteOffset===0&&data.byteLength===data.buffer.byteLength)return data.buffer
  return new Uint8Array(data).buffer
 }
}
