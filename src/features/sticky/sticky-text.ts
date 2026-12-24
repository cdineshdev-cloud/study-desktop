import type {Entry} from '../../storage/store'
export function textOf(html:string){const t=document.createElement('template');t.innerHTML=html;return Array.from(t.content.childNodes,n=>n.textContent||'').join('\n')}
export const derivedTitle=(html:string)=>textOf(html).trim().split('\n')[0].slice(0,100)||'Sticky note'
export function showPaperTitle(entry:Entry){const html=entry.html||'';return !textOf(html).trim()||entry.name.trim()!==derivedTitle(html)}

const linkedColours=['yellow','pink','mint','blue','lavender'] as const
export const randomLinkedColour=()=>linkedColours[Math.floor(Math.random()*linkedColours.length)]
