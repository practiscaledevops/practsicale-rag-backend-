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

import {planPayrollReports,isPayrollTicketEarningsRequest} from '@/lib/connectors/payroll-live';
import {resolveReviewFilterWithHistory} from '@/lib/call-review';
it('keeps Team Mike and November in a team-leader writing follow-up',()=>{
 const q=businessFollowup('Turn that into a supportive message for its team leader. Keep the same November figures and denominator; do not name clients. Under 100 words.',[{role:'user',content:"Coach Team Mike using Payroll's November 2026 show rate. Under 180 words."}]);
 expect(q).toContain('Team Mike');expect(planPayrollReports(q,'Asia/Karachi')?.reports).toContain('performance');
});
it('fetches performance AND payslip for combined closings and earnings rather than ticket commission only',()=>{
 const q="Analyze Kate Melody's November 2026 closings and calculated earnings using Payroll. Keep sales revenue, deal counts, HT/LT and PKR payslip separate; mention any reconciliation warning.";
 expect(isPayrollTicketEarningsRequest(q)).toBe(false);expect(planPayrollReports(q,'Asia/Karachi')?.reports.sort()).toEqual(['payroll','performance']);
 expect(isPayrollTicketEarningsRequest('how in LT and HT earning by kate melody only?')).toBe(true);
});
it('keeps the 30-call video brief and HT scope through two successive selection questions',()=>{
 const h=[{role:'user',content:original},{role:'assistant',content:planCompanyRequest(original).clarification!},{role:'user',content:'consultants ht'}];
 const scoped=resolveCallClarificationReply('consultants ht',h);expect(scoped).toContain('company-wide high-ticket');expect(scoped).toContain('thumbnail');
 h.push({role:'assistant',content:'I found 36 candidates and cannot establish the exact requested set. Which selection should I use?'});
 const q=resolveCallClarificationReply('Use the latest 30 calls with verified recording times only',h);
 expect(q).toContain('company-wide high-ticket');expect(q).toContain('5 mins video script');expect(q).toContain('Selection policy:');
 expect(resolveReviewFilterWithHistory(q,[],{timeZone:'Asia/Karachi',referenceDate:'2026-12-09',knownConsultants:[]})).toMatchObject({latest:true,latestCount:30,verifiedTimesOnly:true,ticketCategory:'high_ticket'});
});
it('emits persisted choices including a custom-answer field for material clarification',()=>{expect(planCompanyRequest(original).clarification).toContain('options');expect(planCompanyRequest(original).clarification).toContain('[input] Consultant');});

it.each(['Using','Use','Following'])('does not treat the writing instruction %s as part of the consultant name',prefix=>{
 const q=prefix+" Kate Melody's latest closed call, write a script.";
 expect(parseCallReviewFilter(q,{knownConsultants:['Kate Melody']})).toMatchObject({consultants:['Kate Melody'],latest:true,crmStatus:'closed'});
});

import {wantsStructuredCallReport} from '@/lib/call-report';
it('preserves consultant, status, selected-time policy and the creative brief through a clarification followed by a voice-note edit',()=>{
 const source="Using Kate Melody's latest closed call, write a 90-second video script. Under 220 words.";
 const h=[{role:'user',content:source},{role:'assistant',content:'Cannot establish the exact latest call. Use verified recording times only?'},{role:'user',content:'Use the latest 1 calls with verified recording times only'},{role:'assistant',content:'Hook: A finished video script.'}];
 const q=businessFollowup('Rewrite it for a warmer WhatsApp voice note. Under 100 words.',h);
 expect(q).toContain('Kate Melody');expect(q).toContain('verified recording times only');expect(q).toContain('Rewrite it');
 expect(wantsStructuredCallReport(q,h)).toBe(false);
 expect(parseCallReviewFilter(q,{knownConsultants:['Kate Melody']})).toMatchObject({latest:true,latestCount:1,consultants:['Kate Melody'],verifiedTimesOnly:true,crmStatus:'closed'});
});
