import assert from 'node:assert/strict'
import {readFile,mkdtemp,rm} from 'node:fs/promises'
import {build} from 'esbuild'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'

const css=await readFile('src/styles/style.css','utf8')
assert.match(css,/\.window\[data-system-window="Pod"\]\{[^}]*--pod-bg:#ffffff/,'Pod window uses clean light surface in light themes')
assert.match(css,/:root\.dark \.window\[data-system-window="Pod"\]\{[^}]*--pod-bg:#090c0a/,'Pod window uses Pod dark surface in dark themes')
assert.match(css,/#root:has\(\.window\.active:not\(\[hidden\]\)\) #dock-shell\.mobile-dock #dock-trigger\{place-items:start center\}/,'All active mobile windows lift the bottom dock dash')
assert.match(css,/:root\[data-theme="Sepia" i\]\{--island-robot-led:#fff5e2\}/,'Robot LED color matches Sepia theme')
assert.match(css,/:root\[data-theme="Focus" i\]\{--island-robot-led:#f3d36c\}/,'Robot LED color matches Focus theme')

const dir=await mkdtemp(join(tmpdir(),'study-pod-chrome-'))
try{
 // 1. Pod theme chrome
 const themeOut=join(dir,'theme-chrome.mjs')
 await build({entryPoints:['src/pwa/theme-chrome.ts'],bundle:true,format:'esm',platform:'node',outfile:themeOut,logLevel:'error'})
 const props=new Map(),classes=new Set(),storage=new Map()
 const meta={content:'#f4f7fc'}
 const root={dataset:{},classList:{toggle:(k,v)=>v?classes.add(k):classes.delete(k)},style:{backgroundColor:'',setProperty:(k,v)=>props.set(k,v)}}
 globalThis.document={documentElement:root,querySelector:()=>meta}
 globalThis.localStorage={getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,String(v)),removeItem:k=>storage.delete(k)}
 globalThis.matchMedia=()=>({matches:false})
 const themeMod=await import(pathToFileURL(themeOut).href)
 assert.equal(themeMod.POD_LIGHT_CHROME_COLOR,'#ffffff')
 assert.equal(themeMod.POD_DARK_CHROME_COLOR,'#090c0a')
 themeMod.applyThemeChrome('Light',true)
 assert.equal(meta.content,'#f4f7fc')
 themeMod.applyThemeChrome('Light',false,true)
 assert.equal(meta.content,'#ffffff','Pod in Light theme uses clean white status bar')
 assert.equal(root.dataset.theme,'Light','Pod surface override must not mutate saved theme')
 themeMod.applyThemeChrome('Dark',false,true)
 assert.equal(meta.content,'#090c0a','Pod in Dark theme uses Pod dark status bar')
 themeMod.applyThemeChrome('Light',false,false)
 assert.equal(meta.content,'#f4f7fc','Closing Pod restores Study Desktop theme color')

 // 2. Pod playback store
 const playbackOut=join(dir,'pod-playback.mjs')
 await build({entryPoints:['src/desktop/pod-playback.ts'],bundle:true,format:'esm',platform:'node',outfile:playbackOut,logLevel:'error'})
 const pb=await import(pathToFileURL(playbackOut).href)
 assert.equal(pb.getPodPlayback(),null)
 let notified=0
 const unsub=pb.subscribePodPlayback(()=>{notified++})
 const sent=[]
 pb.setPodCommandSender(cmd=>sent.push(cmd))
 pb.setPodPlaybackState({playing:true,loading:false,failed:false,hasTrack:true,title:'Japanese Habits',canPrevious:true,canNext:true,canSeek:true,elapsedSeconds:75,durationSeconds:3661})
 assert.equal(pb.getPodPlayback()?.title,'Japanese Habits')
 assert.equal(pb.formatPodTime(75),'1:15')
 assert.equal(pb.formatPodTime(3661),'1:01:01')
 assert.equal(pb.sendPodCommand({action:'pause'}),true)
 assert.equal(pb.sendPodCommand({action:'seek',seconds:120}),true)
 assert.deepEqual(sent,[{action:'pause'},{action:'seek',seconds:120}])
 pb.setPodPlaybackState({playing:false,loading:false,failed:false,hasTrack:false,title:'',canPrevious:false,canNext:false,canSeek:false,elapsedSeconds:0,durationSeconds:null})
 assert.equal(pb.getPodPlayback(),null,'hasTrack:false clears playback state')
 assert.ok(notified>=2)
 unsub()

 // 3. 120 cute story-connected OLED robot reactions
 const robotOut=join(dir,'island-idle-face.mjs')
 await build({entryPoints:['src/desktop/island-idle-face.tsx'],bundle:true,format:'esm',platform:'node',jsx:'automatic',outfile:robotOut,logLevel:'error'})
 const robot=await import(pathToFileURL(robotOut).href)
 assert.ok(Array.isArray(robot.ROBOT_REACTIONS)&&robot.ROBOT_REACTIONS.length>=100,'Must have 100+ robot reactions')
 assert.equal(robot.ROBOT_REACTIONS.length,1000)
 const names=new Set(),geometries=new Set()
 for(const item of robot.ROBOT_REACTIONS){
  assert.ok(!names.has(item.expression),'Duplicate reaction name: '+item.expression)
  names.add(item.expression)
  const sig=JSON.stringify({eyes:item.eyes,mouth:item.mouth,detail:item.detail||'none',visor:!!item.visor})
  assert.ok(!geometries.has(sig),'Duplicate robot reaction geometry: '+item.expression)
  geometries.add(sig)
 }
 assert.equal(names.size,1000)
 assert.equal(geometries.size,1000)

 // 4. Guest Browser Shields (ad/tracker domain blocking & URL parameter stripping)
 const shieldsOut=join(dir,'guest-shields.mjs')
 await build({entryPoints:['src/desktop/guest-shields.ts'],bundle:true,format:'esm',platform:'node',outfile:shieldsOut,logLevel:'error'})
 const sh=await import(pathToFileURL(shieldsOut).href)
 assert.equal(sh.canEmbedGuestUrl('https://example.com/'),true)
 assert.equal(sh.canEmbedGuestUrl('http://example.com/'),false)
 assert.equal(sh.canEmbedGuestUrl('https://user:password@example.com/'),false)
 assert.equal(sh.canEmbedGuestUrl('javascript:alert(1)'),false)
 const blocked=sh.sanitizeGuestNavigation('https://ads.doubleclick.net/track',true)
 assert.equal(blocked.ok,false)
 assert.equal(blocked.reason,'blocked_domain')
 const cleaned=sh.sanitizeGuestNavigation('http://en.wikipedia.org/wiki/Cell?utm_source=fb&fbclid=123&gclid=456&lang=en',true)
 assert.equal(cleaned.ok,true)
 assert.equal(cleaned.url,'https://en.wikipedia.org/wiki/Cell?lang=en')
 assert.equal(cleaned.upgradedHttps,true)
 assert.equal(cleaned.strippedParams.length,3)
 const unsafe=sh.sanitizeGuestNavigation('javascript:alert(1)',true)
 assert.equal(unsafe.ok,false)
 const search=sh.sanitizeGuestNavigation('photosynthesis notes',true)
 assert.equal(search.ok,true)
 assert.match(search.url,/wikipedia\.org\/w\/index\.php\?search=photosynthesis%20notes/)

 // 5. Device-local pronunciation online-voice preference
 const pronOut=join(dir,'pronunciation-pref.mjs')
 await build({entryPoints:['src/shared/pronunciation-preference.ts'],bundle:true,format:'esm',platform:'node',outfile:pronOut,logLevel:'error'})
 const pp=await import(pathToFileURL(pronOut).href)
 assert.equal(pp.pronunciationOnlineAllowed(),false,'Defaults strictly to offline/local voices')
 assert.equal(pp.setPronunciationOnlineAllowed(true),true)
 assert.equal(pp.pronunciationOnlineAllowed(),true)
 assert.equal(storage.get(pp.PRONUNCIATION_ONLINE_KEY),'allow')
 assert.equal(pp.setPronunciationOnlineAllowed(false),true)
 assert.equal(pp.pronunciationOnlineAllowed(),false)

 console.log('PASS pod-window-chrome, pod-playback, 120-robot-reactions, guest-shields, and pronunciation-preference')
}finally{
 await rm(dir,{recursive:true,force:true})
}
