/** Real client-side Guest Browser Shields engine:
 * - Blocks navigation to known ad/tracker/telemetry domains
 * - Strips 35+ tracking query parameters (UTM, fbclid, gclid, etc.)
 * - Upgrades HTTP to HTTPS when Shields are enabled
 * - Note: Cross-origin sub-resources inside third-party iframes are governed
 *   by the host browser's Same-Origin Policy; strict iframe sandbox +
 *   no-referrer + Permissions-Policy restrict embedded capabilities.
 *   This is not a network-level tracker or cookie blocker. */

// Only these HTTPS study origins are granted the app's frame CSP.
// Other sites can be opened explicitly in the user's regular browser.
export const GUEST_EMBED_ORIGINS=Object.freeze(['https://en.wikipedia.org','https://en.wiktionary.org','https://en.wikibooks.org','https://developer.mozilla.org','https://www.openstreetmap.org','https://archive.org'])
export function canEmbedGuestUrl(raw:string){try{return GUEST_EMBED_ORIGINS.includes(new URL(raw).origin)}catch{return false}}

export const TRACKING_PARAMS=new Set([
 'utm_source','utm_medium','utm_campaign','utm_term','utm_content','utm_id','utm_cid','utm_reader','utm_name','utm_social','utm_social-type',
 'fbclid','gclid','gclsrc','dclid','gbraid','wbraid','msclkid','yclid','twclid','ttclid','li_fat_id',
 'mc_cid','mc_eid','igshid','si','ref_src','ref_url','spm','vero_id','vero_conv',
 '_hsenc','_hsmi','hsCtaTracking','mkt_tok','oly_anon_id','oly_enc_id','wickedid','s_kwcid','icid','rb_clickid','_ga','_gl'
])

export const BLOCKED_AD_TRACKER_DOMAINS=new Set([
 'doubleclick.net','googlesyndication.com','googleadservices.com','adservice.google.com',
 'google-analytics.com','analytics.google.com','googletagmanager.com','googletagservices.com',
 'pagead2.googlesyndication.com','tpc.googlesyndication.com',
 'adnxs.com','ads.yahoo.com','advertising.com','taboola.com','outbrain.com',
 'criteo.com','criteo.net','pubmatic.com','rubiconproject.com','openx.net','casalemedia.com',
 'scorecardresearch.com','quantserve.com','moatads.com','adsafeprotected.com','doubleverify.com',
 'popads.net','popcash.net','propellerads.com','revcontent.com','mgid.com','zedo.com','adsterra.com',
 'hotjar.com','mixpanel.com','segment.io','segment.com','amplitude.com','fullstory.com',
 'connect.facebook.net','pixel.facebook.com','analytics.tiktok.com','ads.twitter.com','analytics.twitter.com',
 'bat.bing.com','clarity.ms','amazon-adsystem.com','media.net','bidswitch.net','smartadserver.com'
])

export type ShieldResult=
 |{ok:true;url:string;strippedParams:string[];upgradedHttps:boolean}
 |{ok:false;reason:'blocked_domain'|'invalid_url';host?:string;message:string}

export function isBlockedAdOrTrackerHost(hostname:string):boolean{
 const clean=hostname.toLowerCase().replace(/\.$/,'')
 if(!clean)return false
 if(BLOCKED_AD_TRACKER_DOMAINS.has(clean))return true
 const parts=clean.split('.')
 for(let i=1;i<parts.length-1;i++){
  if(BLOCKED_AD_TRACKER_DOMAINS.has(parts.slice(i).join('.')))return true
 }
 return false
}

export function sanitizeGuestNavigation(raw:string,shieldsUp=true):ShieldResult{
 const trimmed=raw.trim()
 if(!trimmed)return {ok:false,reason:'invalid_url',message:'Enter a valid https:// web address or search term.'}
 if(/^(javascript|data|vbscript|file|blob):/i.test(trimmed)){
  return {ok:false,reason:'invalid_url',message:'Unsafe URL scheme blocked by Guest Shields.'}
 }
 const looksLikeUrl=/^https?:\/\//i.test(trimmed)||(!/\s/.test(trimmed)&&/^[a-z0-9-]+(\.[a-z0-9-]+)+([/?#].*)?$/i.test(trimmed))
 const candidate=looksLikeUrl?(/^https?:\/\//i.test(trimmed)?trimmed:'https://'+trimmed):'https://en.wikipedia.org/w/index.php?search='+encodeURIComponent(trimmed)
 let parsed:URL
 try{parsed=new URL(candidate)}catch{return {ok:false,reason:'invalid_url',message:'Enter a valid https:// web address or search term.'}}
 if(parsed.protocol!=='https:'&&parsed.protocol!=='http:'){
  return {ok:false,reason:'invalid_url',message:'Only http:// and https:// web addresses are supported.'}
 }
 if(parsed.username||parsed.password)return {ok:false,reason:'invalid_url',message:'Addresses containing credentials are not supported.'}
 if(shieldsUp&&isBlockedAdOrTrackerHost(parsed.hostname)){
  return {ok:false,reason:'blocked_domain',host:parsed.hostname,message:'Blocked ad/tracker domain: '+parsed.hostname}
 }
 let upgradedHttps=false
 if(shieldsUp&&parsed.protocol==='http:'){
  parsed.protocol='https:'
  upgradedHttps=true
 }
 const strippedParams:string[]=[]
 if(shieldsUp){
  const keys=[...parsed.searchParams.keys()]
  for(const key of keys){
   if(TRACKING_PARAMS.has(key.toLowerCase())){
    parsed.searchParams.delete(key)
    strippedParams.push(key)
   }
  }
 }
 return {ok:true,url:parsed.href,strippedParams,upgradedHttps}
}
