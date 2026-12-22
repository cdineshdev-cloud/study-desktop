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
 const body=lowlight.highlightAuto(el.textContent||'')
 const add=(node:typeof body.children[number],p:HTMLElement)=>{if(node.type==='text')p.append(node.value);if(node.type==='element'){const s=document.createElement('span');s.className=(node.properties.className as string[]||[]).join(' ');p.append(s);node.children.forEach(n=>add(n,s))}}
 el.textContent='';body.children.forEach(n=>add(n,el))
}
