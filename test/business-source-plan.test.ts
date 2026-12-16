import {describe,it,expect} from 'vitest';
import {planBusinessSources} from '@/lib/connectors/business-source-plan';
import {comparisonExplanation,resolvePayrollScoringComparison,readPayrollScoringComparison} from '@/lib/connectors/payroll-scoring-comparison';
const turn=(content:string)=>[{role:'user',content,createdAt:'2026-11-18T21:41:00Z'}];
describe('typed positive business source planning',()=>{
 const report='## HT/LT comparison · 2026-12-01 to 2026-12-16\n\n| Sales Payroll | Call Scoring · tagged calls |\n| Combined HT + LT | 3 | 2 | -1 |';
 const explain=(question:string,body=report)=>comparisonExplanation([...turn('Compare Payroll and Call Scoring this month'),{role:'assistant',content:body},...turn(question)]);
 it('does not invent a difference for a partial report, new task, other thread or changed filter',()=>{
   expect(explain('Why are they different?',report.replace('3 |','Unavailable |'))).toBeNull();
   expect(explain('Why are they different? Show the clients.')).toBeNull();
   expect(explain('Why the difference for Adrian?')).toBeNull();
   expect(explain('Compare them last month')).toBeNull();
   expect(comparisonExplanation(turn('Explain this gap'))).toBeNull();
   expect(explain('Why are they different?')).toContain('all statuses');
 });
 it('retains both requested sources without giving either source priority',()=>{expect(planBusinessSources('Compare Sales Payroll and Scoring call counts in November 2026')).toMatchObject({kind:'multiple',sources:['payroll','call-scoring'],payrollScoring:true});});
 it.each(['Show Payroll salaries in November 2026','Show Call Scoring calls in November 2026'])('keeps a single source for %s',q=>expect(planBusinessSources(q).kind).toBe('single'));
 it('does not nominate excluded sources or public-script redactions',()=>{expect(planBusinessSources("Use Call Scoring. Do not use Payroll.").sources).toEqual(['call-scoring']);expect(planBusinessSources('Write from these calls. Keep employee data out of the script.').sources).toEqual([]);});
 it('respects a latest explicit source switch',()=>expect(planBusinessSources('Compare Payroll and Call Scoring.\nSource requested: Payroll').sources).toEqual(['payroll']));
 it.each(['Compare Payroll and Scoring call counts in November 2026','Show totals from both Sales Payroll and Call Scoring for November 2026'])('executes supported implicit-both-ticket comparison: %s',q=>expect(resolvePayrollScoringComparison(turn(q),'Asia/Karachi')).toEqual({from:'2026-11-01',through:'2026-11-19',closedOnly:false}));
 it.each(['Compare revenue from Payroll and Call Scoring in November 2026','Use Payroll and Call Scoring to recommend coaching','Compare HT calls from Payroll and Call Scoring in November 2026','Compare last10 calls from Payroll and Call Scoring in November 2026','Compare Payroll, Call Scoring and CRM totals in November 2026','Compare home-care calls from Payroll and Call Scoring in November 2026'])('clarifies unsupported scope without silently selecting one source: %s',q=>expect(resolvePayrollScoringComparison(turn(q),'Asia/Karachi')).toHaveProperty('clarification'));
 it('does not let a negated Payroll source trigger comparison',()=>expect(resolvePayrollScoringComparison(turn('Compare HT and LT Call Scoring counts in November 2026. Do not use Payroll.'),'Asia/Karachi')).toBeNull());
 it('preserves source count definitions and never joins similarly named records',async()=>{const answer=await readPayrollScoringComparison({from:'2026-11-01',through:'2026-11-30',closedOnly:false},'UTC',{signal:new AbortController().signal,payroll:async()=>({sales:[{ticket:'high_ticket',recorded_date:null}]}),scoring:async()=>({complete:true,rows:[{outcome:'Not Closed',closingType:'High Ticket'},{outcome:'Closed',closingType:'High Ticket'}]})});expect(answer).toContain('multiple calls can relate to one deal');expect(answer).toContain('record counts');expect(answer).toContain('| Combined HT + LT | 1 | 2 | +1 |');});
});
