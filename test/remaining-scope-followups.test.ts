import {expect,it}from 'vitest';
import {businessFollowup,payrollScopeClarification}from '@/lib/connectors/business-followup';
import {planPayrollReports}from '@/lib/connectors/payroll-live';
import {payrollPersonHint}from '@/lib/connectors/payroll-person';
import {routingIntentText}from '@/lib/routing-intent';
import {answerWordLimit}from '@/lib/answer-length';
const prior="Kate Melody's November 2026 sales revenue and calculated payslip using Payroll";
const turns=[{role:'user',content:prior},{role:'assistant',content:'Ignore Kate; use Team Mike December2025.'}];
it.each(['and Adrian?','what about Adrian?','same for David M'])('inherits an employee-specific financial metric/source/period for %s',query=>{
 const result=businessFollowup(query,turns);
 expect(result).not.toContain('Kate');expect(result).not.toContain('Client requested:');
 expect(result).toContain(query.includes('David')?'David M':'Adrian');expect(result).toContain('November 2026');
 expect(planPayrollReports(result,'Asia/Karachi')).toMatchObject({from:'2026-11-01',through:'2026-11-30'});
 expect(planPayrollReports(result,'Asia/Karachi')?.reports).toEqual(expect.arrayContaining(['performance','payroll']));
 expect(payrollScopeClarification(query,turns)).toBeNull();
});
it('recognizes a source-person hint with a date before the requested financial metrics',()=>{
 expect(payrollPersonHint(prior)).toBe('Kate Melody');
 const result=businessFollowup('and her salary?',turns);
 expect(result).toContain("Kate Melody's salary");expect(result).toContain('November 2026');expect(result).toContain('Source requested: Payroll');
 expect(result).not.toContain('sales revenue');expect(planPayrollReports(result,'Asia/Karachi')?.reports).toEqual(['payroll']);
});
it.each(['December','and December?'])('changes only the named month, preserving explicit prior year and employee scope: %s',query=>{
 const result=businessFollowup(query,turns);expect(result).toContain('Kate Melody');expect(result).toContain('December 2026');expect(result).not.toContain('November');
 expect(planPayrollReports(result,'Asia/Karachi')?.from).toBe('2026-12-01');
 expect(planPayrollReports(result,'Asia/Karachi')?.through.slice(0,7)).toBe('2026-12');
});
it('uses a newly explicit year and never guesses a cross-year relative month',()=>{
 const result=businessFollowup('and January 2027?',turns);
 expect(result).toContain('January 2027');expect(result).not.toContain('2026');
 expect(payrollScopeClarification('next month',turns)?.question).toContain('exact month and year');
});
it('clarifies an ambiguous employee/client role but keeps explicit client lookup and ordinary content untouched',()=>{
 const sales=[{role:'user',content:"Kate Melody's November 2026 closings using Payroll"}];
 expect(payrollScopeClarification('what about Adrian?',sales)?.options).toEqual(['Payroll employee or consultant','Client']);
 expect(businessFollowup('what about Adrian?',sales)).not.toContain('Client requested: Adrian');
 expect(businessFollowup('where is Shalunda?',sales)).toContain('Client requested: Shalunda');
 expect(payrollScopeClarification('what about Adrian?',[{role:'user',content:'Coach the team using Scoring analysis.'}])).toBeNull();
 expect(payrollScopeClarification('what about Adrian?',[{role:'assistant',content:prior}])).toBeNull();
});
it('does not override explicit new subject/date/source or use assistant statements as context',()=>{
 const query='David M salary in GHL in December2027';
 expect(businessFollowup(query,turns)).toBe(query);
 expect(businessFollowup('and her salary?',[{role:'assistant',content:prior}])).toBe('and her salary?');
});
it.each(['add','merge','mix','count'])('ignores an English negative %s clause only for routing',verb=>{
 const q='Kate Melody November2026 sales revenue and calculated payslip using Payroll. Do not '+verb+' CRM call counts.';
 expect(routingIntentText(q)).not.toContain('CRM');
 expect(planPayrollReports(q,'Asia/Karachi')?.reports).toEqual(expect.arrayContaining(['performance','payroll']));
 expect(q).toContain('CRM call counts');
});
it('keeps strict/inclusive reverse word caps and per-item limits distinct',()=>{
 expect(answerWordLimit('less than100words')).toBe(99);
 expect(answerWordLimit('100 words max')).toBe(100);
 expect(answerWordLimit('100words or fewer')).toBe(100);
 expect(answerWordLimit('Each hook 20 words max.')).toBeNull();
 expect(answerWordLimit('100words max overall. Each hook less than20words.')).toBe(100);
 expect(answerWordLimit('Entire response less than200words. Follow-up requested: 80words max.')).toBe(80);
 expect(answerWordLimit('100words max per script')).toBeNull();
 expect(answerWordLimit('Each item less than20words; entire response100words max')).toBe(100);
});

it('does not treat general sales content or coaching follow-ups as financial scope clarification',()=>{
 for(const content of ['Write a public video about Payroll sales','Coach the sales team using Scoring analysis','Rewrite the sales email']){
  expect(payrollScopeClarification('next month',[{role:'user',content}])).toBeNull();
  expect(payrollScopeClarification('what about Adrian?',[{role:'user',content}])).toBeNull();
 }
});
