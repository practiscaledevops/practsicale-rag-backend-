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
 const q:any={select:()=>q,eq:()=>q,abortSignal:()=>q,maybeSingle:async()=>({data:{type:'call_research',status:'completed',apiKeyId:'key',requesterEmail:'owner',scope,deliverable:'Saved script',synthesisEvidence:{callEvidence,guidance:[],guidanceWarning:'Policy applicability uncertain.'}},error:null})};
 const result=await readCompletedResearch({from:()=>q} as any,'org','key','owner',id,scope,'Make that a 100-word voice note');
 expect(result.research).toMatchObject({coverage:callEvidence.coverage,sourceReportJudgments:callEvidence.sourceReportJudgments,qualifications:callEvidence.qualifications});
 expect(result.research).not.toHaveProperty('canonicalRanking');expect(result.guidanceWarning).toBe('Policy applicability uncertain.');
});
