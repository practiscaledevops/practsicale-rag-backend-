import {z} from 'zod';
import type {SupabaseClient} from '@supabase/supabase-js';
import {digest} from './historical/schema';
import {stableEvidenceJson} from './stable-evidence';
import type {Job} from './engine';
import type {RawConcern} from './semantic-concerns';
import {savedJudgmentId,type SavedGroupingState} from './saved-scoring-grouping';

const id=z.string().regex(/^qa_[a-f0-9]{20}$/);
const mapping=z.object({
 version:z.literal(1), batchSize:z.literal(32), fingerprint:z.string(), cursor:z.number().int(),
 pending:z.undefined(), fallbackIds:z.array(id).max(0),
 groups:z.array(z.object({id:z.string().regex(/^group_[a-f0-9]{20}$/),label:z.string().min(1).max(120),
  meaning:z.string().min(1).max(320),memberIds:z.array(id).min(1),verified:z.literal(true)})),
 receipts:z.array(z.object({start:z.number().int(),members:z.number().int(),verified:z.number().int(),fallback:z.literal(0)})),
});

// Only carry independently checked, prompt-independent memberships across
// identical source snapshots. Never reuse answers, grants, history or counts.
export function validatedMapping(raw:RawConcern[],candidate:unknown):SavedGroupingState|undefined{
 const found=mapping.safeParse(candidate);
 if(!found.success||!raw.length)return;
 const state=found.data;
 if(state.cursor!==raw.length||state.fingerprint!==digest(stableEvidenceJson(raw)))return;
 if(state.receipts.length!==Math.ceil(raw.length/32)||state.receipts.some((r,i)=>
  r.start!==i*32||r.members!==Math.min(32,raw.length-r.start)||r.verified!==r.members))return;
 const members=state.groups.flatMap(g=>g.memberIds),ids=new Set(members);
 if(new Set(state.groups.map(g=>g.id)).size!==state.groups.length||members.length!==raw.length||
    ids.size!==raw.length||raw.some(r=>!ids.has(savedJudgmentId(r))))return;
 return {...state,timings:[]};
}

export async function findVerifiedMapping(db:SupabaseClient,job:Job,raw:RawConcern[],fingerprint:string,projectionVersion:number){
 const {requesterUserId,apiKeyId,requesterEmail}=job.params;
 if(!raw.length||raw.length>320||!requesterUserId||!apiKeyId||!requesterEmail)return;
 try{
  const lookup=db.from('job_tasks')
   .select('mapping:result->grouping,jobs!inner(id)')
   .eq('org_id',job.org_id).eq('status','completed').eq('input->>phase','compose')
   .eq('result->>stage','verified').eq('result->>sourceFingerprint',fingerprint)
   .eq('result->>projectionVersion',String(projectionVersion))
   .eq('jobs.org_id',job.org_id).eq('jobs.type','call_research').eq('jobs.status','completed')
   .eq('jobs.params->>evidenceMode','saved_scoring').eq('jobs.params->>apiKeyId',apiKeyId)
   .eq('jobs.params->>requesterUserId',requesterUserId).eq('jobs.params->>requesterEmail',requesterEmail)
   .order('updated_at',{ascending:false}).limit(2).abortSignal(AbortSignal.timeout(1800));
  const {data,error}=await lookup;
  if(error)return;
  for(const row of data??[]){
   const accepted=validatedMapping(raw,row.mapping);
   if(accepted)return accepted;
  }
 }catch{ /* A lookup failure always falls through to independent grouping. */ }
}
