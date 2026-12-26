// This is only a paint hint for native chrome before the async IndexedDB
// preferences load. The workspace DB remains the sole source of truth.
const HINT_KEY='study-desktop.theme-paint.v1'
export const POD_LIGHT_CHROME_COLOR='#ffffff'
export const POD_DARK_CHROME_COLOR='#090c0a'
const colors={
 Light:'#f4f7fc',Dark:'#202839',Focus:'#252523',Retro:'#fff4dc',
 Sketch:'#fafaf9',Notebook:'#f7edda','Index Cards':'#f4eee1','Glassmorphism Light':'#edf5fb','Glassmorphism Dark':'#20364d','Bubble Glass':'#fff3e5',Sepia:'#eee1cb'
} as const
export type ChromeTheme=keyof typeof colors|'System'
export function normalizeChromeTheme(value:unknown):ChromeTheme{
 if(value==='Glassmorphism')return 'Glassmorphism Dark'
 return typeof value==='string'&&(value==='System'||Object.prototype.hasOwnProperty.call(colors,value))?value as ChromeTheme:'System'
}
export function readThemePaintHint():ChromeTheme{
 try{return normalizeChromeTheme(localStorage.getItem(HINT_KEY))}catch{return 'System'}
}
export function applyThemeChrome(value:unknown,remember=false,podSurface=false){
 const theme=normalizeChromeTheme(value)
 const resolved=theme==='System'?(matchMedia('(prefers-color-scheme: dark)').matches?'Dark':'Light'):theme
 const dark=resolved==='Dark'||resolved==='Focus'||resolved==='Glassmorphism Dark',color=podSurface?(dark?POD_DARK_CHROME_COLOR:POD_LIGHT_CHROME_COLOR):colors[resolved],root=document.documentElement
 root.dataset.theme=theme;root.classList.toggle('dark',dark)
 root.style.setProperty('--study-system-bar',color)
 root.style.backgroundColor=color
 // One unqualified meta tag. No competing media tags or runtime manifest
 // mutation: the browser/installed shell chooses how to honor this hint.
 const meta=document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
 if(meta&&meta.content!==color)meta.content=color
 if(remember){try{if(localStorage.getItem(HINT_KEY)!==theme)localStorage.setItem(HINT_KEY,theme)}catch{/* browser storage may be disabled */}}
 return theme
}
