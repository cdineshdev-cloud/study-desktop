import type {SemanticPdfCommand,SemanticPdfFont,SemanticPdfPath,SemanticPdfText,SemanticPdfImage} from './semantic-pdf-model'
import {sanitizeDiagram} from '../features/flowcharts/mermaid-svg'
import {rasterizeDiagramPng} from '../features/flowcharts/mermaid-export'
import {MAX_DIAGRAM_DIMENSION,MERMAID_LIMITS} from '../features/flowcharts/mermaid-policy'

type M=readonly [number,number,number,number,number,number]
type Box={x:number;y:number;width:number;height:number}
type Paint={
 fill:string;stroke:string;color:string;strokeWidth:number;fontSize:number;weight:number;italic:boolean;family:string;
 anchor:'left'|'center'|'right';baseline:string;dash:readonly number[];dashPhase:number;lineCap:'butt'|'round'|'square';lineJoin:'miter'|'round'|'bevel';
 opacity:number;fillOpacity:number;strokeOpacity:number;visible:boolean;preserve:boolean
}
const ID:M=[1,0,0,1,0,0]
const DEFAULT:Paint={fill:'#000000',stroke:'none',color:'#000000',strokeWidth:1,fontSize:16,weight:400,italic:false,family:'Arial',anchor:'left',baseline:'alphabetic',dash:[],dashPhase:0,lineCap:'butt',lineJoin:'miter',opacity:1,fillOpacity:1,strokeOpacity:1,visible:true,preserve:false}
const MAX_COMMANDS=16000,MAX_ELEMENTS=12000,MAX_TEXT=160000,MAX_PATH=100000
const NUMBER=/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/
const numsRE=/[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/g
export class UnsupportedPdfSvgError extends Error{constructor(readonly reason:string){super('The saved diagram cannot be represented safely as selectable vector PDF: '+reason+'. Nothing was downloaded.');this.name='UnsupportedPdfSvgError'}}
const unsupported=(message:string):never=>{throw new UnsupportedPdfSvgError(message)}
const finite=(n:number)=>{if(!Number.isFinite(n)||Math.abs(n)>1e7)unsupported('invalid vector coordinate');return n}
const n=(value:string|undefined|null,fallback=0)=>{if(value==null||value==='')return fallback;const raw=value.trim().replace(/px$/i,'');if(!NUMBER.test(raw))unsupported('unsupported vector unit');return finite(Number(raw))}
function list(input:string){const values=input.match(numsRE)||[],remainder=input.replace(numsRE,'').replace(/[\s,]/g,'');if(remainder||values.length>10000)unsupported('invalid vector number list');return values.map(x=>finite(Number(x)))}
const mul=(a:M,b:M):M=>[finite(a[0]*b[0]+a[2]*b[1]),finite(a[1]*b[0]+a[3]*b[1]),finite(a[0]*b[2]+a[2]*b[3]),finite(a[1]*b[2]+a[3]*b[3]),finite(a[0]*b[4]+a[2]*b[5]+a[4]),finite(a[1]*b[4]+a[3]*b[5]+a[5])]
const translate=(x:number,y:number):M=>[1,0,0,1,x,y]
const scale=(x:number,y=x):M=>[x,0,0,y,0,0]
function transform(raw:string|null|undefined):M{
 if(!raw?.trim())return ID
 let result=ID,end=0,count=0
 for(const match of raw.matchAll(/([A-Za-z]+)\s*\(([^()]*)\)/g)){
  if(raw.slice(end,match.index).replace(/[\s,]/g,'')||++count>40)unsupported('invalid transform')
  end=match.index!+match[0].length;const v=list(match[2]),a=v[0],b=v[1],c=v[2];let next:M=ID
  switch(match[1]){
   case 'matrix':if(v.length!==6)unsupported('invalid matrix');next=v as unknown as M;break
   case 'translate':if(v.length<1||v.length>2)unsupported('invalid translation');next=translate(a,b??0);break
   case 'scale':if(v.length<1||v.length>2)unsupported('invalid scale');next=scale(a,b??a);break
   case 'rotate':{if(v.length!==1&&v.length!==3)unsupported('invalid rotation');const t=a*Math.PI/180,rot:M=[Math.cos(t),Math.sin(t),-Math.sin(t),Math.cos(t),0,0];next=v.length===3?mul(mul(translate(b,c),rot),translate(-b,-c)):rot;break}
   case 'skewX':case 'skewY':{if(v.length!==1)unsupported('invalid skew');const q=finite(Math.tan(a*Math.PI/180));next=match[1]==='skewX'?[1,0,q,1,0,0]:[1,q,0,1,0,0];break}
   default:unsupported('unsupported transform')
  }
  result=mul(result,next)
 }
 if(raw.slice(end).replace(/[\s,]/g,'')||!count)unsupported('invalid transform')
 return result
}
function safeMarkup(markup:string){
 if(!markup||markup.length>MERMAID_LIMITS.maxOutputLength||/<!DOCTYPE|<!ENTITY|<\?xml-stylesheet/i.test(markup))throw Error('Invalid saved diagram SVG.')
 const root=new DOMParser().parseFromString(markup,'image/svg+xml').documentElement
 if(root.localName!=='svg'||root.namespaceURI!=='http://www.w3.org/2000/svg')throw Error('Invalid saved diagram SVG.')
 // Bound raw nesting/element count before the DOM sanitizer and compiler,
 // including tspan/defs branches which are not visited by the shape walker.
 let total=0;const pending:{node:Element;depth:number}[]=[{node:root,depth:0}]
 while(pending.length){const next=pending.pop()!;if(++total>MAX_ELEMENTS||next.depth>50)unsupported('diagram complexity limit');for(const child of Array.from(next.node.children))pending.push({node:child,depth:next.depth+1})}
 const width=n(root.getAttribute('width')),height=n(root.getAttribute('height'))
 if(width<=0||height<=0||width>MAX_DIAGRAM_DIMENSION||height>MAX_DIAGRAM_DIMENSION)throw Error('Saved diagram exceeds safe dimensions.')
 // Independent strict parsing and sanitizer: reject executable/external data
 // rather than converting unknown SVG or letting it reach a PDF renderer.
 const safe=sanitizeDiagram({svg:markup,width,height,diagramType:'pdf-export',warnings:[]})
 const el=new DOMParser().parseFromString(safe.svg,'image/svg+xml').documentElement
 return {el,width,height,raw:safe}
}
const properties=new Set(['fill','stroke','color','stroke-width','stroke-dasharray','stroke-dashoffset','stroke-linecap','stroke-linejoin','font-size','font-weight','font-style','font-family','text-anchor','opacity','fill-opacity','stroke-opacity','display','visibility','transform','filter','clip-path','mask','marker-start','marker-mid','marker-end','dominant-baseline','alignment-baseline','paint-order','vector-effect','fill-rule','clip-rule','stroke-miterlimit','max-width','width','height','overflow','pointer-events','text-decoration','letter-spacing','word-spacing','white-space'])
function attrs(e:Element){
 const m=new Map<string,string>()
 for(const name of properties){const val=e.getAttribute(name);if(val!==null)m.set(name,val.trim())}
 const style=e.getAttribute('style')
 if(style)for(const part of style.split(';')){if(!part.trim())continue;const split=part.indexOf(':');if(split<1)unsupported('invalid diagram style');const name=part.slice(0,split).trim(),value=part.slice(split+1).trim();if(!properties.has(name)||/!important/i.test(value))unsupported('unsupported diagram style '+name);m.set(name,value)}
 return m
}
function alpha(v:string|undefined,fallback=1){if(v==null||v==='')return fallback;const percent=v.endsWith('%'),value=n(percent?v.slice(0,-1):v)/(percent?100:1);if(value<0||value>1)unsupported('invalid opacity');return value}
function paint(parent:Paint,a:Map<string,string>,e:Element):Paint{
 const p={...parent}
 const get=(k:string)=>a.get(k)
 const inherit=(k:string,old:string)=>{const v=get(k);return v===undefined||v==='inherit'?old:v}
 p.color=inherit('color',p.color);p.fill=inherit('fill',p.fill);p.stroke=inherit('stroke',p.stroke)
 p.strokeWidth=n(get('stroke-width'),p.strokeWidth)
 if(p.strokeWidth<0)unsupported('invalid stroke width')
 if(get('font-size')){const f=get('font-size')!;const value=f.endsWith('em')?n(f.slice(0,-2))*p.fontSize:f.endsWith('%')?n(f.slice(0,-1))*p.fontSize/100:f.endsWith('pt')?n(f.slice(0,-2))*4/3:n(f);if(value<=0||value>1000)unsupported('invalid label font size');p.fontSize=value}
 const w=get('font-weight');if(w&&w!=='inherit'){p.weight=w==='bold'||w==='bolder'?700:w==='normal'||w==='lighter'?400:n(w);if(p.weight<100||p.weight>1000)unsupported('invalid font weight')}
 const f=get('font-style');if(f&&f!=='inherit'){if(!['normal','italic','oblique'].includes(f))unsupported('unsupported font style');p.italic=f!=='normal'}
 p.family=inherit('font-family',p.family)
 const anch=get('text-anchor');if(anch&&anch!=='inherit'){if(!['start','middle','end'].includes(anch))unsupported('unsupported text anchor');p.anchor=anch==='middle'?'center':anch==='end'?'right':'left'}
 const dash=get('stroke-dasharray');if(dash&&dash!=='inherit'){p.dash=dash==='none'?[]:list(dash);if(p.dash.length>32||p.dash.some(x=>x<0)||p.dash.length&&!p.dash.some(x=>x>0))unsupported('invalid dashed stroke')}
 p.dashPhase=n(get('stroke-dashoffset'),p.dashPhase)
 const cap=get('stroke-linecap');if(cap&&cap!=='inherit'){if(!['butt','round','square'].includes(cap))unsupported('unsupported stroke cap');p.lineCap=cap as Paint['lineCap']}
 const join=get('stroke-linejoin');if(join&&join!=='inherit'){if(!['miter','round','bevel'].includes(join))unsupported('unsupported stroke join');p.lineJoin=join as Paint['lineJoin']}
 const visibility=get('visibility');p.visible=parent.visible&&get('display')!=='none'&&visibility!=='hidden'&&visibility!=='collapse'
 p.opacity=parent.opacity*alpha(get('opacity'))
 p.fillOpacity=alpha(get('fill-opacity'),parent.fillOpacity);p.strokeOpacity=alpha(get('stroke-opacity'),parent.strokeOpacity)
 const xmlSpace=e.getAttribute('xml:space');if(xmlSpace==='preserve')p.preserve=true;else if(xmlSpace==='default')p.preserve=false
 for(const key of ['clip-path','mask','marker-start','marker-mid','marker-end','vector-effect'])if(get(key)&&get(key)!=='none')unsupported('unsupported '+key)
 for(const key of ['dominant-baseline','alignment-baseline']){const b=get(key);if(!b||b==='inherit')continue;if(!['auto','baseline','alphabetic','middle','central','text-before-edge','before-edge','text-after-edge','after-edge','hanging','ideographic'].includes(b))unsupported('unsupported label baseline');p.baseline=b==='auto'||b==='baseline'?'alphabetic':b}
 for(const key of ['letter-spacing','word-spacing'])if(get(key)&&!['normal','0','0px'].includes(get(key)!))unsupported('unsupported label spacing')
 for(const key of ['fill-rule','clip-rule'])if(get(key)&&get(key)!=='nonzero')unsupported('unsupported fill rule')
 if(get('paint-order')&&!['normal','fill stroke markers'].includes(get('paint-order')!))unsupported('unsupported paint order')
 if(get('stroke-miterlimit')&&![4,10].includes(n(get('stroke-miterlimit'))))unsupported('unsupported miter limit')
 return p
}
function color(value:string,p:Paint,opacity:number,g:CanvasRenderingContext2D,cache:Map<string,string|undefined>){
 const v=value==='currentColor'?p.color:value
 if(v==='none'||v==='transparent'||opacity===0)return undefined
 // Browser CSS parser normalizes named colors/modern RGB before the PDF
 // command crosses the worker boundary. Reject gradients/external paint.
 if(/url\s*\(|var\s*\(|context-|inherit/i.test(v)||!CSS.supports('color',v))unsupported('unsupported vector paint')
 const key=v+'|'+opacity;if(cache.has(key))return cache.get(key)
 g.clearRect(0,0,1,1);g.fillStyle=v;g.fillRect(0,0,1,1)
 const [r,b,c,a]=g.getImageData(0,0,1,1).data;const effective=Number((a/255*opacity).toFixed(5))
 const normalized=!effective?undefined:effective===1?'#'+[r,b,c].map(x=>x.toString(16).padStart(2,'0')).join(''):'rgba('+r+', '+b+', '+c+', '+effective+')'
 cache.set(key,normalized);return normalized
}
function font(p:Paint):SemanticPdfFont{return /(?:^|,|\s)(?:monospace|courier)(?:$|,|\s)/i.test(p.family)?'mono':p.weight>=600?(p.italic?'boldItalic':'bold'):(p.italic?'italic':'regular')}
const point=(x:number,y:number)=>finite(x)+','+finite(y)
function geometry(e:Element){
 const v=(k:string,d=0)=>n(e.getAttribute(k),d),tag=e.localName
 let d=''
 if(tag==='path'){d=e.getAttribute('d')||'';if(!d.trim())return '';if(d.length>MAX_PATH||!/^[MmZzLlHhVvCcSsQqTtAa0-9eE.,+\-\s]+$/.test(d))unsupported('invalid path data');for(const a of d.match(numsRE)||[])finite(Number(a))}
 else if(tag==='rect'){
  const x=v('x'),y=v('y'),w=v('width'),h=v('height');if(w<0||h<0)unsupported('invalid rectangle');if(!w||!h)return ''
  let rx=v('rx',v('ry')),ry=v('ry',v('rx'));if(rx<0||ry<0)unsupported('invalid rounded corners');rx=Math.min(rx,w/2);ry=Math.min(ry,h/2)
  if(!rx||!ry)d='M'+point(x,y)+'H'+finite(x+w)+'V'+finite(y+h)+'H'+x+'Z'
  else d='M'+point(x+rx,y)+'H'+finite(x+w-rx)+'A'+point(rx,ry)+' 0 0 1 '+point(x+w,y+ry)+'V'+finite(y+h-ry)+'A'+point(rx,ry)+' 0 0 1 '+point(x+w-rx,y+h)+'H'+finite(x+rx)+'A'+point(rx,ry)+' 0 0 1 '+point(x,y+h-ry)+'V'+finite(y+ry)+'A'+point(rx,ry)+' 0 0 1 '+point(x+rx,y)+'Z'
 }else if(tag==='circle'||tag==='ellipse'){
  const x=v('cx'),y=v('cy'),rx=tag==='circle'?v('r'):v('rx'),ry=tag==='circle'?rx:v('ry');if(rx<0||ry<0)unsupported('invalid ellipse');if(!rx||!ry)return ''
  d='M'+point(x-rx,y)+'A'+point(rx,ry)+' 0 1 0 '+point(x+rx,y)+'A'+point(rx,ry)+' 0 1 0 '+point(x-rx,y)+'Z'
 }else if(tag==='line'){d='M'+point(v('x1'),v('y1'))+'L'+point(v('x2'),v('y2'))}
 else if(tag==='polyline'||tag==='polygon'){const pts=list(e.getAttribute('points')||'');if(pts.length%2||pts.length<4)unsupported('invalid polygon points');d='M'+point(pts[0],pts[1]);for(let i=2;i<pts.length;i+=2)d+='L'+point(pts[i],pts[i+1]);if(tag==='polygon')d+='Z'}
 else unsupported('unsupported shape '+tag)
 return d
}
/** Compile the renderer's sanitized pure SVG into real, bounded PDF
 * geometry/text. No HTML/SVG insertion into the workspace and no remote URLs.
 * Unsupported constructs fail visibly, rather than dropping labels/shapes or
 * replacing an authored text-bearing diagram with a bitmap. */
export async function compileSvgPdfCommands(svgMarkup:string,box:Box,signal:AbortSignal):Promise<SemanticPdfCommand[]>{
 signal.throwIfAborted()
 if(![box.x,box.y,box.width,box.height].every(Number.isFinite)||box.width<=0||box.height<=0||box.width>10000||box.height>30000)unsupported('invalid diagram placement')
 const {el,width,height}=safeMarkup(svgMarkup)
 const view=el.getAttribute('viewBox')?list(el.getAttribute('viewBox')!):[0,0,width,height]
 if(view.length!==4||view[2]<=0||view[3]<=0)unsupported('invalid viewBox')
 const par=(el.getAttribute('preserveAspectRatio')||'xMidYMid meet').trim().split(/\s+/),sx=box.width/view[2],sy=box.height/view[3]
 let placement:M
 if(par[0]==='none'){placement=mul(translate(box.x,box.y),mul(scale(sx,sy),translate(-view[0],-view[1])))}
 else{const align=par[0].match(/^x(Min|Mid|Max)Y(Min|Mid|Max)$/);if(!align||par[1]&&par[1]!=='meet'||par.length>2)unsupported('unsupported viewBox clipping');const fit=Math.min(sx,sy),fraction=(v:string)=>v==='Min'?0:v==='Mid'?.5:1;placement=mul(translate(box.x+(box.width-view[2]*fit)*fraction(align![1]),box.y+(box.height-view[3]*fit)*fraction(align![2])),mul(scale(fit),translate(-view[0],-view[1])))}
 const commands:SemanticPdfCommand[]=[];let nodes=0,textUnits=0
 const add=(cmd:SemanticPdfCommand)=>{if(commands.length>=MAX_COMMANDS)unsupported('too many vector commands');commands.push(cmd)}
 const ctx=document.createElement('canvas').getContext('2d'),sample=document.createElement('canvas');sample.width=sample.height=1
 const paintContext=sample.getContext('2d',{willReadFrequently:true}),paintCache=new Map<string,string|undefined>()
 if(!ctx||!paintContext)unsupported('label measurement unavailable')
 const inkColor=(value:string,p:Paint,opacity:number)=>color(value,p,opacity,paintContext!,paintCache)
 if(/[\u0B82-\u0BFA]/.test(el.textContent||'')){await document.fonts?.load('16px "Study Desktop Tamil"','தமிழ்');await document.fonts?.ready;signal.throwIfAborted()}
 const label=(e:Element,p:Paint,m:M,depth:number,baseX=0,baseY=0)=>{
  if(depth>50)unsupported('diagram label complexity limit');signal.throwIfAborted()
  const x=n(e.getAttribute('x'),baseX)+n(e.getAttribute('dx')),y=n(e.getAttribute('y'),baseY)+n(e.getAttribute('dy'))
  if(e.hasAttribute('rotate')||e.hasAttribute('textLength')||e.hasAttribute('lengthAdjust'))unsupported('unsupported label layout')
  const children=[...e.children],direct=[...e.childNodes].filter(n=>n.nodeType===3).map(n=>n.textContent||'').join('')
  if(children.length){
   // Pure Mermaid multiline labels consist of absolute x/y tspans, each a
   // separately anchored line. Do not reinterpret mixed inline tspans.
   if(direct.trim()||children.some(t=>t.localName!=='tspan'||!t.hasAttribute('x')&&!t.hasAttribute('y')&&!t.hasAttribute('dy')))unsupported('mixed inline SVG labels')
   let lastX=x,lastY=y
   for(const t of children){if(++nodes>MAX_ELEMENTS)unsupported('diagram label complexity limit');signal.throwIfAborted();const a=attrs(t),s=paint(p,a,t);if(s.visible&&s.opacity){label(t,s,mul(m,transform(a.get('transform'))),depth+1,lastX,lastY)}lastX=n(t.getAttribute('x'),lastX)+n(t.getAttribute('dx'));lastY=n(t.getAttribute('y'),lastY)+n(t.getAttribute('dy'))}
   return
  }
  const text=p.preserve?direct:direct.replace(/\s+/g,' ').trim();if(!text)return
  textUnits+=text.length;if(textUnits>MAX_TEXT)unsupported('too much diagram label text')
  const ink=inkColor(p.fill,p,p.opacity*p.fillOpacity),outline=inkColor(p.stroke,p,p.opacity*p.strokeOpacity)
  if(!ink||ink.startsWith('rgba(')||outline&&p.strokeWidth>0)unsupported('unsupported outlined, translucent or invisible text')
  const family=font(p)==='mono'?'monospace':'"Study Desktop Tamil", Arial, sans-serif'
  ctx!.font=(p.italic?'italic ':'')+p.weight+' '+p.fontSize+'px '+family
  ctx!.textBaseline='alphabetic';const metrics=ctx!.measureText(text),measured=metrics.width
  let baselineShift=0
  if(p.baseline==='middle')baselineShift=ctx!.measureText('x').actualBoundingBoxAscent/2
  else if(p.baseline==='central')baselineShift=(metrics.fontBoundingBoxAscent-metrics.fontBoundingBoxDescent)/2
  else if(['text-before-edge','before-edge'].includes(p.baseline))baselineShift=metrics.fontBoundingBoxAscent
  else if(['text-after-edge','after-edge','ideographic'].includes(p.baseline))baselineShift=-metrics.fontBoundingBoxDescent
  else if(p.baseline==='hanging')baselineShift=metrics.hangingBaseline
  if(!Number.isFinite(baselineShift))unsupported('label baseline metrics unavailable')
  if(!Number.isFinite(measured)||measured<=0)unsupported('invalid diagram text width')
  const decoration=attrs(e).get('text-decoration')||''
  if(decoration&&!/^(?:none|(?:underline|line-through)(?:\s+(?:underline|line-through))?)$/.test(decoration))unsupported('unsupported label text decoration')
  const command:SemanticPdfText={kind:'text',x,y:finite(y+baselineShift),text,font:font(p),size:p.fontSize,color:ink!,width:measured,align:p.anchor,transform:m,lineBreak:true}
  if(decoration.includes('underline'))command.underline=true;if(decoration.includes('line-through'))command.strike=true
  add(command)
 }
 const walk=(e:Element,parent:Paint,base:M,depth:number)=>{
  if(++nodes>MAX_ELEMENTS||depth>50)unsupported('diagram complexity limit');signal.throwIfAborted()
  const tag=e.localName
  if(['title','desc','metadata','defs'].includes(tag))return
  if(tag==='style'){if(e.textContent?.trim())unsupported('stylesheet-based vector drawing');return}
  const a=attrs(e),p=paint(parent,a,e),m=mul(base,transform(a.get('transform')))
  if(!p.visible||!p.opacity)return
  if(tag==='svg'||tag==='g'){if(tag==='svg'&&depth!==0)unsupported('nested SVG viewports');if(p.opacity!==parent.opacity)unsupported('group opacity compositing');if(a.get('filter')&&a.get('filter')!=='none')unsupported('group filters');for(const c of [...e.children])walk(c,p,m,depth+1);return}
  if(tag==='text'){if(a.get('filter')&&a.get('filter')!=='none')unsupported('text filters');label(e,p,m,depth);return}
  const d=geometry(e);if(!d)return
  const fill=tag==='line'?undefined:inkColor(p.fill,p,p.opacity*p.fillOpacity),stroke=p.strokeWidth?inkColor(p.stroke,p,p.opacity*p.strokeOpacity):undefined
  if(!fill&&!stroke)return
  const dash=stroke&&p.dash.length?p.dash:undefined,period=dash?dash.reduce((sum,v)=>sum+v,0)*(dash.length%2?2:1):0,phase=period?((p.dashPhase%period)+period)%period:undefined
  const path:SemanticPdfPath={kind:'path',d,transform:m,fill,stroke,strokeWidth:p.strokeWidth,lineCap:p.lineCap,lineJoin:p.lineJoin,dash,dashPhase:phase}
  const effect=a.get('filter')
  if(effect&&effect!=='none'){
   // Mermaid emits a tiny zero-blur drop shadow on default node shapes.
   // Represent that shadow with the same vector silhouette, never pixels.
   const shadow=effect.match(/^drop-shadow\(\s*([+-]?[\d.]+)px\s+([+-]?[\d.]+)px\s+0(?:px)?\s+(.+)\)$/i)
   if(!shadow)unsupported('unsupported diagram filter')
   const ink=inkColor(shadow![3],p,p.opacity);if(ink)add({...path,transform:mul(m,translate(n(shadow![1]),n(shadow![2]))),fill:fill?ink:undefined,stroke:stroke?ink:undefined})
  }
  add(path)
 }
 walk(el,DEFAULT,placement,0);signal.throwIfAborted()
 if(!commands.length)unsupported('empty vector drawing')
 return commands
}

/** Validate all path command arities and arc flags before considering
 * an explicitly supported diagram-only visual fallback. No malformed
 * or partially parsed path is accepted just because a browser paints
 * some nearby valid shape. */
function validFallbackPath(d:string){
 if(d.length>MAX_PATH)throw Error('Saved diagram path exceeds safe dimensions.')
 const token=/[A-Za-z]|[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/g,parts=d.match(token)||[]
 if(!parts.length||!['M','m'].includes(parts[0]??'')||d.replace(token,'').replace(/[\s,]/g,''))throw Error('Invalid saved diagram path.')
 const arity:Record<string,number>={M:2,L:2,H:1,V:1,C:6,S:4,Q:4,T:2,A:7,Z:0}
 for(let i=0;i<parts.length;){
  const kind=parts[i++].toUpperCase(),count=arity[kind];if(count===undefined)throw Error('Invalid saved diagram path command.')
  const values:number[]=[]
  while(i<parts.length&&NUMBER.test(parts[i])){const value=Number(parts[i++]);if(!Number.isFinite(value)||Math.abs(value)>1e6)throw Error('Invalid saved diagram path coordinate.');values.push(value)}
  if(count===0?values.length!==0:!values.length||values.length%count!==0)throw Error('Invalid saved diagram path operands.')
  if(kind==='A')for(let j=0;j<values.length;j+=7)if(values[j]<0||values[j+1]<0||![0,1].includes(values[j+3])||![0,1].includes(values[j+4]))throw Error('Invalid saved diagram arc.')
 }
}
/** Optional explicitly announced exception for two existing pure Mermaid
 * families whose valid renderer semantics need PDF transparency groups or
 * gradients/blending. Only the diagram itself can be an image. The caller
 * must keep all document/title/body text selectable and count this media.
 * Any other/invalid/unsafe input fails closed; no fetched resource. */
export async function rasterizeTrustedPdfDiagram(svgMarkup:string,box:Box,signal:AbortSignal,error:unknown):Promise<SemanticPdfImage>{
 signal.throwIfAborted()
 if(!(error instanceof UnsupportedPdfSvgError))throw error
 const {el,raw}=safeMarkup(svgMarkup)
 const cls=el.getAttribute('class')||'',version=el.getAttribute('data-mermaid-version')||''
 const gantt=/\bmermaid-gantt\b/.test(cls)&&error.reason==='group opacity compositing'
 const sankey=/\bmermaid-sankey\b/.test(cls)&&['unsupported diagram style mix-blend-mode','unsupported vector paint'].includes(error.reason)
 if(!/^13\.\d+\.\d+(?:[-+][A-Za-z0-9.-]+)?$/.test(version)||!/(^|\s)mermaid(?:\s|$)/.test(cls)||!gantt&&!sankey)throw error
 if(![box.x,box.y,box.width,box.height].every(Number.isFinite)||box.width<=0||box.height<=0||box.width>10000||box.height>30000)throw Error('Invalid saved diagram placement.')
 const tags=new Set(['svg','g','path','rect','line','circle','ellipse','polyline','polygon','text','tspan','defs','linearGradient','radialGradient','stop','title','desc','metadata'])
 const coordinate=/^(?:x|y|x1|y1|x2|y2|cx|cy|r|rx|ry|fx|fy|dx|dy|width|height|stroke-width|stroke-dashoffset)$/i
 const ids=new Set<string>()
 for(const node of [el,...el.querySelectorAll('*')]){const id=node.getAttribute('id');if(id){if(ids.has(id))throw Error('Invalid repeated diagram ID.');ids.add(id)}}
 for(const node of [el,...el.querySelectorAll('*')]){
  signal.throwIfAborted()
  if(!tags.has(node.localName))throw error
  const d=node.getAttribute('d');if(d!==null)validFallbackPath(d)
  const points=node.getAttribute('points');if(points!==null){const p=list(points);if(p.length<4||p.length%2||p.some(x=>Math.abs(x)>1e6))throw Error('Invalid saved diagram points.')}
  const t=node.getAttribute('transform');if(t)transform(t)
  for(const attr of Array.from(node.attributes)){
   const name=attr.name,value=attr.value
   if(coordinate.test(name)){
    const unit=value.trim().replace(/(?:px|%)$/i,'');if(!NUMBER.test(unit)||Math.abs(Number(unit))>1e6)throw Error('Invalid saved diagram coordinate.')
    if(/^(?:r|rx|ry|width|height|stroke-width)$/i.test(name)&&Number(unit)<0)throw Error('Invalid negative diagram dimension.')
   }
   if(/^(?:opacity|fill-opacity|stroke-opacity|stop-opacity)$/.test(name))alpha(value)
   for(const ref of value.matchAll(/url\s*\(\s*['"]?#([A-Za-z0-9_.:-]+)['"]?\s*\)/gi))if(!ids.has(ref[1]))throw Error('Invalid saved diagram gradient reference.')
  }
 }
 // Use the established live-preview raster integrity checks; if actual
 // shapes fail decode, produce no partial PDF. Existing limits are 4096px
 // per dimension, 8M decoded pixels and 1408px target width.
 const blob=await rasterizeDiagramPng(raw,()=>!signal.aborted,undefined,Math.min(1408,Math.ceil(box.width*2)))
 signal.throwIfAborted();if(!blob||blob.size>12*1024*1024)throw Error('The saved diagram could not be prepared safely. Nothing was downloaded.')
 const bytes=new Uint8Array(await blob.arrayBuffer());signal.throwIfAborted()
 const fit=Math.min(box.width/raw.width,box.height/raw.height),width=raw.width*fit,height=raw.height*fit
 return {kind:'image',x:box.x+(box.width-width)/2,y:box.y+(box.height-height)/2,width,height,bytes,mime:'image/png'}
}
