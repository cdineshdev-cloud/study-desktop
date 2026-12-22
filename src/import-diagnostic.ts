// Diagnostic-only build. Only structural frame/batch counts & phases; no content,
// IDs, names, hashes or file payloads. Absent hook leaves normal behavior.
type DiagnosticRecord=Record<string,string|number|boolean>
type DiagnosticGlobals=typeof globalThis & {__studyImportDiagnostic?:(event:DiagnosticRecord)=>void;__studyImportDiagnosticOptions?:{batchCount?:number;parallel?:number;singleChunkBlob?:boolean;fullTrace?:boolean}}
export function importDiagnostic(event:string,details:DiagnosticRecord={}){
 try{
  const g=globalThis as DiagnosticGlobals
  if(!g.__studyImportDiagnostic)return
  // Emit every durable batch boundary and record/ZSTD frame; sample ordinary
  // raw media/frame work at 1/16 to limit console/CDP pressure. Full tracing
  // can be selected for a small exact deterministic reproduction.
  const seq=details.seq
  if(typeof seq==='number'&&details.kind!==1&&!event.includes('zstd')&&!event.startsWith('record-')&&seq%16!==0&&!g.__studyImportDiagnosticOptions?.fullTrace)return
  g.__studyImportDiagnostic({event,...details})
 }catch{/* tracing must not affect verification */}
}
export function diagnosticOptions(){
 const cfg=(globalThis as DiagnosticGlobals).__studyImportDiagnosticOptions
 return {batchCount:cfg?.batchCount===8||cfg?.batchCount===4||cfg?.batchCount===1?cfg.batchCount:16,parallel:cfg?.parallel===1||cfg?.parallel===2?cfg.parallel:4,singleChunkBlob:cfg?.singleChunkBlob===true}
}
