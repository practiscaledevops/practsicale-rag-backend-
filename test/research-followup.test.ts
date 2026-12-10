
import {it,expect,vi} from 'vitest';
import {completedResearchReference,readCompletedResearch} from '@/lib/jobs/research-followup';
const id='b67c0cf0-1530-4a16-bef1-b945bf3fc402',history=[{role:'assistant',content:'Finished draft. [Completed research job: '+id+']'}];
it('resolves an edit to saved job evidence but does not substitute it for fresh data requests',()=>{expect(completedResearchReference('Rewrite it as a warmer voice note',history)).toBe(id);expect(completedResearchReference('Use the latest calls instead',history)).toBeNull();expect(completedResearchReference('What does GHL say?',history)).toBeNull();});
const scope={sourceTypes:[],dataSourceIds:[],collectionIds:[]};
const row={type:'call_research',status:'completed',params:{apiKeyId:'key',requesterEmail:'verified',scope},result:{deliverable:'Verified draft',researchContext:{coverage:{complete:true}}},finished_at:'2026-12-09'};
function db(data:any){let columns='';const q:any={select:(value:string)=>{columns=value;return q;},eq:()=>q,abortSignal:()=>q,maybeSingle:async()=>({data:columns.includes('researchContext:')?{scope:data.params?.scope,researchContext:data.result?.researchContext,semanticConcerns:data.result?.semanticConcerns}:{type:data.type,status:data.status,finished_at:data.finished_at,apiKeyId:data.params?.apiKeyId,requesterEmail:data.params?.requesterEmail,scope:data.params?.scope,deliverable:data.result?.deliverable,synthesisEvidence:data.result?.synthesisEvidence,request:data.result?.request,selectionLimitation:data.result?.selectionLimitation},error:null})};return {from:()=>q} as any;}
it('loads server-stored context under the same organization, key and source identity',async()=>{expect(await readCompletedResearch(db(row),'org','key','verified',id,scope)).toHaveProperty('completedDraft','Verified draft');});
it.each([{key:'other',email:'verified',scope},{key:'key',email:'other',scope},{key:'key',email:'verified',scope:{...scope,sourceTypes:['transcript']}}])('denies changed identity or scope rather than leaking historical evidence: %j',async x=>{await expect(readCompletedResearch(db(row),'org',x.key,x.email,id,x.scope)).rejects.toThrow();});

it('preserves saved canonical concern counts, memberships and source qualifications for edits',async()=>{
 const semantic={groups:[{id:'canonical',label:'Unclear service scope',count:2,denominator:5,callIds:['a','b'],verifiedSemanticJudgment:true}],coverage:{rawGroups:3,processedGroups:3,verifiedGroups:2,separateFallbackGroups:1,complete:true},definition:'Bounded candidates do not prove global semantic equivalence.',receipts:[{warning:'One uncertain concern was retained separately.'}]};
 const context={coverage:{complete:true},statistics:{department:{eligibleCalls:5}},limitations:['These are call records, not unique opportunities.']};
 const stored={...row,result:{...row.result,researchContext:context,semanticConcerns:semantic,selectionLimitation:'Verified recording times only.'}};
 const answer=await readCompletedResearch(db(stored),'org','key','verified',id,scope);
 expect(answer.research.semanticConcerns).toEqual(semantic);
 expect(answer.research.statistics).toEqual(context.statistics);
 expect(answer.research.limitations).toEqual(context.limitations);
 expect(answer.selectionLimitation).toBe('Verified recording times only.');
 expect(answer.note).toContain('not a fresh call or CRM query');
 expect(stored.result.researchContext).toEqual(context);
});
it('does not invent semantic classifications for an older saved result',async()=>{
 const answer=await readCompletedResearch(db(row),'org','key','verified',id,scope);
 expect(answer.research.semanticConcerns).toBeNull();
 expect(answer.research.coverage).toEqual({complete:true});
});

it('uses compact verified focus for a rewrite without duplicating the full raw corpus',async()=>{
 const focused={coverage:{complete:true,analyzedCalls:51},focusConcerns:[{id:'price',count:10,denominator:51,evidence:[{quote:'Only if approved.'}]}],focusRanking:{maximumCallCount:10,tiedLeaderCount:2,uniqueLeader:false},rankingSummary:{totalCanonicalGroups:242},statistics:{department:{eligibleCalls:51}},semanticCoverage:{separateFallbackGroups:2},semanticWarningSummary:{warnings:['Bounded candidates do not prove global equivalence.']},qualifications:['Do not claim a unique leader in a tie.'],canonicalRanking:{rows:Array(200).fill(['other',1])},fullCountDistribution:[{calls:1,groups:200}]};
 const synthesis={callEvidence:focused,guidance:[{id:'guide',content:'Full teaching and its caveat.'}],guidanceWarning:'One whole guidance chunk omitted.',projectionCoverage:{rankingComplete:true,allSourceAnalysisRetainedInJob:true}};
 const saved={...row,result:{...row.result,researchContext:{hugeRaw:'RAW_ONLY_MARKER'.repeat(40000)},semanticConcerns:{hugeCanonical:'RAW_ONLY_MARKER'.repeat(40000)},synthesisEvidence:synthesis}};
 const answer=await readCompletedResearch(db(saved),'org','key','verified',id,scope,'Rewrite it as a 100-word voice note.');
 expect(answer.completedDraft).toBe('Verified draft');
 for(const field of ['focusConcerns','focusRanking','rankingSummary','coverage','statistics','semanticCoverage','semanticWarningSummary','qualifications'])expect(answer.research[field]).toEqual(focused[field as keyof typeof focused]);
 expect(answer.research).not.toHaveProperty('canonicalRanking');
 expect(answer.research).not.toHaveProperty('fullCountDistribution');
 expect(answer.guidance).toEqual(synthesis.guidance);
 expect(answer.guidanceWarning).toBe(synthesis.guidanceWarning);
 expect(answer.projectionCoverage).toMatchObject({followupMode:'focused_edit'});
 expect(answer.fullSavedResearchJobId).toBe(id);
 expect(answer.projectionNote).toContain('omitted from this rewrite context');
 expect(JSON.stringify(answer)).not.toContain('RAW_ONLY_MARKER');
 expect(JSON.stringify(answer).length).toBeLessThan(10000);
 expect(saved.result.synthesisEvidence).toEqual(synthesis);
});
it('retains the saved bounded rankings for a general analysis follow-up',async()=>{
 const synthesis={callEvidence:{coverage:{complete:true},canonicalRanking:{rows:[['price',10]]},qualifications:['Counts are descriptive.']},guidance:[],projectionCoverage:{rankingComplete:true}};
 const saved={...row,result:{...row.result,researchContext:{unneeded:'RAW_ONLY_MARKER'},synthesisEvidence:synthesis}};
 const answer=await readCompletedResearch(db(saved),'org','key','verified',id,scope,'Analyze all canonical rankings and compare the concerns.');
 expect(answer.research).toEqual(synthesis.callEvidence);
 expect(answer.projectionCoverage).toMatchObject({followupMode:'bounded_analysis'});
 expect(JSON.stringify(answer)).not.toContain('RAW_ONLY_MARKER');
});
