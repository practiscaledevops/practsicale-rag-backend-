import {expect,it} from 'vitest';
import {payrollMetricIssues} from '@/lib/payroll-metric-guard';
const reports=[{report:'performance',available:true,result:{report:'performance',data:{teams:[{label:'Team Mike',showed:127,happened:617,booked:617}],metric_definitions:{happened:'Elapsed meeting contacts, not all scheduled bookings.',show_rate:'Reviewed show-ups divided by elapsed meeting contacts.'}}}}];
const query='Coach Team Mike on November show rate';
it.each(['The show rate is 20.58%, with 127 show-ups out of 617 booked meetings.','Show rate = 127 / 617 bookings.','Show rate denominator: 617 scheduled appointments.','Booked meetings are the show rate denominator.'])('rejects equal-number substitutions of the source denominator: %s',answer=>expect(payrollMetricIssues(query,answer,reports)).toHaveLength(1));
it.each(['The show rate is 127 / 617 elapsed meeting contacts = 20.58%. Separately, 617 meetings were booked.','Use elapsed meeting contacts, not all booked meetings, as the denominator.','Do not calculate show rate as show-ups divided by booked meetings.','The incorrect formula is 127 out of 617 booked meetings; use elapsed meeting contacts instead.','127 of 617 elapsed meeting contacts showed. Booked meetings are a separate count.'])('preserves correct definitions, separate booking facts and explicit corrections: %s',answer=>expect(payrollMetricIssues(query,answer,reports)).toEqual([]));
it('does not establish a definition from a missing, denied or unrelated report',()=>{
 const answer='127 out of 617 booked meetings';expect(payrollMetricIssues(query,answer,[])).toEqual([]);expect(payrollMetricIssues('How many meetings were booked?',answer,reports)).toEqual([]);expect(payrollMetricIssues(query,answer,[{...reports[0],available:false}])).toEqual([]);expect(payrollMetricIssues(query,answer,[{report:'performance',available:true,result:{report:'performance',data:{}}}])).toEqual([]);
});

it('does not silently impose Payroll definitions on separately attributed CRM metrics',()=>{
 const q='Compare Payroll and GHL show rates';
 expect(payrollMetricIssues(q,'GHL uses 127 out of 617 booked meetings. Payroll uses elapsed meeting contacts.',reports)).toEqual([]);
 expect(payrollMetricIssues(q,'Payroll: 127 out of 617 booked meetings.',reports)).toHaveLength(1);
});
