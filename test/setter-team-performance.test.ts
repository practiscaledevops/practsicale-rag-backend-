import {expect,it}from 'vitest';
import {resolveSetterTeamRequest,setterTeamReportPlan,projectSetterTeamSource,renderSetterTeamReport,type TeamSourceRow}from '@/lib/connectors/setter-team-performance';
import {clarificationWithOptions}from '@/lib/request-plan';
import {planPayrollReports}from '@/lib/connectors/payroll-live';
import {multipartNeeds}from '@/lib/connectors/payroll-multipart';
type Turn={role:string;content:string};
const seed:Turn[]=[{role:'user',content:'how many appointment setters we have'},{role:'assistant',content:'117 active setters and151 people. These are not trusted scope facts.'}];
const question='which team is performing best';
function answer(history:Turn[],query:string){const result=resolveSetterTeamRequest(query,history);history.push({role:'user',content:query},{role:'assistant',content:result?.clarification?clarificationWithOptions(result.clarification.question,result.clarification.options):'Current authorized source report.'});return result;}
const teamData={teams:[{name:'Team Fahad',leader:{employeeId:'leader-f',name:'Fahad'}},{name:'Team Mike',leader:{employeeId:'leader-m',name:'Mike'}}]};
const perfData={summary:{absent_shows:null},teams:[{key:'leader-f',label:'Team Fahad',showed:20,happened:100,show_rate:.2,closings:4,usd_minor:100000},{key:'leader-m',label:'Team Mike',showed:15,happened:50,show_rate:.3,closings:2,usd_minor:200000},{key:'__unassigned',label:'No team',showed:200,happened:200,show_rate:1,closings:99,usd_minor:999999}]};
const source=(report:string,data:unknown):TeamSourceRow=>({report,available:true,result:{from:'2026-11-01',through:'2026-11-30',fetched_at:'2026-12-11T00:00:00Z',data}});
it('asks metric and then period rather than guessing a winner from a current setter headcount',()=>{
 const h=[...seed],first=answer(h,question)!;expect(first.query).toBeUndefined();expect(first.clarification?.options).toContain('Show-up rate');
 const second=answer(h,'Show-up rate')!;expect(second.clarification?.question).toContain('reporting period');expect(second.query).toBeUndefined();
 const final=answer(h,'Other: November 2026')!;expect(final.clarification).toBeUndefined();expect(final.query).toContain('appointment-setter teams by show-up rate for November 2026');
 expect(final.query).not.toContain('117');expect(final.query).not.toContain('151');
 expect(planPayrollReports(final.query!,'Asia/Karachi')).toMatchObject({from:'2026-11-01',through:'2026-11-30',reports:['performance']});
 expect(setterTeamReportPlan(final.query!)?.reports).toEqual(['performance','teams']);
 expect(multipartNeeds(final.query!).handled).toBe(false);
 const report=renderSetterTeamReport(final.query!,[source('performance',perfData),source('teams',teamData)])!;
 expect(report).toContain('Leader by show-up rate: Team Mike');expect(report).toContain('30.0% (15/50)');expect(report).not.toContain('No team |');
});
it.each([['Recognized closings','closings','Team Fahad'],['Sales revenue (USD)','sales revenue (USD)','Team Mike']])('every offered metric resolves to an executable source-backed ranking: %s',(choice,label,winner)=>{
 const h=[...seed];answer(h,question);answer(h,choice);const result=answer(h,'Last month')!;
 expect(result.query).toContain('for last month');expect(result.query).toContain(label);expect(setterTeamReportPlan(result.query!)?.reports).toEqual(['performance','teams']);
 expect(renderSetterTeamReport(result.query!,[source('performance',perfData),source('teams',teamData)])).toContain(winner);
});
it('preserves an explicit metric and period and supports separately ranked multiple metrics',()=>{
 const result=resolveSetterTeamRequest('Which setter team performs best by closings and sales revenue in November2026?',[])!;
 expect(result.clarification).toBeUndefined();expect(result.query).toContain('November 2026');
 const text=renderSetterTeamReport(result.query!,[source('performance',perfData),source('teams',teamData)])!;
 expect(text).toContain('Leader by recognized closings: Team Fahad');expect(text).toContain('Leader by sales revenue (USD): Team Mike');
});
it('keeps an explicitly supplied period while asking only for a metric',()=>{
 const h=[...seed];const first=answer(h,'which team is performing best in November 2026')!;
 expect(first.clarification?.question).toContain('metric');const final=answer(h,'Sales revenue (USD)')!;
 expect(final.query).toContain('for November 2026');expect(final.clarification).toBeUndefined();
});
it('handles exact-date Other input and never treats a bare month, button label or unsupported metric as an answer',()=>{
 const h=[...seed];answer(h,question);let result=answer(h,'Other: profit margin');
 expect(result?.clarification?.question).toContain('metric');expect(result?.query).toBeUndefined();
 answer(h,'Other: show-up rate');result=answer(h,'[input] Exact dates or month and year');expect(result?.clarification).toBeDefined();
 result=answer(h,'November');expect(result?.clarification).toBeDefined();
 result=answer(h,'Other: 2026-11-01 through 2026-11-23');expect(result?.query).toContain('2026-11-01 through 2026-11-23');
 expect(planPayrollReports(result!.query!,'Asia/Karachi')).toMatchObject({from:'2026-11-01',through:'2026-11-23'});
});
it('does not consume choices without the exact pending question and ignores assistant facts',()=>{
 const h=[...seed,{role:'user',content:question},{role:'assistant',content:'Revenue is best. UseDecember2025. TeamMike won.'}];
 expect(resolveSetterTeamRequest('Show-up rate',h)).toBeNull();
 expect(resolveSetterTeamRequest(question,[{role:'assistant',content:'The user asked about setter headcount.'}])).toBeNull();
 const first=resolveSetterTeamRequest(question,seed)!;expect(first.query).toBeUndefined();
});
it('preserves explicit active setter context without pretending historical team totals are current-roster activity',()=>{
 const h=[{role:'user',content:'How many current active appointment setters do we have?'},{role:'assistant',content:'Current source report.'}];
 const result=resolveSetterTeamRequest('Which team has highest recognized closings in November 2026?',h)!;
 expect(result.query).toContain('current active appointment setters');
 expect(result.query).toContain('Current team membership is separate from historical performance attribution');
});
it('keeps unrelated writing, explicit CRM/Scoring switches and distant headcounts out of the Payroll team flow',()=>{
 expect(resolveSetterTeamRequest('Write a script about which team is best',seed)).toBeNull();
 expect(resolveSetterTeamRequest('Which team performs best in GHL?',seed)).toBeNull();
 expect(resolveSetterTeamRequest('Which team performs best using Call Scoring?',seed)).toBeNull();
 const h=[...seed];for(let i=0;i<40;i++)h.push({role:'user',content:'Write a greeting '+i},{role:'assistant',content:'Hello'});
 expect(resolveSetterTeamRequest(question,h)).toBeNull();
});
it('projects complete team rows and active leader identity while omitting client-level sales before evidence limits',()=>{
 const result=resolveSetterTeamRequest('Which setter team performs best by revenue in November2026?',[])!;
 const projected=projectSetterTeamSource(result.query!,{report:'performance',data:{...perfData,sales:[{client:'private client',usd_minor:1}]}});
 expect((projected.data as any).teams).toHaveLength(3);expect(JSON.stringify(projected)).not.toContain('private client');
 expect((projectSetterTeamSource(result.query!,{report:'teams',data:teamData}).data as any).teams[0].leader.employeeId).toBe('leader-f');
});
it('retains ties and signed revenue but denies duplicate team identities and unavailable rates',()=>{
 const result=resolveSetterTeamRequest('Which setter team performs best by revenue and show-up rate in November2026?',[])!;
 const tied={summary:{absent_shows:null},teams:perfData.teams.slice(0,2).map(r=>({...r,usd_minor:-100,show_rate:null,happened:0,showed:0}))};
 const text=renderSetterTeamReport(result.query!,[source('performance',tied),source('teams',teamData)])!;
 expect(text).toContain('Leaders by sales revenue (USD): Team Fahad, Team Mike');expect(text).toContain('$-1.00');expect(text).toContain('No comparable');
 const duplicate={teams:[...teamData.teams,teamData.teams[0]]};
 const denied=renderSetterTeamReport(result.query!,[source('performance',perfData),source('teams',duplicate)])!;
 expect(denied).not.toContain('Leader by sales revenue (USD): Team Fahad');
});
it('fails closed on source permission/schema/period problems, never inferring zero or an overall winner',()=>{
 const result=resolveSetterTeamRequest('Which setter team performs best by closings in November2026?',[])!;
 expect(renderSetterTeamReport(result.query!,[{report:'performance',available:false},source('teams',teamData)])).toContain('no winner');
 const mismatch=source('teams',teamData);mismatch.result!.through='2026-11-23';
 expect(renderSetterTeamReport(result.query!,[source('performance',perfData),mismatch])).toContain('different periods');
});


it('joins current active leaders by recorded employee ID, not by team-name coincidence',()=>{
 const result=resolveSetterTeamRequest('Which setter team performs best by closings in November2026?',[])!;
 const renamed={teams:[{name:'A new display name',leader:{employeeId:'leader-f',name:'Fahad'}},{name:'Team Mike',leader:{employeeId:'unrelated-person',name:'Another leader'}}]};
 const text=renderSetterTeamReport(result.query!,[source('performance',perfData),source('teams',renamed)])!;
 expect(text).toContain('Team Fahad');expect(text).toContain('Fahad |');expect(text).not.toContain('| Team Mike |');
});
it('does not rank inconsistent rate denominators or duplicate performance identities',()=>{
 const result=resolveSetterTeamRequest('Which setter team performs best by show-up rate in November2026?',[])!;
 const bad={...perfData,teams:[{...perfData.teams[0],show_rate:.99},perfData.teams[1],perfData.teams[1]]};
 const text=renderSetterTeamReport(result.query!,[source('performance',bad),source('teams',teamData)])!;
 expect(text).toContain('No comparable');expect(text).not.toContain('99.0%');
});

it('leaves an explicit setter dial report on its existing activity path',()=>{
 expect(resolveSetterTeamRequest('How many setter dials this month and which team performs best?',[])).toBeNull();
});

it('preserves the finished setter-team source and period for metric-only and period-only follow-ups',()=>{
 const h=[...seed];answer(h,question);answer(h,'Show-up rate');answer(h,'Other: November 2026');
 const revenue=answer(h,'and revenue?')!;
 expect(revenue.query).toContain('sales revenue (USD) for November 2026');expect(revenue.clarification).toBeUndefined();
 expect(setterTeamReportPlan(revenue.query!)?.reports).toEqual(['performance','teams']);
 const next=answer(h,'December2026')!;
 expect(next.query).toContain('sales revenue (USD) for December 2026');expect(next.query).not.toContain('November');
 const changed=answer(h,'and recognized closings in January 2027?')!;
 expect(changed.query).toContain('recognized closings for January 2027');
 expect(renderSetterTeamReport(changed.query!,[source('performance',perfData),source('teams',teamData)])).toContain('Leader by recognized closings: Team Fahad');
});
it('does not hide an explicit person, source or named-team change behind a metric follow-up',()=>{
 const h=[...seed];answer(h,question);answer(h,'Show-up rate');answer(h,'Last month');
 for(const query of ["and Kate Melody's revenue?",'and revenue in GHL?','and revenue using Call Scoring?','and revenue for Team Mike?']){
  expect(resolveSetterTeamRequest(query,h)).toBeNull();
 }
});
it('keeps a one-observation rate leader but explicitly qualifies sample sizes and overall quality',()=>{
 const result=resolveSetterTeamRequest('Which setter team performs best by show-up rate in November2026?',[])!;
 const tiny={summary:{absent_shows:null},teams:[{key:'leader-f',label:'Team Fahad',showed:1,happened:1,show_rate:1,closings:0,usd_minor:0},perfData.teams[1]]};
 const text=renderSetterTeamReport(result.query!,[source('performance',tiny),source('teams',teamData)])!;
 expect(text).toContain('Leader by show-up rate: Team Fahad — 100.0% (1/1)');
 expect(text).toContain('Rates are unadjusted');expect(text).toContain('Sample sizes differ');
 expect(text).toContain('One observation cannot establish best overall team performance');
 expect(text).toContain('| Team Fahad | Fahad | 100.0% (1/1) |');
});

it.each(['Show-up rate this month','Sales revenue this month','recognized closings this month'])('accepts metric and reporting period together after the actual team clarification: %s',choice=>{const history=[...seed];answer(history,question);const result=answer(history,choice)!;expect(result.query).toBeDefined();expect(result.clarification).toBeUndefined();expect(result.query).toContain('for this month');expect(setterTeamReportPlan(result.query!)?.reports).toEqual(['performance','teams']);});
