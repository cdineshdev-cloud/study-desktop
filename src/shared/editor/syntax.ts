import {createLowlight} from 'lowlight'
import js from 'highlight.js/lib/languages/javascript'
import py from 'highlight.js/lib/languages/python'
import bash from 'highlight.js/lib/languages/bash'
import css from 'highlight.js/lib/languages/css'
import xml from 'highlight.js/lib/languages/xml'
import c from 'highlight.js/lib/languages/c'
import sql from 'highlight.js/lib/languages/sql'
import ts from 'highlight.js/lib/languages/typescript'
import json from 'highlight.js/lib/languages/json'
export const lowlight=createLowlight({javascript:js,python:py,bash,css,xml,c,sql,typescript:ts,json})
export function paint(el:HTMLElement){
 // Highlighting is a presentation enhancement, never the authority for
 // authored code. Lowlight may return no children on a zero-relevance
 // auto-detection. Build and verify a complete detached projection first.
 const target=el.childNodes.length===1&&el.firstElementChild?.tagName==='CODE'?el.firstElementChild as HTMLElement:el
 const source=target.textContent||'',body=lowlight.highlightAuto(source)
 if(!body.children.length||!body.data?.relevance)return
 const fragment=document.createDocumentFragment()
 const add=(node:typeof body.children[number],p:HTMLElement|DocumentFragment)=>{if(node.type==='text')p.append(node.value);if(node.type==='element'){const s=document.createElement('span');s.className=(node.properties.className as string[]||[]).join(' ');p.append(s);node.children.forEach(n=>add(n,s))}}
 body.children.forEach(n=>add(n,fragment))
 if(fragment.textContent!==source)return
 target.replaceChildren(fragment)
}
