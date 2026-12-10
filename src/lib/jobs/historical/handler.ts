import {requireRunningJob,isJobStoppedError} from '@/lib/jobs/job-stop';
import {readVerifiedReaderCache,writeVerifiedReaderCache,verifiedReaderPolicyFingerprint,type ReaderCacheContext} from '../verified-reader-cache';
import {advanceAdaptiveReader,readerHasRecoverableWork,type AdaptiveRecovery} from './adaptive-reader';
import {verifiedSegment} from './verified-segment';
import {requireCurrentWorkerAccess} from '../worker-access';
import {supabaseAdmin} from '@/lib/supabase';
import {getModel} from '@/lib/llm';
import {automaticResearch,researchBudget,recoverBudgetDeniedSegments,recoverableSegmentError,type SegmentRecovery} from '../research-budget';
import {fetchCallsByFilter,parseCallReviewFilter} from '@/lib/call-review';
import {allHistoricalAnalysis} from '@/lib/exhaustive-analysis';
import {todayIn} from '@/lib/timezone';
import type {Job,JobTask,JobHandler} from '../engine';
import {digest,splitTranscript,type Chunk} from './schema';
import {buildHistoricalReports,type CallAnalysis} from './report';
export async function historicalRoster(orgId:string,query:string,timeZone:string){
 const filter=allHistoricalAnalysis(query)?{isReview:true}:parseCallReviewFilter(query,{referenceDate:todayIn(timeZone),timeZone});
 const roster=await fetchCallsByFilter(supabaseAdmin(),orgId,filter,{maxCalls:0,maxTokens:0,metadataOnly:true,timeZone});
 if(roster.complete!==true||roster.documentIds?.length!==roster.scorecard.length)throw Error('Complete historical call roster unavailable');
 return roster;
}
export async function loadHistoricalTranscript(orgId:string,documentId:string):Promise<{chunks:Chunk[];metadata:Record<string,unknown>}>{
 const db=supabaseAdmin();const doc=await db.from('documents').select('metadata').eq('org_id',orgId).eq('id',documentId).eq('source_type','transcript').single();
 if(doc.error||!doc.data)throw Error('Call source unavailable');
 const chunks:Chunk[]=[];const seen=new Set<string>();
 for(let start=0;;start+=500){
 const page=await db.from('chunks').select('id,content,metadata').eq('org_id',orgId).eq('document_id',documentId).eq('source_type','transcript').order('id',{ascending:true}).range(start,start+499);
 if(page.error)throw Error('Transcript pagination failed');
 for(const c of page.data??[]){if(seen.has(c.id))throw Error('Transcript pagination repeated');seen.add(c.id);chunks.push(c);}
 if((page.data?.length??0)<500)break;
 }
 const body=chunks.filter(c=>c.content?.trim()&&c.metadata?.is_summary!==true);
 const seconds=(v:unknown)=>typeof v==='string'&&/^\d+:\d\d(?::\d\d)?$/.test(v)?v.split(':').reduce((n,x)=>n*60+Number(x),0):Number.MAX_SAFE_INTEGER;
 body.sort((a,b)=>seconds(a.metadata?.turn_start)-seconds(b.metadata?.turn_start)||a.id.localeCompare(b.id));
 return {chunks:body,metadata:doc.data.metadata??{}};
}
async function checkpoint(task:JobTask,result:CallAnalysis & {attempted?:number[]} & SegmentRecovery & AdaptiveRecovery,lease=false){
 const base=(task.label??'Call analysis').replace(/ — \d+\/\d+ segments (?:saved|verified).*$/,'');
 const active=Object.entries(result.adaptiveSegments??{}).find(([,state])=>state.parts.some(p=>!p.finding&&(p.running||p.attempts<2)));
 const adaptiveLabel=active?' · recovering part '+(Number(active[0])+1)+': '+active[1].parts.filter(p=>p.finding).length+'/'+active[1].partCount+' smaller parts verified':'';
 const failed=result.segments.filter(s=>s.error).length;
 const label=base+' — '+result.segments.filter(s=>s.finding).length+'/'+result.segmentCount+' segments verified'+(failed&&!active?'; '+failed+' failed':'')+adaptiveLabel;
 const db=supabaseAdmin();const update=await db.from('job_tasks').update({result,label,...(lease?{lease_until:new Date(Date.now()+4*60000).toISOString()}:{}),updated_at:new Date().toISOString()}).eq('id',task.id).eq('job_id',task.job_id).eq('org_id',task.org_id).eq('status','running').eq('attempts',task.attempts).gt('lease_until',new Date().toISOString()).select('id');
 if(update.error||update.data?.length!==1)throw Error('Audit checkpoint lease lost');
}
export const historicalAnalysisHandler:JobHandler={
 async plan(job){
 const roster=await historicalRoster(job.org_id,String(job.params.query),String(job.params.timeZone));
 const cap=Number(job.params.maxBudgetUsd);if(!automaticResearch(job.params)&&(!Number.isFinite(cap)||cap<=0))throw Error('A positive total audit budget is required');
 return (roster.documentIds??[]).map((id,i)=>({label:'Call '+(i+1)+' of '+roster.totalMatched+': '+roster.scorecard[i].consultant,input:{documentId:id,card:roster.scorecard[i],budgetUsd:automaticResearch(job.params)?null:Math.floor(Math.min(1,cap/Math.max(1,roster.totalMatched))*1e8)/1e8}}));
 },
 async runTask(job,task,context){
 await requireCurrentWorkerAccess(job,AbortSignal.timeout(10000));
 const documentId=String(task.input.documentId);
 let source:Awaited<ReturnType<typeof loadHistoricalTranscript>>;
 try{source=await loadHistoricalTranscript(job.org_id,documentId);}catch{
  // No provider has run yet. Recheck current access and repeat one source read.
  await requireCurrentWorkerAccess(job,AbortSignal.timeout(10000));
  source=await loadHistoricalTranscript(job.org_id,documentId);
 }
 const parts=splitTranscript(source.chunks);
 const fingerprint=digest(JSON.stringify(source));let previous=task.result as (CallAnalysis & {attempted?:number[];verificationPolicyFingerprint?:string} & SegmentRecovery & AdaptiveRecovery)|null;
 if(previous&&automaticResearch(job.params))previous=recoverBudgetDeniedSegments(previous);
 if(previous&&previous.fingerprint!==fingerprint){if(automaticResearch(job.params)&&!previous.segments.length&&!previous.attempted?.length)previous=null;else throw Error('Transcript changed after checkpoint; previous partial result retained, no mixed-version analysis');}
 const result:CallAnalysis & {attempted:number[];verificationPolicyFingerprint?:string} & SegmentRecovery & AdaptiveRecovery={documentId,card:task.input.card as CallAnalysis['card'],metadata:source.metadata,segments:previous?.segments??[],segmentCount:parts.length,missingTranscript:parts.length===0,fingerprint,attempted:previous?.attempted??[],segmentAttempts:{...(previous?.segmentAttempts??{})},failureHistory:[...(previous?.failureHistory??[])],adaptiveSegments:{...(previous?.adaptiveSegments??{})}};
 if(automaticResearch(job.params)){
  for(const segment of [...result.segments])if(!segment.finding&&segment.error&&recoverableSegmentError(segment.error)){
   const count=result.segmentAttempts![segment.index]??1;result.segmentAttempts![segment.index]=count;
   if(count<3){if(!result.failureHistory!.some(h=>h.index===segment.index&&h.attempt===count&&h.error===segment.error))result.failureHistory!.push({index:segment.index,attempt:count,error:segment.error,unknownPaidOutcome:/Timeout|Abort|Interrupted|provider or evidence validation failed/.test(segment.error)});result.segments=result.segments.filter(s=>s.index!==segment.index);result.attempted=result.attempted.filter(i=>i!==segment.index);}
  }
 }
 if(!parts.length)return result;
 const model=await getModel('fast');const verificationModel=job.type==='call_research'?await getModel('recommended'):model;const total=Number(task.input.budgetUsd);if(!automaticResearch(job.params)&&(!Number.isFinite(total)||total<=0||total>(job.type==='call_research'?1000:1)))throw Error('Invalid audit task budget');
 const policyFingerprint=typeof model.modelId==='string'&&typeof verificationModel.modelId==='string'?verifiedReaderPolicyFingerprint({extractorModelId:model.modelId,verificationModelId:verificationModel.modelId,readerKind:job.type}):null;
 const existingFindings=result.segments.some(segment=>!!segment.finding)||Object.values(result.adaptiveSegments??{}).some(state=>state.parts.some(part=>!!part.finding));
 const cacheContext=policyFingerprint?{job,documentId,source,card:result.card,policyFingerprint,signal:AbortSignal.timeout(15000)} satisfies ReaderCacheContext:null;
 if(cacheContext&&!existingFindings){
  const cached=await readVerifiedReaderCache(cacheContext);
  if(cached){await checkpoint(task,cached,true);return cached;}
 }
 // Capture the policy BEFORE the first provider call. A partial legacy or
 // changed-policy checkpoint with accepted findings must never be relabelled.
 if(policyFingerprint&&(!existingFindings||previous?.verificationPolicyFingerprint===policyFingerprint))result.verificationPolicyFingerprint=policyFingerprint;
 for(let index=0;index<parts.length;index++){
  const existing=result.segments.find(s=>s.index===index);
  if(existing?.finding)continue;
  if(automaticResearch(job.params)&&existing?.error&&recoverableSegmentError(existing.error)&&(result.segmentAttempts![index]??1)>=3){
   const adaptive=await advanceAdaptiveReader({chunks:parts[index],metadata:source.metadata,payload:{callId:documentId,card:result.card,sourceMetadata:source.metadata,segment:index+1,totalSegments:parts.length},state:result.adaptiveSegments![index],hasTime:()=>!context?.deadlineAt||Date.now()<context.deadlineAt-110000,
    save:async state=>{result.adaptiveSegments![index]=state;await checkpoint(task,result,true);},
    extract:async(payload,chunks)=>{await requireCurrentWorkerAccess(job,AbortSignal.timeout(10000));return verifiedSegment(verificationModel,payload,chunks,verificationModel,()=>requireRunningJob(job,AbortSignal.timeout(5000)));},
   });
   result.adaptiveSegments![index]=adaptive.state;
   if(adaptive.continuation)return {...result,continuation:true};
   if(adaptive.finding){result.segments=result.segments.filter(s=>s.index!==index);result.segments.push({index,finding:adaptive.finding});await checkpoint(task,result,true);continue;}
   // Preserve the original failure and complete child history. Exhausted
   // child work stays unverified; do not synthesize from a partial partition.
   await checkpoint(task,result,true);continue;
  }
  if(existing)continue;
  if(context?.deadlineAt&&Date.now()>context.deadlineAt-110000){await checkpoint(task,result,true);return {...result,continuation:true};}
  if(result.attempted.includes(index)){
   const count=result.segmentAttempts![index]??1;result.segmentAttempts![index]=count;
   if(!automaticResearch(job.params)||count>=3){result.segments.push({index,error:'Interrupted paid attempt; outcome unknown. Not automatically charged again.'});continue;}
   result.failureHistory!.push({index,attempt:count,error:'Interrupted paid attempt; outcome unknown.',unknownPaidOutcome:true});result.attempted=result.attempted.filter(i=>i!==index);
  }
  const evidenceChunks=[...parts[index],{id:'source-metadata',content:JSON.stringify(source.metadata),metadata:{source_kind:'consultant_report'}}];
  const jobState=await supabaseAdmin().from('jobs').select('status').eq('id',job.id).eq('org_id',job.org_id).single();if(jobState.error||jobState.data?.status!=='running')throw Error('Audit stopped');
  await requireCurrentWorkerAccess(job,AbortSignal.timeout(10000));
  result.segmentAttempts![index]=(result.segmentAttempts![index]??0)+1;result.attempted.push(index);await checkpoint(task,result,true);
  try{
   const finding=await researchBudget(job.params,Math.floor(total/parts.length*1e8)/1e8,async()=>{
    return verifiedSegment(automaticResearch(job.params)&&(result.segmentAttempts![index]??1)>1?verificationModel:model,{callId:documentId,card:result.card,sourceMetadata:source.metadata,segment:index+1,totalSegments:parts.length},evidenceChunks,verificationModel,()=>requireRunningJob(job,AbortSignal.timeout(5000)));
   },job.type==='call_research');result.segments.push({index,finding});
  }catch(error){if(isJobStoppedError(error))throw error;result.segments.push({index,error:error instanceof Error&&/budget|Unsupported extraction/i.test(error.message)?error.message.slice(0,500):error instanceof Error&&/Evidence quote|Timestamp absent|Reporting judgment/.test(error.message)?'Literal source evidence could not be validated after repair. No findings accepted.':'Segment provider or evidence validation failed ('+(error instanceof Error?error.name.replace(/[^a-z0-9]/gi,'').slice(0,48):'unknown')+'). No findings accepted.'});}
  const failed=result.segments.find(s=>s.index===index&&s.error);
  if(failed?.error)result.failureHistory!.push({index,attempt:result.segmentAttempts![index]??1,error:failed.error,unknownPaidOutcome:/Timeout|Abort|Interrupted|provider or evidence validation failed/.test(failed.error)});
  await checkpoint(task,result,true);
 }
 if(automaticResearch(job.params)&&readerHasRecoverableWork(result))return {...result,continuation:true};
 if(cacheContext&&result.verificationPolicyFingerprint===policyFingerprint)await writeVerifiedReaderCache({...cacheContext,signal:AbortSignal.timeout(15000)},result,task.id);
 return result;
 },
 async finalize(job,tasks){
 const calls=tasks.flatMap(t=>t.result&&typeof t.result==='object'&&'documentId' in t.result?[t.result as CallAnalysis]:[]);
 const ids=tasks.map(t=>String(t.input.documentId));const report=buildHistoricalReports(calls,ids,tasks.filter(t=>t.status!=='completed').map(t=>String(t.input.documentId)));
 const dates=tasks.map(t=>(t.input.card as CallAnalysis['card'])?.date).filter(d=>d&&/^\d{4}-\d{2}-\d{2}$/.test(d)).sort();report.coverage.earliestCallDate=dates[0]??null;report.coverage.latestCallDate=dates.at(-1)??null;
 return {status:report.coverage.complete?'completed':'partial',result:{...report,coverage:{...report.coverage,snapshotAt:job.created_at,undatedCallIds:tasks.filter(t=>!/^\d{4}-\d{2}-\d{2}$/.test((t.input.card as CallAnalysis['card'])?.date??'')).map(t=>String(t.input.documentId))},budget:{mode:automaticResearch(job.params)?'automatic':'explicit',maxBudgetUsd:job.params.maxBudgetUsd??null,allocatedUsd:tasks.reduce((n,t)=>n+Number(t.input.budgetUsd??0),0),note:automaticResearch(job.params)?'Model usage is tracked automatically. Organization and provider limits apply. Failed segments receive at most three whole-segment attempts, then one lossless adaptive partition with at most two attempts per child; unknown prior provider reservations remain conservatively recorded. Verified segments are reused.':'Hard model reservations include provider overhead; unused allocations are not re-spent. Unknown interrupted attempts are not repeated.'},request:job.params.query}};
 }
};
