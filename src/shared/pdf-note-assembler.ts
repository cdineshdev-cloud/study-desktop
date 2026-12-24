import {PDFDocument} from 'pdf-lib'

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
 async addPage(buffer:ArrayBuffer){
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
  this.doc.addPage([PAGE_WIDTH,actualHeight]).drawImage(image,{x:MARGIN,y:actualHeight-MARGIN-h,width:w,height:h})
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
