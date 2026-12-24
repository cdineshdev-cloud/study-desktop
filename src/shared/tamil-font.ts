/** The same immutable OFL Tamil font is used by the app and isolated visual
 * exports. No external requests, per-record storage or runtime font package. */
const FONT_FILE='study-noto-sans-tamil.woff2',FONT_BYTES=50468
const FONT_SHA='98e5b968b0e64d56a5833e1f8059453784190564ceeeda96613fd87282d3d8a1'
const TAMIL=/[\u0B82-\u0BFA]/
let loaded:Promise<string>|undefined

async function inlineFont(){
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),8000)
 try{
  // Bundled chunks and the public font share the release-root path on both
  // hosting providers. The active service worker supplies verified cached bytes.
  const response=await fetch(new URL('./'+FONT_FILE,import.meta.url),{mode:'same-origin',credentials:'same-origin',signal:controller.signal})
  if(!response.ok||response.redirected||response.type==='opaque'||!response.body)throw Error('Tamil font unavailable.')
  const bytes=new Uint8Array(FONT_BYTES),reader=response.body.getReader()
  let pos=0,finished=false
  try{
   for(;;){const {value,done}=await reader.read();if(done){finished=true;break}
    if(!(value instanceof Uint8Array)||pos+value.length>bytes.length)throw Error('Tamil font length mismatch.')
    bytes.set(value,pos);pos+=value.length
   }
  }finally{if(!finished)await reader.cancel().catch(()=>{});reader.releaseLock()}
  if(pos!==bytes.length||String.fromCharCode(...bytes.subarray(0,4))!=='wOF2')throw Error('Invalid Tamil font.')
  const digest=[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(n=>n.toString(16).padStart(2,'0')).join('')
  if(digest!==FONT_SHA)throw Error('Tamil font does not match this release.')
  let binary='';for(let i=0;i<bytes.length;i+=4096)binary+=String.fromCharCode(...bytes.subarray(i,i+4096))
  return '@font-face{font-family:"Study Desktop Tamil";font-style:normal;font-weight:100 900;font-display:block;src:url("data:font/woff2;base64,'+btoa(binary)+'") format("woff2");unicode-range:U+0B82-0BFA,U+200C-200D;}'
 }catch{throw Error('Tamil export font unavailable. Reopen online until offline preparation completes, then retry.')}
 finally{clearTimeout(timer)}
}

/** Fetch/encode only for Tamil-containing saved text. Concurrent exports
 * share the one bounded in-memory Promise; failures permit a fresh retry. */
export function tamilExportFontCss(text:string):Promise<string>{
 if(!TAMIL.test(text))return Promise.resolve('')
 if(!loaded){
  const attempt=inlineFont()
  loaded=attempt
  void attempt.catch(()=>{if(loaded===attempt)loaded=undefined})
 }
 return loaded
}
