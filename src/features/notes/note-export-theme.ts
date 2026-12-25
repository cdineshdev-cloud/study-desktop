/** Read only the approved app theme colour tokens. Flatten glass onto an
 * opaque reading surface; wallpaper and arbitrary CSS never enter exports. */
type RGB=readonly [number,number,number]
type Colour=readonly [number,number,number,number]
export type ReadingNoteTheme=Readonly<{paper:string;ink:string;muted:string;soft:string;line:string;accent:string;link:string}>
const fallback:Record<string,Omit<ReadingNoteTheme,'link'>>={
 light:{paper:'#ffffff',ink:'#17243a',muted:'#59677a',soft:'#e9eff6',line:'#c4ceda',accent:'#1463cd'},
 dark:{paper:'#192131',ink:'#f1f4fa',muted:'#bac6d8',soft:'#303d52',line:'#49546a',accent:'#9ccdff'},
 focus:{paper:'#222221',ink:'#f8f7ef',muted:'#c1bfae',soft:'#373731',line:'#56564d',accent:'#f3d36c'},
 retro:{paper:'#fff3de',ink:'#322421',muted:'#6f534c',soft:'#f5e0c8',line:'#c4ad98',accent:'#8f2a58'},
 sketch:{paper:'#ffffff',ink:'#202020',muted:'#565656',soft:'#eaeaea',line:'#bdbdbd',accent:'#171717'},
 notebook:{paper:'#fffdf4',ink:'#29364d',muted:'#635f55',soft:'#e5eef3',line:'#bec5c5',accent:'#995125'},
 'index cards':{paper:'#fffdf4',ink:'#243652',muted:'#4f5d70',soft:'#e5edf7',line:'#b4bdc5',accent:'#31588c'},
 sepia:{paper:'#fff5e2',ink:'#382b20',muted:'#6b5340',soft:'#efe2cc',line:'#c7b297',accent:'#1458a9'}
}
function parse(value:string):Colour|undefined{
 const v=value.trim(),h=/^#([0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(v)
 if(h){const hex=h[1].length<=4?[...h[1]].map(c=>c+c).join(''):h[1],n=hex.match(/../g)!.map(c=>parseInt(c,16));return [n[0],n[1],n[2],n.length===4?n[3]/255:1]}
 const r=/^rgba?\(\s*(\d+(?:\.\d+)?)\s*(?:,\s*|\s+)(\d+(?:\.\d+)?)\s*(?:,\s*|\s+)(\d+(?:\.\d+)?)(?:\s*(?:,\s*|\/\s*)((?:\d+(?:\.\d+)?|\.\d+)))?\s*\)$/i.exec(v)
 if(r){const [a,b,c,d]=r.slice(1).map(Number);if([a,b,c].every(n=>Number.isFinite(n)&&n>=0&&n<=255)&&(Number.isNaN(d)||d>=0&&d<=1))return [a,b,c,Number.isNaN(d)?1:d]}
 return undefined
}
function flatten(c:Colour,background:RGB):RGB{return [0,1,2].map(i=>Math.round(c[i]*c[3]+background[i]*(1-c[3]))) as unknown as RGB}
const rgb=(hex:string)=>parse(hex)!.slice(0,3) as unknown as RGB
const hex=(r:RGB)=>'#'+r.map(x=>Math.round(x).toString(16).padStart(2,'0')).join('')
const lum=(r:RGB)=>r.map(x=>{const a=x/255;return a<=.04045?a/12.92:((a+.055)/1.055)**2.4}).reduce((s,v,i)=>s+v*[.2126,.7152,.0722][i],0)
const contrast=(a:RGB,b:RGB)=>(Math.max(lum(a),lum(b))+.05)/(Math.min(lum(a),lum(b))+.05)
function blueForPaper(paper:RGB){const light=['#1458a9','#00377e','#001b42','#000a1e'],dark=['#9ccdff','#c5e1ff','#ebf6ff','#f9fcff'];const options=lum(paper)>.35?[...light,...dark]:[...dark,...light];return options.find(c=>contrast(rgb(c),paper)>=4.5)??'#1458a9'}
function readable(candidate:RGB,paper:RGB,backup:RGB){if(contrast(candidate,paper)>=4.5)return candidate;if(contrast(backup,paper)>=4.5)return backup;return contrast([0,0,0],paper)>contrast([255,255,255],paper)?[0,0,0] as const:[255,255,255] as const}
export function captureReadingNoteTheme():ReadingNoteTheme{
 const root=document.documentElement,selected=(root.dataset.theme??'system').toLowerCase(),mode=selected==='system'?(root.classList.contains('dark')?'dark':'light'):selected
 const f=fallback[mode]??(root.classList.contains('dark')?fallback.dark:fallback.light),tokens=root.ownerDocument.defaultView?.getComputedStyle(root)
 const color=(token:string,defaultColor:string,background:RGB)=>flatten(parse(tokens?.getPropertyValue(token)??'')??parse(defaultColor)!,background)
 const base=color('--base',f.paper,rgb(f.paper)),paper=color('--sheet',f.paper,base),ink=readable(color('--ink',f.ink,paper),paper,rgb(f.ink))
 const candidateSoft=color('--soft',f.soft,paper),soft=contrast(ink,candidateSoft)>=4.5?candidateSoft:paper
 return {paper:hex(paper),ink:hex(ink),muted:hex(readable(color('--sub',f.muted,paper),paper,ink)),soft:hex(soft),line:hex(color('--line',f.line,paper)),accent:hex(readable(color('--blue',f.accent,paper),paper,ink)),link:blueForPaper(paper)}
}
export function applyReadingNoteTheme(article:HTMLElement,theme:ReadingNoteTheme){
 article.classList.add('note-export-themed')
 for(const [key,value] of Object.entries(theme))if(/^#[0-9a-f]{6}$/i.test(value))article.style.setProperty('--note-'+key,value)
 return article
}
export function noteExportPaper(article:HTMLElement){const value=article.style.getPropertyValue(article.classList.contains('note-export-book-layout')?'--note-outer':'--note-paper');return article.classList.contains('note-export-themed')&&/^#[0-9a-f]{6}$/i.test(value)?value:'#ffffff'}
/** Dark paper alone is not proof of rendered text. Require both expected
 * opaque paper and contrasting heading ink, allowing antialias/readback noise. */
export function visibleReadingNoteInk(data:Uint8ClampedArray,paperHex:string,inkHex:string){
 if(!/^#[0-9a-f]{6}$/i.test(paperHex)||!/^#[0-9a-f]{6}$/i.test(inkHex))return false
 const paper=rgb(paperHex),ink=rgb(inkHex)
 let background=0,foreground=0
 for(let i=0;i+3<data.length;i+=4){
  if(data[i+3]<224)continue
  const paperDelta=Math.max(Math.abs(paper[0]-data[i]),Math.abs(paper[1]-data[i+1]),Math.abs(paper[2]-data[i+2]))
  const inkDelta=Math.max(Math.abs(ink[0]-data[i]),Math.abs(ink[1]-data[i+1]),Math.abs(ink[2]-data[i+2]))
  if(paperDelta<=20)background++
  if(inkDelta<=38&&paperDelta>=48)foreground++
  if(background>=12&&foreground>=12)return true
 }
 return false
}
