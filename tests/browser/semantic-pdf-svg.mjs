/** Native Chromium actual locally rendered Mermaid -> vector PDF commands.
 * Renderer and SVG sanitizer are production code; documents synthetic only. */
import assert from 'node:assert/strict'
import {readFile,writeFile,mkdtemp,rm} from 'node:fs/promises'
import {resolve,join} from 'node:path'
import {tmpdir} from 'node:os'
import {createRequire} from 'node:module'
import {build} from 'esbuild'
import mermaid from 'mermaid'
const {chromium}=createRequire(import.meta.url)(process.env.STUDY_PLAYWRIGHT_MODULE||'playwright')
const root=resolve(new URL('../..',import.meta.url).pathname),temp=await mkdtemp(join(tmpdir(),'study-svg-pdf-')),bundle=join(temp,'svg.js')
await build({stdin:{contents:"import {compileSvgPdfCommands,rasterizeTrustedPdfDiagram} from './src/shared/semantic-pdf-svg';import {sanitizeDiagram} from './src/features/flowcharts/mermaid-svg';globalThis.testSanitize=sanitizeDiagram;globalThis.compileSvgPdfCommands=compileSvgPdfCommands;globalThis.rasterizeTrustedPdfDiagram=rasterizeTrustedPdfDiagram",resolveDir:root,loader:'ts'},bundle:true,format:'iife',platform:'browser',outfile:bundle,logLevel:'error'})
const font=(await readFile(join(root,'public/study-noto-sans-tamil.woff2'))).toString('base64')
const browser=await chromium.launch({headless:true,...(process.env.STUDY_CHROMIUM?{executablePath:process.env.STUDY_CHROMIUM,args:['--no-sandbox']}:{})})
try{
 const page=await browser.newPage();await page.setContent('<style>@font-face{font-family:"Study Desktop Tamil";src:url(data:font/woff2;base64,'+font+');font-weight:100 900;unicode-range:U+0B82-0BFA,U+200C-200D}</style>')
 await page.addScriptTag({path:bundle})
 mermaid.initialize({startOnLoad:false,securityLevel:'stricter',imageLabels:false,linkSchemes:[],deterministic:true,output:{cssVariables:false},suppressErrorRendering:true,logLevel:'fatal'})
 const fixtures=[
 ['flow','flowchart TD\n A["Some<br/>Line"] -->|தமிழ் edge| B((Circle))\n B -.-> C{Decision}',['தமிழ் edge','Some','Line','Circle','Decision']],
 ['sequence','sequenceDiagram\n participant A as Alice\n participant B as Bob\n A->>B: தமிழ் hello\n Note over A,B: Long message',['Alice','Bob','தமிழ் hello','Long message']],
 ['class','classDiagram\n class BankAccount {\n +String owner\n +deposit()\n }\n BankAccount --> Customer',['BankAccount','+String owner','+deposit()','Customer']],
 ['state','stateDiagram-v2\n [*] --> First\n First --> Finished: Test',['Test','First','Finished']],
 ['pie','pie showData\n title Test\n "தமிழ்" : 20\n "English" : 80',['20%','80%','Test','தமிழ் [20]','English [80]']],
 ['mindmap','mindmap\n root((Root))\n  A\n  B',['Root','A','B']],
 ['er','erDiagram\n CUSTOMER ||--o{ ORDER : places\n CUSTOMER {\n string name\n }',['CUSTOMER','ORDER','places']],
 ['journey','journey\n title Day\n section Morning\n Study: 5: User\n Rest: 3: User',['Day','Morning','Study','Rest']],
 ['timeline','timeline\n title History\n 2020 : Started\n 2022 : Finished',['History','Started','Finished']],
 ['gitGraph','gitGraph\n commit\n branch develop\n checkout develop\n commit\n checkout main\n merge develop',['main','develop']],
 ['packet','packet-beta\n 0-7: "A"\n 8-15: "B"',['A','B']],
 ['block','block-beta\n columns 2\n a["A"] b["B"]\n a --> b',['A','B']],
 ['kanban','kanban\n todo[Todo]\n  task1[Study]',['Todo','Study']],
 ['c4','C4Context\n title Context\n Person(user,"User")\n System(system,"System")\n Rel(user,system,"Uses")',['Context','User','System','Uses']],
 ['xychart','xychart-beta\n title "Sales"\n x-axis [Jan, Feb, Mar]\n y-axis "Value" 0 --> 100\n bar [10,20,30]',['Sales','Jan','Feb','Mar','Value']],
 ['quadrant','quadrantChart\n title Advice\n x-axis Low --> High\n y-axis Small --> Big\n quadrant-1 A\n quadrant-2 B\n quadrant-3 C\n quadrant-4 D\n Test: [0.3,0.6]',['Advice','Low','High','Small','Big','Test']],
 ['architecture','architecture-beta\n group api(cloud)[API]\n service db(database)[DB] in api\n service app(server)[APP] in api\n db:R -- L:app',['API','DB','APP']]
 ]
 const compile=async svg=>page.evaluate(svg=>globalThis.compileSvgPdfCommands(svg,{x:30,y:40,width:620,height:460},new AbortController().signal),svg)
 const outcomes=[]
 for(const [name,source,expected] of fixtures){
  const d=await mermaid.render('semantic'+name,source),safe=await page.evaluate(d=>globalThis.testSanitize(d).svg,{svg:d.svg,width:d.width,height:d.height,diagramType:d.diagramType,warnings:[]}),commands=await compile(safe),texts=commands.filter(x=>x.kind==='text')
  for(const label of expected)assert.ok(texts.some(t=>t.text===label),name+' missing label '+JSON.stringify({label,texts}))
  assert.ok(commands.some(x=>x.kind==='path'));assert.ok(commands.every(x=>x.kind==='path'||x.kind==='text'))
  assert.ok(texts.every(t=>t.width>0&&t.transform?.length===6&&t.size>0&&t.color))
  if(name==='flow'){assert.ok(commands.some(x=>x.kind==='path'&&x.dash?.length));assert.equal(texts.find(x=>x.text==='Some').align,'center');assert.ok(commands.some(x=>x.kind==='path'&&String(x.fill).startsWith('rgba(')),'actual zero-blur shadow is vector')}
  outcomes.push({name,sourceSize:d.svg.length,labels:texts.map(t=>t.text),paths:commands.filter(x=>x.kind==='path').length})
  if(process.env.STUDY_SVG_JSON_DIR)await writeFile(join(process.env.STUDY_SVG_JSON_DIR,name+'.json'),JSON.stringify({title:name,pages:[{width:793.7,height:1122.5,background:'#ffffff',commands}]}))
 }
 const svg=(body,extra='')=>'<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" viewBox="0 0 100 100" '+extra+'>'+body+'</svg>'
 const transforms=await compile(svg('<g transform="translate(4 5) rotate(45 10 10)"><ellipse cx="20" cy="30" rx="8" ry="5" fill="#0d0" stroke="#000"/><polygon points="0,0 10,2 8,9"/><text x="40" y="30" text-anchor="end">Tamil தமிழ்</text></g>'))
 assert.equal(transforms.length,3);assert.ok(transforms[0].d.includes('A'));assert.equal(transforms[2].align,'right')
 await assert.rejects(compile(svg('<image href="https://not-allowed.invalid/x.png" width="20" height="20"/>')),/unsupported active|external/i)
 await assert.rejects(compile(svg('<script>alert(0)</script>')),/unsupported active/i)
 await assert.rejects(compile(svg('<g style="filter:blur(3px)"><rect width="10" height="10"/></g>')),/cannot be represented safely/)
 await assert.rejects(compile(svg('<text x="10" y="20">A<tspan>B</tspan></text>')),/mixed inline SVG labels/)
 await assert.rejects(compile(svg('<path d="M0,0L999999999,0" stroke="red"/>')),/invalid vector coordinate/)
 await assert.rejects(compile(svg('<text>'+('<tspan x="1" y="2">'.repeat(60))+'deep'+('</tspan>'.repeat(60))+'</text>')),/diagram complexity limit/)
 await assert.rejects(compile(svg('<text>'+('<tspan x="1" y="2">many</tspan>'.repeat(12001))+'</text>')),/diagram complexity limit/)
 const fallbackFixtures=[['gantt','gantt\n title Project\n dateFormat YYYY-MM-DD\n section Work\n First :a1, 2026-01-01, 3d\n Next :after a1, 2d'],['sankey','sankey-beta\n A,B,10\n B,C,8']]
 const fallbackProof=[]
 const fallback=doc=>page.evaluate(async svg=>{const box={x:30,y:40,width:620,height:360},signal=new AbortController().signal;try{await globalThis.compileSvgPdfCommands(svg,box,signal);throw Error('Expected unsupported vector semantics.')}catch(error){const c=await globalThis.rasterizeTrustedPdfDiagram(svg,box,signal,error);const bitmap=await createImageBitmap(new Blob([c.bytes],{type:c.mime}));const cv=new OffscreenCanvas(bitmap.width,bitmap.height),g=cv.getContext('2d');g.drawImage(bitmap,0,0);const pixels=g.getImageData(0,0,bitmap.width,bitmap.height).data;let nontransparent=0,colors=new Set();for(let k=0;k<pixels.length;k+=4){if(pixels[k+3]>127){nontransparent++;if(colors.size<100)colors.add(pixels.slice(k,k+3).join(','))}}bitmap.close();return {command:{...c,bytes:Array.from(c.bytes)},width:cv.width,height:cv.height,nontransparent,colors:colors.size}}},doc)
 for(const [name,source] of fallbackFixtures){
  const d=await mermaid.render('semanticfallback'+name,source),safe=await page.evaluate(d=>globalThis.testSanitize(d).svg,{svg:d.svg,width:d.width,height:d.height,diagramType:d.diagramType,warnings:[]})
  const visual=await fallback(safe);assert.equal(visual.command.kind,'image');assert.equal(visual.command.mime,'image/png');assert.deepEqual(visual.command.bytes.slice(0,8),[137,80,78,71,13,10,26,10]);assert.ok(visual.nontransparent>100&&visual.colors>5&&visual.width<=4096&&visual.height<=4096)
  fallbackProof.push({name,width:visual.width,height:visual.height,bytes:visual.command.bytes.length,visiblePixels:visual.nontransparent,colors:visual.colors})
  // Unsupported construct before a malformed late path must not let the
  // rasterizer silently accept an incomplete or hostile diagram.
  await assert.rejects(fallback(safe.replace('</svg>','<path d="M 1 L"/></svg>')),/Invalid saved diagram path operands/)
  await assert.rejects(fallback(safe.replace('</svg>','<image href="https://bad.invalid/x.png" width="10" height="10"/></svg>')),/unsupported active|external/i)
  await assert.rejects(fallback(safe.replace(/data-mermaid-version="[^"]+"/,'data-mermaid-version="unknown"')),/cannot be represented safely/)
  if(process.env.STUDY_SVG_JSON_DIR){const command=visual.command;command.bytes=Buffer.from(command.bytes).toString('base64');await writeFile(join(process.env.STUDY_SVG_JSON_DIR,name+'-fallback.json'),JSON.stringify({title:name,pages:[{width:793.7,height:1122.5,background:'#ffffff',commands:[{kind:'text',x:30,y:28,text:'Selectable '+name+' தமிழ்',font:'bold',size:18,color:'#000000'},command]}]}))}
 }
 console.log('SEMANTIC_MERMAID_NATIVE_PASS '+JSON.stringify({outcomes,fallbackProof,transform:true,unsafeRejected:true,unsupportedRefused:true,deepAndWideRefused:true,diagramImages:0}))
}finally{await browser.close();await rm(temp,{recursive:true,force:true})}
