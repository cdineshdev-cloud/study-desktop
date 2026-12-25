import type {ReadingNoteTheme} from '../notes/note-export-theme'
export type CardPaint={backgroundColor:string;color:string;borderColor?:string;borderRadius?:string,borderLeftColor?:string}
export type TermExportAppearance={theme:ReadingNoteTheme;canvas:string;card:CardPaint;head:CardPaint;memory:CardPaint;memoryLabel:string;detail:CardPaint;label:string;pill:CardPaint;code:CardPaint}
const rgb=(hex:string)=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16))
const hex=(v:readonly number[])=>'#'+v.map(n=>Math.round(n).toString(16).padStart(2,'0')).join('')
const mix=(a:string,b:string,f:number)=>hex(rgb(a).map((n,i)=>n*(1-f)+rgb(b)[i]*f))
const lum=(c:string)=>rgb(c).map(n=>n/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((s,v,i)=>s+v*[.2126,.7152,.0722][i],0)
const contrast=(a:string,b:string)=>(Math.max(lum(a),lum(b))+.05)/(Math.min(lum(a),lum(b))+.05)
const readable=(color:string,paper:string,fallback:string)=>contrast(color,paper)>=4.5?color:contrast(fallback,paper)>=4.5?fallback:lum(paper)>.35?'#151d2b':'#f8fafc'
/** The canvas is distinct from the card. Light uses the requested pale
 * blue-gray / white reference palette; every other selected theme retains
 * its own opaque paper and ink, with readable accent treatments. */
export function termExportPalette(theme:ReadingNoteTheme,themeName:string):TermExportAppearance{
 const selected=themeName.toLowerCase(),dark=lum(theme.paper)<.35
 const standard=selected==='light'||selected==='system'&&!dark
 const canvas=standard?'#f3f6fb':mix(theme.paper,theme.soft,.72),cardBg=standard?'#ffffff':theme.paper
 const detailBg=standard?'#f8fafc':mix(cardBg,theme.soft,.65),detailLine=standard?'#e8eef5':theme.line
 const memoryBg=standard?'#fffbeb':mix(cardBg,dark?'#8d5a10':'#f6c654',dark?.22:.15)
 const memoryInk=readable(standard?'#451a03':theme.ink,memoryBg,theme.ink),memoryLabel=readable(dark?'#fbd18c':'#92400e',memoryBg,memoryInk)
 const pillBg=standard?'#eff6ff':mix(cardBg,theme.link,dark?.14:.11),pillInk=readable(standard?'#1d4ed8':theme.link,pillBg,theme.ink)
 const codeBg=dark?mix(cardBg,'#000000',.22):'#11182b',codeInk=readable(dark?theme.ink:'#f0f4ff',codeBg,'#f0f4ff')
 return {theme,canvas,card:{backgroundColor:cardBg,color:theme.ink,borderColor:standard?'#e2e8f0':theme.line,borderRadius:'24px'},head:{backgroundColor:cardBg,color:theme.ink},
  memory:{backgroundColor:memoryBg,color:memoryInk,borderColor:dark?'#b48943':'#f5d061',borderLeftColor:dark?'#f0bd64':'#d97706'},memoryLabel,
  detail:{backgroundColor:detailBg,color:readable(theme.ink,detailBg,theme.ink),borderColor:detailLine},label:readable(theme.muted,detailBg,theme.ink),
  pill:{backgroundColor:pillBg,color:pillInk},code:{backgroundColor:codeBg,color:codeInk,borderColor:dark?theme.line:codeBg}}
}
