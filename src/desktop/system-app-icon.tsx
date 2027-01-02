import {useId} from 'react'

export type SystemAppKind='Settings'|'Trash'|'Shortcuts'|'Flowchart Documentation'|'Favourites'|'Pod'|'Browser'

/** Original dimensional vector artwork, shared by desktop and Dock. */
export default function SystemAppIcon({kind}:{kind:SystemAppKind}){
 const id=useId().replaceAll(':','')
 const url=(name:string)=>'url(#'+id+name+')'
 const gear=Array.from({length:48},(_,i)=>{
  const a=(i/48)*Math.PI*2-Math.PI/2,r=i%4===0||i%4===3?18.4:22.1
  return (32+Math.cos(a)*r).toFixed(2)+','+(32+Math.sin(a)*r).toFixed(2)
 }).join(' ')
 return <svg viewBox="0 0 64 64" aria-hidden="true" focusable="false" data-system-art={kind}>
  <defs>
   <linearGradient id={id+'silver'} x2=".8" y2="1"><stop stopColor="#fdfefe"/><stop offset=".44" stopColor="#c5c9ce"/><stop offset="1" stopColor="#7e8791"/></linearGradient>
   <linearGradient id={id+'metal'} x2=".9" y2="1"><stop stopColor="#fff"/><stop offset=".28" stopColor="#c4cbd1"/><stop offset=".62" stopColor="#747e89"/><stop offset="1" stopColor="#e2e7eb"/></linearGradient>
   <linearGradient id={id+'glass'} x2="1" y2=".8"><stop stopColor="#edfaff" stopOpacity=".74"/><stop offset=".45" stopColor="#b5c9d9" stopOpacity=".47"/><stop offset=".85" stopColor="#edfaff" stopOpacity=".76"/><stop offset="1" stopColor="#8093a7" stopOpacity=".6"/></linearGradient>
   <linearGradient id={id+'book'} x2=".7" y2="1"><stop stopColor="#65dcf3"/><stop offset=".5" stopColor="#2796d8"/><stop offset="1" stopColor="#2752ab"/></linearGradient>
   <linearGradient id={id+'purple'} x2=".7" y2="1"><stop stopColor="#a5a5ff"/><stop offset="1" stopColor="#5144c8"/></linearGradient>
   <linearGradient id={id+'gold'} x2=".8" y2="1"><stop stopColor="#fff4a3"/><stop offset=".45" stopColor="#ffd560"/><stop offset="1" stopColor="#ec9829"/></linearGradient>
   <linearGradient id={id+'coral'} x2="1" y2="1"><stop stopColor="#ffb8e4"/><stop offset=".55" stopColor="#e36aae"/><stop offset="1" stopColor="#884be7"/></linearGradient>
  </defs>
  {kind==='Trash'?<>
   <ellipse cx="32" cy="59" rx="21" ry="3" fill="#000" opacity=".21"/>
   <path d="M10 15 16 53Q17 59 32 59Q47 59 48 53L54 15Z" fill={url('glass')} stroke="#d8e5ec" strokeWidth="1.25"/>
   <ellipse cx="32" cy="15" rx="22.5" ry="8" fill={url('silver')} stroke="#f1f8fc" strokeWidth="1.4"/>
   <ellipse cx="32" cy="15" rx="18.8" ry="5.2" fill="#516879" opacity=".85"/>
   <path d="M15 25l4 26m4-23 2 27m7-26v27m9-28-2 27m9-30-4 26" stroke="#fafcff" strokeOpacity=".66" strokeWidth="1.3" strokeLinecap="round"/>
   <path d="M15 21 20 53" stroke="white" strokeOpacity=".48" strokeWidth="3" strokeLinecap="round"/>
   <path d="M19 54q13 7 26 0" fill="none" stroke="#465f76" strokeOpacity=".38"/>
  </>:kind==='Settings'?<>
   <rect x="4" y="5" width="56" height="57" rx="14" fill="#18232f" opacity=".25"/>
   <rect x="3" y="2" width="58" height="58" rx="14" fill={url('silver')} stroke="#f8fafc" strokeWidth="1"/>
   <circle cx="32" cy="32" r="25" fill="#6c7680" stroke="#eef2f5" strokeWidth="1.4"/>
   <polygon points={gear} fill={url('metal')} stroke="#3d4853" strokeWidth=".9" strokeLinejoin="round"/>
   <circle cx="32" cy="32" r="14" fill="#4e5965" stroke="#e4e9ee" strokeWidth="1.1"/>
   {Array.from({length:6},(_,i)=><rect key={i} x="29.3" y="19" width="5.4" height="26" rx="2" fill={url('metal')} transform={'rotate('+i*60+' 32 32)'}/>)}
   <circle cx="32" cy="32" r="7.8" fill={url('silver')} stroke="#40505c" strokeWidth="1.2"/>
   <path d="M10 18Q13 7 26 6" fill="none" stroke="#fff" strokeOpacity=".85" strokeWidth="1.5" strokeLinecap="round"/>
  </>:kind==='Shortcuts'?<>
   <rect x="3" y="3" width="58" height="58" rx="14" fill="#293a5c" stroke="#90afd4"/>
   <path d="M11 34 28 21q4-3 8 0l17 13q4 3 0 7L36 54q-4 3-8 0L11 41q-4-4 0-7" fill={url('purple')} stroke="#afa7ff"/>
   <path d="M11 21 28 8q4-3 8 0l17 13q4 3 0 7L36 41q-4 3-8 0L11 28q-4-4 0-7" fill={url('coral')} stroke="#ffd4f4"/>
  </>:kind==='Pod'?<>
   <defs>
    <linearGradient id={id+'music'} x1="0" y1="0" x2=".3" y2="1">
     <stop stopColor="#ff6b81"/>
     <stop offset=".48" stopColor="#fa2d48"/>
     <stop offset="1" stopColor="#d61538"/>
    </linearGradient>
    <linearGradient id={id+'note'} x1="0" y1="0" x2="0" y2="1">
     <stop stopColor="#ffffff"/>
     <stop offset="1" stopColor="#ffe4ea"/>
    </linearGradient>
   </defs>
   <rect x="4" y="5" width="56" height="57" rx="14" fill="#6d0e22" opacity=".28"/>
   <rect x="3" y="2" width="58" height="58" rx="14" fill={url('music')} stroke="#ffd1dc" strokeOpacity=".85" strokeWidth="1"/>
   <path d="M11 16Q16 6.5 29 5.8h12" fill="none" stroke="#fff" strokeOpacity=".52" strokeWidth="1.5" strokeLinecap="round"/>
   <path d="M25.5 41.2V19.6c0-1.2.8-2.2 2-2.5l16.2-3.4c1.5-.3 2.8.8 2.8 2.3v20.6c0 3.3-2.6 5.9-5.8 5.9s-5.7-2.2-5.7-5.1 2.4-5.1 5.4-5.1c.9 0 1.8.2 2.5.6V22.2l-13.8 2.9v16.1c0 3.3-2.6 5.9-5.8 5.9s-5.7-2.2-5.7-5.1 2.4-5.1 5.4-5.1c.9 0 1.8.2 2.5.6Z" fill={url('note')}/>
  </>:kind==='Favourites'?<>
   <rect x="4" y="5" width="56" height="57" rx="14" fill="#1e3c65" opacity=".25"/>
   <rect x="3" y="2" width="58" height="58" rx="14" fill={url('book')} stroke="#b9eeff"/>
   <path d="m32 9 7 15 16 2-12 12 3 17-14-8-14 8 3-17L9 26l16-2Z" fill={url('gold')} stroke="#fff0ab" strokeWidth="1.5" strokeLinejoin="round"/>
   <path d="m32 12 5.8 14.3 14 1.8-14 3.1L32 12" fill="white" opacity=".32"/>
  </>:kind==='Browser'?<>
   <rect x="4" y="5" width="56" height="57" rx="14" fill="#0f2948" opacity=".25"/>
   <rect x="3" y="2" width="58" height="58" rx="14" fill="#f8fbff" stroke="#dbeafe" strokeWidth="1"/>
   <circle cx="32" cy="31" r="22" fill={url('book')}/>
   <circle cx="32" cy="31" r="19" fill="none" stroke="#ffffff" strokeOpacity=".42" strokeWidth="1.2" strokeDasharray="2 3"/>
   <polygon points="32,16 37,31 32,33 27,31" fill="#ff5b4d" transform="rotate(42 32 31)"/>
   <polygon points="32,46 37,31 32,29 27,31" fill="#f8fafc" transform="rotate(42 32 31)"/>
   <circle cx="32" cy="31" r="2.2" fill="#e2e8f0"/>
  </>:<>
   <rect x="7" y="4" width="49" height="56" rx="8" fill={url('book')} stroke="#b9eeff"/>
   <path d="M15 6v52" stroke="#185eac" strokeWidth="4"/>
   <path d="M19 55h30" stroke="#e2f3ff" strokeWidth="2" strokeLinecap="round"/>
   <g fill="none" stroke="#f1fcff" strokeWidth="1.8" strokeLinejoin="round"><rect x="23" y="13" width="22" height="9" rx="2.5"/><path d="M34 22v9m-11 0h22m-22 0v8m22-8v8"/><rect x="18" y="39" width="11" height="9" rx="2"/><rect x="40" y="39" width="11" height="9" rx="2"/></g>
  </>}
 </svg>
}
