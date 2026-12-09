
import {it,expect,vi} from 'vitest';
import {completedResearchReference,readCompletedResearch} from '@/lib/jobs/research-followup';
const id='b67c0cf0-1530-4a16-bef1-b945bf3fc402',history=[{role:'assistant',content:'Finished draft. [Completed research job: '+id+']'}];
it('resolves an edit to saved job evidence but does not substitute it for fresh data requests',()=>{expect(completedResearchReference('Rewrite it as a warmer voice note',history)).toBe(id);expect(completedResearchReference('Use the latest calls instead',history)).toBeNull();expect(completedResearchReference('What does GHL say?',history)).toBeNull();});
const scope={sourceTypes:[],dataSourceIds:[],collectionIds:[]};
const row={type:'call_research',status:'completed',params:{apiKeyId:'key',requesterEmail:'verified',scope},result:{deliverable:'Verified draft',researchContext:{coverage:{complete:true}}},finished_at:'2026-12-09'};
function db(data:any){const q:any={select:()=>q,eq:()=>q,maybeSingle:async()=>({data,error:null})};return {from:()=>q} as any;}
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
