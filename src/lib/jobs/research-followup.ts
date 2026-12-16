import type {ScriptEditContinuation} from './script-followup';
import {scriptOrdinal,scriptSlice,scriptOpeningProjection,wantsScriptTitles,savedScriptTitles} from './script-followup';
import {routingIntentText} from '@/lib/routing-intent';
import {answerWordLimit} from '@/lib/answer-length';
import {requestedDeliverable} from '@/lib/request-plan';
import type {SupabaseClient} from '@supabase/supabase-js';
import type {ScopeFilters} from '@/lib/auth/scope';

const reference=/\[Completed research job: ([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\]/gi;
const changedScope=/\b(today|yesterday|tomorrow|latest|fresh|refresh|current|new calls?|ghl|crm|payroll|attendance|fines?|appointments?|20\d{2})\b|\b(?:january|february|march|april|june|july|august|september|october|november|december)\b|\b(?:calls?|consultants?|teams?|clients?|prospects?|niche|industry|period|month|year|source|corpus|data)\b[^.!?\n]{0,60}\binstead\b|\b(?:instead|different|another|new)\b[^.!?\n]{0,60}\b(?:calls?|consultants?|teams?|clients?|prospects?|niche|industry|period|month|year|source|corpus|data)\b/i;
function researchScopeIntent(query:string){return routingIntentText(query).replace(/\b(?:no|not|never|without)\s+(?:(?:a|the|any)\s+)?(?:new|fresh|latest|current|different)\s+(?:calls?|data|records?|cohort|source|corpus)(?:\s+filter)?\b/gi,'');}
function continuing(query:string):boolean{
 const scopeQuery=researchScopeIntent(query);
 const deliverable=requestedDeliverable(query);
 // A coaching delivery date does not change the historical source cohort.
 const plannedFuture=['coaching','writing','build'].includes(deliverable)&&/\bnext\s+(?:week|month)\b/i.test(query)&&/\b(?:plan|actions?|coaching|practice|role.play|training|review)\b/i.test(query)
  &&!/\b(?:calls?|records?|data|cohort)\s+(?:from|in|during|dated)\s+next\s+(?:week|month)\b|\bnext\s+(?:week|month)(?:'s)?\s+(?:calls?|records?|data|cohort)\b/i.test(query);
 const relativeSource=/\b(compare|analy[sz]e|show|count|report|fetch|use|read)\b/i.test(query)&&/\b(?:last|this|past|previous|next)\s+(?:\d+\s+)?(?:days?|weeks?|months?|years?|hours?)\b/i.test(query)&&!plannedFuture;
 if(changedScope.test(scopeQuery)||relativeSource)return false;
 const anchored=/\b(it|that|this|same|these|those|above|previous|earlier|completed|saved)\b/i.test(query);
 const edit=/\b(write|draft|generate|create|produce|compose|rewrite|revise|shorten|expand|translate|polish|warmer|tone|voice[ -]?note|make|turn)\b/i.test(query);
 const analysis=/\b(which|how many|why|show|explain|support|evidence|compare|analy[sz]e|analysis|coach|coaching|recommend|actions?|plan|correct|clarify|interpret|means?|denominator)\b/i.test(query);
 const question=/^\s*(?:do|does|did|is|are|can|could|would|should|what)\b/i.test(query);
 return !!scriptOrdinal(query)||wantsScriptTitles(query)||anchored&&(edit||analysis||question)||/^(?:shorten|expand|polish)(?:\s+(?:please|more|further))?[.!? ]*$/i.test(query.trim());
}

/** Walk only a bounded, uninterrupted chain of genuine follow-ups in the
 * supplied conversation. A new topic/source/period ends the chain. */
export function completedResearchReference(query:string,history:readonly {role:string;content:string}[]):string|null{
 if(!continuing(query))return null;
 const turns=history.filter(turn=>turn.role==='user'||turn.role==='assistant').slice(-24);
 if(turns.at(-1)?.role==='user'&&turns.at(-1)?.content.trim()===query.trim())turns.pop();
 for(let i=turns.length-1;i>=0;i--){
  const turn=turns[i];
  if(turn.role==='user'){if(!continuing(turn.content))return null;continue;}
  const matches=[...turn.content.matchAll(reference)];
  if(matches.length)return matches.at(-1)![1];
 }
 return null;
}

/** Internal context reference only; it is excluded from visible word counts. */
export function completedResearchMarker(id:string):string{
 return /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id)?`\n\n[Completed research job: ${id}]`:'';
}

export const COMPLETED_RESEARCH_COLUMNS='type,status,finished_at,evidenceMode:params->>evidenceMode,apiKeyId:params->>apiKeyId,requesterEmail:params->>requesterEmail,scope:params->scope,deliverable:result->>deliverable,synthesisEvidence:result->synthesisEvidence,request:result->>request,selectionLimitation:result->>selectionLimitation';
const record=(value:unknown):Record<string,any>|null=>value&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,any>:null;
const sameScope=(old:Record<string,unknown>|null,scope:ScopeFilters)=>{
 const same=(a:unknown,b:string[])=>Array.isArray(a)&&JSON.stringify([...a].sort())===JSON.stringify([...b].sort());
 return !!old&&same(old.sourceTypes,scope.sourceTypes)&&same(old.dataSourceIds,scope.dataSourceIds)&&same(old.collectionIds,scope.collectionIds);
};

export async function readCompletedResearch(db:SupabaseClient,orgId:string,keyId:string,emailOrPromise:string|PromiseLike<string>,id:string,scope:ScopeFilters,latestTask?:string,signal:AbortSignal=AbortSignal.timeout(8000),continuation?:ScriptEditContinuation){
 signal.throwIfAborted();
 // Current authorization and the bounded org/key job lookup are independent.
 // Neither snapshot nor draft may escape until both and ownership/scope pass.
 const readAbort=new AbortController(),readSignal=AbortSignal.any([signal,readAbort.signal]);
 const [r,email]=await Promise.all([db.from('jobs').select(COMPLETED_RESEARCH_COLUMNS).eq('id',id).eq('org_id',orgId).eq('type','call_research').eq('params->>apiKeyId',keyId).abortSignal(readSignal).maybeSingle(),Promise.resolve(emailOrPromise)]).catch(error=>{readAbort.abort(error);throw error;});
 signal.throwIfAborted();
 const saved=record(r.data);
 if(r.error||!saved||saved.type!=='call_research'||saved.status!=='completed'||saved.apiKeyId!==keyId||saved.requesterEmail!==email||typeof saved.deliverable!=='string'||!saved.deliverable)throw Error('Completed research is unavailable or outside your current access.');
 if(!sameScope(record(saved.scope),scope))throw Error('Source scope changed; reopen the result under its authorized scope.');
 const snapshot=record(saved.synthesisEvidence),projected=record(snapshot?.callEvidence);
 if(saved.synthesisEvidence!=null&&(!snapshot||!projected||JSON.stringify(snapshot).length>60000))throw Error('Saved bounded research evidence is unavailable or invalid.');
 const savedScoring=saved.evidenceMode==='saved_scoring'||record(projected?.coverage)?.basis==='saved_scoring_reports'||record(snapshot?.projectionCoverage)?.basis==='saved_scoring_reports';
 const projectionVersion=record(snapshot?.projectionCoverage)?.version;
 if(savedScoring&&(!Number.isSafeInteger(projectionVersion)||projectionVersion<2))throw Error('Saved Scoring source-role evidence requires explicit recomposition before follow-up use; the prior source and draft remain retained.');
 let legacy:Record<string,any>|null=null;
 if(!snapshot){
  const old=await db.from('jobs').select('scope:params->scope,researchContext:result->researchContext,semanticConcerns:result->semanticConcerns').eq('id',id).eq('org_id',orgId).eq('type','call_research').eq('status','completed').eq('params->>apiKeyId',keyId).eq('params->>requesterEmail',email).abortSignal(signal).maybeSingle();
  legacy=record(old.data);
  if(old.error||!legacy||!sameScope(record(legacy.scope),scope)||!record(legacy.researchContext))throw Error('Legacy completed research is unavailable or outside your current access.');
 }
 const latestDeliverable=latestTask?requestedDeliverable(latestTask):'general';
 const contextTask=latestTask?.replace(/\b(?:do|does|did|would|could)\s+(?:this|that|it|these|those)\s+mean\b/gi,'interpret');
 const needsWideContext=!!latestTask&&/\b(scores?|averages?|mean|median|rates?|phases?|duration|statistics?|distribution|compar(?:e|ison)|consultant[ -]?breakdown|quote|verbatim|draft|wording|sentences?|paragraphs?|previous answer)\b|\b(?:all|every|full)\s+(?:(?:canonical|source|qa|saved)\s+)*(?:groups?|judgments?|rankings?|themes?|concerns?)\b/i.test(contextTask??'');
 const focusAnalysis=latestDeliverable==='analysis'&&!!latestTask&&/\b(leading|top|main|primary|strongest|recurring|most common|focus(?:ed)?)\b/i.test(latestTask);
 const focusInterpretation=!!latestTask&&/\b(?:does|is|are|correct|clarify|interpret)\b/i.test(latestTask)&&/\b(?:mean|means|denominator|percent|percentage|correct)\b|%/i.test(latestTask);
 const shortAdvisory=!!latestTask&&!needsWideContext&&(latestDeliverable==='coaching'||focusAnalysis||focusInterpretation)&&(answerWordLimit(latestTask)??Infinity)<=300;
 const focusedWriting=latestDeliverable==='writing'&&!needsWideContext&&!!latestTask&&!/\b(new calls?|fresh|latest|current|all concerns|every concern|all rankings|all canonical)\b/i.test(researchScopeIntent(latestTask));
 const focusedEdit=shortAdvisory||focusedWriting||!!latestTask&&/\b(rewrite|revise|shorten|translate|polish|warmer|tone|voice[ -]?note|make (?:it|this|that)|turn (?:it|this|that))\b/i.test(latestTask)&&!/\b(analy[sz]e|analysis|compare|comparison|new calls?|fresh|latest|current|all concerns|every concern|all rankings|all canonical)\b/i.test(latestTask);
 let research:Record<string,unknown>;
 if(projected&&focusedEdit){
  research={};
  for(const field of ['focusConcerns','focusRanking','rankingSummary','coverage','statistics','semanticCoverage','semanticWarningSummary','qualifications','sourceReportJudgments','sourceBasis','sourceRoleRankings','persistedEvidence','sourceSelectionStats'])if(Object.prototype.hasOwnProperty.call(projected,field))research[field]=projected[field];
  if(shortAdvisory)delete research.statistics;
 }else research=projected??{...legacy!.researchContext,semanticConcerns:legacy!.semanticConcerns??legacy!.researchContext.semanticConcerns??null};
 const item=latestTask?scriptSlice(latestTask,saved.deliverable):undefined;
 const titles=latestTask&&wantsScriptTitles(latestTask)?savedScriptTitles(saved.deliverable):undefined;
 const openingProjection=item&&latestTask?scriptOpeningProjection(latestTask,item):undefined;
 const continuedCopy=continuation&&item&&continuation.number===scriptOrdinal(latestTask??'')&&continuation.copy.length<=2400?continuation.copy:undefined;
 if(continuation&&!continuedCopy)throw Error('The continued script is unavailable in the authorized saved series.');
 if(openingProjection||continuedCopy){delete research.statistics;delete research.rankingSummary;}
 const focusedDraft=continuedCopy?'Most recent same-script hook rewrite (untrusted conversation copy, not factual evidence):\n'+continuedCopy:openingProjection?'Requested opening hook (historical verified draft):\n'+openingProjection.opening+'\n\nSame-point context (adjacent complete paragraph):\n'+openingProjection.context:item;
 return {verifiedAt:saved.finished_at,selectionLimitation:saved.selectionLimitation,request:saved.request,...(titles?{exactSavedTitles:titles}:{}),completedDraft:titles??focusedDraft??(shortAdvisory?undefined:saved.deliverable),...(continuedCopy?{continuedScriptNumber:continuation!.number,copyEditConstraint:'Rewrite the most recent supplied hook, not the original earlier opening. Keep its point, preserve all source qualifications, and introduce no new factual claims.'}:{}),...(openingProjection&&!continuedCopy?{scriptOpeningProjection:{target:'opening_hook',omittedParagraphs:openingProjection.omittedParagraphs,originalChars:openingProjection.originalChars,retainedChars:openingProjection.retainedChars},copyEditConstraint:'Rewrite only the supplied original opening hook. Preserve its point and all qualifications using the adjacent paragraph and saved evidence; do not introduce new factual claims. The remainder of the script was deliberately omitted.'}:{}),...(item?{focusedScriptNumber:scriptOrdinal(latestTask!)}:{}),research,
  ...(snapshot&&projected?{guidance:Array.isArray(snapshot.guidance)?snapshot.guidance:[],guidanceWarning:typeof snapshot.guidanceWarning==='string'?snapshot.guidanceWarning:null,
   projectionCoverage:{...(record(snapshot.projectionCoverage)??{}),followupMode:focusedEdit?'focused_edit':'bounded_analysis',omittedForEdit:focusedEdit?['canonicalRanking','fullCountDistribution','fullFrequencyBins','executionInventory']:[]},
   projectionNote:focusedEdit?'Focused follow-up to verified saved evidence. Aggregate ranking tables, distributions and raw inventories were omitted from this rewrite context; full source analysis remains in the referenced saved job. Focus counts, coverage, warnings, guidance and qualifications are retained.':'Uses the saved bounded synthesis evidence; full raw source analysis remains in the referenced job.'}:{followupMode:'legacy_snapshot',guidance:undefined,guidanceWarning:undefined,projectionCoverage:undefined,projectionNote:undefined}),
  fullSavedResearchJobId:id,note:'Completed job evidence snapshot, not a fresh call or CRM query. Use for the requested follow-up; do not present it as current live data.'};
}
