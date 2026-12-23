import {get,title,saveCollectionItemManual,type Entry,type Asset,type LinkedStickySaveGuard} from '../storage/store'
import {displayFileName} from '../desktop/collection-routing'
import {beginDelayedOperationProgress} from './operation-progress'

/** Thin UI-only adapter over the existing explicit transaction. Every actual
 * save has an independent delayed status; no storage or draft changes here. */
export async function saveCollectionItemWithProgress(entry:Entry,assets:readonly Asset[]=[],expected?:Entry,queuedStickies:readonly Entry[]=[],linkedGuard?:LinkedStickySaveGuard):Promise<Entry>{
 const owner=get(entry.parentId),progress=beginDelayedOperationProgress('save','Saving locally',owner?displayFileName(owner):title(entry))
 try{return await saveCollectionItemManual(entry,assets,expected,queuedStickies,linkedGuard)}
 finally{progress.end()}
}
