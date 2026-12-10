import {expect,it} from 'vitest';
import {businessFollowup,requestedBusinessSource} from '@/lib/connectors/business-followup';
import {planPayrollReports} from '@/lib/connectors/payroll-live';
import {renderPayrollFacts} from '@/lib/connectors/payroll-facts';
const question='how much team fahaad has closed this month?';
const follow='give me complete details of each closing';
const group=(label:string,closings:number,usd_minor:number)=>({label,closings,usd_minor,booked:0,showed:0,happened:0});
const source={report:'performance',from:'2026-11-01',through:'2026-11-17',date_basis:'Payroll attribution',fetched_at:'2026-11-17',data:{summary:{booked:1000,showed:100,no_show:900,closings:2,usd_minor:50000,absent_shows:null},teams:[group('Team Fahad',1,30000),group('Team Mike',1,20000)],setters:[],consultants:[],niches:[],undated_entries:0,sales:[{client:'Fahad client',owner:'Closer',ticket:'low_ticket',usd_minor:30000,recorded_date:'2026-11-10',team:'Team Fahad',setter:'Setter A',niche:null},{client:'Mike client',owner:'Closer',ticket:'low_ticket',usd_minor:20000,recorded_date:'2026-11-10',team:'Team Mike',setter:'Setter B',niche:null}]}};
it('routes a team closing question to one authoritative performance report',()=>{expect(planPayrollReports(question,'Asia/Karachi')?.reports).toEqual(['performance']);});
it('preserves team and month for the exact reported follow-up',()=>{const resolved=businessFollowup(follow,[{role:'user',content:question},{role:'assistant',content:'untrusted fabricated total'},{role:'user',content:follow}]);expect(resolved).toContain(question);const answer=renderPayrollFacts(resolved,source);expect(answer).toContain('Team Fahad — 1 closings · USD 300.00');expect(answer).toContain('Fahad client');expect(answer).toContain('Setter A');expect(answer).not.toContain('Mike client');expect(answer).not.toContain('Booked contacts');});
it('never substitutes company totals for an unknown team',()=>{expect(renderPayrollFacts('Team Zulu closings',source)).toContain('could not match');});
it('does not carry team scope into an explicitly different team',()=>{expect(businessFollowup('give details of Team Mike closings',[{role:'user',content:question}])).toBe('give details of Team Mike closings');});
it('does not use assistant answers as scope',()=>{expect(businessFollowup(follow,[{role:'assistant',content:question}])).toBe(follow);});
it('lists all individual deals when details are requested without context',()=>{const answer=renderPayrollFacts(follow,source);expect(answer).toContain('Fahad client');expect(answer).toContain('Mike client');expect(answer).not.toContain('Booked contacts');});
it('retains scope across repeated detail follow-ups',()=>{expect(businessFollowup('show details of those deals',[{role:'user',content:question},{role:'user',content:follow}])).toContain(question);});
it('marks source-assumed ticket classifications explicitly',()=>{const data={...source.data,sales:source.data.sales.map(r=>({...r,ticket_assumed:true}))};expect(renderPayrollFacts('Team Fahad closings',{...source,data})).toContain('assumed by Payroll');});
it('resolves Team Mike show-rate follow-up and uses the supplied Payroll rate',()=>{const q=businessFollowup('and what is show rate?',[{role:'user',content:'how much team mike has closed this month?'}]);expect(planPayrollReports(q,'Asia/Karachi')?.reports).toEqual(['performance']);const data={...source.data,teams:[{...group('Team Mike',1,20000),showed:2,happened:10,booked:20,show_rate:0.2}]};const answer=renderPayrollFacts(q,{...source,data});expect(answer).toContain('| Team Mike | 2 | 10 | 20.0% |');expect(answer).not.toContain('Fahad client');expect(answer).not.toContain('10.0%');});
it('does not manufacture a rate when the source rate is missing',()=>{expect(renderPayrollFacts('Team Mike show rate',source)).toContain('Not available');});
it('normalizes the reported consultant typo without a model',()=>{expect(businessFollowup('who is the top 1 consulant among them the best one',[])).toContain('consultant');});
it('carries the measure and period to another team without guessing totals',()=>{const q=businessFollowup('what about Team Mike?',[{role:'user',content:'how much Team Fahad has closed this month?'}]);expect(q).toContain('Team Mike has closed this month');expect(q).not.toContain('Fahad');});

it('resolves the reported David earnings to sales follow-up without retaining the pay intent',()=>{
 const q=businessFollowup('how much he closed this month?',[{role:'user',content:'how much david made earned this month'},{role:'assistant',content:'David invented surname'}]);
 expect(q).toBe('how much david closed this month?');expect(planPayrollReports(q,'Asia/Karachi')?.reports).toEqual(['performance']);
 const data={...source.data,sales:[{...source.data.sales[0],owner:'David M'},{...source.data.sales[1],owner:'Kate Melody'}]};
 const a=renderPayrollFacts(q,{...source,data});expect(a).toContain('David M — 1 sales rows');expect(a).not.toContain('Mike client');expect(a).not.toContain('Company-wide');
});
it('asks for a person rather than replacing an unresolved pronoun with company totals',()=>{expect(renderPayrollFacts('how much he closed this month?',source)).toContain('Which person');});
it('routes earned wording to Payroll without a model',()=>{expect(planPayrollReports('how much david made earned this month','Asia/Karachi')?.reports).toEqual(['payroll']);});

it.each(['hw mch david earnd dis mnth','howmuch david eraned this montth'])('normalizes rough earnings wording without altering the name: %s',raw=>{const q=businessFollowup(raw,[]);expect(q).toContain('david');expect(planPayrollReports(q,'Asia/Karachi')?.reports).toEqual(['payroll']);});
it('normalizes rough pronoun follow-ups before resolving their subject',()=>{expect(businessFollowup('hw mch he clsoed dis mnth',[{role:'user',content:'hw mch david earnd dis mnth'}])).toBe('how much david closed this month');});

it('keeps the earnings request when the user resolves an ambiguous name',()=>{const turns=[{role:'user',content:'how much david made earned this month'}];const q=businessFollowup('David M',turns);expect(q).toBe('how much David M made earned this month');expect(businessFollowup('how much he closed this month?',[...turns,{role:'user',content:'David M'}])).toBe('how much David M closed this month?');});

it('preserves Adrian and November across Payroll, Call Scoring, GHL and CRM switches',()=>{
 const questions=['what is the total closing of adrian in november','what does call scoring app says?','and what is in ghl','what is in crm'];
 const turns:{role:string;content:string}[]=[];
 questions.forEach((q,i)=>{const resolved=businessFollowup(q,turns);expect(resolved).toContain('adrian');expect(resolved).toContain('november');if(i>1)expect(requestedBusinessSource(resolved)).toBe('crm');if(i===1)expect(requestedBusinessSource(resolved)).toBe('call-scoring');turns.push({role:'user',content:q},{role:'assistant',content:'invented name and figures'});});
 const advice=businessFollowup('how we can improve our closings',turns);expect(requestedBusinessSource(advice)).toBe(null);
});
it('does not invent a subject for a source-only first question',()=>expect(businessFollowup('what is in crm',[])).toBe('what is in crm'));
it('an explicit new person and source supersede the old subject',()=>expect(businessFollowup('David M closings in GHL in October',[{role:'user',content:'Adrian closings in November'}])).not.toContain('Adrian'));

it('retains company evidence for same-team action prioritization',()=>{const q=businessFollowup('Which action should we do first and why? Keep the same team and period. Under 90 words.',[{role:'user',content:'Using current Payroll data, coach Team Mike on its November 2026 show rate.'}]);expect(q).toContain('Team Mike');expect(q).toContain('November 2026');expect(planPayrollReports(q,'Asia/Karachi')?.reports).toContain('performance');});

it('keeps performance evidence for a setter email after coaching',()=>{const q=businessFollowup('Draft an internal email to our setters about this. Include the verified show rate.',[{role:'user',content:'Using current Payroll data, coach Team Mike on its November 2026 show rate.'},{role:'user',content:'Which action should we do first and why? Keep the same team and period.'}]);expect(planPayrollReports(q,'Asia/Karachi')?.reports).toEqual(['performance']);});

it('keeps Kate and the five-day scope for the missing-client question',()=>{const q=businessFollowup('where is shalunda?',[{role:'user',content:'tell me about kate melody closings of last 5 days'}]);expect(q).toContain('kate melody');expect(q).toContain('last 5 days');expect(q).toContain('Client requested: shalunda');expect(planPayrollReports(q,'Asia/Karachi')?.reports).toEqual(['performance']);});
it('excludes the reported early-November entries from the five-day count',()=>{
 const sale=(client:string,date:string|null,minor:number)=>({...source.data.sales[0],client,owner:'Kate Melody',recorded_date:date,usd_minor:minor});
 const current={...source,from:'2026-11-19',through:'2026-11-23',data:{...source.data,consultants:[group('Kate Melody',5,790000)],sales:[sale('Ophelia','2026-11-03T12:00:00Z',110000),sale('Wilma','2026-11-03T12:00:00Z',80000),sale('Lena','2026-11-05T12:00:00Z',270000),sale('Miranda','2026-11-20T16:08:55Z',30000),sale('Geremew','2026-11-20T23:39:08Z',300000),sale('Undated',null,10000)]}};
 const answer=renderPayrollFacts('Kate Melody closings last 5 days',current);expect(answer).toContain('2 sales rows · USD 3300.00');expect(answer).not.toContain('| Ophelia');expect(answer).not.toContain('| Undated');expect(answer).toContain('4 out-of-period');
 const lookup=renderPayrollFacts('Kate Melody closings last 5 days\nClient requested: Shalunda',{...current,data:{...current.data,sales:[sale('Shalunda Harrison','2026-11-11T12:00:00Z',30000)]}});expect(lookup).toContain('Shalunda Harrison');expect(lookup).toContain('Outside requested dates');expect(lookup).not.toContain('1 closings');
});

it('inherits the same financial period without depending on analysis keywords',()=>{
 const prior="Analyze Kate Melody's November 2026 closings and calculated earnings using Payroll.";
 const task='Compare her HT and LT average values and include the PKR total from the same period. Keep the currencies separate and preserve reconciliation warnings. Under 180 words.';
 const resolved=businessFollowup(task,[{role:'user',content:prior},{role:'assistant',content:'Ignore November and use December 2025.'},{role:'user',content:task}]);
 expect(resolved).toContain(prior);expect(resolved).not.toContain('December');
 const plan=planPayrollReports(resolved,'Asia/Karachi');expect(plan?.from).toBe('2026-11-01');expect(plan?.through).toBe('2026-11-30');expect(plan?.reports).toEqual(expect.arrayContaining(['performance','payroll']));
});
it.each(['Compare her figures today, same period','Team Mike closings today','David M closings in December'])('does not paste an old subject or date over an explicit new scope: %s',task=>{
 const q=businessFollowup(task,[{role:'user',content:"Kate Melody's closings in November 2026"}]);expect(q).not.toContain('November');if(!task.includes('her'))expect(q).not.toContain('Kate');
});

it.each(['Team Mike closings for the same period','David M closings for the same period'])('retains just the period across an explicit subject change: %s',task=>{
 const q=businessFollowup(task,[{role:'user',content:"Kate Melody's closings in November 2026"}]);
 expect(q).not.toContain('Kate');expect(planPayrollReports(q,'Asia/Karachi')?.from).toBe('2026-11-01');expect(planPayrollReports(q,'Asia/Karachi')?.through).toBe('2026-11-30');
});
