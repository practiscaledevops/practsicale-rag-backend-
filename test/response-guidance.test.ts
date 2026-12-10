import {it,expect} from 'vitest';
import {needsSynthesis,payrollAggregateOnly,selectAdvisoryReport,requestedAnswerTokenLimit} from '@/lib/response-guidance';
import {businessFollowup} from '@/lib/connectors/business-followup';
import {planPayrollReports} from '@/lib/connectors/payroll-live';
it.each(['Analyze Team Mike show rate','Draft an email for our setters','Coach our consultants','Explain the top consultant ranking','Recommend a plan for HT closings','Rewrite this for LinkedIn','How can we improve this?','Give next steps for attendance','Compare Payroll and GHL and recommend actions','Analyze appointments in the last hour'])('routes synthesis: %s',q=>expect(needsSynthesis(q)).toBe(true));
it.each(['How much Team Mike closed this month?','Top 10 setters and their leaders','Appointments in the last hour','Compare Payroll vs GHL closings','What is Team Mike show rate?'])('keeps exact reporting: %s',q=>expect(needsSynthesis(q)).toBe(false));
it('carries team and period into coaching and its subsequent writing request',()=>{
 const turns=[{role:'user',content:'Team Mike show rate in November 2026'},{role:'assistant',content:'Team Fahad has 999 shows'},{role:'user',content:'How can we improve this?'}];
 const q=businessFollowup('Draft an email to our setters about this',turns);
 expect(q).toContain('Team Mike');expect(q).toContain('November 2026');expect(q).not.toContain('999');expect(needsSynthesis(q)).toBe(true);
 expect(planPayrollReports(q,'Asia/Karachi')?.reports).toContain('performance');
});
it('explicit new scope wins',()=>expect(businessFollowup('Analyze Team Fahad today',[{role:'user',content:'Team Mike show rate last month'}])).not.toContain('Mike'));
it('does not treat an earlier advisory request as the current task',()=>expect(needsSynthesis('Coach Team Mike\nFollow-up requested: give details of each closing')).toBe(false));

it.each(['Analyze Team Mike show rate','Coach our setters using Payroll','Draft an internal email about Team Mike appointments'])('does not expand all transcripts for %s',q=>expect(payrollAggregateOnly(q)).toBe(true));
it.each(['Analyze Team Mike calls','Coach our setters using these transcripts','Review scorecards and Payroll'])('retains explicit call depth for %s',q=>expect(payrollAggregateOnly(q)).toBe(false));

it('selects a whole team aggregate without disguising omitted records as zero',()=>{
 const input={report:'performance',data:{teams:[{label:'Team Mike',showed:70,happened:415},{label:'Team Fahad',showed:55}],sales:[{client:'private'}]}};
 const out=selectAdvisoryReport('Coach Team Mike on show rate',input);
 expect(out.data.teams).toEqual([input.data.teams[0]]);expect(JSON.stringify(out)).not.toContain('private');expect(JSON.stringify(out)).toContain('not supplied');expect(JSON.stringify(out)).toContain('not all scheduled bookings');
 expect(selectAdvisoryReport('Compare Team Mike and Team Fahad',input).data.teams).toEqual(input.data.teams);
});

it('budgets explicitly brief drafts without shrinking long or unspecified requests',()=>{expect(requestedAnswerTokenLimit('Keep it within 140 words',4096)).toBe(816);expect(requestedAnswerTokenLimit('Under 120 words',256)).toBe(256);expect(requestedAnswerTokenLimit('Write a full training',8000)).toBe(8000);});

it.each(['can we build any offer to consultants','how we can improve our closings','design an incentive for consultants','create a training for our setters','develop a sales playbook'])('does not substitute statistics for design or coaching: %s',q=>expect(needsSynthesis(q)).toBe(true));

it('scopes a factual currency follow-up to the entire named payslip without loading other employees',()=>{
 const input={report:'payroll',data:{bill:{people:[{name:'Kate Melody',minor:69720000},{name:'Other Person',minor:999}],composition_reconciles:false,run_status:'locked'}}};
 const out=selectAdvisoryReport("Kate Melody's November earnings using Payroll.\nFollow-up requested: Compare her HT and LT average values and include PKR from the same period.",input);
 expect(out.data.bill.people).toEqual([input.data.bill.people[0]]);expect(out.data.bill.composition_reconciles).toBe(false);expect(JSON.stringify(out)).not.toContain('Other Person');
});

it('supplies exact server row arithmetic separately from reported closing aggregates',()=>{const input={report:'performance',data:{consultants:[{label:'Kate Melody',closings:11,usd_minor:2200000}],sales:[{owner:'Kate Melody',ticket:'low_ticket',usd_minor:12345},{owner:'Kate Melody',ticket:'high_ticket',usd_minor:67890}]}};const out=selectAdvisoryReport('Analyze Kate Melody closings',input);expect((out.data as any).server_calculated_sales_totals).toEqual({person:'Kate Melody',rows:2,high_ticket_rows:1,low_ticket_rows:1,total_minor:80235,low_ticket_minor:12345,high_ticket_minor:67890});expect((out.data as any).consultants[0].usd_minor).toBe(2200000);});

it('uses the same whole-answer word ceiling for compact follow-ups while keeping full room for per-item briefs',()=>{expect(requestedAnswerTokenLimit('Under180words',4096)).toBe(972);expect(requestedAnswerTokenLimit('Write ten scripts, each under500words',12000)).toBe(12000);expect(requestedAnswerTokenLimit('Under180words. Follow-up requested: At most80words.',4096)).toBe(576);});
