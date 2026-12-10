import {expect,it} from 'vitest';
import {clarifyPayrollMetricLabels} from '@/lib/payroll-metric-labels';
const period={from:'2026-11-01',through:'2026-11-30'};
const query='Coach Team Mike on November 2026 show rate';
const reports=[{report:'performance',available:true,result:{report:'performance',...period,data:{teams:[{label:'Team Mike',happened:617}],metric_definitions:{happened:'Elapsed meeting contacts, not all bookings.',show_rate:'Reviewed show-ups divided by elapsed meeting contacts.'}}}}];
it('restores only the authoritative denominator qualifier and returns an audit explanation',()=>{
 const original='November: 127 show-ups out of 617 meeting contacts = 20.58%. Proposed: test reminders.';
 const r=clarifyPayrollMetricLabels(query,original,reports,period);
 expect(r.answer).toBe(original.replace('617 meeting contacts','617 elapsed meeting contacts'));expect(r.clarifications).toHaveLength(1);expect(original).not.toContain('elapsed');
});
it.each(['127 of 618 meeting contacts.','127 of 617 booked meetings.','127 of 617 past meeting contacts.','127 of 617 meeting contacts that have already elapsed.','127 of 617 elapsed meeting contacts.'])('never repairs counts, bookings or an already faithful qualifier: %s',text=>expect(clarifyPayrollMetricLabels(query,text,reports,period)).toEqual({answer:text,clarifications:[]}));
it('preserves date, source and cohort boundaries',()=>{
 const text='Team Mike: 127 of 617 meeting contacts.';
 for(const r of [[{...reports[0],available:false}],[],[reports[0],reports[0]],[{...reports[0],result:{...reports[0].result,from:'2026-10-01'}}],[{...reports[0],result:{...reports[0].result,data:{...reports[0].result.data,teams:[{label:'Team Mike',happened:617},{label:'Team Fahad',happened:617}]}}}]])expect(clarifyPayrollMetricLabels(query,text,r,period).answer).toBe(text);
 expect(clarifyPayrollMetricLabels(query,text,reports,null).answer).toBe(text);
 expect(clarifyPayrollMetricLabels('Compare Team Mike Payroll and GHL show rates',text,reports,period).answer).toBe(text);
 const other='Team Fahad: 127 of 617 meeting contacts.';expect(clarifyPayrollMetricLabels(query,other,reports,period).answer).toBe(other);
 expect(clarifyPayrollMetricLabels('Team Fahad show rate',text,reports,period).answer).toBe(text);
});
it('does not promote unclassified source metadata into an authoritative definition',()=>{const r=structuredClone(reports);r[0].result.data.metric_definitions.happened='All booked meetings';const text='127 of 617 meeting contacts.';expect(clarifyPayrollMetricLabels(query,text,r,period).answer).toBe(text);});
