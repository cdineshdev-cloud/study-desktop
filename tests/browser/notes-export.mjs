import {printCollectionRenderer} from './collection-print-renderer-helper.mjs'
import {chooseNotesExport} from './notes-export-sheet-helper.mjs'
import {openNewFiles,openDesktopActions} from '../desktop-actions-helper.mjs'
/** Synthetic actual Chromium Notes visual export gate. No user data. */
import assert from 'node:assert/strict'
import {verifyPngDensity} from './png-density-proof.mjs'
import {createServer} from 'node:http'
import {readFile,stat} from 'node:fs/promises'
import {resolve,join,extname} from 'node:path'
import {createRequire} from 'node:module'
import {spawnSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {PDFDocument,PDFName,PDFArray,PDFDict,PDFHexString,PDFRawStream} from 'pdf-lib'
import {vercelFixtureHeaders,assertVercelFrameHeaders} from './vercel-header-fixture.mjs'
const require=createRequire(import.meta.url),{chromium}=require(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const dist=resolve(process.argv[2]||'dist'),prefix='/study-desktop/'
const mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.wasm':'application/wasm','.woff2':'font/woff2','.ttf':'font/ttf'}
await stat(join(dist,'index.html'));const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://localhost'),leaf=decodeURIComponent(u.pathname.slice(prefix.length))||'index.html';if(req.method!=='GET'||!u.pathname.startsWith(prefix)||leaf.includes('/')||leaf.includes('\\')||leaf==='.'||leaf==='..'){res.writeHead(404);return res.end('not found')}const data=await readFile(join(dist,leaf));res.writeHead(200,{'Content-Type':mime[extname(leaf)]||'application/octet-stream','Cache-Control':'no-cache',...vercelFixtureHeaders(leaf)});res.end(data)}catch{if(!res.headersSent)res.writeHead(404);res.end('not found')}})
await new Promise((ok,bad)=>server.listen(0,'127.0.0.1',ok).once('error',bad));const url='http://127.0.0.1:'+server.address().port+prefix
let browser,context
const btn=(scope,name)=>scope.getByRole('button',{name,exact:true})
try{
 browser=await chromium.launch({headless:true,...(process.env.STUDY_CHROMIUM?{executablePath:process.env.STUDY_CHROMIUM,args:['--no-sandbox']}:{})});context=await browser.newContext({viewport:process.env.STUDY_PNG_MOBILE==='1'?{width:390,height:844}:{width:1280,height:800},...(process.env.STUDY_PNG_MOBILE==='1'?{isMobile:true,hasTouch:true,deviceScaleFactor:2}:{}),acceptDownloads:true});const page=await context.newPage();page.setDefaultTimeout(45000)
 const offOrigin=[],fontPolicyErrors=[];page.on('request',r=>{if(/^https?:/.test(r.url())&&!r.url().startsWith(url))offOrigin.push(r.url())});page.on('console',m=>{if(m.type()==='error'&&/font-src|refused to load the font|failed to decode downloaded font/i.test(m.text()))fontPolicyErrors.push(m.text())})
 const response=await page.goto(url);assert.ok(response?.ok());assertVercelFrameHeaders(response.headers());await page.locator('#desktop .finder-desktop[role="region"]').waitFor()
 await page.waitForFunction(()=>document.documentElement.dataset.studyOffline==='ready'&&!!navigator.serviceWorker.controller,undefined,{timeout:120000})
 await context.setOffline(true)
 const offline=await page.reload();assert.ok(offline?.ok()&&offline.fromServiceWorker());assertVercelFrameHeaders(offline.headers());await page.locator('#desktop .finder-desktop[role="region"]').waitFor()
 await openDesktopActions(page);await page.getByRole('menuitem',{name:await openNewFiles(page,'New Notes File (.notes)'),exact:true}).click()
 const d=page.locator('dialog[open]');await d.locator('input[name=name]').fill('Export fixture');await d.getByRole('button',{name:'Create',exact:true}).click();await d.waitFor({state:'hidden'})
 await btn(page,'New note').click();await page.getByRole('textbox',{name:'Note title',exact:true}).fill('தமிழ் Study')
 const editor=page.locator('.editor.tiptap');await editor.waitFor();await editor.evaluate(el=>el.editor.commands.setContent('<h2>தமிழ் heading</h2><p>தமிழ்மொழி வாழ்க</p><p><strong>Bold</strong> <em>italic</em></p><table><tbody><tr><th><p>Term</p></th><td><p>தமிழ்</p></td></tr></tbody></table><p><a href="https://example.invalid/private">External reference</a></p>',{emitUpdate:true}))
 // Offline font must be a loaded application face AND actually supply Tamil
 // glyphs, not merely a defined CSS fallback/system-installed Tamil font.
 const editorFont=await page.evaluate(async()=>{
  const faces=await document.fonts.load('400 16px "Study Desktop Tamil"','தமிழ்மொழி வாழ்க')
  await document.fonts.ready
  return {check:document.fonts.check('400 16px "Study Desktop Tamil"','தமிழ்'),loaded:faces.map(f=>({family:f.family,status:f.status,weight:f.weight}))}
 })
 assert.equal(editorFont.check,true);assert.ok(editorFont.loaded.length&&editorFont.loaded.every(f=>f.family.includes('Study Desktop Tamil')&&f.status==='loaded'))
 const cdp=await context.newCDPSession(page);await cdp.send('DOM.enable');await cdp.send('CSS.enable')
 const {root}=await cdp.send('DOM.getDocument');const {nodeId}=await cdp.send('DOM.querySelector',{nodeId:root.nodeId,selector:'.editor.tiptap h2'})
 const platformFonts=(await cdp.send('CSS.getPlatformFontsForNode',{nodeId})).fonts
 assert.ok(platformFonts.some(f=>f.isCustomFont&&/NotoSansTamil|Noto Sans Tamil|Study Desktop Tamil/i.test(f.familyName+' '+f.postScriptName)&&f.glyphCount>0),JSON.stringify(platformFonts))
 await cdp.detach()
 const image=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=32;c.height=32;const g=c.getContext('2d');g.fillStyle='#f02040';g.fillRect(0,0,32,32);return c.toDataURL('image/png').split(',')[1]})
 const choose=page.waitForEvent('filechooser');await btn(page,'Insert image').click();await (await choose).setFiles({name:'fixture-red.png',mimeType:'image/png',buffer:Buffer.from(image,'base64')});await page.getByRole('dialog',{name:'Insert image',exact:true}).getByRole('button',{name:'Save',exact:true}).click()
 await page.waitForFunction(()=>document.querySelector('.editor.tiptap figure[data-asset]')||document.querySelector('.editor.tiptap figure .row'))
 await btn(page,'Save note').click();await btn(page,'Save as PDF').waitFor()
 // Intercept native print only, inspect isolated self-contained frame. This
 // tests the actual application preparation but not physical printer dialogs.
 await page.evaluate(()=>{window.__printCapture=null;window.__pngTamilRect=null;new MutationObserver(records=>{for(const record of records)for(const node of record.addedNodes)if(node instanceof HTMLIFrameElement&&node.title==='Local note export'){node.addEventListener('study-export-ready',()=>{const frame=node.contentDocument,article=frame?.querySelector('article.note-export-themed'),paragraph=[...frame?.querySelectorAll('p')??[]].find(p=>p.textContent==='தமிழ்மொழி வாழ்க');if(article&&paragraph&&article.contains(paragraph)){const range=frame.createRange();range.selectNodeContents(paragraph);const r=range.getBoundingClientRect(),a=article.getBoundingClientRect();window.__pngTamilRect={x:r.x-a.x,y:r.y-a.y,width:r.width,height:r.height}}node.contentWindow.print=()=>{const doc=node.contentDocument;const tamil=Array.from(doc.querySelectorAll('p')).find(p=>p.textContent==='தமிழ்மொழி வாழ்க'),range=doc.createRange();range.selectNodeContents(tamil);const r=range.getBoundingClientRect();window.__printCapture={text:doc.body.textContent,images:[...doc.images].map(i=>({src:i.src,naturalWidth:i.naturalWidth})),bold:!!doc.querySelector('strong'),table:!!doc.querySelector('table'),csp:doc.querySelector('meta[http-equiv="Content-Security-Policy"]').content,html:doc.documentElement.outerHTML,fontCheck:doc.fonts.check('400 16px "Study Desktop Tamil"','தமிழ்'),fontLoaded:[...doc.fonts].map(f=>({family:f.family,status:f.status,weight:f.weight})),tamilRect:{x:r.x,y:r.y,width:r.width,height:r.height}};node.contentWindow.dispatchEvent(new Event('afterprint'))}},true)}}).observe(document.body,{childList:true})})
 const directPdfEvent=page.waitForEvent('download');await chooseNotesExport(page,page,'note','pdf');const directPdf=await directPdfEvent,directBytes=await readFile(await directPdf.path());assert.ok(directPdf.suggestedFilename().endsWith('.pdf'));const directDoc=await PDFDocument.load(directBytes)
 const directLinks=directDoc.getPages().flatMap(p=>{const annots=p.node.Annots();return annots?annots.asArray().map(ref=>{const a=directDoc.context.lookup(ref,PDFDict),action=a.lookup(PDFName.of('A'),PDFDict),uri=action.lookup(PDFName.of('URI'),PDFHexString).decodeText(),rect=a.lookup(PDFName.of('Rect'),PDFArray).asArray().map(x=>Number(x.toString()));assert.equal(a.lookup(PDFName.of('Subtype'),PDFName).toString(),'/Link');assert.equal(action.lookup(PDFName.of('S'),PDFName).toString(),'/URI');assert.ok(rect[0]>=0&&rect[1]>=0&&rect[2]>rect[0]&&rect[3]>rect[1]&&rect[2]<=p.getWidth()&&rect[3]<=p.getHeight());return uri}):[]})
 assert.deepEqual(directLinks,['https://example.invalid/private']);assert.equal(await page.evaluate(()=>window.__printCapture),null)
 const directTxt=spawnSync('pdftotext',['-enc','UTF-8','-','-'],{input:directBytes,encoding:'utf8',maxBuffer:4*1024*1024})
 assert.equal(directTxt.status,0,directTxt.stderr||String(directTxt.error));const directText=directTxt.stdout.normalize('NFC').replace(/\s+/g,' ')
 for(const phrase of ['தமிழ் heading','தமிழ்மொழி வாழ்க','Bold italic','Term','External reference'])assert.ok(directText.includes(phrase),'Missing selectable direct PDF text: '+phrase)
 assert.doesNotMatch(directText,/\uFFFD|https:\/\/example.invalid/)
 const directImages=directDoc.context.enumerateIndirectObjects().filter(([,o])=>o instanceof PDFRawStream&&o.dict.get(PDFName.of('Subtype'))?.toString()==='/Image')
 assert.ok(directImages.length>=1&&directImages.every(([,o])=>Number(o.dict.get(PDFName.of('Width'))?.toString())===32&&Number(o.dict.get(PDFName.of('Height'))?.toString())===32),'Only authored raster image may be embedded, not rendered page PNG')
 const directRender=spawnSync('pdftoppm',['-f','1','-l','1','-r','120','-png','-singlefile','-'],{input:directBytes,maxBuffer:12*1024*1024})
 assert.equal(directRender.status,0,directRender.stderr?.toString()||String(directRender.error))
 const directInk=await page.evaluate(async base64=>{const img=await createImageBitmap(new Blob([Uint8Array.from(atob(base64),x=>x.charCodeAt(0))],{type:'image/png'})),c=new OffscreenCanvas(img.width,img.height),g=c.getContext('2d');g.drawImage(img,0,0);let dark=0,red=0;const rgba=g.getImageData(0,0,c.width,c.height).data;for(let i=0;i<rgba.length;i+=4){if(rgba[i]<80&&rgba[i+1]<80&&rgba[i+2]<80)dark++;if(rgba[i]>200&&rgba[i+1]<80&&rgba[i+2]<110)red++}img.close();return {dark,red}},directRender.stdout.toString('base64'))
 assert.ok(directInk.dark>100&&directInk.red>300,'Actual PDF rendering lost text or raster image')
 console.log('NOTES_DIRECT_SELECTABLE_NATIVE '+JSON.stringify({bytes:directBytes.length,pages:directDoc.getPageCount(),selectable:true,exactTamil:true,linkedUris:directLinks,rasterImages:directImages.length,render:directInk}))
 await btn(page,'All notes').click();await printCollectionRenderer(page,dist);await page.waitForFunction(()=>!!window.__printCapture)
 const printed=await page.evaluate(()=>window.__printCapture);assert.match(printed.text,/தமிழ் heading/);assert.match(printed.html,/href="https:\/\/example.invalid\/private"/);assert.doesNotMatch(printed.text,/https:\/\/example.invalid\/private/);assert.ok(printed.bold&&printed.table);assert.equal(printed.images.length,1);assert.ok(printed.images[0].src.startsWith('data:image/'));assert.equal(printed.images[0].naturalWidth,32);assert.match(printed.csp,/default-src 'none'/)
 assert.match(printed.csp,/font-src data:/);assert.ok(printed.fontCheck&&printed.fontLoaded.some(f=>f.family.includes('Study Desktop Tamil')&&f.status==='loaded'))
 const fontPayload=printed.html.match(/data:font\/woff2;base64,([A-Za-z0-9+/=]+)/)?.[1];assert.ok(fontPayload)
 const fontHash=bytes=>createHash('sha256').update(bytes).digest('hex'),knownFont=fontHash(await readFile(join(dist,'study-noto-sans-tamil.woff2')))
 assert.equal(fontHash(Buffer.from(fontPayload,'base64')),knownFont)
 // Independently print the exact captured synthetic isolated document using
 // Chromium's PDF engine. This does not claim a physical Save-as-PDF dialog.
 const pdfPage=await context.newPage();await pdfPage.setContent('<!doctype html>'+printed.html);await pdfPage.evaluate(()=>document.fonts.ready)
 const pdf=await pdfPage.pdf({printBackground:true});await pdfPage.close()
 assert.equal(pdf.subarray(0,5).toString(),'%PDF-');assert.match(pdf.toString('latin1'),/NotoSansTamil/i);assert.match(pdf.toString('latin1'),/\/ToUnicode/)
 let extracted='not available'
 const txt=spawnSync('pdftotext',['-enc','UTF-8','-','-'],{input:pdf,encoding:'utf8',maxBuffer:4*1024*1024})
 if(!txt.error){assert.equal(txt.status,0,txt.stderr);assert.ok(txt.stdout.normalize('NFC').includes('தமிழ்மொழி வாழ்க'),JSON.stringify(txt.stdout));extracted='exact Tamil line'}
 else if(txt.error.code!=='ENOENT')throw txt.error
 console.log('TAMIL_PDF_NATIVE_VERIFIED '+JSON.stringify({bytes:pdf.length,embeddedFont:true,selectableUnicodeMap:true,extraction:extracted,printPreparedDocument:true}))
 // Inspect the actual PNG renderer's self-contained SVG payload; the decoded
 // PNG below must also have nonblank ink in a Tamil-only text rectangle.
 await page.evaluate(()=>{
  window.__pngTamilSource=null;window.__pngForcedFailure=false;window.__pngForceRetry=false;window.__pngNoiseReads=0;window.__pngForceBoth=false;window.__pngBothRejected=0;window.__pngDropImage=false;window.__pngDropInjected=false
  const d=Object.getOwnPropertyDescriptor(HTMLImageElement.prototype,'src')
  Object.defineProperty(HTMLImageElement.prototype,'src',{...d,set(value){
   if(typeof value==='string'&&value.startsWith('data:image/svg+xml')){
    let svg='';try{const data=value.slice(value.indexOf(',')+1);svg=value.includes(';base64,')?new TextDecoder().decode(Uint8Array.from(atob(data),x=>x.charCodeAt(0))):decodeURIComponent(data)}catch{}
    const font=svg.match(/data:font\/woff2;base64,([A-Za-z0-9+/=]+)/)?.[1]
    if(font&&svg.includes('தமிழ்மொழி வாழ்க')){
     const sourceDoc=new DOMParser().parseFromString(svg,'image/svg+xml'),sourceImages=[...sourceDoc.querySelectorAll('img')];window.__pngTamilSource={font,tamil:true,base64:value.includes(';base64,'),hydratedImages:sourceImages.length>0&&sourceImages.every(img=>img.getAttribute('src')?.startsWith('data:')&&!img.hasAttribute('data-export-source'))}
     if(window.__pngDropImage&&!value.includes(';base64,')&&!window.__pngDropInjected){const doc=new DOMParser().parseFromString(svg,'image/svg+xml'),img=doc.querySelector('img');if(img){window.__pngDropInjected=true;img.setAttribute('src','data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aHmQAAAAASUVORK5CYII=');d.set.call(this,'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(new XMLSerializer().serializeToString(doc)));return}}
     if(window.__pngForceBoth){window.__pngBothRejected++;d.set.call(this,'data:image/svg+xml,%3Cinvalid');return}
     if(window.__pngForceRetry&&!window.__pngForcedFailure&&!value.includes(';base64,')){window.__pngForcedFailure=true;d.set.call(this,'data:image/svg+xml,%3Cinvalid');return}
    }
   }
   d.set.call(this,value)
  }})
  const read=CanvasRenderingContext2D.prototype.getImageData
  CanvasRenderingContext2D.prototype.getImageData=function(...args){
   const image=read.apply(this,args)
   if(args[0]===0&&args[1]===0&&args[2]===8&&args[3]===8){window.__pngNoiseReads++;for(let i=0;i<image.data.length;i+=4){image.data[i]+=2;image.data[i+1]-=1;image.data[i+2]+=1}}
   return image
  }
 })
 assert.ok(await page.evaluate(()=>!!window.__printCapture));await btn(page,'Open note தமிழ் Study').click()
 await page.evaluate(()=>window.__pngTamilRect=null);const dl=page.waitForEvent('download');await chooseNotesExport(page,page,'note','png')
 const downloaded=await dl,bytes=await readFile(await downloaded.path());assert.ok(downloaded.suggestedFilename().endsWith('.png'));assert.equal(bytes.subarray(0,8).toString('hex'),'89504e470d0a1a0a');verifyPngDensity(bytes);assert.ok(bytes.readUInt32BE(20)>200)
 // Measure the actual selected-note PNG's article-relative Tamil text bounds.
 // All Notes Print uses a different book layout and cannot supply these coordinates.
 const pngTamilRect=await page.evaluate(()=>window.__pngTamilRect);assert.ok(pngTamilRect&&pngTamilRect.width>0&&pngTamilRect.height>0,'Selected note PNG Tamil text geometry was not captured')
 // Confirm visibly rendered red local image and dark text, not a blank PNG.
 const pixels=await page.evaluate(async ({base64,tamilRect})=>{const img=await createImageBitmap(new Blob([Uint8Array.from(atob(base64),x=>x.charCodeAt(0))],{type:'image/png'}));const c=new OffscreenCanvas(img.width,img.height),ctx=c.getContext('2d');ctx.drawImage(img,0,0);const rgba=ctx.getImageData(0,0,img.width,img.height).data;let red=0,dark=0,transparent=0,tamilInk=0;for(let i=0;i<rgba.length;i+=4){const x=((i/4)%img.width)/(img.width/800),y=Math.floor((i/4)/img.width)/(img.width/800);if(x>=tamilRect.x&&x<tamilRect.x+tamilRect.width&&y>=tamilRect.y&&y<tamilRect.y+tamilRect.height&&rgba[i]<150&&rgba[i+1]<150&&rgba[i+2]<150)tamilInk++;if(rgba[i+3]!==255)transparent++;if(rgba[i]>200&&rgba[i+1]<80&&rgba[i+2]<110)red++;if(rgba[i]<80&&rgba[i+1]<80&&rgba[i+2]<80)dark++}img.close();return {red,dark,transparent,tamilInk}},{base64:bytes.toString('base64'),tamilRect:pngTamilRect})
 assert.ok(pixels.red>1000&&pixels.dark>100,JSON.stringify(pixels));assert.equal(pixels.transparent,0,"white export must remain fully opaque");assert.ok(pixels.tamilInk>30,JSON.stringify(pixels));const pngSource=await page.evaluate(()=>window.__pngTamilSource);assert.ok(pngSource?.tamil&&pngSource.font&&pngSource.hydratedImages,'Primary local source must serialize mounted validated images, not inert staged attributes');assert.equal(fontHash(Buffer.from(pngSource.font,'base64')),knownFont);assert.ok(await page.evaluate(()=>window.__pngNoiseReads>0),'tolerates simulated low-order canvas readback noise');
 // Force the percent-encoded foreignObject source to fail decoding. The exact
 // same full UTF-8 SVG is retried via base64, and decoded output must carry
 // the same visible document rather than a blank/partial fallback.
 await page.evaluate(()=>{window.__pngForceRetry=true;window.__pngTamilSource=null})
 const retryEvent=page.waitForEvent('download');await chooseNotesExport(page,page,'note','png')
 const retryDownload=await retryEvent,retryBytes=await readFile(await retryDownload.path())
 assert.equal(retryBytes.subarray(0,8).toString('hex'),'89504e470d0a1a0a');assert.equal(verifyPngDensity(retryBytes),verifyPngDensity(bytes));assert.equal(retryBytes.readUInt32BE(20),bytes.readUInt32BE(20))
 assert.ok(await page.evaluate(()=>window.__pngForcedFailure&&window.__pngTamilSource?.base64&&window.__pngTamilSource?.tamil),'actual alternate encoding used')
 const alternateFont=await page.evaluate(()=>window.__pngTamilSource.font);assert.equal(fontHash(Buffer.from(alternateFont,'base64')),knownFont)
 const retryPixels=await page.evaluate(async base64=>{const img=await createImageBitmap(new Blob([Uint8Array.from(atob(base64),x=>x.charCodeAt(0))],{type:'image/png'}));const c=new OffscreenCanvas(img.width,img.height),g=c.getContext('2d');g.drawImage(img,0,0);const rgba=g.getImageData(0,0,img.width,img.height).data;img.close();let red=0,dark=0;for(let i=0;i<rgba.length;i+=4){if(rgba[i]>200&&rgba[i+1]<80&&rgba[i+2]<110)red++;if(rgba[i]<80&&rgba[i+1]<80&&rgba[i+2]<80)dark++}return {red,dark}},retryBytes.toString('base64'))
 assert.ok(retryPixels.red>1000&&retryPixels.dark>100,JSON.stringify(retryPixels));console.log('RICH_PNG_ALTERNATE_ENCODING_VERIFIED '+JSON.stringify(retryPixels))
 // A primary FO can paint marker+heading but silently replace media. The
 // actual source-image pixel gate must reject it and rerender the exact SVG.
 await page.evaluate(()=>{window.__pngForceRetry=false;window.__pngDropImage=true;window.__pngTamilSource=null})
 const dropEvent=page.waitForEvent('download');await chooseNotesExport(page,page,'note','png')
 const dropDownload=await dropEvent,dropBytes=await readFile(await dropDownload.path())
 assert.equal(dropBytes.subarray(0,8).toString('hex'),'89504e470d0a1a0a')
 assert.ok(await page.evaluate(()=>window.__pngDropInjected&&window.__pngTamilSource?.base64),'Correct marker/heading but wrong image must force alternate exact renderer')
 const dropRed=await page.evaluate(async data=>{const bitmap=await createImageBitmap(new Blob([Uint8Array.from(atob(data),x=>x.charCodeAt(0))],{type:'image/png'})),c=new OffscreenCanvas(bitmap.width,bitmap.height),g=c.getContext('2d');g.drawImage(bitmap,0,0);const a=g.getImageData(0,0,c.width,c.height).data;let red=0;for(let i=0;i<a.length;i+=4)if(a[i]>200&&a[i+1]<80&&a[i+2]<110)red++;bitmap.close();return red},dropBytes.toString('base64'))
 assert.ok(dropRed>1000,'Recovered PNG must preserve original red image');console.log('PNG_PRIMARY_IMAGE_DROPOUT_REJECTED '+dropRed)
 await page.evaluate(()=>window.__pngDropImage=false)
 // Force BOTH self-contained foreignObject encodings to fail. The
 // independent DOM renderer must produce a complete nonblank image offline.
 await page.evaluate(()=>{window.__pngForceBoth=true;window.__pngTamilRect=null})
 const fallbackEvent=page.waitForEvent('download');await chooseNotesExport(page,page,'note','png')
 const fallbackDownload=await fallbackEvent,fallbackBytes=await readFile(await fallbackDownload.path())
 assert.equal(fallbackBytes.subarray(0,8).toString('hex'),'89504e470d0a1a0a');assert.equal(verifyPngDensity(fallbackBytes),verifyPngDensity(bytes));assert.equal(fallbackBytes.readUInt32BE(20),bytes.readUInt32BE(20))
 assert.equal(await page.evaluate(()=>window.__pngBothRejected),2,'both FO attempts failed')
 const fallbackTamilRect=await page.evaluate(()=>window.__pngTamilRect);assert.ok(fallbackTamilRect&&fallbackTamilRect.width>0&&fallbackTamilRect.height>0,'Fallback selected note geometry was not captured')
 const fallbackPixels=await page.evaluate(async({base64,tamilRect})=>{const img=await createImageBitmap(new Blob([Uint8Array.from(atob(base64),x=>x.charCodeAt(0))],{type:'image/png'}));const c=new OffscreenCanvas(img.width,img.height),g=c.getContext('2d');g.drawImage(img,0,0);const rgba=g.getImageData(0,0,img.width,img.height).data;let red=0,dark=0,transparent=0,tamilInk=0;for(let i=0;i<rgba.length;i+=4){const x=(i/4%img.width)/(img.width/800),y=Math.floor((i/4)/img.width)/(img.width/800);if(x>=tamilRect.x&&x<tamilRect.x+tamilRect.width&&y>=tamilRect.y&&y<tamilRect.y+tamilRect.height&&rgba[i]<150&&rgba[i+1]<150&&rgba[i+2]<150)tamilInk++;if(rgba[i+3]!==255)transparent++;if(rgba[i]>200&&rgba[i+1]<80&&rgba[i+2]<110)red++;if(rgba[i]<80&&rgba[i+1]<80&&rgba[i+2]<80)dark++}img.close();return {red,dark,transparent,tamilInk}},{base64:fallbackBytes.toString('base64'),tamilRect:fallbackTamilRect})
 assert.ok(fallbackPixels.red>1000&&fallbackPixels.dark>100&&fallbackPixels.tamilInk>30,JSON.stringify(fallbackPixels));assert.equal(fallbackPixels.transparent,0)
 console.log('RICH_PNG_DOM_FALLBACK_NATIVE_VERIFIED '+JSON.stringify({pixels:fallbackPixels,offline:true,bothForeignObjectEncodingsRejected:true,bytes:fallbackBytes.length}))
 assert.deepEqual(offOrigin,[]);assert.deepEqual(fontPolicyErrors,[]);console.log('TAMIL_OFFLINE_FONT_NATIVE_VERIFIED '+JSON.stringify({editorFont,platformFonts,printFont:printed.fontLoaded,pngTamilInk:pixels.tamilInk,embeddedExact:true,offline:true,offOrigin:0}));console.log('NOTES_EXPORT_VERIFIED '+JSON.stringify({pngBytes:bytes.length,pixels,offline:true,printPrepared:true,localRaster:true,tamil:true}))
}finally{await context?.close();await browser?.close();server.closeAllConnections?.();await new Promise(ok=>server.close(ok))}
