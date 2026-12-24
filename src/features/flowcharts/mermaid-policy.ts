/** Local, bounded Mermaid rendering policy. The raw source is never rewritten. */
export const MERMAID_LIMITS={maxSourceLength:32000,maxNodes:250,maxEdges:500,maxDepth:30,maxOutputLength:1000000,maxLayoutWork:600000} as const
export const RENDER_TIMEOUT_MS=20000
export const MAX_DIAGRAM_DIMENSION=30000
export type DiagramPalette={paper:string;ink:string;soft:string;accent:string}
export const validDiagramPalette=(p:unknown):p is DiagramPalette=>!!p&&typeof p==='object'&&['paper','ink','soft','accent'].every(k=>typeof (p as Record<string,unknown>)[k]==='string'&&/^#[0-9a-f]{6}$/i.test((p as Record<string,string>)[k]))
export type RenderRequest={kind:'render',id:number,source:string,palette?:DiagramPalette}
export type RawDiagram={svg:string,width:number,height:number,diagramType:string,warnings:string[]}
export type RenderResponse={kind:'result',id:number,diagram:RawDiagram}|{kind:'error',id:number,message:string}
export function validateDiagramSource(source:string):string|null{
 if(typeof source!=='string'||!source.trim())return 'Enter Mermaid diagram code.'
 if(source.length>MERMAID_LIMITS.maxSourceLength)return 'Preview limit: 32,000 characters. Your source is still saved.'
 if(source.split(/\r?\n/).length>1500)return 'Preview limit: 1,500 lines. Simplify the diagram or split it into files.'
 // Prevent diagram-controlled configuration; safety and resource budgets belong to this app.
 if(/%%\s*\{/.test(source)||/^\s*---\s*$/m.test(source))return 'Configuration directives and front matter are disabled in the offline preview.'
 if(/(?:^|[;\n])\s*click\s+/i.test(source)||/<\s*\/?(?:script|iframe|object|embed|image|img|video|audio|link|style|foreignObject)\b/i.test(source)||/@\s*\{[^}]*\b(?:img|image|icon)\s*:/i.test(source))return 'Interactive links, scripts, images and external icons are disabled in the offline preview.'
 if(/(?:javascript\s*:|@import\b|@font-face\b|(?:url|image-set)\s*\()/i.test(source))return 'Network-dependent or executable diagram resources are disabled.'
 return null
}
export function validRawDiagram(value:unknown):value is RawDiagram{
 if(!value||typeof value!=='object')return false
 const x=value as RawDiagram
 return typeof x.svg==='string'&&x.svg.length>0&&x.svg.length<=MERMAID_LIMITS.maxOutputLength&&Number.isFinite(x.width)&&x.width>0&&x.width<=MAX_DIAGRAM_DIMENSION&&Number.isFinite(x.height)&&x.height>0&&x.height<=MAX_DIAGRAM_DIMENSION&&typeof x.diagramType==='string'&&x.diagramType.length<100&&Array.isArray(x.warnings)&&x.warnings.length<=20&&x.warnings.every(w=>typeof w==='string'&&w.length<=300)
}
export function diagramError(e:unknown):string{
 const text=e instanceof Error?e.message:String(e??'Unknown preview error.')
 return text.trim().slice(0,1000)||'Unable to render this diagram.'
}
