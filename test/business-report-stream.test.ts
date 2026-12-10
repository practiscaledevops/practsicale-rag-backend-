vi.mock('@/lib/chat-setup',()=>({loadChatSetup:async(orgId:string,tier?:string)=>{const {loadSettings}=await import('@/lib/settings');const {getActivePrompt}=await import('@/lib/prompts-db');const {getModel}=await import('@/lib/llm');const {resolveVerificationModel}=await import('@/lib/verification-model');const [{settings},groundingPrompt]=await Promise.all([loadSettings(orgId),getActivePrompt(orgId,'chat')]);const resolvedModel=await getModel(tier??settings.generation.defaultTier);return{settings,groundingPrompt,resolvedModel,resolvedVerifierModel:await resolveVerificationModel(resolvedModel.modelId,resolvedModel)};}}));
import {it,expect,vi} from 'vitest';
const m=vi.hoisted(()=>({access:vi.fn(),hour:vi.fn(),crm:vi.fn(),roster:vi.fn(),model:vi.fn(),advisory:vi.fn()}));
vi.mock('@/lib/auth/context',()=>({resolveContext:async()=>({orgId:'org',key:{id:crypto.randomUUID(),capabilities:['chat'],rate_limit_per_min:100,source_types:[],data_source_ids:[],collection_ids:[]}})}));
vi.mock('@/lib/connectors/payroll-report',()=>({payrollAccess:()=>true}));
vi.mock('@/lib/connectors/source-access',()=>({requireSourcePermission:m.access}));
vi.mock('@/lib/connectors/exact-report',()=>({reportingWindow:()=>({start:'2026-11-16T15:00:00Z',end:'2026-11-16T16:00:00Z'}),hourlyReport:m.hour}));
vi.mock('@/lib/llm',()=>({getModel:m.model}));
vi.mock('@/lib/connectors/crm-report',()=>({crmSalesReport:m.crm}));
vi.mock('@/lib/call-review',async orig=>({...await orig<typeof import('@/lib/call-review')>(),fetchCallsByFilter:m.roster}));
vi.mock('@/lib/connectors/advisory-reports',()=>({readAdvisoryReports:m.advisory}));
import {POST} from '@/app/api/v1/chat/route';
const request=()=>new Request('http://localhost/api/v1/chat',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({messages:[{role:'user',content:'Appointments from 20:00 to 21:00 on 2026-11-16'}],capabilities:['chat.knowledge','chat.call_review'],timeZone:'Asia/Karachi'})});
it('streams progress before the source finishes and never invokes a model',async()=>{
 let release!:(s:string)=>void;m.access.mockImplementationOnce(()=>new Promise<string>(r=>{release=r}));m.hour.mockResolvedValueOnce('13 appointments');
 const response=await POST(request());const reader=response.body!.getReader();const first=new TextDecoder().decode((await reader.read()).value);expect(first).toContain('Checking your access');release('verified@example.com');let rest='';for(;;){const r=await reader.read();if(r.done)break;rest+=new TextDecoder().decode(r.value);}expect(rest).toContain('13 appointments');expect(rest).toContain('Report complete');expect(m.model).not.toHaveBeenCalled();
});
it('finishes a failed source request with recoverable state and permits a clean retry',async()=>{
 m.access.mockResolvedValue('verified@example.com');m.hour.mockRejectedValueOnce(new DOMException('Timed out','TimeoutError'));
 const failed=await (await POST(request())).text();expect(failed).toContain('report_error');expect(failed).not.toContain('Report complete');expect(failed).toContain('no totals produced');
 m.hour.mockResolvedValueOnce('13 appointments');const retried=await (await POST(request())).text();expect(retried).toContain('13 appointments');expect(retried).not.toContain('report_error');expect(m.model).not.toHaveBeenCalled();
});

vi.mock('@/lib/ratelimit',()=>({checkRateLimit:async()=>({ok:true}),rateLimitHeaders:()=>({})}));

it('never finishes a null report as an empty loading response',async()=>{m.access.mockResolvedValue('verified@example.com');m.hour.mockResolvedValueOnce(null);const body=await(await POST(request())).text();expect(body).toContain('Report scope needs clarification');expect(body).toContain('No company-wide or zero total');expect(body).toContain('finishReason');});

it('routes the real source-switch chain to authorized CRM with Adrian and November and zero model setup',async()=>{
 m.crm.mockClear();m.access.mockResolvedValue('verified@example.com');m.crm.mockResolvedValue('verified owner report');
 const messages=['what is the total closing of adrian in november','what does call scoring app says?','and what is in ghl','what is in crm'].map(content=>({role:'user',content}));
 const req=()=>new Request('http://localhost/api/v1/chat',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({messages,modelBudgetUsd:0,timeZone:'Asia/Karachi'})});
 const body=await(await POST(req())).text();expect(body).toContain('verified owner report');expect(m.crm.mock.calls[0][0]).toContain('adrian in november');expect(m.access.mock.calls.at(-1)?.[1]).toBe('pipeline.view');expect(m.model).not.toHaveBeenCalled();
 m.crm.mockClear();m.access.mockRejectedValueOnce(Error('denied'));expect(await(await POST(req())).text()).toContain('report_error');expect(m.crm).not.toHaveBeenCalled();
});

it('handles an exhaustive historical prompt without generation, date narrowing or partial audit claims',async()=>{
 m.access.mockResolvedValue('verified@example.com');m.roster.mockResolvedValue({scorecard:[],complete:true});m.model.mockClear();m.roster.mockClear();
 const request=()=>new Request('http://localhost/api/v1/chat',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({messages:[{role:'user',content:'Analyze ALL available historical sales data and every eligible call. Do not restrict to December. Process in batches.'}],modelBudgetUsd:0,timeZone:'Asia/Karachi'})});
 const text=await(await POST(request())).text();expect(text).toContain('inventory checked');expect(text).toContain('transcript classification has not run');expect(m.roster.mock.calls[0][2]).toEqual({isReview:true});expect(m.model).not.toHaveBeenCalled();
 m.access.mockRejectedValueOnce(Error('denied'));m.roster.mockClear();expect(await(await POST(request())).text()).toContain('inventory is temporarily unavailable');expect(m.roster).not.toHaveBeenCalled();
});

const activitySource=(report:string,data:unknown)=>({report,available:true,result:{report,source:'Sales Payroll',from:'2026-12-01',through:'2026-12-10',fetched_at:'2026-12-10T13:00:00Z',date_basis:'Source reporting dates',warnings:[],complete:true,data}});
it('answers the real setter correction with team grouping, exact counts and zero model setup',async()=>{
 m.model.mockClear();m.advisory.mockResolvedValueOnce([
  activitySource('activity',{setter_activity_available:true,setter_dials:59092,verified_mapped_setter_dials:59092,verified_mapped_setter_connected_calls:41032,classified_setters:122,mapped_setters:122,unmapped_setters:0,current_team_activity:[{team:'Team Mike',dials:30000,connected_calls:21000,setters:60},{team:'Team Fahad',dials:29092,connected_calls:20032,setters:62}]}),
  activitySource('performance',{summary:{closings:25,usd_minor:2510000},teams:[{label:'Team Mike',closings:10,usd_minor:1000000},{label:'Team Fahad',closings:15,usd_minor:1510000}]}),
  activitySource('people',{people:[]}),activitySource('teams',{teams:[]})
 ]);
 const messages=['how many total closings in this month give me full breakdown','and how many dials this month and which team perform best?','i am taking about setters'].map(content=>({role:'user',content}));
 const response=await POST(new Request('http://localhost/api/v1/chat',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({messages,modelBudgetUsd:0,timeZone:'Asia/Karachi'})}));const body=await response.text();
 expect(body).toContain('59,092');expect(body).toContain('Team Mike');expect(body).toContain('Team Fahad');expect(body).toContain('current');expect(body).not.toContain('individual setters, not teams');expect(body).toContain('"model":"none"');expect(body).toContain('sourceReports');expect(m.advisory.mock.calls.at(-1)?.[0]).toContain('which team perform best');expect(m.model).not.toHaveBeenCalled();
});
it('keeps unavailable dial data separate from valid Payroll team results without a model or fabricated zero',async()=>{
 m.model.mockClear();m.advisory.mockResolvedValueOnce([{report:'activity',available:false,reason:'denied'},activitySource('performance',{summary:{closings:3,usd_minor:30000},teams:[{label:'Team Mike',closings:3,usd_minor:30000}]})]);
 const response=await POST(new Request('http://localhost/api/v1/chat',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({messages:[{role:'user',content:'How many setter dials this month and which team performs best?'}],modelBudgetUsd:0,timeZone:'Asia/Karachi'})}));const body=await response.text();expect(body).toContain('unavailable');expect(body).toContain('Team Mike');expect(body).not.toContain('0 setter dials');expect(body).toContain('unavailableReports');expect(m.model).not.toHaveBeenCalled();
});
