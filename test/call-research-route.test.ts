
import {it,expect,vi,beforeEach} from 'vitest';
const m=vi.hoisted(()=>({context:vi.fn(),access:vi.fn(),roster:vi.fn(),create:vi.fn(),plan:vi.fn(),dispatch:vi.fn(),prior:null as any}));
vi.mock('@/lib/auth/context',async orig=>({...await orig<typeof import('@/lib/auth/context')>(),resolveContext:m.context}));
vi.mock('@/lib/connectors/source-access',()=>({requireSourcePermissionIdentity:m.access}));
vi.mock('@/lib/jobs/engine',()=>({createJob:m.create,planJob:m.plan}));
vi.mock('@/lib/jobs/dispatch',()=>({dispatchJob:m.dispatch}));
vi.mock('@/lib/call-review',async orig=>({...await orig<typeof import('@/lib/call-review')>(),knownConsultants:async()=>['Kate Melody'],fetchCallsByFilter:m.roster}));
vi.mock('@/lib/supabase',()=>({supabaseAdmin:()=>({from:()=>{const q:any={select:()=>q,eq:()=>q,maybeSingle:async()=>({data:m.prior,error:null}),update:()=>q,then:(resolve:any)=>Promise.resolve({error:null}).then(resolve)};return q}})}));
import {POST} from '@/app/api/v1/jobs/route';
const query='Analyze all calls by Kate Melody on December 8, 2026 and create a video script.';
const request=(over:Record<string,unknown>={})=>new Request('http://localhost/api/v1/jobs',{method:'POST',headers:{'Content-Type':'application/json','x-chatbot-user-token':'verified-session'},body:JSON.stringify({query,...over})});
beforeEach(()=>{vi.clearAllMocks();m.prior=null;m.context.mockResolvedValue({orgId:'org',key:{id:'key',capabilities:['chat'],source_types:[],data_source_ids:[],collection_ids:[]}});m.access.mockResolvedValue({email:'verified@example.com',userId:'00000000-0000-4000-8000-000000000003'});const card={consultant:'Kate Melody',date:'2026-12-08'};m.roster.mockResolvedValue({complete:true,documentIds:['a'],scorecard:[card],scorecardByDocument:new Map([['a',card]])});m.create.mockResolvedValue({id:'job',title:'Call research'});m.plan.mockResolvedValue(2);});
it('returns a nonretryable response on a complete empty roster',async()=>{
 m.roster.mockResolvedValue({complete:true,documentIds:[],scorecard:[]});
 const r=await POST(request());expect(r.status).toBe(422);
 expect(m.create).not.toHaveBeenCalled();
});
it('previews the complete selection without paid work',async()=>{const r=await POST(request());expect(r.status).toBe(200);expect((await r.json()).preview).toMatchObject({workflow:'call_research',calls:1});expect(m.create).not.toHaveBeenCalled();});
it('snapshots exact call IDs with the original deliverable, verified owner and budget',async()=>{const r=await POST(request({action:'start',maxBudgetUsd:3,requestId:'b67c0cf0-1530-4a16-bef1-b945bf3fc402'}));expect(r.status).toBe(201);expect(m.create.mock.calls[0][0]).toMatchObject({type:'call_research',params:{query,requesterEmail:'verified@example.com',selectedCalls:[{documentId:'a'}],maxBudgetUsd:3}});});
it('does not start an ambiguous latest-N selection or substitute another set',async()=>{const card={consultant:'Kate Melody'};m.roster.mockResolvedValue({complete:true,documentIds:['a'],scorecard:[card],scorecardByDocument:new Map([['a',card]]),undated:1});const r=await POST(request({query:'Analyze the last 30 high ticket calls including unknown times and write a video'}));expect(r.status).toBe(409);expect((await r.json()).selectionChoices[0]).toContain('verified recording times');expect(m.create).not.toHaveBeenCalled();});
it('does not start a paid job without explicit budget and request ID',async()=>{expect((await POST(request({action:'start'}))).status).toBe(400);expect(m.create).not.toHaveBeenCalled();});
it('does not re-dispatch a saved paid job on retry',async()=>{m.prior={id:'saved',params:{apiKeyId:'key',query,maxBudgetUsd:3,requesterEmail:'verified@example.com'}};const r=await POST(request({action:'start',maxBudgetUsd:3,requestId:'b67c0cf0-1530-4a16-bef1-b945bf3fc402'}));expect((await r.json()).job.id).toBe('saved');expect(m.create).not.toHaveBeenCalled();expect(m.dispatch).not.toHaveBeenCalled();});
it('checks current user permissions before reading call data',async()=>{m.access.mockRejectedValue(Error('denied'));expect((await POST(request())).status).toBe(503);expect(m.roster).not.toHaveBeenCalled();});

it('starts automatic usage for the verified admin without demanding a numeric budget',async()=>{const r=await POST(request({action:'start',budgetMode:'automatic',requestId:'b67c0cf0-1530-4a16-bef1-b945bf3fc402'}));expect(r.status).toBe(201);expect(m.create.mock.calls[0][0].params).toMatchObject({budgetMode:'automatic',requesterEmail:'verified@example.com'});expect(m.create.mock.calls[0][0].params.maxBudgetUsd).toBeUndefined();});
it('does not silently replace an explicit cap when automatic usage is requested too',async()=>{expect((await POST(request({action:'start',budgetMode:'automatic',maxBudgetUsd:0.01,requestId:'b67c0cf0-1530-4a16-bef1-b945bf3fc402'}))).status).toBe(400);expect(m.create).not.toHaveBeenCalled();});
it('returns a saved automatic job on network replay rather than dispatching it twice',async()=>{m.prior={id:'saved',params:{apiKeyId:'key',query,budgetMode:'automatic',requesterEmail:'verified@example.com'}};const r=await POST(request({action:'start',budgetMode:'automatic',requestId:'b67c0cf0-1530-4a16-bef1-b945bf3fc402'}));expect((await r.json()).job.id).toBe('saved');expect(m.dispatch).not.toHaveBeenCalled();});

it('saves the authenticated immutable Brain user ID for worker permission rechecks',async()=>{const response=await POST(request({action:'start',budgetMode:'automatic',requestId:'b67c0cf0-1530-4a16-bef1-b945bf3fc402'}));expect(response.status).toBe(201);expect(m.create.mock.calls[0][0].params.requesterUserId).toBe('00000000-0000-4000-8000-000000000003');});

it('automatically previews the available verified-time subset with requested/selected disclosure',async()=>{
 const r=await POST(request({query:'Analyze the latest 80 company-wide calls with verified recording times only and create a video script'}));
 expect(r.status).toBe(200);const preview=(await r.json()).preview;
 expect(preview.calls).toBe(1);expect(preview.selectionLimitation).toContain('1 selected of 80 requested');
 expect(m.roster.mock.calls[0][2]).toMatchObject({latest:true,latestCount:80,verifiedTimesOnly:true});
});
it('stores conversation metadata without treating it as an access grant',async()=>{
 const conversationId='00000000-0000-4000-8000-000000000009';
 const r=await POST(request({action:'start',budgetMode:'automatic',requestId:'b67c0cf0-1530-4a16-bef1-b945bf3fc402',conversationId,originTurnId:'turn-1'}));
 expect(r.status).toBe(201);expect(m.create.mock.calls[0][0].params).toMatchObject({conversationId,originTurnId:'turn-1',requesterEmail:'verified@example.com'});
});

it('previews1000 current-index calls with explicit membership/age limitations and no paid start',async()=>{
 const card={consultant:'Kate Melody'},ids=Array.from({length:1000},(_,i)=>String(i));
 m.roster.mockResolvedValueOnce({complete:true,documentIds:ids,scorecard:ids.map(()=>card),scorecardByDocument:new Map(ids.map(id=>[id,card])),selectionStats:{policy:'current_verified_index',requested:1000,indexedClockRecords:1200,totalSourceRecords:2688,unknownTimesExcluded:1488,unindexedAtOrAfterCutoff:100,sourceMetadataCheckedAt:'2026-12-10T09:00:00Z',clockEvidenceCheckedFrom:'2026-12-10T08:00:00Z',clockEvidenceCheckedThrough:'2026-12-10T08:59:00Z'}});
 const response=await POST(request({query:'Analyze the latest1000 company-wide calls and write a video'.replace('latest1000','latest 1000')}));
 expect(response.status).toBe(200);const preview=(await response.json()).preview;
 expect(preview.calls).toBe(1000);expect(preview.selectionLimitation).toContain('Latest calls among currently verified recording times');expect(preview.selectionLimitation).toContain('1488 unverified records excluded');expect(preview.selectionLimitation).toContain('newer unverified calls may exist');
 expect(m.create).not.toHaveBeenCalled();expect(m.dispatch).not.toHaveBeenCalled();expect(m.access).toHaveBeenCalledOnce();
});

it('defaults new research to existing saved Scoring analysis without changing the selected cohort',async()=>{
 const preview=await POST(request());expect((await preview.json()).preview.evidenceMode).toBe('saved_scoring');
 await POST(request({action:'start',budgetMode:'automatic',requestId:'b67c0cf0-1530-4a16-bef1-b945bf3fc402'}));
 expect(m.create.mock.calls[0][0].params).toMatchObject({evidenceMode:'saved_scoring',selectedCallCount:1,selectedCalls:[{documentId:'a'}]});
});
it('allows explicit independent transcript auditing rather than silently rescore by default',async()=>{
 const r=await POST(request({action:'start',budgetMode:'automatic',evidenceMode:'transcript_audit',requestId:'b67c0cf0-1530-4a16-bef1-b945bf3fc402'}));expect(r.status).toBe(201);expect(m.create.mock.calls[0][0].params.evidenceMode).toBe('transcript_audit');
});
it('does not reuse a request ID to change the paid evidence mode',async()=>{
 m.prior={id:'saved',params:{apiKeyId:'key',query,budgetMode:'automatic',requesterEmail:'verified@example.com',evidenceMode:'saved_scoring'}};
 const r=await POST(request({action:'start',budgetMode:'automatic',evidenceMode:'transcript_audit',requestId:'b67c0cf0-1530-4a16-bef1-b945bf3fc402'}));expect(r.status).toBe(409);expect(m.create).not.toHaveBeenCalled();expect(m.dispatch).not.toHaveBeenCalled();
});
it('does not read saved Scoring reports outside the current key source-type scope',async()=>{
 m.context.mockResolvedValue({orgId:'org',key:{id:'key',capabilities:['chat'],source_types:['transcript'],data_source_ids:[],collection_ids:[]}});
 expect((await POST(request())).status).toBe(403);expect(m.roster).not.toHaveBeenCalled();
});

it('reuses saved Scoring analysis for exhaustive reports unless independent rescoring was requested',async()=>{
 const query='Analyze all available historical sales calls and every available transcript in batches.';
 const r=await POST(request({query,action:'start',budgetMode:'automatic',requestId:'b67c0cf0-1530-4a16-bef1-b945bf3fc402'}));
 expect(r.status).toBe(201);expect(m.create.mock.calls[0][0]).toMatchObject({type:'call_research',params:{evidenceMode:'saved_scoring',selectedCallCount:1}});
});
it('returns an owned legacy audit on replay without making a second differently typed job',async()=>{
 m.prior={id:'legacy-audit',type:'historical_sales_analysis',params:{apiKeyId:'key',query,budgetMode:'automatic',requesterEmail:'verified@example.com'}};
 const r=await POST(request({action:'start',budgetMode:'automatic',requestId:'b67c0cf0-1530-4a16-bef1-b945bf3fc402'}));
 expect((await r.json()).job.id).toBe('legacy-audit');expect(m.create).not.toHaveBeenCalled();expect(m.dispatch).not.toHaveBeenCalled();
});

it('exposes and saves the actual unrestricted-status selection independently of the analysis topic',async()=>{
 const brief='Analyze the latest 200 company-wide calls with verified recording times only. Identify recurring source-reported closing blockers and create a video script.';
 const preview=await POST(request({query:brief}));expect((await preview.json()).preview.selectionFilter).toMatchObject({crmStatus:null,ticketCategory:null,originalOutcome:null,dateBasis:'call',latestCount:200});
 await POST(request({query:brief,action:'start',budgetMode:'automatic',requestId:'b67c0cf0-1530-4a16-bef1-b945bf3fc402'}));expect(m.create.mock.calls[0][0].params.selectionFilter.crmStatus).toBeNull();
});
