/** Install affordances belong only to an eligible touch browser tab. Android
 * can report fullscreen instead of standalone when the app enters the DOM
 * Fullscreen API, and installed manifests may use minimal-ui. Do not infer an
 * installed state from viewport geometry or user-agent strings. */
export function observeInstallDisplayContext(onChange:()=>void){
 const coarse=window.matchMedia('(pointer: coarse)')
 const appModes=['standalone','fullscreen','minimal-ui','window-controls-overlay'].map(mode=>window.matchMedia(`(display-mode: ${mode})`))
 for(const query of [coarse,...appModes]){
  if(typeof query.addEventListener==='function')query.addEventListener('change',onChange)
  else if(typeof query.addListener==='function')query.addListener(onChange)
 }
 // Also hide while a normal browser tab is temporarily fullscreen. Its guide
 // returns when it exits; an installed standalone/minimal-ui shell stays hidden.
 document.addEventListener('fullscreenchange',onChange)
 window.addEventListener('pageshow',onChange)
 return ()=>navigator.maxTouchPoints>0&&coarse.matches&&!(navigator as Navigator&{standalone?:boolean}).standalone&&!document.fullscreenElement&&!appModes.some(q=>q.matches)
}
