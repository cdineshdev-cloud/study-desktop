/** Local device preferences for adjustable Liquid Glass intensity and blur.
 * Stored in localStorage so existing IndexedDB preference schemas and
 * theme-contrast test defaults remain unchanged until the user customizes them. */

const BLUR_KEY='study-desktop.glass-blur.v1'
const INTENSITY_KEY='study-desktop.glass-intensity.v1'

export const DEFAULT_GLASS_BLUR=24
export const DEFAULT_GLASS_INTENSITY=75

const clamp=(n:number,min:number,max:number)=>Math.max(min,Math.min(max,Math.round(n)))

export function readGlassBlur():number{
 try{
  const raw=localStorage.getItem(BLUR_KEY)
  if(raw===null)return DEFAULT_GLASS_BLUR
  const n=Number(raw)
  return Number.isFinite(n)?clamp(n,0,40):DEFAULT_GLASS_BLUR
 }catch{return DEFAULT_GLASS_BLUR}
}

export function readGlassIntensity():number{
 try{
  const raw=localStorage.getItem(INTENSITY_KEY)
  if(raw===null)return DEFAULT_GLASS_INTENSITY
  const n=Number(raw)
  return Number.isFinite(n)?clamp(n,0,100):DEFAULT_GLASS_INTENSITY
 }catch{return DEFAULT_GLASS_INTENSITY}
}

export function hasCustomGlassPreference():boolean{
 try{return localStorage.getItem(BLUR_KEY)!==null||localStorage.getItem(INTENSITY_KEY)!==null}catch{return false}
}

export function applyGlassVariables(intensity=readGlassIntensity(),blur=readGlassBlur(),forceCustom=hasCustomGlassPreference()){
 const root=document.documentElement
 root.style.setProperty('--glass-blur',clamp(blur,0,40)+'px')
 root.style.setProperty('--glass-intensity',String(clamp(intensity,0,100)))
 if(forceCustom)root.dataset.customGlass='true'
 else delete root.dataset.customGlass
}

export function saveGlassPreferences(intensity:number,blur:number):boolean{
 const cleanIntensity=clamp(intensity,0,100),cleanBlur=clamp(blur,0,40)
 const customized=cleanIntensity!==DEFAULT_GLASS_INTENSITY||cleanBlur!==DEFAULT_GLASS_BLUR||hasCustomGlassPreference()
 applyGlassVariables(cleanIntensity,cleanBlur,customized)
 try{
  if(customized){
   localStorage.setItem(INTENSITY_KEY,String(cleanIntensity))
   localStorage.setItem(BLUR_KEY,String(cleanBlur))
  }
  return true
 }catch{return false}
}
