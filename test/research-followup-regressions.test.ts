import {expect,it,vi} from 'vitest';
import {completedResearchReference,readCompletedResearch} from '@/lib/jobs/research-followup';
const id='b67c0cf0-1530-4a16-bef1-b945bf3fc402';
const marked={role:'assistant',content:'Verified answer.\n\n[Completed research job: '+id+']'};
it('keeps analytical/coaching follow-ups and a genuine rewrite chain on the same saved evidence',()=>{
 expect(completedResearchReference('Which calls support that concern?',[marked])).toBe(id);
 expect(completedResearchReference('Coach the consultants using that completed analysis.',[marked])).toBe(id);
 expect(completedResearchReference('Make that a100-word voice note.',[marked,{role:'user',content:'Rewrite it in a warmer voice.'},{role:'assistant',content:'The warmer verified script.'}])).toBe(id);
});
it('stops saved-evidence carry at a new topic, source, period or entity request',()=>{
 for(const query of ['What does GHL say?','Rewrite it using the latest calls','Compare December2026 instead','Analyze Kate Melody calls instead','Write a new script about recruitment'])expect(completedResearchReference(query,[marked])).toBeNull();
 expect(completedResearchReference('Shorten it',[marked,{role:'user',content:'Give Payroll attendance for this week'},{role:'assistant',content:'Attendance result.'}])).toBeNull();
 expect(completedResearchReference('Rewrite that',[marked,{role:'user',content:'What is the weather in Lahore?'},{role:'assistant',content:'Weather result.'}])).toBeNull();
 expect(completedResearchReference('Rewrite it',[])).toBeNull();
});
it('projects the compact snapshot at the database boundary rather than downloading raw result/params',async()=>{
 const scope={sourceTypes:[],dataSourceIds:[],collectionIds:[]};
 const snapshot={callEvidence:{coverage:{complete:true},focusConcerns:[{label:'Price',count:12}],qualifications:['One tied concern.']},guidance:[]};
 const select=vi.fn();const q:any={select:(columns:string)=>{select(columns);return q;},eq:()=>q,abortSignal:()=>q,maybeSingle:async()=>({data:{type:'call_research',status:'completed',apiKeyId:'key',requesterEmail:'owner',scope,deliverable:'Verified script',synthesisEvidence:snapshot,finished_at:'2026-12-10'},error:null})};
 const answer=await readCompletedResearch({from:()=>q} as any,'org','key','owner',id,scope,'Rewrite it');
 expect(answer.completedDraft).toBe('Verified script');
 expect(select).toHaveBeenCalledOnce();
 const columns=select.mock.calls[0][0];expect(columns).toContain('synthesisEvidence:result->synthesisEvidence');
 expect(columns.split(',')).not.toContain('params');expect(columns.split(',')).not.toContain('result');expect(columns).not.toContain('researchContext');
});

it('rejects invalid or oversized compact snapshots without falling back to full raw payloads',async()=>{
 const scope={sourceTypes:[],dataSourceIds:[],collectionIds:[]};
 for(const synthesisEvidence of [{callEvidence:[]},{callEvidence:{},oversize:'x'.repeat(60000)}]){
  const select=vi.fn();const q:any={select:(value:string)=>{select(value);return q;},eq:()=>q,abortSignal:()=>q,maybeSingle:async()=>({data:{type:'call_research',status:'completed',apiKeyId:'key',requesterEmail:'owner',scope,deliverable:'Saved script',synthesisEvidence},error:null})};
  await expect(readCompletedResearch({from:()=>q} as any,'org','key','owner',id,scope,'Rewrite that')).rejects.toThrow('invalid');
  expect(select).toHaveBeenCalledOnce();
 }
});

it('keeps saved-report attribution and qualifications in a focused follow-up',async()=>{
 const scope={sourceTypes:[],dataSourceIds:[],collectionIds:[]};
 const callEvidence={coverage:{basis:'saved_scoring_reports',selectedCalls:201,reportsRead:200,complete:false},sourceReportJudgments:{basis:'Existing QA judgments; not newly verified client statements'},qualifications:['One report is missing.'],focusConcerns:[{label:'Price',count:12}],canonicalRanking:Array.from({length:100},(_,i)=>({label:'Concern'+i,count:1}))};
 const q:any={select:()=>q,eq:()=>q,abortSignal:()=>q,maybeSingle:async()=>({data:{type:'call_research',status:'completed',apiKeyId:'key',requesterEmail:'owner',scope,deliverable:'Saved script',synthesisEvidence:{callEvidence,projectionCoverage:{version:2,basis:'saved_scoring_reports'},guidance:[],guidanceWarning:'Policy applicability uncertain.'}},error:null})};
 const result=await readCompletedResearch({from:()=>q} as any,'org','key','owner',id,scope,'Make that a 100-word voice note');
 expect(result.research).toMatchObject({coverage:callEvidence.coverage,sourceReportJudgments:callEvidence.sourceReportJudgments,qualifications:callEvidence.qualifications});
 expect(result.research).not.toHaveProperty('canonicalRanking');expect(result.guidanceWarning).toBe('Policy applicability uncertain.');
});

it('retains exact source-role subset rankings and their distinct denominators during focused edits',async()=>{
 const scope={sourceTypes:[],dataSourceIds:[],collectionIds:[]};
 const sourceRoleRankings={closingBlockers:{sourceCategory:'Source-reported closing blocker',selectedDenominator:200,roleDenominator:48,groups:[{id:'canonical-mixed:closing_blockers',canonicalGroupId:'canonical-mixed',count:30,denominator:200,selectedDenominator:200,roleDenominator:48,sourceMemberIds:['blocker-member'],combinedQaCount:63}],definition:'Subset includes only source closing-blocker members of mixed QA canonical groups; execution-only members are excluded, not discarded canonical groups.'}};
 const focusConcerns=[{id:'canonical-mixed:closing_blockers',canonicalId:'canonical-mixed',count:30,selectedDenominator:200,roleDenominator:48,sourceMemberIds:['blocker-member']}];
 const snapshot={projectionCoverage:{version:2,basis:'saved_scoring_reports'},callEvidence:{coverage:{basis:'saved_scoring_reports',selectedCalls:200,reportsRead:200},sourceRoleRankings,focusConcerns,focusRanking:{eligibleCallCount:48,selectedDenominator:200,roleDenominator:48},qualifications:['Source QA blocker judgments, not independently verified buyer statements.']},guidance:[]};
 const q:any={select:()=>q,eq:()=>q,abortSignal:()=>q,maybeSingle:async()=>({data:{type:'call_research',status:'completed',apiKeyId:'key',requesterEmail:'owner',scope,deliverable:'Saved source-attributed script',synthesisEvidence:snapshot},error:null})};
 const result=await readCompletedResearch({from:()=>q} as any,'org','key','owner',id,scope,'Rewrite that for a public audience');
 expect(result.research.sourceRoleRankings).toEqual(sourceRoleRankings);expect(result.research.focusConcerns).toEqual(focusConcerns);expect(result.research.focusRanking).toEqual(snapshot.callEvidence.focusRanking);expect(result.research.qualifications).toEqual(snapshot.callEvidence.qualifications);
});

it.each([undefined,0,1,'2'])('does not reuse an old or invalid saved-Scoring role-count packet for a paid rewrite: version%j',async version=>{const scope={sourceTypes:[],dataSourceIds:[],collectionIds:[]};const select=vi.fn();const q:any={select:(v:string)=>{select(v);return q;},eq:()=>q,abortSignal:()=>q,maybeSingle:async()=>({data:{type:'call_research',status:'completed',evidenceMode:'saved_scoring',apiKeyId:'key',requesterEmail:'owner',scope,deliverable:'Prior source-attributed draft',synthesisEvidence:{callEvidence:{coverage:{basis:'saved_scoring_reports',selectedCalls:200,reportsRead:200},focusRanking:{topCount:1,tiedLeaderCount:7}},projectionCoverage:{version}}},error:null})};await expect(readCompletedResearch({from:()=>q} as any,'org','key','owner',id,scope,'Rewrite that')).rejects.toThrow('explicit recomposition');expect(select).toHaveBeenCalledOnce();});
it('keeps legacy raw-transcript research snapshots usable without the new saved-report projection version',async()=>{const scope={sourceTypes:[],dataSourceIds:[],collectionIds:[]};const snapshot={callEvidence:{coverage:{complete:true,analyzedCalls:5},focusConcerns:[{count:2,denominator:5}]},guidance:[]};const q:any={select:()=>q,eq:()=>q,abortSignal:()=>q,maybeSingle:async()=>({data:{type:'call_research',status:'completed',apiKeyId:'key',requesterEmail:'owner',scope,deliverable:'Verified legacy transcript draft',synthesisEvidence:snapshot},error:null})};const out=await readCompletedResearch({from:()=>q} as any,'org','key','owner',id,scope,'Rewrite that');expect(out.completedDraft).toBe('Verified legacy transcript draft');expect(out.research.focusConcerns).toEqual(snapshot.callEvidence.focusConcerns);});

it('keeps browser analysis correction and next-week coaching on the completed source cohort',()=>{
 const correction='Does that mean 62.5% of all 200 prospects objected to the price? Correct me in at most 80 words.';
 const coaching='Using the same completed 200-call saved Scoring analysis, give me a practical two-action coaching plan for next week. Separate Scoring findings from your proposed actions. At most 150 words; use the saved analysis, without rescoring calls.';
 expect(completedResearchReference(correction,[marked])).toBe(id);
 expect(completedResearchReference(coaching,[marked,{role:'user',content:correction},{role:'assistant',content:'An earlier answer without a source marker.'}])).toBe(id);
 for(const q of ['Using that analysis, read next week calls instead','Using that analysis, show calls from next week','Using that analysis, analyze last week calls','Using that analysis, compare Payroll results'])expect(completedResearchReference(q,[marked])).toBeNull();
});

it('keeps negated new-call filter language on the saved cohort, while positive changes still end it',()=>{
 const q='Using that same saved Scoring analysis, write a 60-second public-facing video for home-care agency owners. This is the audience, not a new call filter. No internal team metrics, prospect names or invented results.';
 expect(completedResearchReference(q,[marked])).toBe(id);
 expect(completedResearchReference('Using that same saved analysis, write a script. No new calls.',[marked])).toBe(id);
 expect(completedResearchReference('Using that same saved analysis, use new calls instead.',[marked])).toBeNull();
 expect(completedResearchReference('Using that same saved analysis, not a new call filter; use Payroll instead.',[marked])).toBeNull();
});
