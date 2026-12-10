import type {CallAnalysis} from './historical/report';
import type {researchEvidence} from './research-evidence';
import {rawConcernId} from './semantic-concerns';

type Quote={callId:string;chunkId:string;quote:string;timestamp:string|null;interpretation?:string};
type Canonical={id:string;label:string;meaning?:string;remedy?:string;count:number;denominator:number;verifiedSemanticJudgment?:boolean;memberIds?:string[];rawMembers?:{id:string}[];evidence?:Quote[]};
type Semantic={groups:Canonical[];coverage?:{rawGroups?:number;processedGroups?:number;verifiedGroups?:number;separateFallbackGroups?:number;complete?:boolean};definition?:string;receipts?:{warning?:string}[]};
export type ResearchSynthesisInput={request:string;selectionLimitation?:unknown;callEvidence:ReturnType<typeof researchEvidence>['context'];semanticConcerns:Semantic|null;guidance:{id:string;content:string}[];guidanceWarning?:string;sourceCalls?:CallAnalysis[]};
const clip=(s:string,n:number)=>s.length<=n?s:s.slice(0,n-1)+'…';
const unique=<T>(rows:T[])=>[...new Set(rows)];

/** A bounded projection for composition, not a replacement for saved analysis.
 * Counts always come from the full canonical grouping. Quotes and group detail
 * are a separately labelled sample; the full findings remain on the job. */
export function buildResearchSynthesis(input:ResearchSynthesisInput,options:{maxChars?:number}={}){
 const maxChars=options.maxChars??58000;
 if(!Number.isFinite(maxChars)||maxChars<8000)throw Error('Invalid synthesis context bound');
 const raw=input.callEvidence.concernGroups;
 const canonical:Canonical[]=input.semanticConcerns?.groups??raw.map(row=>({id:rawConcernId(row),label:row.category+' — '+row.reason,meaning:row.reason,remedy:row.proposedActions.join('; '),count:row.count,denominator:row.denominator,verifiedSemanticJudgment:false,memberIds:[rawConcernId(row)],evidence:row.evidence}));
 const groups=[...canonical].sort((a,b)=>b.count-a.count||a.id.localeCompare(b.id));
 const recurringVideo=/\b(video|script|vsl|youtube|thumbnail)\b/i.test(input.request)&&/\b(repetitive|recurr(?:ing|ent)|frequent|common|repeated|concerns?|objections?)\b/i.test(input.request);
 const rawKinds=new Map(raw.map(row=>[rawConcernId(row),String(row.kind)]));
 const memberKinds=(group:Canonical)=>unique((group.memberIds??group.rawMembers?.map(row=>row.id)??[group.id]).map(id=>rawKinds.get(id)??'unknown')).sort();
 const prospectOnly=(group:Canonical)=>{const kinds=memberKinds(group);return kinds.length>0&&kinds.every(kind=>kind==='reason'||kind==='client_statement');};
 const focusPool=recurringVideo?groups.filter(prospectOnly):groups;
 const focusedGroups=focusPool.slice(0,3);
 if(new Set(groups.map(group=>group.id)).size!==groups.length)throw Error('Repeated canonical synthesis group');
 if(groups.some(group=>!Number.isInteger(group.count)||group.count<0||!Number.isInteger(group.denominator)||group.denominator<group.count))throw Error('Invalid canonical synthesis count');
 const maximum=groups[0]?.count??null,leaders=maximum===null?[]:groups.filter(group=>group.count===maximum);
 const histogram=new Map<string,{calls:number;denominator:number;verifiedGroups:number;separateGroups:number}>();
 for(const group of groups){
  const key=group.count+':'+group.denominator,row=histogram.get(key)??{calls:group.count,denominator:group.denominator,verifiedGroups:0,separateGroups:0};
  if(group.verifiedSemanticJudgment)row.verifiedGroups++;else row.separateGroups++;histogram.set(key,row);
 }
 // A finite histogram summarizes the whole corpus even when individual group
 // rows need a prefix. Bins retain group and occurrence totals, not unique calls.
 const bins=new Map<number,{minCalls:number;maxCalls:number;groups:number;sumCallOccurrences:number;verifiedGroups:number;separateGroups:number}>();
 for(const group of groups){
  const bucket=group.count?Math.floor(Math.log2(group.count)):-1;
  const row=bins.get(bucket)??{minCalls:group.count,maxCalls:group.count,groups:0,sumCallOccurrences:0,verifiedGroups:0,separateGroups:0};
  row.minCalls=Math.min(row.minCalls,group.count);row.maxCalls=Math.max(row.maxCalls,group.count);row.groups++;row.sumCallOccurrences+=group.count;
  if(group.verifiedSemanticJudgment)row.verifiedGroups++;else row.separateGroups++;bins.set(bucket,row);
 }
 const sourceEvidence=new Map<string,Quote[]>();
 const add=(id:string,evidence:Quote)=>{
  const rows=sourceEvidence.get(id)??[];
  if(rows.length<4&&!rows.some(row=>row.callId===evidence.callId)){rows.push(evidence);sourceEvidence.set(id,rows);}
 };
 // The stored source findings provide representative evidence for a leading
 // canonical group even if its old global quote sample omitted that raw label.
 const needed=new Set(focusedGroups.flatMap(group=>group.memberIds??group.rawMembers?.map(row=>row.id)??[group.id]));
 for(const call of input.sourceCalls??[]){
  if(call.missingTranscript||call.segments.length!==call.segmentCount||!call.segments.every(segment=>segment.finding))continue;
  for(const segment of call.segments){
   const finding=segment.finding!;
   const reasons=[...(finding.reasons.length?finding.reasons.map(reason=>({...reason,kind:'reason'})):finding.clientStated.map(item=>({...item,category:item.interpretation,reason:item.interpretation,kind:'client_statement'}))),...finding.executionFailures.map(reason=>({...reason,kind:'execution_failure'}))];
   for(const reason of reasons){
    const id=rawConcernId({category:reason.category,reason:reason.reason,kind:reason.kind,callIds:[],proposedActions:[],evidence:[]});
    if(needed.has(id))add(id,{callId:call.documentId,chunkId:reason.chunkId,quote:reason.quote,timestamp:reason.timestamp});
   }
  }
 }
 // Full saved quotes are authoritative. A clipped legacy representative must
 // never replace a later qualification from the same verified source quote.
 for(const row of raw)for(const evidence of row.evidence)add(rawConcernId(row),evidence);
 let oversizedQuotesOmitted=0;
 const focus=focusedGroups.map(group=>{
  const members=group.memberIds??group.rawMembers?.map(row=>row.id)??[group.id];
  const candidates=[...members.flatMap(id=>sourceEvidence.get(id)??[]),...(group.evidence??[])];
  const seen=new Set<string>(),evidence:Quote[]=[];
  for(const quote of candidates){if(evidence.length>=2)break;if(seen.has(quote.callId)||!quote.quote)continue;seen.add(quote.callId);if(quote.quote.length>3000){oversizedQuotesOmitted++;continue;}evidence.push({callId:quote.callId,chunkId:quote.chunkId,quote:quote.quote,timestamp:quote.timestamp});}
  const meaning=group.meaning??group.label,remedy=group.remedy??'';
  return {id:group.id,label:group.label,meaning:meaning.length<=1200?meaning:null,proposedRemedy:remedy.length<=1200?remedy:null,semanticDetailOmitted:meaning.length>1200||remedy.length>1200,memberKinds:memberKinds(group),mixedMemberKinds:memberKinds(group).length>1,count:group.count,denominator:group.denominator,verifiedSemanticJudgment:group.verifiedSemanticJudgment===true,rawMemberCount:members.length,evidence};
 });
 const frequencyRows=[...histogram.values()].sort((a,b)=>b.calls-a.calls||a.denominator-b.denominator);
 const compareConsultants=/\b(?:compare|comparison|rank|best|worst|coach(?:ing)?)\b[\s\S]{0,100}\b(?:consultants?|closers?)\b|\b(?:consultant-wise|by consultant|consultant comparison)\b/i.test(input.request);
 const department=input.callEvidence.statistics.department;
 const stats=recurringVideo?{eligibleCalls:department.eligibleCalls,closedCalls:department.closedCalls,nonClosedCalls:department.nonClosedCalls,pendingFollowUps:department.pendingFollowUps,unknownOutcomes:department.unknownOutcomes}:department;
 let guidanceChars=0;
 const guidance=input.guidance.flatMap(row=>{
  if(guidanceChars+row.content.length>6500)return [];
  guidanceChars+=row.content.length;return [{id:row.id,content:row.content}];
 });
 const rankingRows=groups.slice(0,500).map(group=>[group.id,clip(group.label,96),group.count,group.denominator,group.verifiedSemanticJudgment===true,memberKinds(group)] as [string,string,number,number,boolean,string[]]);
 const warnings=unique((input.semanticConcerns?.receipts??[]).flatMap(row=>row.warning?[row.warning]:[]));
 const payload={
  request:input.request,selectionLimitation:typeof input.selectionLimitation==='string'?input.selectionLimitation:null,
  callEvidence:{
   coverage:input.callEvidence.coverage,
   statistics:{department:stats,...(compareConsultants?{consultants:input.callEvidence.statistics.consultants}:{}),...(!recurringVideo?{tickets:input.callEvidence.statistics.tickets}: {})},
   semanticCoverage:input.semanticConcerns?.coverage??{complete:false,rawGroups:raw.length,processedGroups:0,verifiedGroups:0,separateFallbackGroups:raw.length},
   rankingSummary:{totalCanonicalGroups:groups.length,maximumCallCount:maximum,tiedLeaderCount:leaders.length,uniqueLeader:leaders.length===1,verifiedGroups:groups.filter(group=>group.verifiedSemanticJudgment).length,separateGroups:groups.filter(group=>!group.verifiedSemanticJudgment).length,groupCallOccurrences:groups.reduce((sum,group)=>sum+group.count,0),definition:'Counts are unions of source call IDs within each canonical group, once per call. Groups overlap: summed occurrences are not unique calls or deals. A tie is not a unique most-common concern.'},
   canonicalRanking:{columns:['canonicalId','shortLabel','callCount','callDenominator','independentlyReviewedMembership','memberKinds'],rows:rankingRows},
   focusRanking:{scope:recurringVideo?'Prospect concern groups only; execution-only, mixed execution/prospect and unknown-member groups are excluded from video focus.':'All canonical groups for the requested analysis.',eligibleGroups:focusPool.length,excludedGroups:groups.length-focusPool.length,maximumCallCount:focusPool[0]?.count??null,tiedLeaderCount:focusPool.length?focusPool.filter(group=>group.count===focusPool[0].count).length:0,uniqueLeader:focusPool.length?focusPool.filter(group=>group.count===focusPool[0].count).length===1:false,groupsWithMixedKinds:groups.filter(group=>memberKinds(group).length>1).length},
   fullCountDistribution:frequencyRows.length<=128?frequencyRows:null,
   fullFrequencyBins:[...bins.values()].sort((a,b)=>b.maxCalls-a.maxCalls),
   focusConcerns:focus,
   ...(!recurringVideo?{executionInventory:input.callEvidence.executionInventory}:{}),
   semanticWarningSummary:{totalWarnings:warnings.length,warnings:warnings.slice(0,6).map(warning=>clip(warning,400))},
   qualifications:[
    'Full source analysis, raw memberships, reports and evidence remain saved on the job. This is a bounded writing projection, not a new analysis or full evidence export.',
    'Semantic memberships are evidence-grounded judgments. Bounded candidate matching does not establish global semantic equivalence. Unverified fallback groups remain separate; their high count does not prove their semantic ranking is globally settled.',
    'All-group ranking includes distinct finding kinds. For a prospect-concern video use focusRanking and focusConcerns, not a consultant execution failure with a larger count. Mixed or unknown member kinds are not silently classified as prospect concerns. Do not claim a unique most-frequent concern when the relevant tiedLeaderCount exceeds one.',
    'Representative quotes are complete saved verified quotes or omitted if too large; no conditional tail is intentionally clipped. They illustrate a concern; full-group counts were not estimated from these quotes. Guidance chunks are included whole or omitted, never partially quoted. A proposed remedy is a recommendation, not established company policy or proven cause.',
    'Original call outcomes, current CRM state, call dates and closing dates differ. Do not equate calls with unique clients or confirmed sales. Do not put private identities or confidential figures in public-facing scripts.',
   ],
  },
  guidance,guidanceWarning:input.guidanceWarning??null as string|null,
  projectionCoverage:{sourceCalls:input.callEvidence.coverage.snapshotCalls,fullyAnalyzedSourceCalls:input.callEvidence.coverage.analyzedCalls,sourceAnalysisComplete:input.callEvidence.coverage.complete,rawInventoryGroups:raw.length,totalCanonicalGroups:groups.length,canonicalRowsIncluded:rankingRows.length,canonicalRowsOmitted:groups.length-rankingRows.length,canonicalLabelsClipped:groups.filter(group=>group.label.length>96).length,rankingComplete:rankingRows.length===groups.length,focusGroupsIncluded:focus.length,focusedQuoteCount:focus.reduce((sum,group)=>sum+group.evidence.length,0),oversizedQuotesOmitted,guidanceChunksOmitted:input.guidance.length-guidance.length,guidanceChunksTruncated:0,maxSerializedCharacters:maxChars,allSourceAnalysisRetainedInJob:true},
 };
 const update=()=>{payload.projectionCoverage.canonicalRowsIncluded=rankingRows.length;payload.projectionCoverage.canonicalRowsOmitted=groups.length-rankingRows.length;payload.projectionCoverage.rankingComplete=rankingRows.length===groups.length;payload.projectionCoverage.focusGroupsIncluded=focus.length;payload.projectionCoverage.focusedQuoteCount=focus.reduce((sum,group)=>sum+group.evidence.length,0);payload.projectionCoverage.guidanceChunksOmitted=input.guidance.length-guidance.length;payload.guidanceWarning=payload.projectionCoverage.guidanceChunksOmitted?[input.guidanceWarning,payload.projectionCoverage.guidanceChunksOmitted+' complete company-guidance chunk(s) omitted from the bounded writing projection. No guidance chunk was truncated.'].filter(Boolean).join(' '):input.guidanceWarning??null;};
 update();
 const size=()=>JSON.stringify(payload).length;
 while(size()>maxChars&&guidance.length>1){guidance.pop();update();}
 while(size()>maxChars&&rankingRows.length>3){rankingRows.splice(Math.max(3,Math.floor(rankingRows.length*0.8)));update();}
 while(size()>maxChars&&focus.length>1){focus.pop();update();}
 if(size()>maxChars&&guidance.length){guidance.splice(0);update();}
 if(size()>maxChars)throw Error('Requested brief and required evidence exceed the bounded synthesis context');
 return payload;
}

