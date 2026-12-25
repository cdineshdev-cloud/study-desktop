/** Serializable, bounded document geometry from the existing sanitized,
 * measured reading article. CSS pixels; x/y origin top-left, text y baseline.
 * Only real authored attachments use `image`; all document text is real text. */
export const SEMANTIC_PDF_A4={width:793.7,height:1122.5} as const
export type SemanticPdfFont='regular'|'bold'|'italic'|'boldItalic'|'mono'
export type SemanticPdfText={kind:'text';x:number;y:number;text:string;font:SemanticPdfFont;size:number;color:string;width?:number;align?:'left'|'center'|'right';transform?:readonly [number,number,number,number,number,number];link?:string;underline?:boolean;strike?:boolean;lineBreak?:boolean;cellSeparator?:boolean}
export type SemanticPdfRect={kind:'rect';x:number;y:number;width:number;height:number;fill?:string;stroke?:string;strokeWidth?:number;radius?:number;leftAccent?:{color:string;width:number}}
export type SemanticPdfLine={kind:'line';x1:number;y1:number;x2:number;y2:number;color:string;width:number}
export type SemanticPdfImage={kind:'image';x:number;y:number;width:number;height:number;bytes:Uint8Array;mime:'image/png'|'image/jpeg'}
export type SemanticPdfPath={kind:'path';d:string;transform?:readonly [number,number,number,number,number,number];fill?:string;stroke?:string;strokeWidth?:number;dash?:readonly number[];dashPhase?:number;lineCap?:'butt'|'round'|'square';lineJoin?:'miter'|'round'|'bevel'}
export type SemanticPdfCommand=SemanticPdfText|SemanticPdfRect|SemanticPdfLine|SemanticPdfImage|SemanticPdfPath
export type SemanticPdfPage={width:number;height:number;background:string;commands:readonly SemanticPdfCommand[]}
export type SemanticPdfBookmark={title:string;page:number;y:number}
export type SemanticPdfDocument={title:string;pages:readonly SemanticPdfPage[];bookmarks?:readonly SemanticPdfBookmark[]}
