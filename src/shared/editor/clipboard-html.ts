// Normalize only external clipboard markup. Do not alter authored ProseMirror
// slices (their mark/style representation and stored image refs are deliberate).
type Emphasis={bold:boolean;italic:boolean;underline:boolean;strike:boolean}
const clearEmphasis:Emphasis={bold:false,italic:false,underline:false,strike:false}
const semantic:Record<string,keyof Emphasis>={B:'bold',STRONG:'bold',I:'italic',EM:'italic',U:'underline',S:'strike',STRIKE:'strike'}
const tags:Record<keyof Emphasis,string>={bold:'strong',italic:'em',underline:'u',strike:'s'}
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
 if(!t.content.querySelector('[data-pm-slice]')){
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
 for(const el of t.content.querySelectorAll<HTMLElement>('figure')){
  if(el.hasAttribute('data-src')||el.hasAttribute('data-media')&&el.dataset.media!=='image'||!allowMedia&&el.hasAttribute('data-asset')){el.remove();continue}
  if(el.dataset.asset&&knownAssets&&!knownAssets.has(el.dataset.asset)){
   const p=document.createElement('p');p.textContent='[Attachment not available in this workspace]';el.replaceWith(p)
  }
 }
 return t.innerHTML
}
