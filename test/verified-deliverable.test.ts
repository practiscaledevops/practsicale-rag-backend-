import {it,expect,vi} from 'vitest';
import {verifiedAnswerKey,priorVerifiedAnswer,RESEARCH_ACK,researchContextHash} from '@/lib/jobs/verified-deliverable';
import {digest} from '@/lib/jobs/historical/schema';
import {savedGroupingStep,savedJudgmentId} from '@/lib/jobs/saved-scoring-grouping';

const job:any={id:'next-job',org_id:'org',created_at:'2026-12-16T13:00:00Z',params:{evidenceMode:'saved_scoring',budgetMode:'automatic',timeZone:'Asia/Karachi',contextHash:'turns',apiKeyId:'key',requesterUserId:'u',requesterEmail:'user@example.org',query:'Review 30 calls'}};
const coverage={complete:true,reportsRead:30};
const packet={selectionLimitation:'2 excluded. Source records checked 2026-12-16T13:01:00.123Z.',callEvidence:{coverage,semanticCoverage:{complete:true,separateFallbackJudgments:0},persistedEvidence:{jobId:job.id}},guidance:[{content:'Current guidance'}]};
const key=(changes={},projection:any=packet,source='source')=>verifiedAnswerKey({...job,params:{...job.params,...changes}},JSON.stringify(projection),source,'prompt','model');
it('matches only the same request and evidence, ignoring job URLs and source polling time',()=>{
 const original=key();
 expect(original).toBeTruthy();
 expect(key({},{...packet,selectionLimitation:packet.selectionLimitation.replace('13:01','13:02'),callEvidence:{...packet.callEvidence,persistedEvidence:{jobId:'other'}}})).toEqual(original);
 for(const p of [{requesterUserId:'other'},{requesterEmail:'other'},{contextHash:'other'},{selectionFilter:{crm:'closed'}},{query:'Write a script'},{timeZone:'UTC'},{apiKeyId:'other'}])expect(key(p)).not.toEqual(original);
 expect(key({},packet,'changed')).not.toEqual(original);
 expect(key({},{...packet,guidance:[]})).not.toEqual(original);
 expect(key({},{...packet,selectionLimitation:'3 excluded.'})).not.toEqual(original);
 expect(key({query:'Refresh the results'})).toBeUndefined();
 expect(key({},{...packet,callEvidence:{...packet.callEvidence,coverage:{complete:false}}})).toBeUndefined();
});
it('verifies stored answer integrity locally and rebinds job references',async()=>{
 const answer='Read job-id for the evidence';
 const row={answer,job_id:'job-id',checksum:digest('same'+answer)};
 const db:any={from:()=>db,select:()=>db,eq:()=>db,order:()=>db,limit:()=>db,abortSignal:async()=>({data:[row]})};
 expect(await priorVerifiedAnswer(db,job,'same')).toEqual('Read next-job for the evidence');
 row.answer='Changed text';
 expect(await priorVerifiedAnswer(db,job,'same')).toBeUndefined();
});
it('expands short member references before verification and persistence',async()=>{
 const raw=['A','B'].map(reason=>({category:'QA',reason,evidence:[],callIds:[reason],proposedActions:[],kind:'qa'}));
 const ids=raw.map(savedJudgmentId);
 const verify=vi.fn(async()=>({accepted:true,rejectedMemberIds:[],issues:[]}));
 const state=await savedGroupingStep(raw,undefined,{beforeProvider:async()=>{},save:async()=>{},classify:async(input:any)=>{
  expect(input.judgments.map((item:any)=>item.id)).toEqual(['1','2']);
  return {groups:[{existingId:null,label:'Theme',meaning:'The same theme',memberIds:['1','2']}]};
 },verify});
 expect(verify).toHaveBeenCalledWith(expect.objectContaining({proposal:expect.objectContaining({groups:[expect.objectContaining({memberIds:ids})]})}),ids);
 expect(state.groups[0].memberIds).toEqual(ids);
});

it('strips only the scheduling notice paired with the exact standalone request',()=>{
 const q='Review 30 calls',user={role:'user',content:q,createdAt:'2026-12-16'},ack={role:'assistant',content:RESEARCH_ACK};
 const standalone=researchContextHash(q,'first',[]);
 expect(researchContextHash(q,'second',[user,ack])).toBe(standalone);
 expect(researchContextHash(q,'second',[user])).toBe(standalone);
 for(const history of [[{role:'system',content:'context'},user,ack],[user,{...ack,content:RESEARCH_ACK+' Additional answer'}],[user,ack,user,ack],[{...user,content:'different'},ack]]){
  expect(researchContextHash(q,'first',history)).not.toBe(standalone);
  expect(researchContextHash(q,'first',history)).not.toBe(researchContextHash(q,'second',history));
 }
});
