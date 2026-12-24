/** Local image-PDF annotation geometry in pixels of the exact exported page.
 * Only the same URI schemes allowed by the saved rich-text sanitizer. */
export type VisualPdfLink=Readonly<{uri:string;x:number;y:number;width:number;height:number}>
export const MAX_PDF_LINKS_PER_PAGE=1024
export function safePdfLinkUrl(value:string){
 if(typeof value!=='string'||value.length>4096)return ''
 try{const url=new URL(value);return ['http:','https:','mailto:'].includes(url.protocol)&&url.href.length<=4096?url.href:''}catch{return ''}
}
