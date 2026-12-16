import {it,expect} from 'vitest';import {resolveCallTaskContinuity} from '@/lib/call-task-continuity';import {resolveReviewFilterWithHistory} from '@/lib/call-review';import {requestedDeliverable} from '@/lib/request-plan';
const initial='concerns, and pain points of the clients, from home care niche, Last 10 calls.',ht='give me ht',consolidated='A consolidated list of client concerns and pain points',writing='generate 10 video scripts 5 minutes',options={referenceDate:'2026-12-16',timeZone:'Asia/Karachi'},history=[{role:'user',content:initial},{role:'assistant',content:'Earlier findings.'}];
it('retains ten Home Care calls on an HT-only swap without adding a Not Closed filter',()=>{const result=resolveCallTaskContinuity(ht,history,options);expect(result?.filter).toMatchObject({latest:true,latestCount:10,practiceType:'Home Care',ticketCategory:'high_ticket'});expect(result?.filter.crmStatus).toBeUndefined();expect(requestedDeliverable(result!.query)).toBe('analysis');expect(result?.query).not.toContain('not-closed');});
it('retains explicit status only when the user actually supplied it',()=>{const result=resolveCallTaskContinuity(ht,[{role:'user',content:initial+' Use not closed calls only.'}],options);expect(result?.filter.crmStatus).toBe('not_closed');});
it('preserves HT/niche/count across old deliverable clarification and consolidated response',()=>{const turns=[...history,{role:'user',content:ht},{role:'assistant',content:'What would you like me to provide from the call analysis?'}];const result=resolveCallTaskContinuity(consolidated,turns,options);expect(result).toMatchObject({implicitSelection:true,filter:{latest:true,latestCount:10,ticketCategory:'high_ticket',practiceType:'Home Care'}});expect(result?.filter.crmStatus).toBeUndefined();const large=resolveCallTaskContinuity(writing,[...turns,{role:'user',content:consolidated},{role:'assistant',content:'Consolidated findings.'}],options);expect(large).toMatchObject({implicitSelection:true,filter:{latest:true,latestCount:10,ticketCategory:'high_ticket',practiceType:'Home Care'}});expect(requestedDeliverable(large!.query)).toBe('writing');});
it('does not convert an unrelated script brief into an old call analysis',()=>{expect(resolveCallTaskContinuity('generate 10 video scripts about our new hiring campaign',history,options)).toBeNull();expect(resolveCallTaskContinuity(writing,[...history,{role:'user',content:'Write a welcome email for new hires'},{role:'assistant',content:'Email'}],options)).toBeNull();});

it('keeps a pure call task away from Payroll while preserving explicit mixed-source planning',async()=>{const {planPayrollReports}=await import('@/lib/connectors/payroll-live');const pure=resolveCallTaskContinuity(ht,history,options);expect(planPayrollReports(pure!.query,'Asia/Karachi')).toBeNull();const mixed='Analyze client concerns from latest10HomeCarecalls and compare Payroll November2026 earnings and revenue.';expect(resolveCallTaskContinuity(ht,[{role:'user',content:mixed}],options)).toBeNull();expect(planPayrollReports(mixed,'Asia/Karachi')?.reports).toEqual(expect.arrayContaining(['payroll']));});

const consolidatedTurns=[...history,{role:'user',content:ht},{role:'assistant',content:'HT concerns.'},{role:'user',content:consolidated},{role:'assistant',content:'Consolidated list.'}];
it.each(['Make it shorter. Top 3 only, in plain English, under 65 words.','Sirf top 3 Roman Urdu mein batao','Put that in a table','Please summarize in 3 bullet points'])('preserves the signed selection intent on a conversational edit: %s',q=>{
 const reply=resolveCallTaskContinuity(q,consolidatedTurns,options);
 expect(reply).toMatchObject({implicitSelection:true,filter:{latest:true,latestCount:10,practiceType:'Home Care',ticketCategory:'high_ticket'}});
 expect(requestedDeliverable(reply!.query)).toBe('analysis');
});
it('replays chained edits while blocking a different topic or a new brief',()=>{
 const turns=[...consolidatedTurns,{role:'user',content:'Make it shorter. Top 3 only, in plain English, under 65 words.'},{role:'assistant',content:'An earlier recap.'}];
 expect(resolveCallTaskContinuity('In Roman Urdu',turns,options)?.filter).toMatchObject({latestCount:10,ticketCategory:'high_ticket'});
 expect(resolveCallTaskContinuity('Top 3 sellers in Payroll',turns,options)).toBeNull();
 expect(resolveCallTaskContinuity('Make it shorter',[...turns,{role:'user',content:writing},{role:'assistant',content:'## Script 1 — Title'}],options)).toBeNull();
 expect(resolveCallTaskContinuity('Make it shorter',[...turns,{role:'user',content:'Write a hiring memo'},{role:'assistant',content:'The memo.'}],options)).toBeNull();
});
import {timedScriptSeries} from '@/lib/script-series';
import {wantsStructuredCallReport} from '@/lib/call-report';
const resend='Select the latest 10 calls again';
const colloquial='give me 10 youtube video scripts of 5 5 minutes';
const blocked=[...consolidatedTurns,{role:'user',content:writing},{role:'assistant',content:'The previous call selection is expired, invalid, outside your current identity/source scope, or superseded by a newer selection attempt.'}];
it('recovers the pending series on the existing retry action and reconstructs its full selection',()=>{
 const found=resolveCallTaskContinuity(resend,blocked,options);
 expect(found).toMatchObject({filter:{latestCount:10,ticketCategory:'high_ticket',practiceType:'Home Care'},freshRetry:true,implicitSelection:false,resumedTask:writing});
 expect(requestedDeliverable(found!.query)).toBe('writing');
 expect(wantsStructuredCallReport(found!.query)).toBe(false);
 expect(timedScriptSeries(found!.resumedTask!)).toEqual({count:10,minutes:5});
 expect(resolveCallTaskContinuity('Select the latest 5 calls again',blocked,options)).toBeNull();
});
it('recovers HT and Home Care from the older generic report, never treats generic roster as the HT cohort',()=>{
 const previous=[...blocked,{role:'user',content:resend},{role:'assistant',content:'## Call report — Latest 10 call selection · Asia/Karachi'}];
 const found=resolveCallTaskContinuity(colloquial,previous,options);
 expect(found).toMatchObject({freshRetry:true,implicitSelection:false,filter:{latestCount:10,ticketCategory:'high_ticket',practiceType:'Home Care'}});
 expect(requestedDeliverable(found!.query)).toBe('writing');
 expect(wantsStructuredCallReport(found!.query)).toBe(false);
 expect(timedScriptSeries(colloquial)).toEqual({count:10,minutes:5});
 expect(resolveCallTaskContinuity(colloquial,consolidatedTurns,options)?.implicitSelection).toBe(true);
 expect(resolveCallTaskContinuity('give me 10 youtube video scripts from the library',previous,options)).toBeNull();
});
