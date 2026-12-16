import type {SupabaseClient} from '@supabase/supabase-js';
import {digest} from './historical/schema';
import {stableEvidenceJson} from './stable-evidence';
import type {Job} from './engine';

// Timestamps of the source check and job-specific links change on every run.
// Keep the selected reports, coverage, date, guidance, scope, and prompt exact.
export function verifiedAnswerKey(job:Job,prompt:string,sourceFingerprint:string,system:string,model:string){
 const p=job.params;
 if(!p.requesterUserId||!p.requesterEmail||!p.contextHash||!p.apiKeyId||p.evidenceMode!=='saved_scoring'||
    p.budgetMode!=='automatic'||/\b(?:regenerate|re-?run|refresh|redo|recheck|start over|different version|do not reuse)\b/i.test(String(p.query)))return;
 const packet=JSON.parse(prompt);
 if(!packet.callEvidence?.coverage?.complete||packet.callEvidence.semanticCoverage?.complete!==true||
    packet.callEvidence.semanticCoverage?.separateFallbackJudgments!==0||packet.guidanceWarning?.includes('unavailable'))return;
 delete packet.callEvidence.persistedEvidence;
 if(typeof packet.selectionLimitation==='string')packet.selectionLimitation=packet.selectionLimitation.replace(
  /Source records checked \d{4}-\d\d-\d\dT[0-9:.]+Z\./g,'');
 return digest(stableEvidenceJson({v:1,org:job.org_id,user:p.requesterUserId,key:p.apiKeyId,owner:p.requesterEmail,
  scope:p.scope,zone:p.timeZone,filters:p.selectionFilter,context:p.contextHash,query:p.query,
  date:job.created_at.slice(0,10),packet,sourceFingerprint,system,model}));
}

export async function priorVerifiedAnswer(db:SupabaseClient,job:Job,key:string){
 try{
  const {data,error}=await db.from('job_tasks')
   .select('job_id,answer:result->>answer,checksum:result->>answerChecksum,jobs!inner(id)')
   .eq('org_id',job.org_id).eq('status','completed').eq('input->>phase','compose')
   .eq('result->>stage','verified').eq('result->>verified','true').eq('result->>answerKey',key)
   .eq('jobs.org_id',job.org_id).eq('jobs.status','completed').eq('jobs.type','call_research')
   .eq('jobs.params->>apiKeyId',job.params.apiKeyId).eq('jobs.params->>requesterUserId',job.params.requesterUserId)
   .eq('jobs.params->>requesterEmail',job.params.requesterEmail)
   .order('updated_at',{ascending:false}).limit(1).abortSignal(AbortSignal.timeout(1500));
  const row=data?.[0];
  if(error||!row?.answer||!row.job_id||row.job_id===job.id||row.checksum!==digest(key+row.answer))return;
  // Rebind only the generated attachment reference to this run. All evidence
  // identifiers and the original as-of date in the verified text are retained.
  return String(row.answer).split(row.job_id).join(job.id);
 }catch{return;}
}
