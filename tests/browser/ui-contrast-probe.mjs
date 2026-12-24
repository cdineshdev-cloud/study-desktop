import assert from 'node:assert/strict'
/** Computed foreground/background compositing for UI controls on theme surfaces. */
export async function verifyUiContrast(scope,selector,label){
 const colors=await scope.evaluate((root,selector)=>{
  const rgb=s=>{const m=s.match(/^rgba?\(([^)]+)\)$/);if(!m)return null;const n=m[1].split(/[,\s/]+/).filter(Boolean).map(Number);return n.length>=3?[n[0],n[1],n[2],n[3]??1]:null};const over=(a,b)=>a.slice(0,3).map((v,i)=>a[3]*v+(1-a[3])*b[i]);const lum=rgb=>rgb.map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((sum,v,i)=>sum+v*[.2126,.7152,.0722][i],0)
  const seed=document.createElement('i');seed.style.color='var(--base)';document.body.append(seed);const base=rgb(getComputedStyle(seed).color)||[255,255,255,1];seed.remove()
  return [...root.querySelectorAll(selector)].filter(el=>{const r=el.getBoundingClientRect(),cs=getComputedStyle(el);return r.width>0&&r.height>0&&cs.visibility!=='hidden'&&cs.display!=='none'&&!el.matches(':disabled')}).map(el=>{let bg=base.slice(0,3),stack=[];for(let p=el;p&&p!==document.documentElement;p=p.parentElement){const c=rgb(getComputedStyle(p).backgroundColor);if(c)stack.unshift(c)}for(const c of stack)bg=over(c,bg);const color=rgb(getComputedStyle(el).color);if(!color)return null;const ink=over(color,bg),a=lum(ink),b=lum(bg);return {text:el.getAttribute('aria-label')||el.textContent?.trim().slice(0,60),ink,bg,ratio:(Math.max(a,b)+.05)/(Math.min(a,b)+.05)}}).filter(Boolean)
 },selector)
 const min=Math.min(...colors.map(x=>x.ratio));assert.ok(colors.length>0&&min>=4.5,JSON.stringify({label,min,colors}));console.log('UI_CONTRAST '+JSON.stringify({label,min,colors}));return colors
}
