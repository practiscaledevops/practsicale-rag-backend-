import {it,expect} from 'vitest';
import {planPayrollReports} from '@/lib/connectors/payroll-live';
import {payrollTeamDataRequested} from '@/lib/connectors/payroll-team-intent';
const original='Analyze the latest 3 not-closed low-ticket Home Care calls using saved Scoring reports. Give one coaching priority, and one supporting point for each call. Keep it under 130 words.';
const followup='For these same calls, give the team one coaching drill that addresses the shared issue. Under 90 words.';
it('does not turn the exact saved-call coaching audience into a Payroll teams lookup',()=>{
 expect(planPayrollReports(original,'Asia/Karachi')).toBeNull();
 expect(planPayrollReports(followup,'Asia/Karachi')).toBeNull();
 expect(planPayrollReports(original+'\nFollow-up requested: '+followup,'Asia/Karachi')).toBeNull();
});
it.each(['Write a coaching drill for our team using these same calls.','Give the team a practical exercise from the saved Scoring report.','Write the team an email with one coaching priority.','Give our team three role-play exercises for the same calls.'])('does not fetch a live roster for a delivery audience: %s',query=>expect(planPayrollReports(query,'Asia/Karachi')).toBeNull());
it.each([
 ['Coach Team Mike based on these calls.',['teams']],
 ['List the current team roster and create one coaching drill.',['people','teams']],
 ['Compare Call Scoring coaching priorities with Payroll team membership.',['teams']],
 ['Which team performs best this month? Give a coaching drill.',['teams']],
 ['Use Payroll show-up rate in November 2026 to coach the team.',['performance']],
 ['Use these saved Scoring reports and Payroll sales for November 2026 to coach the team.',['performance']],
])('preserves explicit named/source/roster/performance requests: %s',(query,reports)=>expect(planPayrollReports(query,'Asia/Karachi')?.reports).toEqual(reports));
it('keeps ordinary team reporting and precise mixed-source reporting periods',()=>{
 expect(payrollTeamDataRequested('Show teams')).toBe(true);
 const mixed=planPayrollReports('Compare the saved Scoring reports with Payroll team show-up rate for November 2026 and give one coaching drill.','Asia/Karachi');
 expect(mixed).toMatchObject({reports:['performance'],from:'2026-11-01',through:'2026-11-30'});
});
