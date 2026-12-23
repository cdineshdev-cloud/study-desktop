const NS='http://www.w3.org/2000/svg',XMLNS='http://www.w3.org/2000/xmlns/'
const MAX_TEXT=65536,MAX_NODES=384,MAX_DEPTH=16,MAX_ATTRS=2048,MAX_TOKENS=12000,MAX_COORD=65536
const MAX_DIM=8192,OUTPUT_SIDE=2048,OUTPUT_PIXELS=2000000
const shapes:Record<string,readonly string[]>={svg:['width','height','viewBox','preserveAspectRatio'],g:[],rect:['x','y','width','height','rx','ry'],circle:['cx','cy','r'],ellipse:['cx','cy','rx','ry'],line:['x1','x2','y1','y2'],polyline:['points'],polygon:['points'],path:['d'],title:[],desc:[]}
const common=['id','fill','stroke','stroke-width','opacity','fill-opacity','stroke-opacity','fill-rule','stroke-linecap','stroke-linejoin','stroke-miterlimit','transform']
const colors=new Set(['none','transparent','black','white','red','green','blue','orange','purple','navy','gray','grey','silver','teal','olive','maroon','yellow','pink','brown','cyan','magenta','lime','aqua','fuchsia'])
const arity:Record<string,number>={M:2,L:2,H:1,V:1,C:6,S:4,Q:4,T:2,A:7,Z:0}
const numeric=/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/
function fail(message:string):never{throw Error(message+' Nothing was saved.')}
function number(value:string,min=-MAX_COORD,max=MAX_COORD){if(!numeric.test(value.trim()))fail('Use plain finite numeric SVG coordinates.');const n=Number(value);if(!Number.isFinite(n)||n<min||n>max)fail('SVG coordinates exceed the safe limit.');return n}
function dimension(value:string){return number(value.trim().replace(/px$/,''),0.01,MAX_DIM)}
type Budget={tokens:number,nodes:number,attrs:number,transforms:number}
type Matrix=[number,number,number,number,number,number]
const identity:Matrix=[1,0,0,1,0,0]
function multiply(a:Matrix,b:Matrix):Matrix{
 const m:Matrix=[a[0]*b[0]+a[2]*b[1],a[1]*b[0]+a[3]*b[1],a[0]*b[2]+a[2]*b[3],a[1]*b[2]+a[3]*b[3],a[0]*b[4]+a[2]*b[5]+a[4],a[1]*b[4]+a[3]*b[5]+a[5]]
 if(m.some(v=>!Number.isFinite(v))||m.slice(0,4).some(v=>Math.abs(v)>32)||m.slice(4).some(v=>Math.abs(v)>32768))fail('Combined SVG transforms exceed the safe limit.')
 return m
}
function tokens(value:string,withCommands:boolean,b:Budget){
 if(value.length>16000)fail('SVG shape data is too complex.')
 const re=withCommands?/[MmLlHhVvCcSsQqTtAaZz]|[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/g:/[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/g
 const out:string[]=[];let end=0
 for(const m of value.matchAll(re)){
  const gap=value.slice(end,m.index);if(!/^\s*(?:,\s*)?$/.test(gap)||(gap.includes(',')&&(!out.length||withCommands&&(/^[a-z]$/i.test(out.at(-1)!)||/^[a-z]$/i.test(m[0])))))fail('Malformed SVG shape data.')
  end=m.index!+m[0].length;out.push(m[0]);if(++b.tokens>MAX_TOKENS)fail('SVG shape data is too complex.')
 }
 if(!/^\s*$/.test(value.slice(end))||!out.length)fail('Malformed SVG shape data.')
 return out
}
function numbers(value:string,b:Budget){return tokens(value,false,b).map(x=>number(x))}
function pathData(value:string,b:Budget){
 const a=tokens(value,true,b),cmd=/^[a-z]$/i
 if(!/^[Mm]$/.test(a[0]))fail('SVG paths must start with M or m.')
 let i=0
 while(i<a.length){
  const letter=a[i++];if(!cmd.test(letter))fail('Each SVG path command must be explicit or have its repeated coordinates.')
  const c=letter.toUpperCase(),n=arity[c]
  if(n===undefined)fail('Unsupported SVG path command.')
  const start=i;while(i<a.length&&!cmd.test(a[i]))i++
  const count=i-start
  if(n===0){if(count!==0)fail('Malformed close-path command.');continue}
  if(count<n||count%n!==0)fail('Malformed SVG path coordinates.')
  for(let at=start;at<i;at+=n){
   const values=a.slice(at,at+n).map(x=>number(x))
   if(c==='A'&&(values[0]<0||values[1]<0||![0,1].includes(values[3])||![0,1].includes(values[4])))fail('Invalid SVG arc radius or flag.')
  }
 }
}
function transform(value:string,b:Budget){
 let end=0,count=0,matrix=identity
 for(const m of value.matchAll(/(?:translate|scale|rotate|matrix|skewX|skewY)\s*\(([^()]*)\)/g)){
  if(!/^\s*,?\s*$/.test(value.slice(end,m.index))||++count>8||++b.transforms>64)fail('Unsupported or complex SVG transform.')
  const name=m[0].split('(')[0].trim(),v=numbers(m[1],b),allowed:Record<string,number[]>={translate:[1,2],scale:[1,2],rotate:[1,3],matrix:[6],skewX:[1],skewY:[1]}
  if(!allowed[name].includes(v.length)||v.some(n=>Math.abs(n)>MAX_DIM)||((name==='scale'||name==='matrix')&&v.slice(0,name==='matrix'?4:v.length).some(n=>Math.abs(n)>8))||((name==='skewX'||name==='skewY')&&Math.abs(v[0])>80)||name==='rotate'&&Math.abs(v[0])>3600)fail('SVG transform is outside the safe limit.')
  const [x,y,z]=v,rad=x*Math.PI/180;let step:Matrix
  switch(name){
   case 'translate':step=[1,0,0,1,x,y??0];break
   case 'scale':step=[x,0,0,y??x,0,0];break
   case 'matrix':step=v as Matrix;break
   case 'rotate':{const c=Math.cos(rad),s=Math.sin(rad),cx=y??0,cy=z??0;step=[c,s,-s,c,cx-c*cx+s*cy,cy-s*cx-c*cy];break}
   case 'skewX':step=[1,0,Math.tan(rad),1,0,0];break
   case 'skewY':step=[1,Math.tan(rad),0,1,0,0];break
   default:fail('Unsupported SVG transform.')
  }
  matrix=multiply(matrix,step)
  end=m.index!+m[0].length
 }
 if(!count||!/^\s*$/.test(value.slice(end)))fail('Unsupported SVG transform.')
 return matrix
}
function attribute(tag:string,key:string,value:string,b:Budget){
 if(key==='xmlns'){if(tag!=='svg'||value!==NS)fail('Unsupported SVG namespace.');return}
 if(key==='id'){if(!/^[A-Za-z_][A-Za-z0-9_.-]{0,79}$/.test(value))fail('Invalid SVG identifier.');return}
 if(key==='fill'||key==='stroke'){if(!/^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(value)&&!colors.has(value.toLowerCase()))fail('Use solid hex or supported named colors; URL paints and gradients are unavailable.');return}
 if(key==='opacity'||key==='fill-opacity'||key==='stroke-opacity'){number(value,0,1);return}
 if(key==='stroke-width'||key==='stroke-miterlimit'){number(value,0,512);return}
 if(key==='fill-rule'){if(!['nonzero','evenodd'].includes(value))fail('Unsupported SVG fill rule.');return}
 if(key==='stroke-linecap'){if(!['butt','round','square'].includes(value))fail('Unsupported SVG line cap.');return}
 if(key==='stroke-linejoin'){if(!['miter','round','bevel'].includes(value))fail('Unsupported SVG line join.');return}
 if(key==='transform'){if(tag==='svg')fail('Root SVG transforms are unavailable.');return transform(value,b)}
 if(key==='viewBox'){const v=numbers(value,b);if(v.length!==4||v[2]<=0||v[3]<=0)fail('SVG viewBox must have four numbers and positive dimensions.');return}
 if(key==='preserveAspectRatio'){if(!/^(?:none|x(?:Min|Mid|Max)Y(?:Min|Mid|Max)(?:\s+(?:meet|slice))?)$/.test(value))fail('Unsupported SVG aspect ratio.');return}
 if(tag==='svg'&&(key==='width'||key==='height')){dimension(value);return}
 if(key==='d'){pathData(value,b);return}
 if(key==='points'){const v=numbers(value,b);if(v.length%2!==0||v.length<(tag==='polygon'?6:4))fail('Invalid SVG points.');return}
 number(value,['width','height','r','rx','ry'].includes(key)?0:-MAX_COORD)
}
export type StaticWallpaper={svg:string;width:number;height:number}
export function validateSvgWallpaper(text:string):StaticWallpaper{
 if(typeof text!=='string'||!text.trim()||text.length>MAX_TEXT||new TextEncoder().encode(text).byteLength>MAX_TEXT)fail('SVG must be non-empty and no larger than 64 KB.')
 if(/<!|<\?/.test(text))fail('SVG declarations, entities, processing instructions and comments are unavailable.')
 const doc=new DOMParser().parseFromString(text,'image/svg+xml'),root=doc.documentElement
 if(doc.querySelector('parsererror')||root.namespaceURI!==NS||root.localName!=='svg')fail('Use a valid SVG with xmlns="http://www.w3.org/2000/svg".')
 const budget:Budget={tokens:0,nodes:0,attrs:0,transforms:0};let drawable=0
 function inspect(el:Element,depth:number,parentMatrix:Matrix){
  if(depth>MAX_DEPTH||++budget.nodes>MAX_NODES)fail('SVG element or nesting complexity exceeds the safe limit.')
  const tag=el.localName,allowed=shapes[tag]
  if(el.namespaceURI!==NS||!Object.hasOwn(shapes,tag)||tag==='svg'&&el!==root)fail('Unsupported static SVG element: '+tag+'.')
  let own=identity;const textOnly=tag==='title'||tag==='desc';if(!textOnly&&tag!=='svg'&&tag!=='g')drawable++
  for(const a of [...el.attributes]){
   if(++budget.attrs>MAX_ATTRS)fail('SVG attribute complexity exceeds the safe limit.')
   const key=a.name
   if(key==='xmlns'&&el===root&&a.namespaceURI===XMLNS){attribute(tag,key,a.value,budget);continue}
   if(a.namespaceURI!==null||!(allowed.includes(key)||!textOnly&&common.includes(key)))fail('Unsupported SVG attribute: '+key+'.')
   const matrix=attribute(tag,key,a.value,budget);if(matrix)own=matrix
  }
  const effective=multiply(parentMatrix,own)
  const required:Record<string,string[]>={rect:['width','height'],circle:['r'],ellipse:['rx','ry'],polyline:['points'],polygon:['points'],path:['d']}
  for(const key of required[tag]??[])if(!el.hasAttribute(key))fail('SVG '+tag+' requires '+key+'.')
  for(const node of [...el.childNodes]){
   if(node.nodeType===1){if(textOnly||tag!=='svg'&&tag!=='g')fail('Unsupported nested SVG shape.');inspect(node as Element,depth+1,effective)}
   else if(node.nodeType!==3||(!textOnly&&node.textContent?.trim())||(textOnly&&(node.textContent?.length??0)>500))fail('Only static SVG shapes and short title/description text are supported.')
  }
 }
 inspect(root,0,identity);if(!drawable)fail('SVG wallpaper needs at least one static shape.')
 const view=root.getAttribute('viewBox'),w=root.getAttribute('width'),h=root.getAttribute('height')
 if((w===null)!==(h===null)||(!view&&w===null))fail('Supply width and height, or a valid viewBox.')
 const viewValues=view?numbers(view,budget):null
 const width=w!==null?dimension(w):viewValues![2],height=h!==null?dimension(h):viewValues![3]
 if(width<=0||height<=0||width>MAX_DIM||height>MAX_DIM||width/height>8||height/width>8)fail('SVG wallpaper dimensions or aspect ratio exceed the safe limit.')
 const scale=Math.min(1,OUTPUT_SIDE/width,OUTPUT_SIDE/height,Math.sqrt(OUTPUT_PIXELS/(width*height)))
 const outWidth=Math.max(1,Math.floor(width*scale)),outHeight=Math.max(1,Math.floor(height*scale))
 if(!view)root.setAttribute('viewBox','0 0 '+width+' '+height)
 root.setAttribute('width',String(outWidth));root.setAttribute('height',String(outHeight))
 return {svg:new XMLSerializer().serializeToString(root),width:outWidth,height:outHeight}
}
export async function rasterizeSvgWallpaper(text:string):Promise<File>{
 const {svg,width,height}=validateSvgWallpaper(text)
 const url=URL.createObjectURL(new Blob([svg],{type:'image/svg+xml'})),img=new Image(),canvas=document.createElement('canvas')
 let timer:ReturnType<typeof setTimeout>|undefined
 try{
  await new Promise<void>((resolve,reject)=>{timer=setTimeout(()=>reject(Error('SVG wallpaper decoding timed out. Nothing was saved.')),10000);img.onload=()=>resolve();img.onerror=()=>reject(Error('Could not decode the static SVG wallpaper. Nothing was saved.'));img.src=url})
  clearTimeout(timer);timer=undefined
  if(img.naturalWidth!==width||img.naturalHeight!==height)fail('SVG wallpaper decoded at unexpected dimensions.')
  canvas.width=width;canvas.height=height;const context=canvas.getContext('2d');if(!context)fail('Local wallpaper rasterization is unavailable.')
  context.drawImage(img,0,0,width,height)
  const png=await new Promise<Blob>((resolve,reject)=>{timer=setTimeout(()=>reject(Error('SVG wallpaper rasterization timed out. Nothing was saved.')),10000);canvas.toBlob(b=>b?resolve(b):reject(Error('Unable to rasterize SVG wallpaper. Nothing was saved.')),'image/png')})
  return new File([png],'svg-wallpaper.png',{type:'image/png'})
 }finally{clearTimeout(timer);img.onload=null;img.onerror=null;img.removeAttribute('src');URL.revokeObjectURL(url);canvas.width=1;canvas.height=1}
}
