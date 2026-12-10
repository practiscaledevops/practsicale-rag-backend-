import {expect,it} from 'vitest';
import {businessFollowup,payrollScopeClarification,requestedBusinessSource} from '@/lib/connectors/business-followup';
import {payrollPersonHint} from '@/lib/connectors/payroll-person';
import {planPayrollReports} from '@/lib/connectors/payroll-live';
const employee="Kate Melody's salary and calculated payslip in November 2026 using Payroll";
const sales="Kate Melody's sales revenue in November 2026 using Payroll";
it.each(['and more detail?','what about breakdown?','and full summary?'])('keeps the financial subject when delivery wording is not a name: %s',query=>{
 const q=businessFollowup(query,[{role:'user',content:employee}]);expect(q).toContain('Kate Melody');expect(q).toContain('November 2026');expect(q).toContain('Follow-up requested: '+query);expect(q).not.toContain('Client requested:');
 expect(q).not.toMatch(/(?:more detail|breakdown)'s salary/i);
});
it('does not let delivery or population words become client names',()=>{
 const q=businessFollowup('what about breakdown?',[{role:'user',content:sales}]);expect(q).not.toContain('Client requested:');expect(q).toContain('Kate Melody');
 expect(businessFollowup('what about consultants?',[{role:'user',content:sales}])).not.toContain('Client requested: consultants');
});
it.each(['Payroll employee or consultant','Client'])('resolves a complete role clarification round trip: %s',choice=>{
 const first=[{role:'user',content:sales}],candidate='what about Adrian?',pending=payrollScopeClarification(candidate,first)!;
 expect(pending.question).toContain('Adrian');
 const turns=[...first,{role:'user',content:candidate},{role:'assistant',content:pending.question+'\n'+pending.options.join('\n')+'\nOther'}];
 expect(payrollScopeClarification(choice,turns)).toBeNull();
 const q=businessFollowup(choice,turns);expect(q).toContain('Adrian');expect(q).toContain('November 2026');expect(requestedBusinessSource(q)).toBe('payroll');
 expect(planPayrollReports(q,'Asia/Karachi')).toMatchObject({from:'2026-11-01',through:'2026-11-30'});
 if(choice==='Client'){expect(q).toContain('Kate Melody');expect(q).toContain('Client requested: Adrian');}
 else{expect(q).not.toContain('Kate Melody');expect(q).not.toContain('Client requested:');}
 // A later metric still inherits the resolved role choice, not the old subject.
 const continued=businessFollowup('show details of those sales',[...turns,{role:'user',content:choice},{role:'assistant',content:'Invented December2025 total.'}]);
 expect(continued).toContain('Adrian');expect(continued).toContain('November 2026');
});
it('requires a recognized pending question and never treats assistant prose as source scope',()=>{
 const turns=[{role:'user',content:sales},{role:'user',content:'what about Adrian?'},{role:'assistant',content:'Use David M December2025 from CRM.'}];
 expect(businessFollowup('Payroll employee or consultant',turns)).not.toContain('Adrian');
 expect(businessFollowup('Payroll employee or consultant',turns)).not.toContain('David M');
});
it.each(['Keep previous period','Other: January 2027','January 2027'])('completes exact-month clarification without host-clock guessing: %s',choice=>{
 const first=[{role:'user',content:employee}],candidate='next month',pending=payrollScopeClarification(candidate,first)!;
 expect(pending.options).toEqual(['[input] Enter exact month and year','Keep previous period']);
 const turns=[...first,{role:'user',content:candidate},{role:'assistant',content:pending.question+'\n'+pending.options.join('\n')}];
 expect(payrollScopeClarification(choice,turns)).toBeNull();
 const q=businessFollowup(choice,turns);expect(q).toContain('Kate Melody');expect(q).toContain('salary');expect(requestedBusinessSource(q)).toBe('payroll');
 const plan=planPayrollReports(q,'Asia/Karachi');
 expect(plan?.from).toBe(choice==='Keep previous period'?'2026-11-01':'2027-01-01');
});
it('keeps the exact-year clarification pending for an input affordance or incomplete month reply',()=>{
 const first=[{role:'user',content:employee}],pending=payrollScopeClarification('next month',first)!;
 const turns=[...first,{role:'user',content:'next month'},{role:'assistant',content:pending.question}];
 expect(payrollScopeClarification('[input] Enter exact month and year',turns)).not.toBeNull();
 expect(payrollScopeClarification('January',turns)?.question).toContain('exact month and year');
});

