import {scriptCapacityIssue,scriptWorkload} from '@/lib/script-workload';
import {advanceSeries,newSeries,seriesProgress,type SeriesCheckpoint} from './script-batches';
import {priorVerifiedAnswer,verifiedAnswerKey} from './verified-deliverable';
import {findVerifiedMapping} from './verified-scoring-groups';
import {withActiveProviderStop} from './active-provider-stop';
import {withTrustedGenerateTimeout} from '@/lib/model-runtime';
import {automaticResearch,researchBudget} from './research-budget';
import {generateObject,generateText} from 'ai';
import {z} from 'zod';
import {supabaseAdmin} from '@/lib/supabase';
import {getModel} from '@/lib/llm';
import {costUsd} from '@/lib/pricing';
import {compositionPrompt,researchGuidance,type ResearchGuidance} from './writing-guidance';
import {frameworkRule,frameworkCheck} from '../writing-framework';
import {RESPONSE_GUIDANCE,requestedAnswerTokenLimit} from '@/lib/response-guidance';
import {answerWordLimit,answerWords} from '@/lib/answer-length';
import type {ScopeFilters} from '@/lib/auth/scope';
import {allJobTasks,type Job,type JobTask,type JobHandler} from './engine';
import {requireCurrentWorkerAccess} from './worker-access';
import {isJobStoppedError} from './job-stop-error';
import {stableEvidenceJson} from './stable-evidence';
import {digest} from './historical/schema';
import {loadSavedScoringBatch,aggregateSavedScoring,type SavedScoringBatch,type SavedScoringSelection} from './saved-scoring-reports';
import {savedGroupingStep,savedGroupedJudgments,savedJudgmentRoleViews,savedGroupingProposalSchema,savedGroupingVerificationSchema,type SavedGroupingState} from './saved-scoring-grouping';

export type SavedScoringFailure={at:string;phase:string;errorName:string;category:'timeout'|'rate_limit'|'provider'|'schema'|'unknown';elapsedMs:number;providerStatus?:number};
/** Never persist exception messages, response bodies, URLs or provider payloads. */
export function savedScoringFailure(phase:string,error:unknown,elapsedMs:number):SavedScoringFailure{
 const allowedNames=new Set(['Error','TypeError','TimeoutError','AbortError','APICallError','AI_APICallError','NoObjectGeneratedError','AI_NoObjectGeneratedError','ZodError','JSONParseError','AI_JSONParseError','TypeValidationError','AI_TypeValidationError','InvalidResponseDataError']);
 const chain:Record<string,unknown>[]=[];let current=error;for(let i=0;i<3&&current&&typeof current==='object';i++){chain.push(current as Record<string,unknown>);current=(current as Record<string,unknown>).cause;}
 const name=chain.map(e=>e.name).find(n=>typeof n==='string'&&allowedNames.has(n)&&n!=='Error')??'Error';
 const status=chain.map(e=>e.statusCode??e.status).find(n=>typeof n==='number'&&Number.isInteger(n)&&n>=100&&n<=599) as number|undefined;
 const category:SavedScoringFailure['category']=/Timeout|Abort/.test(String(name))?'timeout':status===429?'rate_limit':/NoObjectGenerated|Zod|JSONParse|TypeValidation|InvalidResponse/.test(String(name))?'schema':status!==undefined&&status>=400||/APICall/.test(String(name))?'provider':'unknown';
 const phases=new Set(['source_judgment_grouping','source_group_verification','writing','repair','answer_verification']);
 return{at:new Date().toISOString(),phase:phases.has(phase)?phase:'unknown_phase',errorName:String(name),category,elapsedMs:Number.isFinite(elapsedMs)?Math.max(0,Math.floor(elapsedMs)):0,...(status!==undefined?{providerStatus:status}:{})};
}
export const SAVED_SCORING_PROJECTION_VERSION=2;
export const SAVED_SCORING_WRITING_TIMEOUT_MS=110000;
export const SAVED_SCORING_WRITING_MIN_REMAINING_MS=125000;
type State={version:1;series?:SeriesCheckpoint;reusedVerifiedGroups?:boolean;answerKey?:string;answerChecksum?:string;reusedAnswer?:boolean;projectionVersion?:2;lastFailure?:SavedScoringFailure;failureHistory?:SavedScoringFailure[];sourceFingerprint?:string;grouping?:SavedGroupingState;guidance?:ResearchGuidance;promptSnapshot?:string;evidenceFingerprint?:string;stage?:'generating'|'draft_saved'|'verifying'|'rejected'|'repairing'|'verified';attempts:Record<string,number>;draft?:string;answer?:string;verified?:boolean;issues?:string[];error?:string;repairs?:number;usage:{model:string;phase:string;inputTokens:number;outputTokens:number;estimatedCostUsd:number}[];recoveryCycle?:string;unknownAttempts?:{phase:string;attempt:number;cycle?:string;batchStart?:number}[]};
function markUnknownAttempt(state:State,phase:string,attempt:number,batchStart?:number){
 const cycle=state.recoveryCycle??'initial';state.unknownAttempts??=[];
 if(!state.unknownAttempts.some(p=>p.phase===phase&&p.attempt===attempt&&(p.cycle??'initial')===cycle&&p.batchStart===batchStart))state.unknownAttempts.push({phase,attempt,cycle,...(batchStart!==undefined?{batchStart}:{})});
}
const selected=(job:Job)=>job.params.selectedCalls as SavedScoringSelection[];
async function checkpoint(task:JobTask,state:State){
 const label=state.stage==='verified'?'Saved Scoring deliverable verified':state.series?seriesProgress(state.series):state.stage?'Saved Scoring — '+state.stage:state.grouping?'Grouping existing QA judgments — '+state.grouping.cursor+' reviewed':'Preparing saved Scoring evidence';
 const r=await supabaseAdmin().from('job_tasks').update({result:state,label,lease_until:new Date(Date.now()+240000).toISOString(),updated_at:new Date().toISOString()}).eq('id',task.id).eq('job_id',task.job_id).eq('org_id',task.org_id).eq('status','running').eq('attempts',task.attempts).gt('lease_until',new Date().toISOString()).select('id');
 if(r.error||r.data?.length!==1)throw Error('Saved Scoring checkpoint lease lost');
}
function batchesFrom(tasks:JobTask[]){return tasks.filter(t=>t.input.phase==='saved_reports').flatMap(t=>t.result&&typeof t.result==='object'&&(t.result as SavedScoringBatch).basis==='saved_scoring_reports'?[t.result as SavedScoringBatch]:[]);}
export function projectSavedScoring(input:ReturnType<typeof aggregateSavedScoring>,state:State,query:string,limitation:unknown,jobId?:string){
 const grouping=savedGroupedJudgments(input.rawConcerns,state.grouping,input.coverage.reportsRead);
 const roleViews=savedJudgmentRoleViews(input.rawConcerns,state.grouping,input.coverage.reportsRead),blockers=roleViews.closingBlockers;
 const aliases=new Map(input.reports.map((r,i)=>[String(r.card.prospect??''),'Prospect '+String(i+1).padStart(3,'0')]));
 const anonymous=(s:string)=>{for(const[name,alias]of aliases)if(name.length>1)s=s.split(name).join(alias);return s;};
 const ranking=grouping.groups.map(g=>({id:g.id,label:anonymous(g.label),count:g.count,denominator:g.denominator,independentlyReviewedSourceMapping:g.verified,sourceCategories:g.sourceCategories,findingRole:g.findingRole}));
 const prospectConcern=/\b(?:video|script|vsl|youtube|thumbnail)\b/i.test(query)&&/\b(?:concerns?|objections?)\b/i.test(query);
 const focusPool=prospectConcern?blockers.groups:grouping.groups;
 const focus=focusPool.slice(0,3).map(g=>({id:g.id,label:anonymous(g.label),count:g.count,denominator:g.denominator,selectedDenominator:input.coverage.reportsRead,roleDenominator:'roleDenominator' in g?g.roleDenominator:null,canonicalGroupId:g.id,sourceMemberIds:'sourceMemberIds' in g?g.sourceMemberIds:g.memberIds,combinedQaCount:'combinedQaCount' in g?g.combinedQaCount:g.count,sourceInterpretation:anonymous(g.meaning),sourceCategories:g.sourceCategories,findingRole:g.findingRole,supportingCalls:{columns:['callId','reportId','alias'],rows:g.callIds.map(id=>{const ordinal=input.reports.findIndex(r=>r.callId===id),report=input.reports[ordinal];if(!report)throw Error('Focus supporting call missing from saved report coverage');return[id,report.reportId,'Prospect '+String(ordinal+1).padStart(3,'0')];})},evidence:g.evidence.filter(e=>e.quote.length<=3500).slice(0,1).map(e=>({...e,quote:anonymous(e.quote),interpretation:'Existing Scoring QA judgment; not a transcript-verified client quote.'}))}));
 let guidanceChars=0;const guidance=(state.guidance?.chunks??[]).flatMap(c=>{if(guidanceChars+c.content.length>7000)return [];guidanceChars+=c.content.length;return[{id:c.id,content:c.content}];});
 const sourceRoleRankings={closingBlockers:{sourceCategory:blockers.sourceCategory,selectedDenominator:blockers.selectedDenominator,roleDenominator:blockers.roleDenominator,retainedRoleCalls:blockers.retainedRoleCalls,groups:blockers.groups.map(g=>({id:g.id,canonicalGroupId:g.canonicalGroupId,label:anonymous(g.label),count:g.count,denominator:g.denominator,selectedDenominator:g.selectedDenominator,roleDenominator:g.roleDenominator,percentageOfSelected:g.percentageOfSelected,percentageOfRole:g.percentageOfRole,sourceMemberIds:g.sourceMemberIds,combinedQaCount:g.combinedQaCount})),definition:blockers.definition}};
 const persistedEvidence=jobId&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(jobId)?{jobId,sourceReportsPersisted:true,reportsRead:input.coverage.reportsRead,sourceSections:input.sourceReportJudgments.sourceSections,storage:'Saved research job and completed saved_reports batch-task results',authorizedDownloadPath:'/api/jobs/'+jobId+'?download=json',authorizedRecordPath:'/api/v1/jobs/'+jobId,access:'Authentication and current source permissions required; not a public link or external file',draftCheckpointPolicy:'Generated draft is saved before verification; only the verified final deliverable is released. Bounded evidence and verified deliverable remain on this job for follow-up questions and rewrites.'}:null;
 const payload={request:query,selectionLimitation:limitation??null,callEvidence:{...(persistedEvidence?{persistedEvidence}:{}),coverage:input.coverage,statistics:input.statistics,sourceReportJudgments:input.sourceReportJudgments,sourceRoleRankings,canonicalRanking:ranking,focusConcerns:focus,focusRanking:{basis:prospectConcern?'Source-reported closing blockers only, not proven prospect objections':'All source QA judgment roles',selectedDenominator:input.coverage.reportsRead,roleDenominator:prospectConcern?blockers.roleDenominator:null,eligibleGroups:focusPool.length,eligibleCallCount:new Set(focusPool.flatMap(g=>g.callIds)).size,topCount:focusPool[0]?.count??null,tiedLeaderCount:focusPool.filter(g=>g.count===focusPool[0]?.count).length,limitation:prospectConcern?'Source report headings and QA judgments do not establish verified prospect objections. Other report formats or execution priorities are not silently relabelled. If no eligible blocker is supplied, say the requested prospect-concern ranking is unestablished and give only a clearly proposed alternative.':'Different source judgment roles remain distinct.'},rankingSummary:{allGroups:ranking.length,topCount:ranking[0]?.count??null,tiedLeaderCount:ranking.filter(g=>g.count===ranking[0]?.count).length},semanticCoverage:grouping.coverage,qualifications:[...input.qualifications,'Only one existing primary QA-reason/priority section per call participates in recurring-theme grouping. Other full report sections remain saved for audit. A QA root-cause heading can describe consultant execution rather than a prospect objection; do not relabel it as a client concern.','All selected reports feed server aggregates. Bounded semantic candidates do not prove global equivalence; separate fallback judgments stay separate.','Public scripts are proposed anonymized copy, not direct client quotations or verified testimonials. No raw transcripts were read for this saved-report workflow.']},guidance,guidanceWarning:state.guidance?.warning??null,projectionCoverage:{version:SAVED_SCORING_PROJECTION_VERSION,basis:'saved_scoring_reports',allSourceReportsRetainedInBatchTasks:true,canonicalGroups:ranking.length,canonicalGroupsIncluded:ranking.length,focusedGroupCount:focus.length,guidanceChunksOmitted:(state.guidance?.chunks.length??0)-guidance.length}};
 while(stableEvidenceJson(payload).length>58000&&guidance.length){guidance.pop();payload.projectionCoverage.guidanceChunksOmitted++;}
 while(stableEvidenceJson(payload).length>58000&&ranking.length>3){ranking.pop();payload.projectionCoverage.canonicalGroupsIncluded=ranking.length;}
 if(stableEvidenceJson(payload).length>58000)throw Error('Saved Scoring synthesis evidence exceeds bounded context');
 return payload;
}
export const savedScoringResearchHandler:JobHandler={
 async plan(job){const cap=Number(job.params.maxBudgetUsd);if(!automaticResearch(job.params)&&(!Number.isFinite(cap)||cap<=0||cap>1000))throw Error('Positive saved-report composition budget required');const calls=selected(job);if(!Array.isArray(calls)||!calls.length||new Set(calls.map(c=>c.documentId)).size!==calls.length)throw Error('Unique selected saved Scoring calls required');const tasks=[];for(let i=0;i<calls.length;i+=20){const batch=calls.slice(i,i+20);tasks.push({label:'Read saved Scoring reports '+(i+1)+'–'+(i+batch.length)+' of '+calls.length,input:{phase:'saved_reports',calls:batch,callCount:batch.length,budgetUsd:0}});}tasks.push({label:'Compose from existing Scoring analysis',input:{phase:'compose',calls:[],callCount:0,budgetUsd:automaticResearch(job.params)?null:cap}});return tasks;},
 async runTask(job,task,context){
  await requireCurrentWorkerAccess(job,AbortSignal.timeout(10000));
  if(task.input.phase==='saved_reports'){const signal=AbortSignal.timeout(30000);try{return await loadSavedScoringBatch(supabaseAdmin(),job.org_id,task.input.calls as SavedScoringSelection[],signal);}catch(error){if(isJobStoppedError(error))throw error;signal.throwIfAborted();await requireCurrentWorkerAccess(job,signal);signal.throwIfAborted();return loadSavedScoringBatch(supabaseAdmin(),job.org_id,task.input.calls as SavedScoringSelection[],signal);}}
  if(task.input.phase!=='compose')throw Error('Unknown saved Scoring phase');
  const tasks=await allJobTasks(job.id,job.org_id);if(tasks.some(t=>t.input.phase==='saved_reports'&&['queued','running'].includes(t.status)))return{continuation:true};
  const evidence=aggregateSavedScoring(batchesFrom(tasks),selected(job).map(c=>c.documentId));
  const state:State={version:1,attempts:{},usage:[],...(task.result as Partial<State>??{})};
  delete (state as State & {continuation?:boolean}).continuation;
  const sourceFingerprint=digest(stableEvidenceJson(evidence.reports.map(r=>[r.callId,r.fingerprint])));
  if(state.sourceFingerprint&&state.sourceFingerprint!==sourceFingerprint)return{...state,error:'Saved Scoring source snapshot changed after checkpoint; no mixed-version synthesis released.'};
  state.sourceFingerprint=sourceFingerprint;
  if(!evidence.coverage.complete)return {...state,error:'Some linked saved Scoring reports are missing or unavailable. Complete selected-report coverage is not established; no transcript rescoring was substituted.'};
  if(state.promptSnapshot&&state.projectionVersion!==SAVED_SCORING_PROJECTION_VERSION)return{...state,verified:false,error:'Saved Scoring source-role snapshot version requires explicit recomposition. Source evidence, prior answer and any known draft are retained; old counting packets are not released.'};
  if(state.verified&&state.answer)return state;
  if(state.error)return state;
  const automatic=automaticResearch(job.params),cap=Number(job.params.maxBudgetUsd);
  if(!automatic&&(!Number.isFinite(cap)||cap<=0||cap>1000))return{...state,error:'Invalid explicit saved-report composition budget.'};
  const pending=state.grouping?.pending;
  const uncertainGrouping=pending&&(pending.stage==='classify'?pending.classificationAttempts>0:pending.verificationAttempts>0);
  if(!automatic&&(uncertainGrouping||['generating','verifying','repairing'].includes(state.stage??''))){markUnknownAttempt(state,uncertainGrouping?'source_'+pending!.stage:state.stage!,uncertainGrouping?(pending!.stage==='classify'?pending!.classificationAttempts:pending!.verificationAttempts):state.attempts[state.stage!]??1,uncertainGrouping?state.grouping?.cursor:undefined);state.error='Explicit-budget interrupted provider outcome is uncertain. Saved evidence and any known draft are retained; this paid phase is not repeated.';await checkpoint(task,state);return state;}
  if(automatic&&uncertainGrouping){markUnknownAttempt(state,pending!.stage==='classify'?'source_judgment_grouping':'source_group_verification',pending!.stage==='classify'?pending!.classificationAttempts:pending!.verificationAttempts,state.grouping?.cursor);await checkpoint(task,state);}
  const query=String(job.params.query),wordLimit=answerWordLimit(query),enough=(ms:number)=>!context?.deadlineAt||Date.now()<context.deadlineAt-ms;
  // Only concurrent siblings of this exact task may share an outstanding
  // permission read. No grant is cached across phases or leases.
  let reading:Promise<void>|undefined;
  let saving=Promise.resolve();
  const save=()=>saving=saving.then(()=>checkpoint(task,state));
  const access=()=>reading??=Promise.resolve(requireCurrentWorkerAccess(job,AbortSignal.timeout(10000))).finally(()=>{reading=undefined;});
  // Read reports under the current grant before considering any prior work.
  // Memberships are source-only. A finished answer has stricter checks below.
  const [model,guidance,priorGroups]=await Promise.all([
   getModel('recommended'),
   state.guidance??researchGuidance(job.org_id,query,job.params.scope as ScopeFilters),
   !state.grouping&&!state.promptSnapshot&&automatic
    ?findVerifiedMapping(supabaseAdmin(),job,evidence.rawConcerns,sourceFingerprint,SAVED_SCORING_PROJECTION_VERSION)
    :undefined,
  ]);
  if(priorGroups){state.grouping=priorGroups;state.reusedVerifiedGroups=true;}
  if(!state.guidance||priorGroups){state.guidance=guidance;await save();}
  const account=(phase:string,value:{usage?:{promptTokens:number;completionTokens:number}})=>{if(value.usage)state.usage.push({model:model.modelId,phase,inputTokens:value.usage.promptTokens,outputTokens:value.usage.completionTokens,estimatedCostUsd:costUsd(model.modelId,value.usage.promptTokens,value.usage.completionTokens)});};
  const paidPhase=async<T>(phase:string,work:()=>Promise<T>):Promise<T>=>{
   const remaining=automatic?0:cap-state.usage.reduce((n,row)=>n+row.estimatedCostUsd,0);
   if(!automatic&&remaining<=0){state.error='Explicit saved-report composition budget exhausted; no further model phase started.';await save();throw Error('Request model budget reached');}
   const phaseStarted=Date.now();let providerStarted=false;
   try{return await withActiveProviderStop(job,()=>{providerStarted=true;return researchBudget(job.params,remaining,work);},{signal:context?.deadlineAt?AbortSignal.timeout(Math.max(1,context.deadlineAt-Date.now())):undefined});}catch(error){if(isJobStoppedError(error)){if(providerStarted){const sourcePhase=phase.startsWith('source_');const attempt=sourcePhase?(phase==='source_judgment_grouping'?state.grouping?.pending?.classificationAttempts:state.grouping?.pending?.verificationAttempts)??1:state.attempts[state.stage??'']??1;markUnknownAttempt(state,sourcePhase?phase:state.stage??phase,attempt,sourcePhase?state.grouping?.cursor:undefined);await save();}throw error;}state.lastFailure=savedScoringFailure(phase,error,Date.now()-phaseStarted);state.failureHistory=[...(state.failureHistory??[]),state.lastFailure].slice(-10);const preflightRefusal=error instanceof Error&&/budget reached|Invalid task budget/.test(error.message);if(providerStarted&&!preflightRefusal){const sourcePhase=phase.startsWith('source_');const attempt=sourcePhase?(phase==='source_judgment_grouping'?state.grouping?.pending?.classificationAttempts:state.grouping?.pending?.verificationAttempts)??1:state.attempts[state.stage??'']??1;markUnknownAttempt(state,sourcePhase?phase:state.stage??phase,attempt,sourcePhase?state.grouping?.cursor:undefined);}console.warn('[saved-scoring-phase-failure]',state.lastFailure);await save();if(!automatic){const preflight=error instanceof Error&&/budget reached|Invalid task budget/.test(error.message);state.error=preflight?'Explicit saved-report budget cannot reserve another model phase.':'Explicit-budget provider outcome is uncertain; this paid phase is not automatically repeated.';await save();}throw error;}
  };
  while(evidence.rawConcerns.length&&(state.grouping?.cursor??0)<evidence.rawConcerns.length){
   if(!enough(95000))return {...state,continuation:true};
   state.grouping=await savedGroupingStep(evidence.rawConcerns,state.grouping,{beforeProvider:access,save:async grouping=>{state.grouping=grouping;await save();},classify:async input=>{const v=await paidPhase('source_judgment_grouping',()=>generateObject({model,schema:savedGroupingProposalSchema,system:'Group semantically equivalent EXISTING Scoring QA judgments only. Never re-score calls, infer new transcript facts, or conflate consultant execution judgments with prospect objections. Each input member exactly once. Merge only same meaning and practical remedy, including with supplied existing definitions when equivalent. Use concise neutral labels and meanings (one short sentence), no client names.',prompt:stableEvidenceJson(input),maxTokens:5000,maxRetries:0,abortSignal:AbortSignal.timeout(45000)}));account('source_judgment_grouping',v);return v.object;},verify:async(input,ids)=>{const v=await paidPhase('source_group_verification',()=>generateObject({model,schema:savedGroupingVerificationSchema(ids),system:'Independently verify semantic memberships of existing Scoring report judgments. Reject members merged across different meaning, practical remedy, consultant-vs-prospect cause, negation or unresolved condition. This is source-report synthesis, not independent transcript confirmation. Return input member IDs only.',prompt:stableEvidenceJson(input),maxTokens:1600,maxRetries:0,abortSignal:AbortSignal.timeout(30000)}));account('source_group_verification',v);return v.object;}});
   if(state.error)return state;
  }
  if(!state.promptSnapshot){state.projectionVersion=SAVED_SCORING_PROJECTION_VERSION;state.promptSnapshot=stableEvidenceJson(projectSavedScoring(evidence,state,query,job.params.selectionLimitation,job.id));state.evidenceFingerprint=digest(compositionPrompt(state.promptSnapshot,guidance));await save();}
  const prompt=compositionPrompt(state.promptSnapshot,guidance);
  if(digest(prompt)!==state.evidenceFingerprint)return{...state,error:'Saved Scoring prompt checkpoint fingerprint changed.'};
  const begin=async(stage:NonNullable<State['stage']>)=>{await access();if((state.attempts[stage]??0)>=3)throw Error('Saved Scoring composition recovery exhausted');state.attempts[stage]=(state.attempts[stage]??0)+1;state.stage=stage;await save();};
  if(['generating','verifying','repairing'].includes(state.stage??'')){markUnknownAttempt(state,state.stage!,state.attempts[state.stage!]??1);if((state.attempts[state.stage!]??1)>=3)return{...state,error:'Saved composition provider outcome uncertain after bounded recovery; evidence and any known draft retained.'};state.stage=state.stage==='repairing'&&state.draft?'rejected':state.draft?'draft_saved':undefined;}
  const seriesSpec=!wordLimit?scriptWorkload(query):null;
  const system=RESPONSE_GUIDANCE+(guidance.writingFramework?' '+frameworkRule:'')+' Use saved Scoring reports as source-attributed judgments, not newly analyzed transcripts. Deliver the latest requested coaching, analysis or finished script. Existing source scores are never recalculated. No invented company policy, guarantees, results, client quotes or identities. Keep analysis concise unless a detailed report is requested. Cite evidence IDs in a short source note. Preserve the requested script length and every deliverable. Keep coverage limitations outside public-facing script.'+(wordLimit?' Entire output at most '+wordLimit+' words.':'');
  if(!state.draft&&!state.stage&&!state.unknownAttempts?.length){
   state.answerKey=verifiedAnswerKey(job,prompt,sourceFingerprint,seriesSpec?system+" / per-section v2":system,model.modelId);
   if(state.answerKey&&!state.usage.length){
    const prior=await priorVerifiedAnswer(supabaseAdmin(),job,state.answerKey);
    if(prior&&(!wordLimit||answerWords(prior)<=wordLimit)){
     await access();
     state.verified=true;state.reusedAnswer=true;state.answer=prior;state.stage='verified';
     state.answerChecksum=digest(state.answerKey+prior);
     await save();return state;
    }
   }
  }
  if(seriesSpec){
   const issue=scriptCapacityIssue(seriesSpec);
   if(issue)return {...state,error:issue};
   if(!state.series)state.series=newSeries(seriesSpec);
   if(state.series.spec.count!==seriesSpec.count||state.series.spec.minutes!==seriesSpec.minutes)return {...state,error:'Saved script series specification changed.'};
   if(state.series.items.some(r=>r.pending)){
    for(const [i,r] of state.series.items.entries())if(r.pending){
     markUnknownAttempt(state,'script_'+(i+1)+'_'+r.pending,r.pending==='write'?r.writes:r.checks);
     delete r.pending;
    }
    if(!automatic)return {...state,error:'Interrupted script provider outcome on an explicit budget. Verified scripts retained.'};
   }
   const result=await advanceSeries(state.series,{
    save,enough,background:true,width:automatic?8:1,halted:()=>!!state.error,
    write:async(instruction,limit,plan)=>{
     await access();
     const timeout=plan?30000:SAVED_SCORING_WRITING_TIMEOUT_MS;
     const value=await paidPhase('writing',()=>withTrustedGenerateTimeout(timeout,()=>generateText({
      model,system:system+' The current assignment determines which part to produce. The original request controls topics, audience, language and style.',
      prompt:stableEvidenceJson({evidence:JSON.parse(prompt),assignment:instruction}),maxTokens:limit,maxRetries:0,abortSignal:AbortSignal.timeout(timeout)
     })));
     account(plan?'script_plan':'script_writing',value);return {text:value.text,finishReason:value.finishReason};
    },
    check:async(answer,assignment)=>{
     await access();
     const value=await paidPhase('answer_verification',()=>generateObject({
      model,schema:z.object({supported:z.boolean(),issues:z.array(z.string()).max(8)}),
      system:(guidance.writingFramework?frameworkCheck+' ':'')+'Verify only the assignment against supplied saved Scoring reports. For a section check its completeness and transitions within that assignment. Only the first section needs the requested title and thumbnail. Only the last section should close the video. For an entire video check the requested title, thumbnail if requested and completeness. Check factual support in every case. Reject fabricated client quotes, client identities, invented figures, promises, misattribution of QA judgments to prospects or unsupported factual claims. Proposed advice, illustrative hypotheticals and creative wording are allowed. Timing is checked separately. Sources must be supplied identifiers. Return an empty issues list when supported.',
      prompt:stableEvidenceJson({evidence:JSON.parse(prompt),assignment,answer}),maxTokens:1000,maxRetries:0,abortSignal:AbortSignal.timeout(30000)
     }));account('script_verification',value);return value.object;
    },
   });
   if(result.error||state.error)return {...state,error:state.error??result.error};
   if(!result.answer)return {...state,continuation:true};
   await access();state.answer=result.answer;state.verified=true;state.stage='verified';
   // Only the verified document needs a full copy after completion.
   for(const row of state.series.items){delete row.parts;delete row.draft;}
   if(state.answerKey)state.answerChecksum=digest(state.answerKey+state.answer);
   await save();return state;
  }
  try{
   if(!state.draft){if(!enough(SAVED_SCORING_WRITING_MIN_REMAINING_MS))return{...state,continuation:true};await begin('generating');const v=await paidPhase('writing',()=>withTrustedGenerateTimeout(SAVED_SCORING_WRITING_TIMEOUT_MS,()=>generateText({model,system,prompt,maxTokens:requestedAnswerTokenLimit(query,12000),maxRetries:0,abortSignal:AbortSignal.timeout(SAVED_SCORING_WRITING_TIMEOUT_MS)})));account('writing',v);if(v.finishReason==='length'){state.draft=v.text;state.stage='draft_saved';state.error='Saved-report draft reached its output bound; incomplete draft not released.';await save();return state;}state.draft=v.text;state.stage='draft_saved';await save();}
   if(state.stage==='rejected'){
    if((state.repairs??0)>=1)return{...state,error:'Saved-report draft remained unsupported after one correction; source evidence retained.'};
    if(!enough(SAVED_SCORING_WRITING_MIN_REMAINING_MS))return{...state,continuation:true};await begin('repairing');const v=await paidPhase('repair',()=>withTrustedGenerateTimeout(SAVED_SCORING_WRITING_TIMEOUT_MS,()=>generateText({model,system:system+' Correct only listed issues while fulfilling the latest request; do not revert to older tasks. Output finished corrected draft.',prompt:stableEvidenceJson({evidence:JSON.parse(prompt),latestRequest:query,draft:state.draft,issues:state.issues}),maxTokens:requestedAnswerTokenLimit(query,12000),maxRetries:0,abortSignal:AbortSignal.timeout(SAVED_SCORING_WRITING_TIMEOUT_MS)})));account('repair',v);state.repairs=(state.repairs??0)+1;if(v.finishReason==='length'){state.draft=v.text;state.stage='draft_saved';state.error='Correction reached output bound; incomplete draft retained.';await save();return state;}state.draft=v.text;state.stage='draft_saved';await save();
   }
   if(wordLimit&&answerWords(state.draft!)>wordLimit){state.issues=['Entire answer exceeds '+wordLimit+' words.'];state.stage='rejected';await save();return{...state,continuation:true};}
   if(!enough(45000))return{...state,continuation:true};await begin('verifying');const v=await paidPhase('answer_verification',()=>generateObject({model,schema:z.object({supported:z.boolean(),issues:z.array(z.string()).max(12)}),system:(guidance.writingFramework?frameworkCheck+' ':'')+'Independently verify this deliverable against supplied saved Scoring reports and server counts. Reject new rescoring/transcript-analysis claims, invented client quotations/results, unsupported company promises, leaked prospect identities, unsupported causal conclusions or overclaimed report coverage. Source QA judgments must be attributed. Proposed scripts/actions are creative proposals. Verify requested deliverables and qualifications. Return specific issues.',prompt:stableEvidenceJson({evidence:JSON.parse(prompt),answer:state.draft}),maxTokens:1500,maxRetries:0,abortSignal:AbortSignal.timeout(30000)}));account('answer_verification',v);state.issues=v.object.issues;
   if(v.object.supported){state.answer=state.draft;state.verified=true;if(state.answerKey)state.answerChecksum=digest(state.answerKey+state.answer);state.stage='verified';await save();return state;}state.stage='rejected';await save();return{...state,continuation:true};
  }catch(error){if(isJobStoppedError(error))throw error;await save();if(state.error)return state;if((state.attempts[state.stage??'']??3)<3)return{...state,continuation:true};return{...state,error:'Saved Scoring composition could not complete after bounded recovery; evidence and draft remain saved.'};}
 },
 async finalize(job,tasks){const evidence=aggregateSavedScoring(batchesFrom(tasks),selected(job).map(c=>c.documentId)),state=tasks.find(t=>t.input.phase==='compose')?.result as State|undefined;let synthesisEvidence:Record<string,unknown>|null=null;if(state?.promptSnapshot&&state.promptSnapshot.length<=60000)synthesisEvidence=JSON.parse(state.promptSnapshot);return{status:evidence.coverage.complete&&state?.verified?'completed':'partial',result:{...(state?.series?{scriptsVerified:state.series.items.filter(i=>i.verified).length,scriptsRequested:state.series.spec.count}:{}),coverage:evidence.coverage,statistics:evidence.statistics,sourceReportJudgments:evidence.sourceReportJudgments,sourceReports:evidence.reports.map(({sections,metadata,...r})=>({...r,sectionCount:sections.length})),reusedAnswer:state?.reusedAnswer===true,reusedVerifiedGroups:state?.reusedVerifiedGroups===true,sourceEvidenceStorage:'Complete saved report sections retained in saved_reports batch-task results; no transcripts were reanalyzed.',semanticConcerns:savedGroupedJudgments(evidence.rawConcerns,state?.grouping,evidence.coverage.reportsRead),roleViews:savedJudgmentRoleViews(evidence.rawConcerns,state?.grouping,evidence.coverage.reportsRead),projectionVersion:state?.projectionVersion??1,synthesisEvidence,deliverable:state?.verified?state.answer:null,partialDraft:state?.draft??null,deliverableError:state?.error??null,request:job.params.query,selectionLimitation:job.params.selectionLimitation??null,usage:state?.usage??[],unknownAttempts:state?.unknownAttempts??[],lastFailure:state?.lastFailure??null,failureHistory:state?.failureHistory??[],qualifications:evidence.qualifications}};},
};
