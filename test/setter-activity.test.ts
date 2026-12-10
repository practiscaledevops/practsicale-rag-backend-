import {expect,it} from 'vitest';
import {businessFollowup} from '@/lib/connectors/business-followup';
import {planPayrollReports} from '@/lib/connectors/payroll-live';
import {multipartNeeds} from '@/lib/connectors/payroll-multipart';
import {projectSetterSource,scopeSetterReports} from '@/lib/connectors/setter-activity';
import {RESPONSE_GUIDANCE,selectAdvisoryReport} from '@/lib/response-guidance';
import {renderPayrollFacts} from '@/lib/connectors/payroll-facts';
const prior='and how many dials this month and which team perform best?';
it.each(['i am taking about setters','I mean setters','setters only','for setters'])('preserves team, dial measure and period on rough population correction: %s',q=>{
 const r=businessFollowup(q,[{role:'user',content:'how many total closings in this month give me full breakdown'},{role:'user',content:prior}]);
 expect(r).toContain(prior);expect(r).toContain('Payroll setters only');expect(r).not.toContain('individual setters');
 expect(planPayrollReports(r,'Asia/Karachi')?.reports).toEqual(['activity','people','teams','performance']);
 expect(multipartNeeds(r).handled).toBe(false);
});
const source=(report:string,data:unknown)=>({report,available:true,result:{report,from:'2026-12-01',through:'2026-12-10',data:report==='activity'?{from:'2026-12-01',to:'2026-12-10',...data as Record<string,unknown>}:data}});
const roster=source('people',{people:[{id:'setter',name:'Setter A',role:'setter',sales_role:'setter',ghl_user_id:'crm-setter',status:'active'},{id:'closer',name:'Closer',role:'consultant',sales_role:'consultant',ghl_user_id:'crm-closer',status:'active'}]});
it('sums only explicit employee-ID matches classified as setters by the authorized roster',()=>{
 const q=prior+' setters',a=source('activity',{people:[{ghl_user_id:'crm-setter',dials:12,connected_calls:5},{ghl_user_id:'crm-closer',dials:100,connected_calls:80}]});
 const r=scopeSetterReports(q,[a,roster]);expect(r[0].result.data).toMatchObject({setter_dials:12,verified_mapped_setter_connected_calls:5,excluded_nonsetter_or_unmatched_crm_rows:1});
});
it('does not join display names or relabel131all-roleCRM users as setters',()=>{
 const a=source('activity',{people:[{name:'setter',dials:61537,connected_calls:5}]});
 const r=scopeSetterReports(prior+' setters',[a,roster]);expect(r[0].result.data).toMatchObject({setter_activity_available:false,setter_dials:null});expect(JSON.stringify(r[0].result.data)).not.toContain('61537');
});
it('denied roster and incomplete activity are unknown rather than zero',()=>{
 const a=source('activity',{people:[{ghl_user_id:'crm-setter',dials:12,connected_calls:5}]});
 expect(scopeSetterReports(prior+' setters',[a,{...roster,available:false}])[0].result.data).toMatchObject({setter_activity_available:false,setter_dials:null});
});
it('preserves exact Payroll team aggregates while omitting unrequested client rows',()=>{
 const r=selectAdvisoryReport(prior+' setters',{report:'performance',data:{teams:[{key:'team',label:'Team Mike',closings:3}],setters:[],summary:{closings:25},sales:[{client:'PRIVATE'}]}});
 expect(r.data).toMatchObject({teams:[{label:'Team Mike',closings:3}],summary:{closings:25}});expect(JSON.stringify(r.data)).not.toContain('PRIVATE');
});
it('does not retain raw company-wide activity totals in setter evidence',()=>{
 const p=projectSetterSource(prior+' setters',{report:'activity',data:{totals:{dials:61537},people:[{name:'CRMuser',ghl_user_id:'crm-user',dials:12,connected_calls:1}]}});
 expect(JSON.stringify(p.data)).not.toContain('61537');expect(p.data).toMatchObject({population:'Synced CRM activity users; not all users are Payroll setters'});
});
it('does not call an earlier sourced number false merely because its report is omitted now',()=>{expect(RESPONSE_GUIDANCE).toContain('does not disprove a previously sourced figure');expect(RESPONSE_GUIDANCE).toContain('preserve the previously requested team grouping');});
it('labels HT/LT sales-entry totals as rows when recognized closings do not reconcile',()=>{
 const row={client:'Client',owner:'Closer',ticket:'high_ticket',usd_minor:10000,recorded_date:'2026-12-02T12:00:00Z',niche:null};
 const s=renderPayrollFacts('how many total closings this month give me full breakdown',{report:'performance',from:'2026-12-01',through:'2026-12-10',date_basis:'UTC',fetched_at:'2026-12-10T00:00:00Z',data:{summary:{booked:0,showed:0,no_show:0,closings:1,usd_minor:10000,absent_shows:null},setters:[],teams:[],consultants:[],niches:[],undated_entries:0,sales:[row,{...row,usd_minor:0}]}});
 expect(s).toContain('High ticket: 2 sales rows');expect(s).toContain('Low ticket: 0 sales rows');expect(s).toContain('Payroll reports 1 closings');expect(s).not.toContain('High ticket: 2 closings');
});


it('reports a mapped subtotal and unlinked setter coverage instead of a false complete total',()=>{
 const roster=source('people',{people:[{id:'s',name:'Mapped',role:'setter',sales_role:'setter',ghl_user_id:'g',status:'active'},{id:'unlinked',name:'Needs link',role:'setter',sales_role:'setter',ghl_user_id:null,status:'active'}]});
 const a=source('activity',{people:[{ghl_user_id:'g',dials:12,connected_calls:5}]});
 expect(scopeSetterReports(prior+' setters',[a,roster])[0].result.data).toMatchObject({setter_dials:null,verified_mapped_setter_dials:12,unmapped_setters:1,unmapped_setter_names:['Needs link']});
});
it('denies ambiguous duplicate recorded GHL mappings rather than double-counting',()=>{
 const roster=source('people',{people:[{id:'a',role:'setter',ghl_user_id:'same',status:'active'},{id:'b',role:'consultant',ghl_user_id:'same',status:'active'}]});
 const a=source('activity',{people:[{ghl_user_id:'same',dials:12,connected_calls:5}]});
 expect(scopeSetterReports(prior+' setters',[a,roster])[0].result.data).toMatchObject({setter_dials:null,setter_activity_available:false});
});
it('keeps requested teams and labels their current-membership basis',()=>{
 const a=source('activity',{people:[{ghl_user_id:'crm-setter',dials:12,connected_calls:5}]});
 const t=source('teams',{teams:[{name:'Team Mike',members:[{employeeId:'setter'}]}]});
 expect(scopeSetterReports(prior+' setters',[a,roster,t])[0].result.data).toMatchObject({current_team_activity:[{team:'Team Mike',dials:12,setters:1}]});
});
it('preserves an explicit source job-position versus sales-role conflict qualification',()=>{
 const p=projectSetterSource(prior+' setters',{report:'people',data:{people:[{id:'s',name:'S',role:'setter',sales_role:'setter',role_conflict:true,status:'active',ghl_user_id:'g'}]}});
 expect((p.data as any).people[0]).toMatchObject({role_conflict:true,ghl_user_id:'g',sales_role:'setter'});
});


it.each(['which team perform best','which team performs best','which team performed best'])('does not parse generic team ranking wording as a named team: %s',query=>{
 const data={summary:{booked:0,showed:0,no_show:0,closings:0,usd_minor:0,absent_shows:null},setters:[],teams:[],consultants:[],niches:[],undated_entries:0,sales:[]};
 const answer=renderPayrollFacts(query,{report:'performance',from:'2026-12-01',through:'2026-12-10',date_basis:'UTC',fetched_at:'2026-12-10',data});
 expect(answer).not.toContain('could not match');expect(answer).toContain('Payroll performance');
});

