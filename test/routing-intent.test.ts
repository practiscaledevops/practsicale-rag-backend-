import {expect,it} from 'vitest';
import {routingIntentText} from '@/lib/routing-intent';
import {planPayrollReports} from '@/lib/connectors/payroll-live';
import {requestedBusinessSource,businessFollowup} from '@/lib/connectors/business-followup';
import {requestedDeliverable,latestCallCount,needsCallResearchJob,planCompanyRequest} from '@/lib/request-plan';
import {needsExhaustiveAnalysis} from '@/lib/exhaustive-analysis';
import {needsSynthesis,payrollAggregateOnly} from '@/lib/response-guidance';
import {routeQuery,evidenceSourcesForTask} from '@/lib/router';
import {parseCallReviewFilter} from '@/lib/call-review';
export const headcount='How many current active setters do we have in PractiScale according to Payroll? Give the count, names and any source classification limitations. Do not substitute bookings, call scores or closings.';
it('routes the real headcount question to people only, preserving the original user request',()=>{
 const view=routingIntentText(headcount);expect(view).not.toContain('bookings');expect(view).toContain('active setters');expect(planPayrollReports(headcount,'Asia/Karachi')?.reports).toEqual(['people']);expect(requestedBusinessSource(headcount)).toBe('payroll');expect(requestedDeliverable(headcount)).toBe('report');expect(needsSynthesis(headcount)).toBe(false);expect(payrollAggregateOnly(headcount)).toBe(true);expect(headcount).toContain('Do not substitute');
});
it.each(["Show current active setters using Payroll. Don't use GHL or Call Scoring.",'Show current active setters using Payroll. Do not analyze the latest 30 calls.','Show current active setters using Payroll. Never substitute closings or appointments.'])('does not let excluded sources nominate a new report: %s',q=>{expect(planPayrollReports(q,'Asia/Karachi')?.reports).toEqual(['people']);expect(requestedBusinessSource(q)).toBe('payroll');expect(latestCallCount(q)).toBeUndefined();expect(needsCallResearchJob(q)).toBe(false);expect(planCompanyRequest(q).clarification).toBeUndefined();});
it('preserves ordinary writing when the user explicitly does not need call analysis',()=>{const q='Write three founder video hooks using company guidance. No call analysis needed.';expect(requestedDeliverable(q)).toBe('writing');expect(needsCallResearchJob(q)).toBe(false);expect(needsExhaustiveAnalysis(q)).toBe(false);expect(routeQuery(q)).toBeNull();expect(evidenceSourcesForTask(q,[])).toEqual(['document']);});
it('does not remove positive status, absence or inclusion filters',()=>{
 const q='Show latest two not closed calls without CRM links, not only Payroll records';expect(routingIntentText(q)).toBe(q);expect(latestCallCount(q)).toBe(2);expect(parseCallReviewFilter(routingIntentText(q)).crmStatus).toBe('not_closed');expect(routingIntentText('Do not omit GHL when comparing Payroll')).toContain('GHL');
});
it('preserves the positive clause after a negative command',()=>{expect(routingIntentText('Do not analyze all calls, but write an email.')).toContain('write an email');expect(needsCallResearchJob('Do not analyze all calls, but write an email.')).toBe(false);});
it('does not strip the actual user constraints from saved follow-up context',()=>{const q=businessFollowup('Rewrite that warmly. Do not name any clients.',[{role:'user',content:'Coach Team Mike using Payroll November 2026 show rate.'}]);expect(q).toContain('Do not name any clients');expect(q).toContain('Team Mike');});
it('does not treat a no-mutation safety instruction as a request for that source',()=>{const q='Show current active setters using Payroll. Do not change GHL.';expect(requestedBusinessSource(q)).toBe('payroll');expect(planPayrollReports(q,'Asia/Karachi')?.reports).toEqual(['people']);});
it('keeps a same-period compound financial follow-up intact despite source exclusions',()=>{const q="Analyze Kate Melody's November 2026 closings and earnings using Payroll. Do not use GHL or call scoring.";expect(planPayrollReports(q,'Asia/Karachi')?.reports).toEqual(expect.arrayContaining(['performance','payroll']));expect(requestedBusinessSource(q)).toBe('payroll');expect(planPayrollReports(q,'Asia/Karachi')?.from).toBe('2026-11-01');});

it('routes the actual Roman Urdu compound USD revenue and PKR payslip source switch to both financial reports',()=>{
 const query='Ab Kate Melody ka November 2026 SalesPayroll sales revenue USD aur calculated payslip PKR batao. Source scopes alag rakho; Scoring closed-call counts ko sales mein add mat karna. Under 180words.';
 const view=routingIntentText(query),plan=planPayrollReports(query,'Asia/Karachi');
 expect(view).not.toContain('Scoring closed-call');expect(view).toContain('Sales Payroll sales revenue');
 expect(requestedBusinessSource(query)).toBe('payroll');
 expect(plan?.reports).toEqual(expect.arrayContaining(['performance','payroll']));expect(plan?.reports).toHaveLength(2);
 expect(plan).toMatchObject({from:'2026-11-01',through:'2026-11-30'});
 expect(query).toContain('Scoring closed-call counts ko sales mein add mat karna');
 const resolved=businessFollowup(query,[{role:'user',content:'Analyze the latest200company-widecalls and write a video.'}]);
 expect(resolved).toContain('Kate Melody');expect(planPayrollReports(resolved,'Asia/Karachi')?.reports).toEqual(expect.arrayContaining(['performance','payroll']));
});
it('preserves positive call and financial requests while ignoring only explicit Roman Urdu mixing prohibitions',()=>{
 const positive='Compare Payroll sales revenue and calculated payslip for November2026 with not closed calls';
 expect(routingIntentText(positive)).toContain('not closed calls');
 expect(routingIntentText('Compare Scoring closed-call counts with Payroll sales')).toContain('Scoring closed-call counts');
 expect(planPayrollReports('Kate Melody November2026 calculated payslip PKR only','Asia/Karachi')?.reports).toEqual(['payroll']);
 expect(planPayrollReports('Kate Melody November2026 SalesPayroll sales revenue USD','Asia/Karachi')?.reports).toEqual(['performance']);
 expect(routingIntentText('Payroll sales revenue. GHL calls ko totals mein mix mat karo. Show bonuses.')).toContain('Show bonuses');
});
