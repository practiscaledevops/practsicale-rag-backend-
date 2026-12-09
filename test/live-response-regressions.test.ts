import {it,expect} from 'vitest';
import {planCompanyRequest,resolveCallClarificationReply} from '@/lib/request-plan';
import {businessFollowup} from '@/lib/connectors/business-followup';
import {parseCallReviewFilter} from '@/lib/call-review';
import {selectAdvisoryReport} from '@/lib/response-guidance';
import {boundedModelText,abortableModelWork} from '@/lib/model-runtime';
const original='Analyse my last 30 calls and help me create the video answering the most repetitive concern with thumbnail text, 5 mins video script, youtube title.';
const question='How many recent calls should I use, between 1 and 25? For the complete historical corpus, use the batch analysis workflow.';
it('accepts a clear 30-call scope without an arbitrary reduce-to-25 prompt',()=>{const p=planCompanyRequest(original.replace('my','the company-wide'));expect(p.latestCount).toBe(30);expect(p.clarification).toBeUndefined();});
it('asks only the material personal scope question rather than count or upload questions',()=>{const p=planCompanyRequest(original);expect(p.clarification).toContain('Which consultant');expect(p.clarification).not.toContain('25');expect(p.clarification).not.toContain('upload');});
it('preserves all deliverables and video length when answering a count clarification with 5',()=>{
 const history=[{role:'user',content:original},{role:'assistant',content:question},{role:'user',content:'5'}];
 const resolved=resolveCallClarificationReply('5',history);expect(resolved).toContain('last 5 calls');expect(resolved).toContain('thumbnail text, 5 mins video script, youtube title');
 const q=businessFollowup('5',history);expect(parseCallReviewFilter(q)).toMatchObject({latest:true,latestCount:5});expect(q).toContain('most repetitive concern');expect(q).not.toContain('last 30');
});
it('fills company-wide or named-consultant scope without losing the original creative brief',()=>{
 const h=[{role:'user',content:original},{role:'assistant',content:planCompanyRequest(original).clarification!}];
 expect(resolveCallClarificationReply('company-wide',h)).toContain('company-wide last 30 calls');
 expect(resolveCallClarificationReply('Kate Melody',h)).toContain("Kate Melody's last 30 calls");
});
const source={report:'performance',data:{summary:{absent_shows:null},teams:[{label:'Team Mike',showed:127,happened:617,show_rate:127/617},{label:'Team Other',showed:2}],sales:Array.from({length:5000},(_,i)=>({client:'Unrelated '+i,owner:'Other',usd_minor:100})),consultants:[]}};
it.each(['do not name clients','without client names','omit the clients','each proposed action'])('keeps complete team aggregates without expanding unrelated people for %s',phrase=>{
 const result=selectAdvisoryReport('Write a message for Team Mike, '+phrase,source);
 expect((result.data as any).teams).toEqual([source.data.teams[0]]);expect((result.data as any).sales).toBeUndefined();expect(JSON.stringify(result).length).toBeLessThan(2000);
});
it('retains genuinely requested individual source rows',()=>expect(selectAdvisoryReport('Analyze Team Mike and list every client',source)).toEqual(source));
it('keeps the named employee and the Payroll reconciliation warning without the company bill',()=>{
 const r=selectAdvisoryReport("Analyze Kate Melody's earnings",{report:'payroll',data:{bill:{people:[{name:'Kate Melody',minor:69720000},{name:'Other',minor:9000000}],composition_reconciles:false,run_status:'locked',last_recalculated_at:'2026-12-01'}}});
 expect((r.data as any).bill.people).toEqual([{name:'Kate Melody',minor:69720000}]);expect((r.data as any).bill.composition_reconciles).toBe(false);
});
it('stops an SDK iterator that never yields even when it ignores cancellation',async()=>{
 const signal=AbortSignal.timeout(10),source={ [Symbol.asyncIterator]:()=>({next:()=>new Promise<IteratorResult<string>>(()=>{})})};
 const work=(async()=>{for await(const _part of boundedModelText(source,signal)){};})();await expect(work).rejects.toHaveProperty('name','TimeoutError');
});
it('does not hang on a finish/usage promise after the provider stream errors',async()=>{const signal=AbortSignal.timeout(10);await expect(abortableModelWork(new Promise(()=>{}),signal)).rejects.toHaveProperty('name','TimeoutError');});
