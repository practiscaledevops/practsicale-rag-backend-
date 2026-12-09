import {answerWordLimit,answerWords} from '@/lib/answer-length';
/** Durable map/reduce for a call-grounded deliverable, separate from Reports A–H. */
import {generateText,generateObject} from 'ai';
import {z} from 'zod';
import {supabaseAdmin} from '@/lib/supabase';
import {getModel} from '@/lib/llm';
import {automaticResearch,researchBudget} from './research-budget';
import {taskGuidance} from '@/lib/task-guidance';
import {RESPONSE_GUIDANCE,requestedAnswerTokenLimit} from '@/lib/response-guidance';
import {requireWorkerSourcePermission} from '@/lib/connectors/source-access';
import {historicalAnalysisHandler} from './historical/handler';
import {buildHistoricalReports,type CallAnalysis} from './historical/report';
import {allJobTasks,type Job,type JobTask,type JobHandler} from './engine';
import type {ScopeFilters} from '@/lib/auth/scope';

export function researchEvidence(calls:CallAnalysis[],expectedIds:string[]){
 const report=buildHistoricalReports(calls,expectedIds);
 const full=calls.filter(c=>!c.missingTranscript&&c.segmentCount>0&&c.segments.length===c.segmentCount&&c.segments.every(s=>s.finding));
 const groups=new Map<string,{label:string;callIds:Set<string>;evidence:{callId:string;quote:string;chunkId:string;timestamp:string|null;interpretation:string}[]}>();
 for(const call of full)for(const segment of call.segments)for(const reason of (segment.finding!.reasons.length?segment.finding!.reasons:segment.finding!.clientStated.map(e=>({...e,category:e.interpretation})))){
  const key=reason.category.trim().toLowerCase().replace(/\s+/g,' ');
  const row=groups.get(key)??{label:reason.category.slice(0,200),callIds:new Set<string>(),evidence:[]};
  row.callIds.add(call.documentId);
  if(row.evidence.length<2)row.evidence.push({callId:call.documentId,quote:reason.quote.slice(0,1200),chunkId:reason.chunkId,timestamp:reason.timestamp,interpretation:reason.interpretation.slice(0,500)});
  groups.set(key,row);
 }
 const concerns=[...groups.values()].map(g=>({label:g.label,count:g.callIds.size,denominator:full.length,evidence:g.evidence})).sort((a,b)=>b.count-a.count||a.label.localeCompare(b.label));
 return {report,context:{coverage:report.coverage,concernGroups:concerns.slice(0,30),omittedGroups:Math.max(0,concerns.length-30),definition:'Concern categories are exact normalized extractor labels counted once per fully analyzed call, across closed and non-closed calls. Synonyms are not silently merged. These are evidence-grounded interpretations, not verified root causes. Only the top 30 groups and two supporting quotes per group are in this synthesis context; full per-call findings remain downloadable.',selectionCount:expectedIds.length}};
}
async function saveAttempt(task:JobTask){
 const r=await supabaseAdmin().from('job_tasks').update({result:{generationAttempted:true},lease_until:new Date(Date.now()+4*60000).toISOString(),updated_at:new Date().toISOString()}).eq('id',task.id).eq('job_id',task.job_id).eq('org_id',task.org_id).eq('status','running').eq('attempts',task.attempts).gt('lease_until',new Date().toISOString()).select('id');
 if(r.error||r.data?.length!==1)throw Error('Deliverable checkpoint lease lost');
}
export const callResearchHandler:JobHandler={
 async plan(job){
  const selected=job.params.selectedCalls as {documentId:string;card:CallAnalysis['card']}[];
  const budget=Number(job.params.maxBudgetUsd);
  if(!selected?.length||(!automaticResearch(job.params)&&(!Number.isFinite(budget)||budget<=0)))throw Error('Call selection and budget required');
  return [...selected.map((r,i)=>({label:'Read call '+(i+1)+' of '+selected.length,input:{documentId:r.documentId,card:r.card,budgetUsd:automaticResearch(job.params)?null:Math.floor(Math.min(1000,budget*0.8/selected.length)*1e8)/1e8}})),{label:'Compose and verify requested deliverable',input:{phase:'compose',budgetUsd:automaticResearch(job.params)?null:Math.min(1000,budget*0.2)}}];
 },
 async runTask(job,task,context){
  if(task.input.phase!=='compose')return historicalAnalysisHandler.runTask(job,task,context);
  await requireWorkerSourcePermission(String(job.params.requesterEmail),'reporting.view',AbortSignal.timeout(8000));
  const tasks=await allJobTasks(job.id,job.org_id),readers=tasks.filter(t=>t.input.phase!=='compose');
  if(readers.some(t=>t.status==='queued'||t.status==='running'))return {continuation:true};
  if((task.result as {generationAttempted?:boolean}|null)?.generationAttempted)return {error:'A prior composition attempt was interrupted. Analysis is retained; this uncertain paid attempt was not automatically repeated.'};
  if(context?.deadlineAt&&Date.now()>context.deadlineAt-115000)return {continuation:true};
  const calls=readers.flatMap(t=>t.result&&typeof t.result==='object'&&'documentId' in t.result?[t.result as CallAnalysis]:[]);
  const evidence=researchEvidence(calls,readers.map(t=>String(t.input.documentId)));
  if(!evidence.report.coverage.complete)return {error:'Some selected transcripts or segments are incomplete. Findings are saved with coverage; no complete-period claim or invented draft was substituted.'};
  const query=String(job.params.query),wordLimit=answerWordLimit(query),scope=job.params.scope as ScopeFilters;
  const guidance=await taskGuidance(job.org_id,query,scope);
  await saveAttempt(task);
  return researchBudget(job.params,Number(task.input.budgetUsd),async()=>{
   const model=await getModel('recommended');
   const prompt=JSON.stringify({request:query,selectionLimitation:job.params.selectionLimitation,callEvidence:evidence.context,guidance:guidance.chunks.map(c=>({id:c.id,content:c.content})),guidanceWarning:guidance.warning});
   let generated=await generateText({model,system:(wordLimit?'OUTPUT LIMIT: The ENTIRE answer, including headings, citations and evidence notes, must contain at most '+wordLimit+' whitespace-separated words. Aim for '+Math.floor(wordLimit*0.8)+'. ':'')+RESPONSE_GUIDANCE+' Deliver the requested analysis, coaching or finished writing, not Reports A–H. State any selection limitation outside public-facing copy. Cite supplied evidence IDs for factual analysis. Do not claim every unique concern was shown or semantically consolidated. A concern occurring most often in these exact label groups is not necessarily the most common real-world concern. Never put client identities or confidential figures in public-facing writing.',prompt,maxTokens:requestedAnswerTokenLimit(query,16000),maxRetries:0,abortSignal:AbortSignal.timeout(75000)});
   if(generated.finishReason==='length')return {error:'The requested draft exceeded its generation allowance. The incomplete draft is retained, not presented as a complete result.',partialDraft:generated.text};
   if(wordLimit&&answerWords(generated.text)>wordLimit){
    generated=await generateText({model,system:RESPONSE_GUIDANCE+' Shorten the draft without removing material qualifications. Entire output, including headings and notes, must be at most '+wordLimit+' whitespace-separated words. Aim for '+Math.floor(wordLimit*0.8)+'. Output the revised finished draft only.',prompt:JSON.stringify({evidence:JSON.parse(prompt),draft:generated.text,actualWords:answerWords(generated.text)}),maxTokens:requestedAnswerTokenLimit(query,4000),maxRetries:0,abortSignal:AbortSignal.timeout(30000)});
    if(generated.finishReason==='length'||answerWords(generated.text)>wordLimit)return {error:'The draft could not meet the requested word limit after one correction. The incomplete draft is retained for review.',partialDraft:generated.text};
   }
   const verified=await generateObject({model,schema:z.object({supported:z.boolean(),issues:z.array(z.string())}),system:'Verify the answer against supplied evidence. Reject invented facts, overclaimed coverage, unsupported company promises and leaked client identities in public-facing copy. Recommendations and creative wording are proposals, not factual claims requiring a transcript quote. Return specific issues.',prompt:JSON.stringify({evidence:JSON.parse(prompt),answer:generated.text}),maxTokens:1200,maxRetries:0,abortSignal:AbortSignal.timeout(30000)});
   return verified.object.supported?{answer:generated.text,verified:true}:{error:'Generated claims did not pass source verification.',issues:verified.object.issues};
  });
 },
 async finalize(job,tasks){
  const readers=tasks.filter(t=>t.input.phase!=='compose'),calls=readers.flatMap(t=>t.result&&typeof t.result==='object'&&'documentId' in t.result?[t.result as CallAnalysis]:[]);
  const research=researchEvidence(calls,readers.map(t=>String(t.input.documentId)));
  const draft=tasks.find(t=>t.input.phase==='compose');
  const output=draft?.result as {answer?:string;verified?:boolean;error?:string;partialDraft?:string}|null;
  return {status:research.report.coverage.complete&&output?.verified?'completed':'partial',result:{...research.report,researchContext:research.context,deliverable:output?.verified?output.answer:null,deliverableError:output?.error??draft?.error??null,partialDraft:output?.partialDraft??null,request:job.params.query,selectionLimitation:job.params.selectionLimitation??null,budget:{mode:automaticResearch(job.params)?'automatic':'explicit',maxBudgetUsd:job.params.maxBudgetUsd??null,note:automaticResearch(job.params)?'Model usage is tracked automatically. Organization and provider limits apply; generation, repair and token bounds remain finite.':'80% allocated across transcript readers; 20% for composition and verification. Unused allocations are not re-spent; public chat request caps are unchanged.'}}};
 }
};
