/** Local real-text PDF engine. HarfBuzz shapes complete script runs, then
 * groups visible outline glyphs into logical Unicode clusters. Each cluster
 * becomes a real Type3 vector glyph (Tj text operator + exact ToUnicode).
 * There is no rasterized page, hidden duplicate text, or network font access. */
import * as hb from 'harfbuzzjs'
import {PDFDocument,PDFName,PDFHexString,drawSvgPath,rgb,beginText,endText,setFontAndSize,setTextMatrix,showText,setFillingColor,pushGraphicsState,popGraphicsState,concatTransformationMatrix,setLineJoin,LineCapStyle,LineJoinStyle,type PDFPage,type PDFRef} from 'pdf-lib'
import type {SemanticPdfDocument,SemanticPdfFont,SemanticPdfPage,SemanticPdfText,SemanticPdfCommand,SemanticPdfPath,SemanticPdfImage} from './semantic-pdf-model'
import {safePdfLinkUrl,MAX_PDF_LINKS_PER_PAGE} from './pdf-note-links'
const PX=.75,MAX_PAGES=150,MAX_COMMANDS=100_000,MAX_TEXT=1_000_000,MAX_PATH=2_000_000,MAX_MEDIA=48*1024*1024,MAX_IMAGE=12*1024*1024,MAX_PIXELS=24_000_000,MAX_TOTAL_PIXELS=32_000_000,MAX_GLYPHS=5000,MAX_OUTLINE=32*1024*1024,MAX_BYTES=160*1024*1024,FONT_CAP=250,MAX_EFFECTIVE_COORD=10_000_000,MAX_AFFINE_SCALE=1000
const num=(n:number)=>Number(n.toFixed(4)),hex=(n:number,width=2)=>n.toString(16).padStart(width,'0').toUpperCase()
const assert=(ok:unknown,message:string)=>{if(!ok)throw Error(message)}
const isNum=(x:unknown)=>typeof x==='number'&&Number.isFinite(x)
const limited=(n:unknown,min:number,max:number,message='PDF geometry is out of bounds.')=>{assert(isNum(n)&&(n as number)>=min&&(n as number)<=max,message);return n as number}
type RGBA={r:number;g:number;b:number;a:number}
function color(value?:string):RGBA{
 if(value==='transparent')return {r:0,g:0,b:0,a:0}
 assert(typeof value==='string'&&value.length<=80,'Invalid PDF color.')
 const s=value!.trim();let m=/^#([0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(s)
 if(m){const h=m[1].length<=4?[...m[1]].map(c=>c+c).join(''):m[1],p=h.match(/../g)!.map(v=>parseInt(v,16)/255);return {r:p[0],g:p[1],b:p[2],a:p[3]??1}}
 m=/^rgba?\(([^)]+)\)$/i.exec(s);if(m){const p=m[1].split(/[,\s/]+/).filter(Boolean).map(Number);assert((p.length===3||p.length===4)&&p.slice(0,3).every(v=>isNum(v)&&v>=0&&v<=255)&&(p.length===3||isNum(p[3])&&p[3]>=0&&p[3]<=1),'Invalid PDF RGB color.');return {r:p[0]/255,g:p[1]/255,b:p[2]/255,a:p[3]??1}}
 m=/^color\(srgb\s+([^)]+)\)$/i.exec(s);if(m){const p=m[1].split(/[\s/]+/).filter(Boolean).map(Number);assert((p.length===3||p.length===4)&&p.every(v=>isNum(v)&&v>=0&&v<=1),'Invalid PDF sRGB color.');return {r:p[0],g:p[1],b:p[2],a:p[3]??1}}
 throw Error('Unsupported PDF color. Use a normalized RGB or hex color.')
}
const solid=(c:RGBA)=>rgb(c.r,c.g,c.b)
const composite=(c:RGBA,b:RGBA):RGBA=>({r:c.r*c.a+b.r*(1-c.a),g:c.g*c.a+b.g*(1-c.a),b:c.b*c.a+b.b*(1-c.a),a:1})
const white={r:1,g:1,b:1,a:1}
type Matrix=readonly [number,number,number,number,number,number]
const identity:Matrix=[1,0,0,1,0,0]
function matrix(v?:Matrix):Matrix{if(v===undefined)return identity;assert(Array.isArray(v)&&v.length===6&&v.every(x=>isNum(x)&&Math.abs(x)<=100000),'Invalid PDF affine transform.');assert(v.slice(0,4).every(x=>Math.abs(x)<=MAX_AFFINE_SCALE),'PDF transform scale exceeds safe limits.');assert(Math.abs(v[0]*v[3]-v[1]*v[2])>=1e-9,'Singular PDF transform.');return v}
const point=(m:Matrix,x:number,y:number)=>[m[0]*x+m[2]*y+m[4],m[1]*x+m[3]*y+m[5]] as const
function pathChecked(d:string){assert(typeof d==='string'&&d.length>0&&d.length<=300_000&&/^\s*[Mm]/.test(d)&&/^[MmZzLlHhVvCcSsQqTtAa0-9eE+.,\-\s]+$/.test(d),'Unsupported or invalid PDF vector path.');for(const s of d.match(/[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/g)??[])limited(Number(s),-1_000_000,1_000_000,'PDF path coordinate too large.');return d}
function effectivePoint(m:Matrix,x:number,y:number){assert(isNum(x)&&isNum(y),'Invalid parsed PDF geometry.');const [xx,yy]=point(m,x,y);assert(isNum(xx)&&isNum(yy)&&Math.abs(xx)<=MAX_EFFECTIVE_COORD&&Math.abs(yy)<=MAX_EFFECTIVE_COORD,'Transformed PDF geometry exceeds safe coordinate bounds.')}
/** Validate the actual absolute PDF path operators created by the same pinned
 * library used for painting. This catches relative accumulation, reflected
 * controls, arc-to-Bezier expansion and malformed numeric arguments, not only
 * raw SVG tokens or the separate affine matrix. */
function validateEffectivePath(d:string,m:Matrix){
 const ops=drawSvgPath(d,{x:0,y:0,scale:1,borderWidth:0,color:undefined,borderColor:undefined})
 assert(ops.length<=100_000,'PDF vector path has too many expanded operators.')
 for(const op of ops){const tokens=op.toString().trim().split(/\s+/),kind=tokens.pop()!
  if(!['m','l','c','v','y'].includes(kind))continue
  const expected=kind==='m'||kind==='l'?2:kind==='c'?6:4;assert(tokens.length===expected,'Invalid parsed PDF path operator.')
  for(let i=0;i<tokens.length;i+=2)effectivePoint(m,Number(tokens[i]),Number(tokens[i+1]))
 }
}
function validateDoc(doc:SemanticPdfDocument){assert(doc&&typeof doc.title==='string'&&doc.title.length<=1000&&Array.isArray(doc.pages)&&doc.pages.length>=1&&doc.pages.length<=MAX_PAGES,'PDF document exceeds supported page limits.');let commands=0,text=0,path=0,media=0;if(doc.bookmarks!==undefined){assert(Array.isArray(doc.bookmarks)&&doc.bookmarks.length<=5000,'Too many PDF bookmarks.');for(const b of doc.bookmarks){assert(typeof b.title==='string'&&b.title.length>0&&b.title.length<=500&&Number.isInteger(b.page)&&b.page>=0&&b.page<doc.pages.length,'Invalid PDF bookmark.');limited(b.y,0,doc.pages[b.page].height+1)}}for(const p of doc.pages){limited(p.width,100,3000);limited(p.height,100,4000);color(p.background);assert(Array.isArray(p.commands),'PDF page has invalid geometry commands.');commands+=p.commands.length;for(const c of p.commands){assert(c&&typeof c.kind==='string','Invalid PDF command.');if(c.kind==='text'){assert(typeof c.text==='string'&&c.text.length<=16000,'One PDF text run is too long.');text+=c.text.length}else if(c.kind==='path'){path+=pathChecked(c.d).length}else if(c.kind==='image'){assert(c.bytes instanceof Uint8Array&&c.bytes.byteLength<=MAX_IMAGE,'PDF attachment is too large.');media+=c.bytes.byteLength}}}assert(commands<=MAX_COMMANDS&&text<=MAX_TEXT&&path<=MAX_PATH&&media<=MAX_MEDIA,'PDF exceeds safe text/vector/media limits. Split the document. Nothing was exported.')}
type Script='ta'|'latin'
const segmenter=new Intl.Segmenter('ta',{granularity:'grapheme'})
const fonts=['regular','bold','italic','boldItalic','mono'] as const
function scriptRuns(text:string){const out:{script:Script;text:string}[]=[];for(const {segment}of segmenter.segment(text)){const script:Script=/[\u0b80-\u0bff]/u.test(segment)?'ta':'latin';const prior=out.at(-1);if(prior?.script===script)prior.text+=segment;else out.push({script,text:segment})}return out}
type ShapedGlyph={gid:number;xAdvance:number;yAdvance:number;xOffset:number;yOffset:number}
type RasterFallback={text:string;style:SemanticPdfFont;widthEm:number;padEm:number;boxWEm:number;boxHEm:number;ascentEm:number}
type Glyph={logical:string;width:number;box:[number,number,number,number];paths:string;id:number;part:number;rasterFallback?:RasterFallback}
function canRasterFallback(){return typeof OffscreenCanvas!=='undefined'||typeof document!=='undefined'}
function fallbackFontCss(style:SemanticPdfFont,px:number){
 const italic=style==='italic'||style==='boldItalic'?'italic ':''
 const weight=style==='bold'||style==='boldItalic'?'700 ':'400 '
 const family=style==='mono'?'ui-monospace,SFMono-Regular,Menlo,Consolas,monospace':'system-ui,-apple-system,"Segoe UI","Noto Sans","Noto Sans CJK JP","Noto Sans Devanagari","Noto Sans Arabic","Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif'
 return `${italic}${weight}${px}px ${family}`
}
function measureFallbackGlyph(text:string,style:SemanticPdfFont):RasterFallback{
 const px=96,pad=Math.ceil(px*.12),ascent=Math.ceil(px*.92),boxH=Math.ceil(px*1.32)
 let adv=px
 try{
  const c=typeof OffscreenCanvas!=='undefined'?new OffscreenCanvas(4,4):document.createElement('canvas')
  const ctx=c.getContext('2d') as OffscreenCanvasRenderingContext2D|CanvasRenderingContext2D|null
  if(ctx){ctx.font=fallbackFontCss(style,px);const m=ctx.measureText(text);if(Number.isFinite(m.width)&&m.width>0)adv=m.width}
 }catch{/* fallback to 1em */}
 const boxW=Math.max(Math.ceil(adv+pad*2),Math.ceil(px*.65))
 const widthEm=Math.max(350,Math.min(2400,Math.round((adv/px)*1000)))
 return {text,style,widthEm,padEm:(pad/px)*1000,boxWEm:(boxW/px)*1000,boxHEm:(boxH/px)*1000,ascentEm:(ascent/px)*1000}
}
async function renderFallbackGlyphPng(fb:RasterFallback,ink:RGBA):Promise<Uint8Array|null>{
 const px=96,w=Math.max(1,Math.ceil(fb.boxWEm*px/1000)),h=Math.max(1,Math.ceil(fb.boxHEm*px/1000))
 const padX=fb.padEm*px/1000,baselineY=fb.ascentEm*px/1000
 const cssColor=`rgb(${Math.round(ink.r*255)},${Math.round(ink.g*255)},${Math.round(ink.b*255)})`
 try{
  if(typeof OffscreenCanvas!=='undefined'){
   const c=new OffscreenCanvas(w,h),ctx=c.getContext('2d')
   if(!ctx)return null
   ctx.clearRect(0,0,w,h);ctx.font=fallbackFontCss(fb.style,px);ctx.fillStyle=cssColor;ctx.textBaseline='alphabetic';ctx.fillText(fb.text,padX,baselineY)
   const blob=await c.convertToBlob({type:'image/png'})
   return new Uint8Array(await blob.arrayBuffer())
  }
  if(typeof document!=='undefined'){
   const c=document.createElement('canvas');c.width=w;c.height=h;const ctx=c.getContext('2d')
   if(!ctx)return null
   ctx.clearRect(0,0,w,h);ctx.font=fallbackFontCss(fb.style,px);ctx.fillStyle=cssColor;ctx.textBaseline='alphabetic';ctx.fillText(fb.text,padX,baselineY)
   const dataUrl=c.toDataURL('image/png'),bin=atob(dataUrl.slice(dataUrl.indexOf(',')+1)),out=new Uint8Array(bin.length)
   for(let i=0;i<bin.length;i++)out[i]=bin.charCodeAt(i)
   return out
  }
 }catch{return null}
 return null
}
type FontBank={glyphs:Glyph[];byKey:Map<string,Glyph>;ref?:PDFRef}
function unicodeHex(text:string){return Array.from({length:text.length},(_,i)=>hex(text.charCodeAt(i),4)).join('')}
function glyphPath(font:hb.Font,gid:number,dx:number,dy:number,slant:number){let x=0,y=0,sx=0,sy=0;const out:string[]=[];const pair=(a:number,b:number)=>`${num(a+dx+slant*(b+dy))} ${num(b+dy)}`;for(const {type,values:v}of font.glyphToJson(gid)){if(type==='M'){[x,y]=v;sx=x;sy=y;out.push(`${pair(x,y)} m`)}else if(type==='L'){[x,y]=v;out.push(`${pair(x,y)} l`)}else if(type==='C'){out.push(`${pair(v[0],v[1])} ${pair(v[2],v[3])} ${pair(v[4],v[5])} c`);[x,y]=v.slice(4)}else if(type==='Q'){const [cx,cy,ex,ey]=v;out.push(`${pair(x+2*(cx-x)/3,y+2*(cy-y)/3)} ${pair(ex+2*(cx-ex)/3,ey+2*(cy-ey)/3)} ${pair(ex,ey)} c`);x=ex;y=ey}else if(type==='Z'){out.push('h');x=sx;y=sy}else throw Error('Unsupported outline command.')}return out.length?out.join('\n')+'\nf':''}
class Shaper{
 readonly banks:FontBank[]=[];private fontCache=new Map<string,Promise<hb.Font>>();private unique=0;private outlines=0;private lastBank=0
 private primaryKey(style:SemanticPdfFont,script:Script){assert(fonts.includes(style),'Invalid semantic PDF font.');const family=script==='ta'?'tamil':'latin',variant=style==='bold'||style==='boldItalic'?'bold':script==='latin'&&style==='mono'?'mono':'regular';return family+'-'+variant}
 private async font(key:string){let f=this.fontCache.get(key);if(!f){f=(async()=>{const url=new URL(`./semantic-${key}.ttf`,import.meta.url),r=await fetch(url);if(!r.ok)throw Error('The local selectable PDF font is unavailable. Prepare offline assets and retry.');const bytes=await r.arrayBuffer();assert(bytes.byteLength>0&&bytes.byteLength<2_000_000,'Invalid local PDF font.');const font=new hb.Font(new hb.Face(new hb.Blob(bytes)));font.setScale(1000,1000);return font})();this.fontCache.set(key,f)}return f}
 /** Choose a fallback only when the whole grapheme is absent from the
  * preferred Latin face. Never split Tamil shaping runs or existing Latin
  * ligatures. Symbol glyphs are genuine local outlines, not raster emoji. */
 private async fontRuns(text:string,style:SemanticPdfFont,script:Script){
  const key=this.primaryKey(style,script),primary=await this.font(key)
  if(script==='ta')return [{text,key,font:primary}]
  const supports=(font:hb.Font,segment:string)=>[...segment].every(ch=>ch==='\uFE0E'||!!font.nominalGlyph(ch.codePointAt(0)!))
  if(supports(primary,text)&&!/[\uFE0F\u200D]/u.test(text))return [{text,key,font:primary}]
  const out:{text:string;logical?:string;rasterFallback?:RasterFallback;key:string;font:hb.Font}[]=[]
  for(const {segment}of segmenter.segment(text)){
   // Strip emoji variation selectors so supported symbols (e.g. ⚠️ -> ⚠) render cleanly.
   const cleaned=segment.replace(/[\uFE0E\uFE0F]/gu,'')
   if(!cleaned)continue
   let selected=primary,selectedKey=key,chunk=cleaned,found=supports(primary,chunk)
   if(!found){
    for(const fallback of ['latin-mono','math-regular','symbols-regular','science-regular']){
     if(fallback===key)continue
     const candidate=await this.font(fallback)
     if(supports(candidate,chunk)){selected=candidate;selectedKey=fallback;found=true;break}
    }
   }
   if(!found){
    // Proceed with the available local font and preserve exact original Unicode in ToUnicode.
    if(canRasterFallback()){
     const fb=measureFallbackGlyph(segment,style)
     out.push({text:' ',logical:segment.slice(0,64),rasterFallback:fb,key:key+'#os',font:primary})
    }else{
     const glyphChar=supports(primary,'□')?'□':'?'
     out.push({text:glyphChar,logical:segment.slice(0,64),key:key+'#fb',font:primary})
    }
    continue
   }
   const prior=out.at(-1);if(prior&&!prior.logical&&prior.key===selectedKey)prior.text+=chunk;else out.push({text:chunk,key:selectedKey,font:selected})
  }
  return out
 }
 private make(font:hb.Font,logical:string,glyphs:ShapedGlyph[],slant:number){let x=0,y=0,box:[number,number,number,number]=[Infinity,Infinity,-Infinity,-Infinity],paths:string[]=[];for(const q of glyphs){const dx=x+q.xOffset,dy=y+q.yOffset,e=font.glyphExtents(q.gid);if(e&&e.width&&e.height){const l=dx+e.xBearing,r=l+e.width,t=dy+e.yBearing,b=t+e.height;box=[Math.min(box[0],l+Math.min(slant*b,slant*t)),Math.min(box[1],b),Math.max(box[2],r+Math.max(slant*b,slant*t)),Math.max(box[3],t)]}const path=glyphPath(font,q.gid,dx,dy,slant);if(path)paths.push(path);x+=q.xAdvance;y+=q.yAdvance}if(!Number.isFinite(box[0]))box=[0,0,0,0];assert(x>=0&&x<=100000,'Invalid shaped glyph advance.');return {logical,width:x,box,paths:paths.join('\n')}}
 async shape(text:string,style:SemanticPdfFont,lineBreak=false,cellSeparator=false){const safeText=text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/gu,'').replace(/\r\n?|\n/g,' ');const specs:{key:string;make:()=>Omit<Glyph,'id'|'part'>;logical:string}[]=[]
  for(const piece of safeText.split(/(\t)/u)){if(!piece)continue;if(piece==='\t'){specs.push({key:'\0tab-'+style,logical:'\t',make:()=>({logical:'\t',width:style==='mono'?2400:1200,box:[0,0,0,0],paths:''})});continue}for(const scriptRun of scriptRuns(piece))for(const run of await this.fontRuns(scriptRun.text,style,scriptRun.script)){if(run.rasterFallback){const fb=run.rasterFallback,logical=(run.logical||' ').slice(0,64);specs.push({key:JSON.stringify(['os-fb',style,logical,fb.widthEm]),logical,make:()=>({logical,width:fb.widthEm,box:[0,0,0,0],paths:'',rasterFallback:fb})});continue}const font=run.font,b=new hb.Buffer();b.addText(run.text);b.guessSegmentProperties();hb.shape(font,b);const info=b.getGlyphInfos(),pos=b.getGlyphPositions(),groups:{start:number;glyphs:ShapedGlyph[]}[]=[];for(let i=0;i<info.length;i++){const {cluster,codepoint:gid}=info[i];const safeGid=gid!==0?gid:(font.nominalGlyph(0x3F)||font.nominalGlyph(0x20)||gid);let last=groups.at(-1);if(!last||last.start!==cluster){last={start:cluster,glyphs:[]};groups.push(last)}last.glyphs.push({gid:safeGid,...pos[i]})}
   // HB may split adjacent Tamil virama consonants into multiple glyph clusters.
   // Combine their outlines in original visual position but map the full logical
   // conjunct to one selectable glyph; this preserves extraction across viewers.
   if(!run.logical){
    for(let i=0;i<groups.length-1;i++){const a=groups[i],b=groups[i+1],logical=run.text.slice(a.start,b.start),next=run.text.slice(b.start,groups[i+2]?.start??run.text.length);if(/்$/u.test(logical)&&/^[க-ஹ]/u.test(next)){a.glyphs.push(...b.glyphs);groups.splice(i+1,1);i--}}
   }
   for(let i=0;i<groups.length;i++){const g=groups[i],rawLogical=run.logical??run.text.slice(g.start,groups[i+1]?.start??run.text.length),logical=(rawLogical||' ').slice(0,64),slant=style==='italic'||style==='boldItalic'?.18:0;const key=JSON.stringify([run.key,style,logical,g.glyphs]);specs.push({key,logical,make:()=>this.make(font,logical,g.glyphs,slant)})}
  }
  }
  // Keep trailing whitespace/punctuation in the preceding rendered cluster.
  // Reader heuristics otherwise drop Type3 space glyphs in some larger subsets
  // or insert spurious spaces between Tamil and Latin punctuation. This maps
  // exactly the visible shaped glyphs and authored whitespace; no duplicate
  // text is painted. Width and outlines remain unchanged.
  for(let i=1;i<specs.length;i++){const next=specs[i],last=specs[i-1]
   if(/^[ .,;:!?]+$/u.test(next.logical)&&!/^[ .,;:!?]+$/u.test(last.logical)&&!last.key.startsWith('["os-fb"')&&last.logical.length+next.logical.length<=64){
    const merged={key:JSON.stringify(['suffix',last.key,next.key]),logical:last.logical+next.logical,make:()=>{const a=last.make(),b=next.make();return {logical:a.logical+b.logical,width:a.width+b.width,box:[Math.min(a.box[0],b.box[0]+a.width),Math.min(a.box[1],b.box[1]),Math.max(a.box[2],b.box[2]+a.width),Math.max(a.box[3],b.box[3])] as [number,number,number,number],paths:a.paths+(b.paths?'\nq 1 0 0 1 '+a.width+' 0 cm\n'+b.paths+'\nQ':'')}}}
    specs.splice(i-1,2,merged);i--
   }
  }
  // Keep authored mono indentation with its first visible glyph rather
  // than empty space glyphs that copy/extraction heuristics discard.
  // Merge only real leading spaces; use the exact original advances/outlines
  // and U+0020 text, never NBSP substitution or a hidden raster.
  if(style==='mono'){
   let spaces=0
   while(spaces<specs.length&&/^ +$/u.test(specs[spaces].logical))spaces++
   if(spaces>0&&spaces<specs.length&&specs.slice(0,spaces+1).reduce((n,s)=>n+s.logical.length,0)<=64){
    const leading=specs.slice(0,spaces+1),logical=leading.map(s=>s.logical).join('')
    const key=JSON.stringify(['indent',...leading.map(s=>s.key)])
    const make=()=>{let width=0,paths:string[]=[];let box:[number,number,number,number]=[0,0,0,0]
     for(const spec of leading){const g=spec.make();if(g.paths){box=[Math.min(box[0],g.box[0]+width),Math.min(box[1],g.box[1]),Math.max(box[2],g.box[2]+width),Math.max(box[3],g.box[3])];paths.push('q 1 0 0 1 '+width+' 0 cm\n'+g.paths+'\nQ')}width+=g.width}
     return {logical,width,box,paths:paths.join('\n')}}
    specs.splice(0,spaces+1,{key,logical,make})
   }
  }
  if(cellSeparator&&specs.length){
   const last=specs.at(-1)!
   if(!/\s$/u.test(last.logical)&&last.logical.length<64){
    const logical=last.logical+' '
    specs[specs.length-1]={key:JSON.stringify(['table-gutter',last.key]),logical,make:()=>({...last.make(),logical})}
   }
  }
  // Explicit authored/visual line boundary glyph represents actual whitespace,
  // not hidden duplicate text. It preserves viewer extraction even where a
  // PDF.js heuristic joins two adjacent Tamil line items.
  if(lineBreak)specs.push({key:'\0line-boundary',logical:'\n',make:()=>({logical:'\n',width:0,box:[0,0,0,0],paths:''})})
  const keys=[...new Set(specs.map(s=>s.key))];if(keys.length<=FONT_CAP){let best=-1,hits=-1;for(const [i,bank]of this.banks.entries()){const found=keys.filter(k=>bank.byKey.has(k)).length;if(bank.glyphs.length+keys.length-found<=FONT_CAP&&found>hits){best=i;hits=found}}if(best>=0)this.lastBank=best;else{this.lastBank=this.banks.length;this.banks.push({glyphs:[],byKey:new Map()})}}const result:Glyph[]=[];for(const spec of specs){let bank=this.banks[this.lastBank];if(!bank){bank={glyphs:[],byKey:new Map()};this.banks.push(bank)}let glyph=bank.byKey.get(spec.key);if(!glyph&&bank.glyphs.length>=FONT_CAP){this.lastBank=this.banks.length;bank={glyphs:[],byKey:new Map()};this.banks.push(bank);glyph=undefined}if(!glyph){assert(++this.unique<=MAX_GLYPHS,'PDF contains too many distinct shaped glyphs. Split the document.');const data=spec.make();this.outlines+=data.paths.length;assert(this.outlines<=MAX_OUTLINE,'PDF glyph outlines exceed the safe limit.');glyph={...data,id:bank.glyphs.length+1,part:this.lastBank};bank.glyphs.push(glyph);bank.byKey.set(spec.key,glyph)}result.push(glyph)}return result
 }
 embed(doc:PDFDocument){const ctx=doc.context;for(const [bankIndex,bank]of this.banks.entries()){const chars=ctx.obj({}),names:PDFName[]=[],widths:number[]=[],map:string[]=[];let bb=[0,0,0,0];for(const g of bank.glyphs){const name=PDFName.of('g'+g.id);names.push(name);widths.push(g.width);bb=[Math.min(bb[0],g.box[0]),Math.min(bb[1],g.box[1]),Math.max(bb[2],g.box[2]),Math.max(bb[3],g.box[3])];chars.set(name,ctx.register(ctx.flateStream(`${g.width} 0 ${g.box.map(num).join(' ')} d1\n${g.paths}`)));map.push(`<${hex(g.id)}> <${unicodeHex(g.logical)}>`)}
  let cmap='/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /StudyClusterMap def\n/CMapType 2 def\n1 begincodespacerange\n<00> <FF>\nendcodespacerange\n';for(let i=0;i<map.length;i+=100)cmap+=`${Math.min(100,map.length-i)} beginbfchar\n${map.slice(i,i+100).join('\n')}\nendbfchar\n`;cmap+='endcmap\nCMapName currentdict /CMap defineresource pop\nend\nend'
  const fontName='StudyCluster'+bankIndex,descriptor=ctx.register(ctx.obj({Type:'FontDescriptor',FontName:fontName,Flags:4,FontBBox:bb.map(num),ItalicAngle:0,Ascent:900,Descent:-350,CapHeight:720,StemV:80,MissingWidth:500}));bank.ref=ctx.register(ctx.obj({Type:'Font',Subtype:'Type3',Name:fontName,FontDescriptor:descriptor,FontBBox:bb.map(num),FontMatrix:[.001,0,0,.001,0,0],CharProcs:chars,Encoding:{Type:'Encoding',Differences:[1,...names]},FirstChar:1,LastChar:bank.glyphs.length,Widths:widths,Resources:{},ToUnicode:ctx.register(ctx.flateStream(cmap))}))
 }}
}
function imageDimensions(c:SemanticPdfImage){const b=c.bytes;if(c.mime==='image/png'){assert(b.length>=24&&[137,80,78,71,13,10,26,10].every((v,i)=>b[i]===v),'Invalid local PNG attachment.');const v=new DataView(b.buffer,b.byteOffset,b.byteLength);return [v.getUint32(16),v.getUint32(20)]}assert(c.mime==='image/jpeg'&&b.length>4&&b[0]===255&&b[1]===216,'Invalid local JPEG attachment.');for(let i=2;i+4<b.length;){if(b[i++]!==255)throw Error('Invalid JPEG marker.');while(b[i]===255)i++;const marker=b[i++];if(marker===217||marker===218)break;const len=b[i]*256+b[i+1];assert(len>=2&&i+len<=b.length,'Invalid JPEG segment.');if([192,193,194,195,197,198,199,201,202,203,205,206,207].includes(marker)){assert(len>=7,'Invalid JPEG dimensions.');return [b[i+5]*256+b[i+6],b[i+3]*256+b[i+4]]}i+=len}throw Error('JPEG dimensions unavailable.')}
/** Reject animated/malformed PNG and validate bounded inflated scanlines
 * before pdf-lib/UPNG sees any compressed attachment. Browser-normalized
 * attachments are ordinary static, 8-bit, non-interlaced PNGs. */
async function validateStaticPng(c:SemanticPdfImage,width:number,height:number){
 const b=c.bytes,d=new DataView(b.buffer,b.byteOffset,b.byteLength),chunks:Uint8Array<ArrayBuffer>[]=[],safeParts:Uint8Array[]=[b.subarray(0,8)];let offset=8,depth=0,channels=0,ctype=-1,sawHeader=false,sawData=false,sawEnd=false,afterData=false,count=0,paletteEntries=0,sawTransparency=false
 while(offset<b.length){
  assert(++count<=4096&&offset+12<=b.length,'Malformed PNG chunk header.');const length=d.getUint32(offset),kind=String.fromCharCode(...b.subarray(offset+4,offset+8)),start=offset+8,end=start+length
  assert(length<=MAX_IMAGE&&end+4<=b.length&&/^[A-Za-z]{4}$/.test(kind),'Malformed PNG chunk length.')
  assert(!['acTL','fcTL','fdAT'].includes(kind),'Animated PNG attachments must be normalized before PDF export.')
  if(!sawHeader){assert(kind==='IHDR'&&length===13,'Malformed PNG IHDR.');sawHeader=true;depth=b[start+8];ctype=b[start+9];channels=({0:1,2:3,3:1,4:2,6:4} as Record<number,number>)[ctype];assert(depth===8&&!!channels&&b[start+10]===0&&b[start+11]===0&&b[start+12]===0,'Unsupported PNG encoding. Normalize the attachment before export.')}
  else if(kind==='IHDR')throw Error('Duplicate PNG header.')
  else if(kind==='IDAT'){assert(!afterData,'Nonconsecutive PNG image data.');assert(ctype!==3||paletteEntries>0,'Indexed PNG missing its palette.');sawData=true;chunks.push(new Uint8Array(b.subarray(start,end)))}
  else if(kind==='IEND'){assert(length===0&&sawData&&end+4===b.length,'Malformed PNG end.');sawEnd=true;safeParts.push(b.subarray(offset,end+4));break}
  else if(kind==='PLTE'){assert(!sawData&&!paletteEntries&&!sawTransparency&&ctype!==0&&ctype!==4&&length>=3&&length<=768&&length%3===0,'Malformed PNG palette.');paletteEntries=length/3}
  else if(kind==='tRNS'){assert(!sawData&&!sawTransparency&&(ctype===0&&length===2||ctype===2&&length===6||ctype===3&&paletteEntries>0&&length>=1&&length<=paletteEntries),'Malformed PNG transparency.');sawTransparency=true}
  else{if(sawData)afterData=true;assert(kind[0]===kind[0].toLowerCase(),'Unsupported critical PNG chunk.')}
  // UPNG parses ancillary metadata even if the PDF does not need it.
  // Drop every non-rendering chunk (including tEXt/iTXt/hIST/iCCP):
  // malformed metadata cannot reach its unbounded NUL scanners.
  if(['IHDR','PLTE','tRNS','IDAT'].includes(kind))safeParts.push(b.subarray(offset,end+4))
  offset=end+4
 }
 assert(sawHeader&&sawData&&sawEnd,'Incomplete PNG image.')
 assert(typeof DecompressionStream==='function','Local bounded PNG decompression is not supported. No PDF was exported.')
 const expected=(width*channels+1)*height,reader=new Blob(chunks).stream().pipeThrough(new DecompressionStream('deflate')).getReader();let total=0
 try{while(true){const {value,done}=await reader.read();if(done)break;total+=value.byteLength;assert(total<=expected,'PNG inflated beyond its declared dimensions.')}assert(total===expected,'PNG scanline count does not match dimensions.')}finally{await reader.cancel().catch(()=>{});reader.releaseLock()}
 const sanitized=new Uint8Array(safeParts.reduce((n,p)=>n+p.length,0));let write=0;for(const part of safeParts){sanitized.set(part,write);write+=part.length}return sanitized
}
function boxGeometry(p:SemanticPdfPage,x:number,y:number,w:number,h:number){limited(x,-1,p.width+1);limited(y,-1,p.height+1);limited(w,0,p.width+1);limited(h,0,p.height+1);assert(x+w<=p.width+1&&y+h<=p.height+1,'PDF content extends outside its measured page. Nothing was clipped.')}
function addLink(doc:PDFDocument,page:PDFPage,p:SemanticPdfPage,c:SemanticPdfText,m:Matrix,x:number,w:number){if(!c.link)return;const uri=safePdfLinkUrl(c.link);assert(uri,'Unsafe or invalid export hyperlink.');const points=[point(m,x,c.y-c.size),point(m,x+w,c.y-c.size),point(m,x,c.y+c.size*.3),point(m,x+w,c.y+c.size*.3)],xs=points.map(a=>a[0]),ys=points.map(a=>a[1]),rect=[Math.max(0,Math.min(...xs))*PX,(p.height-Math.min(p.height,Math.max(...ys)))*PX,Math.min(p.width,Math.max(...xs))*PX,(p.height-Math.max(0,Math.min(...ys)))*PX];assert(rect[2]>rect[0]&&rect[3]>rect[1],'Hyperlink rectangle is outside the PDF page.');const annots=page.node.Annots();assert(!annots||annots.size()<MAX_PDF_LINKS_PER_PAGE,'Too many hyperlinks on a PDF page.');const encoded=Array.from(new TextEncoder().encode(uri),b=>hex(b)).join(''),ref=doc.context.register(doc.context.obj({Type:'Annot',Subtype:'Link',Rect:rect,Border:[0,0,0],A:{Type:'Action',S:'URI',URI:PDFHexString.of(encoded)}}));page.node.addAnnot(ref)}
async function textPaint(doc:PDFDocument,page:PDFPage,p:SemanticPdfPage,c:SemanticPdfText,glyphs:Glyph[],shaper:Shaper,bg:RGBA,fallbackCache:Map<string,Awaited<ReturnType<PDFDocument['embedPng']>>|null>){if(!glyphs.length)return;limited(c.x,c.transform?-1e6:-1,c.transform?1e6:p.width+1);limited(c.y,c.transform?-1e6:-1,c.transform?1e6:p.height+1);limited(c.size,4,300);const m=matrix(c.transform),ink=composite(color(c.color),bg),natural=glyphs.reduce((n,g)=>n+g.width,0)*c.size/1000,w=c.width===undefined?natural:limited(c.width,0,p.width*2),fit=natural&&w?limited(w/natural,.25,4,'Measured PDF text differs too much from its local font. No cropped text was exported.'):1,x=c.x-(c.align==='center'?w/2:c.align==='right'?w:0);assert(c.align===undefined||['left','center','right'].includes(c.align),'Invalid text alignment.');const origin=point(m,x,c.y),[a,b,d,e]=[m[0],m[1],m[2],m[3]];if(!c.transform){assert(x>=-1&&x+w<=p.width+2&&c.y>=0&&c.y<=p.height+1,'Text is outside its measured PDF page. Nothing was clipped.')}else{const transformed=[point(m,x,c.y),point(m,x+w,c.y)];assert(transformed.every(([xx,yy])=>xx>=-2&&xx<=p.width+2&&yy>=-2&&yy<=p.height+2),'Transformed text baseline is outside its measured PDF page. Nothing was clipped.')}
 let glyphOffset=0;for(const g of glyphs){for(const xx of [g.box[0],g.box[2]])for(const yy of [g.box[1],g.box[3]])effectivePoint(m,x+(glyphOffset+xx)*c.size*fit/1000,c.y-yy*c.size/1000);glyphOffset+=g.width}
 page.pushOperators(pushGraphicsState(),setFillingColor(solid(ink)),beginText(),setTextMatrix(a*fit,-b*fit,-d,e,origin[0]*PX,(p.height-origin[1])*PX));let part=-1,run='';const flush=()=>{if(run){page.pushOperators(showText(PDFHexString.of(run)));run=''}};for(const glyph of glyphs){if(glyph.part!==part){flush();part=glyph.part;const name=PDFName.of('StudyType'+part),ref=shaper.banks[part].ref;assert(ref,'Missing semantic PDF font.');page.node.setFontDictionary(name,ref!);page.pushOperators(setFontAndSize(name,c.size*PX))}run+=hex(glyph.id)}flush();page.pushOperators(endText(),popGraphicsState());
 let fbOffset=0
 for(const glyph of glyphs){
  if(glyph.rasterFallback){
   const fb=glyph.rasterFallback,ck=`${fb.text}|${fb.style}|${Math.round(ink.r*255)},${Math.round(ink.g*255)},${Math.round(ink.b*255)}`
   let img=fallbackCache.get(ck)
   if(img===undefined){const png=await renderFallbackGlyphPng(fb,ink);img=png?await doc.embedPng(png):null;fallbackCache.set(ck,img)}
   if(img){
    const gx=x+(fbOffset-fb.padEm)*c.size*fit/1000,gy=c.y-fb.ascentEm*c.size/1000
    const gw=fb.boxWEm*c.size*fit/1000,gh=fb.boxHEm*c.size/1000
    const [px0,py0]=point(m,gx,gy+gh)
    page.drawImage(img,{x:px0*PX,y:(p.height-py0)*PX,width:gw*PX,height:gh*PX})
   }
  }
  fbOffset+=glyph.width
 }
 const underline=(offset:number)=>{const s=point(m,x,c.y+offset),t=point(m,x+w,c.y+offset);page.drawLine({start:{x:s[0]*PX,y:(p.height-s[1])*PX},end:{x:t[0]*PX,y:(p.height-t[1])*PX},thickness:Math.max(.4,c.size*.05)*PX,color:solid(ink)})};if(w>0&&c.underline)underline(c.size*.12);if(w>0&&c.strike)underline(-c.size*.32);if(w>0)addLink(doc,page,p,c,m,x,w)
}
function paintPath(page:PDFPage,p:SemanticPdfPage,c:SemanticPdfPath){const d=pathChecked(c.d),m=matrix(c.transform);validateEffectivePath(d,m);const f=c.fill===undefined?undefined:color(c.fill),s=c.stroke===undefined?undefined:color(c.stroke),stroke=s?limited(c.strokeWidth??1,0,100):0;assert((f&&f.a>0)||(s&&s.a>0&&stroke>0),'Empty PDF vector paint.');const cap={butt:LineCapStyle.Butt,round:LineCapStyle.Round,square:LineCapStyle.Projecting}[c.lineCap??'butt'],join={miter:LineJoinStyle.Miter,round:LineJoinStyle.Round,bevel:LineJoinStyle.Bevel}[c.lineJoin??'miter'];assert(cap!==undefined&&join!==undefined,'Invalid PDF vector stroke.');const dash=c.dash?.map(v=>limited(v,0,10000));assert(!dash||dash.length<=32&&dash.some(v=>v>0),'Invalid PDF dash pattern.');const phase=limited(c.dashPhase??0,0,10000);page.pushOperators(pushGraphicsState(),concatTransformationMatrix(m[0]*PX,-m[1]*PX,-m[2]*PX,m[3]*PX,m[4]*PX,(p.height-m[5])*PX),setLineJoin(join));page.drawSvgPath(d,{x:0,y:0,scale:1,color:f&&f.a>0?solid(f):undefined,opacity:f?.a,borderColor:s&&s.a>0&&stroke>0?solid(s):undefined,borderOpacity:s?.a,borderWidth:stroke,borderLineCap:cap,borderDashArray:dash,borderDashPhase:phase});page.pushOperators(popGraphicsState())}
function paintRect(page:PDFPage,p:SemanticPdfPage,c:Extract<SemanticPdfCommand,{kind:'rect'}>){
 boxGeometry(p,c.x,c.y,c.width,c.height)
 const f=c.fill===undefined?undefined:color(c.fill),s=c.stroke===undefined?undefined:color(c.stroke),r=limited(c.radius??0,0,Math.min(c.width,c.height)/2),stroke=s?limited(c.strokeWidth??1,0,100):0
 const accent=c.leftAccent
 if(accent!==undefined){assert(!!s&&stroke>0&&stroke<=4&&r>0,'Invalid rounded PDF emphasis geometry.');const width=limited(accent.width,0,16);assert(width>stroke,'Invalid rounded PDF emphasis width.');assert(color(accent.color).a>0,'Invalid rounded PDF emphasis color.')}
 if(c.width===0||c.height===0||!(f?.a||s?.a&&stroke))return
 if(r){
  const {x,y,width:w,height:h}=c
  paintPath(page,p,{kind:'path',d:`M${x+r} ${y}H${x+w-r}Q${x+w} ${y} ${x+w} ${y+r}V${y+h-r}Q${x+w} ${y+h} ${x+w-r} ${y+h}H${x+r}Q${x} ${y+h} ${x} ${y+h-r}V${y+r}Q${x} ${y} ${x+r} ${y}Z`,fill:c.fill,stroke:c.stroke,strokeWidth:stroke})
  if(accent){
   // Construct only controlled in-bounds geometry after pagination.
   // A short clipped fragment may have a smaller radius; scale its
   // stripe accordingly rather than creating an inverted inner curve.
   const aw=Math.min(accent.width,r),thin=Math.min(stroke,aw)
   paintPath(page,p,{kind:'path',d:`M${x+r} ${y}Q${x} ${y} ${x} ${y+r}V${y+h-r}Q${x} ${y+h} ${x+r} ${y+h}L${x+r} ${y+h-thin}Q${x+aw} ${y+h-thin} ${x+aw} ${y+h-r}V${y+r}Q${x+aw} ${y+thin} ${x+r} ${y+thin}Z`,fill:accent.color})
  }
  return
 }
 page.drawRectangle({x:c.x*PX,y:(p.height-c.y-c.height)*PX,width:c.width*PX,height:c.height*PX,color:f&&f.a>0?solid(f):undefined,opacity:f?.a,borderColor:s&&s.a>0&&stroke>0?solid(s):undefined,borderOpacity:s?.a,borderWidth:stroke})
}
export async function assembleSemanticPdf(input:SemanticPdfDocument):Promise<Uint8Array>{
 validateDoc(input)
 // Validate all unique image headers and decoded pixel budget before any
 // decompression or PDF allocation. Compressible PNGs cannot evade this bound.
 const mediaKeys=new Map<SemanticPdfImage,string>(),uniqueMedia=new Set<string>();let totalPixels=0
 for(const p of input.pages)for(const c of p.commands)if(c.kind==='image'){
  const [width,height]=imageDimensions(c);assert(width>0&&height>0&&width*height<=MAX_PIXELS,'Local PDF image exceeds safe dimensions.')
  const key=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new Uint8Array(c.bytes))),b=>hex(b)).join('')
  mediaKeys.set(c,key);if(!uniqueMedia.has(key)){totalPixels+=width*height;assert(totalPixels<=MAX_TOTAL_PIXELS,'PDF decoded images exceed the safe pixel budget. Split the document. Nothing was exported.');uniqueMedia.add(key)}
 }
 const verifiedMedia=new Set<string>(),safePngBytes=new Map<string,Uint8Array>();for(const p of input.pages)for(const c of p.commands)if(c.kind==='image'){const key=mediaKeys.get(c)!;if(!verifiedMedia.has(key)){if(c.mime==='image/png'){const [w,h]=imageDimensions(c);safePngBytes.set(key,await validateStaticPng(c,w,h))}verifiedMedia.add(key)}}
 const shaper=new Shaper(),glyphPages=new Map<SemanticPdfText,Glyph[]>(),doc=await PDFDocument.create();doc.setTitle(input.title);doc.setProducer('Study Desktop');doc.setSubject('Selectable text and vector PDF export');
 // Shape before drawing to build immutable font subsets. Each subset uses at
 // most 250 distinct one-byte CIDs. Page text references the actual glyphs.
 for(const page of input.pages)for(const c of page.commands)if(c.kind==='text'){glyphPages.set(c,await shaper.shape(c.text,c.font,!!c.lineBreak,c.cellSeparator===true))}
 shaper.embed(doc)
 const imageCache=new Map<string,Awaited<ReturnType<PDFDocument['embedPng']>>>(),fallbackCache=new Map<string,Awaited<ReturnType<PDFDocument['embedPng']>>|null>()
 for(const p of input.pages){const page=doc.addPage([p.width*PX,p.height*PX]),bg=composite(color(p.background),white);page.drawRectangle({x:0,y:0,width:p.width*PX,height:p.height*PX,color:solid(bg)});for(const c of p.commands){switch(c.kind){case 'text':await textPaint(doc,page,p,c,glyphPages.get(c)!,shaper,bg,fallbackCache);break;case 'rect':paintRect(page,p,c);break;case 'line':{const col=color(c.color);for(const n of [c.x1,c.x2])limited(n,0,p.width+1);for(const n of [c.y1,c.y2])limited(n,0,p.height+1);page.drawLine({start:{x:c.x1*PX,y:(p.height-c.y1)*PX},end:{x:c.x2*PX,y:(p.height-c.y2)*PX},thickness:limited(c.width,.05,100)*PX,color:solid(col),opacity:col.a});break}case 'path':paintPath(page,p,c);break;case 'image':{boxGeometry(p,c.x,c.y,c.width,c.height);const key=mediaKeys.get(c)!;let image=imageCache.get(key);if(!image){image=c.mime==='image/png'?await doc.embedPng(safePngBytes.get(key)!):await doc.embedJpg(c.bytes);imageCache.set(key,image)}page.drawImage(image,{x:c.x*PX,y:(p.height-c.y-c.height)*PX,width:c.width*PX,height:c.height*PX});break}default:throw Error('Unknown PDF geometry command.')}}}
 // Flat native PDF outline destinations for generated Notes chapters.
 // UTF-16 hex titles are inert document strings, not actions or code.
 if(input.bookmarks?.length){const ctx=doc.context,outline=ctx.nextRef(),refs=input.bookmarks.map(()=>ctx.nextRef()),pages=doc.getPages()
  for(const [i,b] of input.bookmarks.entries()){const page=pages[b.page],top=Math.max(0,Math.min(page.getHeight(),page.getHeight()-b.y*PX));ctx.assign(refs[i],ctx.obj({Title:PDFHexString.fromText(b.title),Parent:outline,Dest:[page.ref,PDFName.of('XYZ'),null,top,null],...(i?{Prev:refs[i-1]}:{}),...(i+1<refs.length?{Next:refs[i+1]}:{})}))}
  ctx.assign(outline,ctx.obj({Type:'Outlines',First:refs[0],Last:refs[refs.length-1],Count:refs.length}));doc.catalog.set(PDFName.of('Outlines'),outline)
 }
 const bytes=await doc.save({addDefaultPage:false,objectsPerTick:20});assert(bytes.length<=MAX_BYTES,'Selectable PDF exceeds the safe download limit. Split the document.');return bytes
}
