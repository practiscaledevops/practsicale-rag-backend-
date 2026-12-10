import {randomUUID} from 'node:crypto';
import type {SupabaseClient} from '@supabase/supabase-js';
import {supabaseAdmin} from '@/lib/supabase';
import {embedForIngest} from '@/lib/embeddings';
import {REPAIR_MODEL,buildRepairUpdates,repairInput,validateRepairCandidates,type RepairCandidate} from '@/lib/scoring-embedding-repair';

interface RepairEvent{id:string;org_id:string;data_source_id:string;record_id:string;attempts:number}
export function embeddingRetryDelay(attempts:number,error:unknown,now=Date.now()):number{
 const headers=(error as {headers?:Headers|Record<string,string>})?.headers;
 const raw=headers instanceof Headers?headers.get('retry-after'):headers?.['retry-after'];
 const seconds=raw?Number(raw):NaN;
 const advised=Number.isFinite(seconds)?seconds*1000:raw?Date.parse(raw)-now:0;
 return Math.max(Math.min(3_600_000,60_000*2**Math.min(6,Math.max(0,attempts-1))),Number.isFinite(advised)?Math.max(0,advised):0);
}

async function leaseCurrent(db:SupabaseClient,event:RepairEvent,token:string,signal:AbortSignal=AbortSignal.timeout(5000)){
 const row=await db.from('scoring_sync_events').select('id').eq('id',event.id).eq('org_id',event.org_id).eq('data_source_id',event.data_source_id).eq('operation','embedding_repair').eq('status','running').eq('lease_token',token).gt('locked_until',new Date().toISOString()).abortSignal(signal).maybeSingle();
 return !row.error&&!!row.data;
}
async function saveEvent(db:SupabaseClient,event:RepairEvent,token:string,patch:Record<string,unknown>){
 const result=await db.from('scoring_sync_events').update({...patch,lease_token:null,locked_until:null}).eq('id',event.id).eq('org_id',event.org_id).eq('data_source_id',event.data_source_id).eq('operation','embedding_repair').eq('status','running').eq('lease_token',token).gt('locked_until',new Date().toISOString()).abortSignal(AbortSignal.timeout(5000));
 if(result.error)throw Error('Embedding recovery checkpoint unavailable');
}
async function missing(db:SupabaseClient,event:RepairEvent,limit:number,signal:AbortSignal):Promise<RepairCandidate[]>{
 const result=await db.rpc('read_scoring_record_embedding_repairs',{p_org_id:event.org_id,p_source_id:event.data_source_id,p_record_id:event.record_id,p_limit:limit}).abortSignal(signal);
 if(result.error)throw Error('Current scoped embedding candidates unavailable');
 const rows=(result.data??[]) as RepairCandidate[];
 if(rows.some(row=>row.data_source_id!==event.data_source_id))throw Error('Embedding repair source scope mismatch');
 return rows;
}

/** Internal cron maintenance: one leased record, at most25 actual embeddings.
 * No webhook secret, source fetch, content rewrite, metrics rebuild or chat job. */
export async function drainScoringEmbeddingRecovery(deadlineAt=Date.now()+60_000,db:SupabaseClient=supabaseAdmin()):Promise<{discovered:number;repaired:number}>{
 if(Date.now()>deadlineAt-40_000)return {discovered:0,repaired:0};
 const signal=AbortSignal.timeout(Math.max(1,deadlineAt-Date.now()));
 const discovery=await db.rpc('discover_scoring_embedding_repairs',{p_limit:5}).abortSignal(signal);
 if(discovery.error)throw Error('Embedding recovery discovery unavailable');
 const token=randomUUID();
 const claim=await db.rpc('claim_scoring_embedding_repair',{p_token:token}).abortSignal(signal);
 if(claim.error)throw Error('Embedding repair inbox unavailable');
 const event=claim.data?.[0] as RepairEvent|undefined;
 const discovered=typeof discovery.data==='number'?discovery.data:0;
 if(!event)return {discovered,repaired:0};
 let repaired=0;
 try{
  if(!await leaseCurrent(db,event,token,signal))return {discovered,repaired:0};
  const rows=await missing(db,event,25,signal);
  if(rows.length){
   validateRepairCandidates(rows);
   if(Date.now()>deadlineAt-35_000)throw Error('Embedding repair yielded before provider deadline');
   // Source status and ownership were checked by the record-scoped reader.
   if(!await leaseCurrent(db,event,token))return {discovered,repaired:0};
   if((process.env.EMBEDDING_MODEL??REPAIR_MODEL)!==REPAIR_MODEL||Number(process.env.EMBEDDING_DIM??1024)!==1024)throw Error('Embedding repair model configuration mismatch');
   const vectors=await embedForIngest(rows.map(repairInput),{strict:true,signal});
   const updates=buildRepairUpdates(rows,vectors);
   if(!await leaseCurrent(db,event,token))return {discovered,repaired:0};
   const write=await db.rpc('repair_missing_scoring_embeddings',{p_org_id:event.org_id,p_rows:updates}).abortSignal(signal);
   if(write.error)throw Error('Embedding compare-and-set write unavailable');
   repaired=write.data?.length??0;
  }
  const remains=await missing(db,event,1,signal);
  if(remains.length){
   const attempts=repaired>0?0:event.attempts;
   await saveEvent(db,event,token,{status:attempts>=8?'failed':'pending',...(repaired>0?{attempts:0}:{}),next_attempt_at:new Date(Date.now()+(repaired>0?1000:embeddingRetryDelay(attempts,null))).toISOString(),last_error:repaired>0?'Embedding repair continues from remaining missing vectors':'Source changed during vector preparation; no stale vector was written'});
  }else await saveEvent(db,event,token,{status:'completed',completed_at:new Date().toISOString(),last_error:null});
 }catch(error){
  if(await leaseCurrent(db,event,token))await saveEvent(db,event,token,{status:event.attempts>=8?'failed':'pending',next_attempt_at:new Date(Date.now()+embeddingRetryDelay(event.attempts,error)).toISOString(),last_error:'Embedding recovery unavailable; verified source content retained'});
 }finally{
  await db.from('scoring_sync_locks').delete().eq('org_id',event.org_id).eq('lease_token',token).abortSignal(AbortSignal.timeout(5000));
 }
 return {discovered,repaired};
}
