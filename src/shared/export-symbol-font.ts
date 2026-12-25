/** Existing self-hosted, licensed study PDF subsets reused only in isolated
 * exports. No global app font or remote font lookup. */
const specs=[
 // Same exported Math family, disjoint Unicode range; existing CSS stacks
 // automatically use this face in offline HTML, diagram text and PNG.
 {file:'semantic-science-regular.ttf',bytes:11968,sha:'cb6c9a518139a12dc14e83c8709601cd34ca518c35be680558c35faae1d139f6',family:'Study Export Math',range:'U+2070-209C',match:/[\u2070-\u209C]/u,sample:'₆⁶'},
 {file:'semantic-math-regular.ttf',bytes:64792,sha:'d3f61f27c231bba09a95843bf915c594bebb30587230061e4d29805c102ae1f6',family:'Study Export Math',range:'U+00B1,U+00D7,U+00F7,U+2190-22FF,U+27C0-27EF,U+2900-2BFF',match:/[±×÷\u2190-\u22FF\u27C0-\u27EF\u2900-\u2BFF]/u,sample:'↗↘'},
 {file:'semantic-symbols-regular.ttf',bytes:45396,sha:'963f877027159f88115b36d788d2c1b26a3db7e239cd1610eecf3ac49bc4e126',family:'Study Export Symbols',range:'U+25A0-27BF,U+1F512-1F513',match:/[\u25A0-\u27BF\u{1F512}-\u{1F513}]/u,sample:'✓🔒'}
] as const
type Spec=typeof specs[number]
const loaded=new Map<string,Promise<string>>()
async function inline(spec:Spec){
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),8000)
 try{
  const response=await fetch(new URL('./'+spec.file,import.meta.url),{mode:'same-origin',credentials:'same-origin',signal:controller.signal})
  if(!response.ok||response.redirected||response.type==='opaque'||!response.body)throw Error('Study export font unavailable.')
  const reader=response.body.getReader(),bytes=new Uint8Array(spec.bytes);let pos=0,finished=false
  try{for(;;){const {value,done}=await reader.read();if(done){finished=true;break}if(!(value instanceof Uint8Array)||pos+value.length>bytes.length)throw Error('Study export font length mismatch.');bytes.set(value,pos);pos+=value.length}}
  finally{if(!finished)await reader.cancel().catch(()=>{});reader.releaseLock()}
  if(pos!==bytes.length||new DataView(bytes.buffer).getUint32(0)!==0x00010000)throw Error('Invalid study export font.')
  const sha=[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(x=>x.toString(16).padStart(2,'0')).join('')
  if(sha!==spec.sha)throw Error('Study export font does not match this release.')
  let binary='';for(let i=0;i<bytes.length;i+=4096)binary+=String.fromCharCode(...bytes.subarray(i,i+4096))
  return '@font-face{font-family:"'+spec.family+'";font-style:normal;font-weight:400;font-display:block;src:url("data:font/ttf;base64,'+btoa(binary)+'") format("truetype");unicode-range:'+spec.range+';}'
 }catch{throw Error('Study symbol export font unavailable. Reopen online until offline preparation completes, then retry.')}
 finally{clearTimeout(timer)}
}
function cached(spec:Spec){let result=loaded.get(spec.file);if(!result){const promise=inline(spec);loaded.set(spec.file,promise);void promise.catch(()=>{if(loaded.get(spec.file)===promise)loaded.delete(spec.file)});result=promise}return result}
export async function exportSymbolFontCss(text:string):Promise<string>{return (await Promise.all(specs.filter(spec=>spec.match.test(text)).map(cached))).join('\n')}
export async function loadExportSymbolFaces(fonts:FontFaceSet,text:string){
 for(const spec of specs)if(spec.match.test(text)){
  const faces=await fonts.load('400 16px "'+spec.family+'"',spec.sample)
  if(!faces.length||faces.some(face=>face.status!=='loaded'))throw Error('Study symbol export font could not load.')
 }
}
