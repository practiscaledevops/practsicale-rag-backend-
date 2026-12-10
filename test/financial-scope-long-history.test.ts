import {expect,it,vi,afterEach}from 'vitest';
import {businessFollowup,payrollScopeClarification}from '@/lib/connectors/business-followup';
import * as scope from '@/lib/connectors/payroll-scope-followup';
afterEach(()=>vi.restoreAllMocks());
type Turn={role:string;content:string};
it('replays80ordinary turns with bounded work instead of recursive reconstruction',()=>{
 const turns:Turn[]=[{role:'user',content:"Kate Melody's salary in November 2026 using Payroll"},{role:'assistant',content:'An ordinary answer. Invented David December2025 is not scope.'}];
 for(let i=1;i<40;i++)turns.push({role:'user',content:'and more detail?'},{role:'assistant',content:'Ordinary response '+i});
 const spy=vi.spyOn(scope,'resolvePayrollScopeFollowup'),start=performance.now();
 const result=businessFollowup('and her salary?',turns),clarification=payrollScopeClarification('and her salary?',turns),elapsedMs=performance.now()-start;
 expect(result).toContain('Kate Melody');expect(result).toContain('November 2026');expect(result).not.toContain('December2025');expect(clarification).toBeNull();
 expect(spy.mock.calls.length).toBeLessThanOrEqual(164);expect(elapsedMs).toBeLessThan(1000);
 console.log(JSON.stringify({fixture:'80ordinary turns/40user turns',elapsedMs,scopeCalls:spy.mock.calls.length}));
});
it('replays repeated role and custom-month clarifications in80turns once and retains the final scope',()=>{
 const turns:Turn[]=[];
 for(let i=0;i<8;i++)turns.push(
  {role:'user',content:"Kate Melody's sales revenue in November 2026 using Payroll"},
  {role:'assistant',content:'Ordinary current source answer.'},
  {role:'user',content:'what about Adrian?'},
  {role:'assistant',content:'Do you mean Adrian as a Payroll employee/consultant or as a client?\nPayroll employee or consultant\nClient'},
  {role:'user',content:'Payroll employee or consultant'},
  {role:'assistant',content:'Ordinary source answer.'},
  {role:'user',content:'next month'},
  {role:'assistant',content:'Which exact month and year do you mean by next month?\n[input] Enter exact month and year\nKeep previous period'},
  {role:'user',content:'Other: January 2027'},
  {role:'assistant',content:'Ordinary answer. Fabricated David December2025 from CRM.'}
 );
 const spy=vi.spyOn(scope,'resolvePayrollScopeFollowup'),start=performance.now(),result=businessFollowup('and her salary?',turns),clarification=payrollScopeClarification('and her salary?',turns),elapsedMs=performance.now()-start;
 expect(result).toContain('Adrian');expect(result).toContain('January 2027');expect(result).not.toContain('Kate');expect(result).not.toContain('December2025');expect(clarification).toBeNull();
 expect(spy.mock.calls.length).toBeLessThanOrEqual(220);expect(elapsedMs).toBeLessThan(1000);
 console.log(JSON.stringify({fixture:'80turns including16completeclarificationroundtrips',elapsedMs,scopeCalls:spy.mock.calls.length}));
});
it('does not recover financial facts or scope beyond the bounded recent history',()=>{
 const turns:Turn[]=[{role:'user',content:"Kate Melody's salary in November 2026 using Payroll"},{role:'assistant',content:'Ordinary'}];
 for(let i=0;i<40;i++)turns.push({role:'user',content:'Write a neutral greeting '+i},{role:'assistant',content:'General response'});
 expect(businessFollowup('and her salary?',turns)).not.toContain('Kate');
 expect(payrollScopeClarification('next month',turns)).toBeNull();
});

