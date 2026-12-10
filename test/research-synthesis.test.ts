import {it,expect} from 'vitest';
import {buildResearchSynthesis,type ResearchSynthesisInput} from '@/lib/jobs/research-synthesis';
import {researchEvidence} from '@/lib/jobs/research-evidence';
import {rawConcernId} from '@/lib/jobs/semantic-concerns';
import type {CallAnalysis} from '@/lib/jobs/historical/report';
import type {SegmentResult} from '@/lib/jobs/historical/schema';
const empty:SegmentResult={clientStated:[],consultantReported:[],reasons:[],executionFailures:[],successfulBehaviors:[],reportingAccuracy:'unverifiable',reportingEvidence:[],qualification:'undetermined',willing:'undetermined',financiallyAble:'undetermined',paymentAttempt:'undetermined',offerVersion:null};
function fixture():ResearchSynthesisInput{
 const calls:CallAnalysis[]=Array.from({length:51},(_,i)=>({documentId:'call-'+i,card:{date:'2026-12-10',time:null,consultant:'Kate',prospect:'Private prospect',practice:'Home Care',score:60,band:'Developing',outcome:'Closed',originalOutcome:i%2?'CLOSED':'FOLLOW_UP',closingType:'Low Ticket',duration:30},metadata:{},segments:[{index:0,finding:{...empty,reasons:[]}}],segmentCount:1,missingTranscript:false,fingerprint:'fp-'+i}));
 for(let i=0;i<242;i++)calls[i%51].segments[0].finding!.reasons.push({category:'Concern category',reason:'Distinct concern '+i,quote:'This is verified source evidence for concern '+i+'.',chunkId:'chunk-'+i,timestamp:null,interpretation:'A source-grounded concern.',confidence:'medium',primary:false,party:'prospect',preventability:'undetermined',action:'Clarify this concern.'});
 const context=researchEvidence(calls,calls.map(call=>call.documentId)).context;
 const groups=context.concernGroups.map((row,i)=>({id:'canonical-'+String(i).padStart(4,'0'),label:('Concern '+i+' ').repeat(20),meaning:'Meaning '.repeat(140),remedy:'Remedy '.repeat(140),memberIds:[rawConcernId(row)],rawMembers:[{id:rawConcernId(row),category:row.category,reason:row.reason}],count:row.count,denominator:51,callIds:row.callIds,verifiedSemanticJudgment:i<2,evidence:row.evidence}));
 return {request:'Analyse my last 51 calls and create a video answering the most repetitive concern, with thumbnail text, 5 mins video script and YouTube title.',selectionLimitation:'Verified recording times only.',callEvidence:context,sourceCalls:calls,semanticConcerns:{groups,coverage:{rawGroups:242,processedGroups:242,verifiedGroups:2,separateFallbackGroups:240,complete:true},definition:'Bounded mapping does not prove global equivalence.',receipts:[{warning:'Uncertain mappings were retained separately.'}]},guidance:[{id:'company-guide',content:'Source teaching; not verified company results. '.repeat(900)}]};
}
it('keeps all 242 canonical rank counts under 58k while leaving all 51 source analyses intact',()=>{
 const input=fixture(),before=JSON.stringify(input),payload=buildResearchSynthesis(input);
 expect(JSON.stringify(payload).length).toBeLessThanOrEqual(58000);
 expect(payload.projectionCoverage).toMatchObject({fullyAnalyzedSourceCalls:51,totalCanonicalGroups:242,canonicalRowsIncluded:242,canonicalRowsOmitted:0,rankingComplete:true,allSourceAnalysisRetainedInJob:true});
 const expected=new Map(input.semanticConcerns!.groups.map(row=>[row.id,row.count]));
 expect(payload.callEvidence.canonicalRanking.rows.every(row=>row[2]===expected.get(row[0])&&row[3]===51)).toBe(true);
 expect(payload.callEvidence.canonicalRanking.rows).toHaveLength(242);
 expect(JSON.stringify(input)).toBe(before);
 expect(JSON.stringify(payload)).not.toContain('rawMembers');
 expect(JSON.stringify(payload)).not.toContain('Private prospect');
});
it('preserves every tied leader and fallback qualification without inventing a unique winner',()=>{
 const payload=buildResearchSynthesis(fixture());
 expect(payload.callEvidence.rankingSummary).toMatchObject({maximumCallCount:1,tiedLeaderCount:242,uniqueLeader:false,verifiedGroups:2,separateGroups:240});
 expect(payload.callEvidence.semanticCoverage).toMatchObject({separateFallbackGroups:240,verifiedGroups:2,complete:true});
 expect(payload.callEvidence.semanticWarningSummary.warnings[0]).toContain('retained separately');
 expect(payload.callEvidence.qualifications.join(' ')).toContain('Do not claim a unique most-frequent concern');
 expect(payload.callEvidence.focusConcerns).toHaveLength(3);
});
it('recovers focus quotes from verified stored source calls rather than an incomplete global quote sample',()=>{
 const input=fixture();for(const raw of input.callEvidence.concernGroups)raw.evidence=[];for(const group of input.semanticConcerns!.groups)group.evidence=[];
 const payload=buildResearchSynthesis(input);
 expect(payload.callEvidence.focusConcerns[0].evidence).toHaveLength(1);
 expect(payload.callEvidence.focusConcerns[0].evidence[0].quote).toContain('verified source evidence');
 expect(payload.projectionCoverage.focusedQuoteCount).toBe(3);
});
it('uses an explicit ranked prefix and complete distribution for a much larger inventory',()=>{
 const input=fixture(),base=input.semanticConcerns!.groups[0];input.semanticConcerns!.groups=Array.from({length:5000},(_,i)=>({...base,id:'large-'+i,label:'Large inventory concern '+i,count:1+i%51}));
 const total=input.semanticConcerns!.groups.reduce((sum,row)=>sum+row.count,0),payload=buildResearchSynthesis(input);
 expect(JSON.stringify(payload).length).toBeLessThanOrEqual(58000);
 expect(payload.projectionCoverage.rankingComplete).toBe(false);
 expect(payload.projectionCoverage.canonicalRowsOmitted).toBe(5000-payload.projectionCoverage.canonicalRowsIncluded);
 expect(payload.callEvidence.rankingSummary).toMatchObject({totalCanonicalGroups:5000,groupCallOccurrences:total});
 expect(payload.callEvidence.fullCountDistribution!.reduce((sum,row)=>sum+row.verifiedGroups+row.separateGroups,0)).toBe(5000);
});
it('keeps the complete user brief and discloses truncation rather than silently treating a projection as a full export',()=>{
 const input=fixture();input.request+=' '+('Requested detail '.repeat(1200));
 const payload=buildResearchSynthesis(input);
 expect(payload.request).toBe(input.request);
 expect(JSON.stringify(payload).length).toBeLessThanOrEqual(58000);
 expect(payload.projectionCoverage.guidanceChunksTruncated).toBe(0);
 expect(payload.projectionCoverage.guidanceChunksOmitted).toBeGreaterThan(0);
 expect(payload.callEvidence.qualifications.join(' ')).toContain('not a new analysis or full evidence export');
});
it('includes only whole guidance chunks and omits an oversized chunk containing a late caveat',()=>{
 const input=fixture(),large='An offer description. '.repeat(400)+'IMPORTANT: no results guarantee is authorized.';
 const small='Complete approved teaching with its full qualification.';
 input.guidance=[{id:'oversized',content:large},{id:'whole',content:small}];
 const payload=buildResearchSynthesis(input);
 expect(payload.guidance).toEqual([{id:'whole',content:small}]);
 expect(JSON.stringify(payload)).not.toContain('An offer description.');
 expect(payload.guidanceWarning).toContain('No guidance chunk was truncated');
 expect(payload.projectionCoverage).toMatchObject({guidanceChunksOmitted:1,guidanceChunksTruncated:0});
});
it('prefers the full verified quote including a late condition over a clipped legacy sample',()=>{
 const input=fixture(),raw=input.callEvidence.concernGroups[0],full='A statement. '.repeat(110)+'Only if the license is approved; otherwise this does not apply.';
 for(const call of input.sourceCalls!)for(const segment of call.segments)for(const reason of segment.finding!.reasons)if(reason.category===raw.category&&reason.reason===raw.reason)reason.quote=full;
 raw.evidence[0].quote=full.slice(0,1200);input.semanticConcerns!.groups[0].evidence=[{...raw.evidence[0]}];
 expect(buildResearchSynthesis(input).callEvidence.focusConcerns[0].evidence[0].quote).toBe(full);
 const tooLarge='Long condition '.repeat(300)+'EXCEPTION: never promise this outcome.';
 for(const call of input.sourceCalls!)for(const segment of call.segments)for(const reason of segment.finding!.reasons)if(reason.category===raw.category&&reason.reason===raw.reason)reason.quote=tooLarge;
 const result=buildResearchSynthesis(input);
 expect(result.callEvidence.focusConcerns[0].evidence).toHaveLength(0);
 expect(result.projectionCoverage.oversizedQuotesOmitted).toBeGreaterThan(0);
});
it('chooses prospect concerns for a video instead of a more frequent execution failure while retaining every rank count and kind',()=>{
 const input=fixture(),execution={...input.callEvidence.concernGroups[0],kind:'execution_failure',reason:'Missed discovery',count:20},price={...input.callEvidence.concernGroups[1],reason:'Price uncertainty',count:10};
 input.callEvidence.concernGroups=[execution,price] as any;
 const base=input.semanticConcerns!.groups[0];
 input.semanticConcerns!.groups=[{...base,id:'execution',label:'Missed discovery',count:20,memberIds:[rawConcernId(execution)],evidence:[]},{...base,id:'price',label:'Price uncertainty',count:10,memberIds:[rawConcernId(price)],evidence:[]}];
 const result=buildResearchSynthesis(input);
 expect(result.callEvidence.focusConcerns.map(row=>row.id)).toEqual(['price']);
 expect(result.callEvidence.focusRanking).toMatchObject({eligibleGroups:1,excludedGroups:1,maximumCallCount:10,uniqueLeader:true});
 expect(result.callEvidence.canonicalRanking.rows.map(row=>[row[0],row[2],row[5]])).toEqual([['execution',20,['execution_failure']],['price',10,['reason']]]);
 input.semanticConcerns!.groups.push({...base,id:'mixed',label:'Mixed concerns',count:30,memberIds:[rawConcernId(execution),rawConcernId(price)]});
 const mixed=buildResearchSynthesis(input);
 expect(mixed.callEvidence.focusConcerns.map(row=>row.id)).toEqual(['price']);
 expect(mixed.callEvidence.focusRanking.groupsWithMixedKinds).toBe(1);
 expect(mixed.callEvidence.canonicalRanking.rows).toHaveLength(3);
 input.request='Coach the consultants and compare execution failures.';
 input.callEvidence.executionInventory=[{category:'Execution',reason:'Missed discovery',count:20,callIds:['a'],consultants:['Kate'],proposedActions:['Improve discovery.']}];
 expect(buildResearchSynthesis(input).callEvidence.executionInventory).toEqual(input.callEvidence.executionInventory);
});
it('rejects impossible canonical counts instead of inventing or clamping business numbers',()=>{
 const input=fixture();input.semanticConcerns!.groups[0].count=52;
 expect(()=>buildResearchSynthesis(input)).toThrow('Invalid canonical synthesis count');
});

