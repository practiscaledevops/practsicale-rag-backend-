
import {it,expect} from 'vitest';import {planPayrollReports} from '@/lib/connectors/payroll-live';
const prior="Analyze Kate Melody's November 2026 closings and calculated earnings using Payroll.";
it('uses the current average task while retaining the earlier person and reporting month',()=>{
 const p=planPayrollReports(prior+'\nFollow-up requested: Compare her HT and LT average deal values from the same period. Show the arithmetic and explain what this tells us about skill.','Asia/Karachi');
 expect(p?.reports).toEqual(['performance']);expect(p?.from).toBe('2026-11-01');expect(p?.through).toBe('2026-11-30');
});
it('keeps requested earnings and prior facts for a rewrite or a combined metric question',()=>{
 expect(planPayrollReports(prior+'\nFollow-up requested: Rewrite that as a supportive message.','Asia/Karachi')?.reports).toContain('payroll');
 expect(planPayrollReports(prior+'\nFollow-up requested: Compare her HT and LT average values and earnings.','Asia/Karachi')?.reports).toContain('payroll');
 expect(planPayrollReports(prior,'Asia/Karachi')?.reports).toEqual(expect.arrayContaining(['payroll','performance']));
});

it('preserves requested currency and rough earnings wording when narrowing an average follow-up',()=>{
 for(const task of ['Compare her HT and LT average values and include the PKR total.','Compare her HT and LT average values and her earnned amount.']){
  expect(planPayrollReports(prior+'\nFollow-up requested: '+task,'Asia/Karachi')?.reports).toContain('payroll');
 }
});
