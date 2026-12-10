export const REPAIR_MODEL='text-embedding-3-large';
export interface RepairCandidate {id:string;data_source_id:string;content:string;context:string|null;model:string;embedding_version:number;fingerprint:string}
export function repairInput(row:RepairCandidate):string{return row.context?`${row.context}\n\n${row.content}`:row.content;}
export function validateRepairCandidates(rows:RepairCandidate[]):void{
  if(!rows.length||rows.length>100||new Set(rows.map(row=>row.id)).size!==rows.length)throw Error('Repair needs 1..100 unique rows');
  for(const row of rows)if(row.model!==REPAIR_MODEL||row.embedding_version!==1||!/^[0-9a-f]{32}$/.test(row.fingerprint)||typeof row.content!=='string')throw Error('Unsupported model/version or incomplete CAS fingerprint; no provider request made');
}
export function buildRepairUpdates(rows:RepairCandidate[],vectors:(number[]|null)[]){
  validateRepairCandidates(rows);
  if(vectors.length!==rows.length||vectors.some(vector=>!vector||vector.length!==1024||vector.some(value=>typeof value!=='number'||!Number.isFinite(value))||!vector.some(value=>value!==0)))throw Error('Invalid provider vector set; no repairs written');
  return rows.map((row,index)=>({id:row.id,data_source_id:row.data_source_id,fingerprint:row.fingerprint,embedding:vectors[index]!}));
}
