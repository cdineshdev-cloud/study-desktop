// Normalize only external clipboard markup. Do not alter authored ProseMirror
// slices (their mark/style representation and stored image refs are deliberate).
type Emphasis={bold:boolean;italic:boolean;underline:boolean;strike:boolean}
const clearEmphasis:Emphasis={bold:false,italic:false,underline:false,strike:false}
const semantic:Record<string,keyof Emphasis>={B:'bold',STRONG:'bold',I:'italic',EM:'italic',U:'underline',S:'strike',STRIKE:'strike'}
const tags:Record<keyof Emphasis,string>={bold:'strong',italic:'em',underline:'u',strike:'s'}

// ProseMirror reads this HTML attribute as "<openStart> <openEnd>
// [-wrapperCount] <JSON context>". It assumes the parsed JSON is an array
// of name/attrs pairs. A forged or corrupt clipboard marker must not turn
// otherwise safe text into a failed paste, or provide inherited object keys
// as node types. Preserve well-formed internal slices, including table wrappers.
const forbiddenContextKey=(key:string)=>key==='__proto__'||key==='constructor'||key==='prototype'||Object.prototype.hasOwnProperty.call(Object.prototype,key)
function validContextAttrs(value:unknown,depth=0):boolean{
 if(depth>16)return false
 if(value===null||typeof value==='string'||typeof value==='boolean')return true
 if(typeof value==='number')return Number.isFinite(value)
 if(Array.isArray(value))return value.every(v=>validContextAttrs(v,depth+1))
 return typeof value==='object'&&Object.entries(value).every(([key,v])=>!forbiddenContextKey(key)&&validContextAttrs(v,depth+1))
}
function validSliceMarker(value:string,element:Element,root:DocumentFragment){
 if(value.length>65536)return false
 const match=/^(\d+) (\d+)(?: -(\d+))? ([\s\S]+)$/.exec(value)
 if(!match)return false
 const depths=[Number(match[1]),Number(match[2]),Number(match[3]||0)]
 if(!depths.every(Number.isSafeInteger)||depths[0]>256||depths[1]>256||depths[2]>3)return false
 // The optional negative number is not arbitrary nesting: ProseMirror's
 // own serializer adds 1–3 HTML table wrappers. Its parser would otherwise
 // descend into the first arbitrary element and silently lose siblings.
 const wrappers=depths[2]
 if(wrappers){
  const sole=(parent:DocumentFragment|Element,child:Element)=>parent.children.length===1&&parent.firstElementChild===child&&Array.from(parent.childNodes).every(n=>n===child||n.nodeType===8||n.nodeType===3&&!n.textContent?.trim())
  if(element.tagName!=='TABLE'||!sole(root,element))return false
  let inner=element
  for(const tag of ['TBODY','TR'].slice(0,wrappers-1)){
   const child=inner.firstElementChild
   if(!child||child.tagName!==tag||!sole(inner,child))return false
   inner=child
  }
  const allowed=wrappers===1?new Set(['THEAD','TBODY','TFOOT','CAPTION','COLGROUP']):wrappers===2?new Set(['TR']):new Set(['TH','TD'])
  if(!inner.children.length||Array.from(inner.children).some(child=>!allowed.has(child.tagName))||Array.from(inner.childNodes).some(n=>n.nodeType===3&&n.textContent?.trim()))return false
 }
 let context:unknown
 try{context=JSON.parse(match[4])}catch{return false}
 if(!Array.isArray(context)||context.length%2!==0||context.length>256)return false
 for(let i=0;i<context.length;i+=2){
  const name=context[i],attrs=context[i+1]
  if(typeof name!=='string'||!/^[A-Za-z][A-Za-z0-9_]*$/.test(name)||forbiddenContextKey(name))return false
  if(attrs!==null&&(typeof attrs!=='object'||Array.isArray(attrs)||!validContextAttrs(attrs)))return false
 }
 return true
}
function preserveValidSlice(root:DocumentFragment){
 const first=root.firstElementChild
 let internal=false
 for(const element of root.querySelectorAll('[data-pm-slice]')){
  if(element===first&&validSliceMarker(element.getAttribute('data-pm-slice')||'',element,root))internal=true
  else element.removeAttribute('data-pm-slice')
 }
 return internal
}
function canonicalExternalEmphasis(root:DocumentFragment){
 const work:Array<{node:Node;inherited:Emphasis}>=Array.from(root.childNodes).reverse().map(node=>({node,inherited:clearEmphasis}))
 while(work.length){
  const {node,inherited}=work.pop()!
  if(node instanceof Text){
   if(!node.data||!Object.values(inherited).some(Boolean))continue
   let inner:Node=node
   for(const mark of Object.keys(tags) as Array<keyof Emphasis>)if(inherited[mark]){
    const wrapper=node.ownerDocument.createElement(tags[mark]);inner.parentNode?.replaceChild(wrapper,inner);wrapper.appendChild(inner);inner=wrapper
   }
   continue
  }
  if(!(node instanceof HTMLElement))continue
  const next={...inherited},mark=semantic[node.tagName],style=node.style
  if(mark)next[mark]=true
  const weight=style.fontWeight.toLowerCase().trim(),fontStyle=style.fontStyle.toLowerCase().trim(),decoration=(style.textDecorationLine||style.textDecoration).toLowerCase().trim()
  if(/^(?:bold|bolder)$/.test(weight)||/^\d+$/.test(weight)&&Number(weight)>=600)next.bold=true
  else if(/^(?:normal|lighter)$/.test(weight)||/^\d+$/.test(weight)&&Number(weight)<600)next.bold=false
  if(/^(?:italic|oblique)(?:\s|$)/.test(fontStyle))next.italic=true
  else if(fontStyle==='normal')next.italic=false
  if(decoration){if(decoration.split(/\s+/).includes('none')){next.underline=false;next.strike=false}
   else {const values=decoration.split(/\s+/);if(values.includes('underline'))next.underline=true;if(values.includes('line-through'))next.strike=true}}
  // Emit semantic marks on the text runs, not the outer element. Otherwise a
  // nested CSS normal override would inherit the old <strong> or <em> mark.
  for(const property of ['font-weight','font-style','text-decoration','text-decoration-line','text-decoration-style','text-decoration-color','text-decoration-thickness'])style.removeProperty(property)
  if(!style.cssText)node.removeAttribute('style')
  const children=Array.from(node.childNodes)
  if(mark){
   if(node.attributes.length){const span=node.ownerDocument.createElement('span');for(const a of Array.from(node.attributes))span.setAttribute(a.name,a.value);span.append(...children);node.replaceWith(span)}
   else node.replaceWith(...children)
  }
  for(const child of children.reverse())work.push({node:child,inherited:next})
 }
}

// Inert HTML parsing handles quoted attributes containing >, unlike a tag
// regex. Nothing is mounted or fetched while deciding to reject media.
export function clipboardContainsMedia(html:string){
 if(!html)return false
 const template=document.createElement('template');template.innerHTML=html
 return !!template.content.querySelector('img,figure[data-asset],figure[data-src],audio,video,iframe,object,embed')
}

/** Existing saved legacy media is readable, not newly pasteable. */
export function clipboardContainsUnsupportedMedia(html:string){
 if(!html)return false
 const template=document.createElement('template');template.innerHTML=html
 return !!template.content.querySelector('audio,video,iframe,object,embed,figure[data-src],figure[data-media]:not([data-media="image"])')
}

/** Convert only fixed semantic marks in an inert raw template, then pass
 * through the caller's unchanged HTML sanitizer before returning anything to
 * ProseMirror. In particular, do not expand the persistent CSS allowlist. */
export function prepareClipboardHtml(html:string,sanitize:(html:string)=>string,allowMedia:boolean,knownAssets?:ReadonlySet<string>){
 const t=document.createElement('template');t.innerHTML=html
 if(!preserveValidSlice(t.content)){
  canonicalExternalEmphasis(t.content)
  for(const el of t.content.querySelectorAll<HTMLElement>('[style]')){
   el.style.removeProperty('font-family')
   if(el.tagName!=='MARK'){el.style.removeProperty('background');el.style.removeProperty('background-color')}
   if(/^(?:black|white|#000(?:000)?|#fff(?:fff)?|rgb\(\s*0\s*,\s*0\s*,\s*0\s*\)|rgb\(\s*255\s*,\s*255\s*,\s*255\s*\))$/i.test(el.style.color.trim()))el.style.removeProperty('color')
   if(!el.style.cssText)el.removeAttribute('style')
  }
 }
 // This is the security boundary: remove arbitrary raw HTML/CSS and event
 // attributes before media filtering and returning the normalized fragment.
 for(const el of t.content.querySelectorAll('audio,video,iframe,object,embed'))el.remove()
 t.innerHTML=sanitize(t.innerHTML)
 preserveValidSlice(t.content)
 for(const el of t.content.querySelectorAll<HTMLElement>('figure')){
  if(el.hasAttribute('data-src')||el.hasAttribute('data-media')&&el.dataset.media!=='image'||!allowMedia&&el.hasAttribute('data-asset')){el.remove();continue}
  if(el.dataset.asset&&knownAssets&&!knownAssets.has(el.dataset.asset)){
   const p=document.createElement('p');p.textContent='[Attachment not available in this workspace]';el.replaceWith(p)
  }
 }
 return t.innerHTML
}
