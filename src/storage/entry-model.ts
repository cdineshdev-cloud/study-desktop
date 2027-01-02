/** Pure persisted entry model. Containers reuse the existing parentId index.
 * Legacy standalone types and the portable v1 wire framing remain unchanged. */
export const types=['folder','note','deck','card','concept','flowchart','notes','concepts','flowcharts','stickies','tracker'] as const
export type Kind=typeof types[number]
export const STICKY_LABEL='Study Desktop Sticky Note v1'
export const names:Record<Kind,string>={folder:'Folder',note:'Note',deck:'Flashcard File',card:'Card',concept:'Concept',flowchart:'Flowchart',notes:'Notes File',concepts:'Concept File',flowcharts:'Flowchart File',stickies:'Sticky Notes File',tracker:'Tracker File'}
export type CollectionKind='deck'|'notes'|'concepts'|'flowcharts'|'stickies'
export type ItemKind='card'|'note'|'concept'|'flowchart'
export const collectionKinds:readonly CollectionKind[]=['deck','notes','concepts','flowcharts','stickies']
export function isCollection(kind:unknown):kind is CollectionKind{return collectionKinds.includes(kind as CollectionKind)}
export function collectionItemKind(kind:CollectionKind):ItemKind{return ({deck:'card',notes:'note',concepts:'concept',flowcharts:'flowchart',stickies:'note'} as const)[kind]}
export const collectionExtensions:Readonly<Record<CollectionKind,string>>={deck:'.terms',notes:'.notes',concepts:'.concept',flowcharts:'.flowchart',stickies:'.sticky'}
/** Existing names may already include their extension; never duplicate it. */
export function collectionFilename(name:string,kind:unknown){
 if(kind==='tracker')return name.toLowerCase().endsWith('.tracker')?name:name+'.tracker'
 if(!isCollection(kind))return name
 const ext=collectionExtensions[kind]
 return name.toLowerCase().endsWith(ext)?name:name+ext
}
export type ParentShape={type:string;label?:unknown}
export function allowedParent(child:ParentShape,parent:ParentShape|undefined,root:boolean):boolean{
 if(root)return child.type!=='card'&&types.includes(child.type as Kind)
 if(!parent)return false
 if(child.type==='card')return parent.type==='deck'
 if(parent.type==='folder')return types.includes(child.type as Kind)
 if(!isCollection(parent.type)||parent.type==='deck'||child.type!==collectionItemKind(parent.type))return false
 if(parent.type==='stickies')return child.label===STICKY_LABEL
 if(parent.type==='notes')return child.label!==STICKY_LABEL
 return true
}
