import {isCollection,collectionExtensions,type Kind} from '../storage/entry-model'

/** The caller provides the exact presentation name from displayFileName().
 * Only known collection suffixes split; a similarly named folder or legacy
 * note stays a plain filename. Never rewrite persisted names or suffix case. */
export function fileNameParts(name:string,kind:Kind){
 const extension=isCollection(kind)?collectionExtensions[kind]:''
 if(extension&&name.toLowerCase().endsWith(extension))return {stem:name.slice(0,-extension.length),suffix:name.slice(-extension.length)}
 return {stem:name,suffix:''}
}
export function FileNameParts({name,kind}:{name:string,kind:Kind}){
 const {stem,suffix}=fileNameParts(name,kind)
 return <>{stem&&<bdi className="file-name-stem">{stem}</bdi>}{suffix&&<span className="file-name-suffix" dir="ltr">{suffix}</span>}</>
}
