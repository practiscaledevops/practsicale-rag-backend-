
import {it,expect,vi,beforeEach} from 'vitest';
const m=vi.hoisted(()=>({context:vi.fn(),access:vi.fn(),roster:vi.fn(),create:vi.fn(),plan:vi.fn(),dispatch:vi.fn(),prior:null as any}));
vi.mock('@/lib/auth/context',async orig=>({...await orig<typeof import('@/lib/auth/context')>(),resolveContext:m.context}));
vi.mock('@/lib/connectors/source-access',()=>({requireSourcePermission:m.access}));
vi.mock('@/lib/jobs/engine',()=>({createJob:m.create,planJob:m.plan}));
vi.mock('@/lib/jobs/dispatch',()=>({dispatchJob:m.dispatch}));
vi.mock('@/lib/call-review',async orig=>({...await orig<typeof import('@/lib/call-review')>(),knownConsultants:async()=>['Kate Melody'],fetchCallsByFilter:m.roster}));
vi.mock('@/lib/supabase',()=>({supabaseAdmin:()=>({from:()=>{const q:any={select:()=>q,eq:()=>q,maybeSingle:async()=>({data:m.prior,error:null}),update:()=>q,then:(resolve:any)=>Promise.resolve({error:null}).then(resolve)};return q}})}));
import {POST} from '@/app/api/v1/jobs/route';
const query='Analyze all calls by Kate Melody on December 8, 2026 and create a video script.';
const request=(over:Record<string,unknown>={})=>new Request('http://localhost/api/v1/jobs',{method:'POST',headers:{'Content-Type':'application/json','x-chatbot-user-token':'verified-session'},body:JSON.stringify({query,...over})});
beforeEach(()=>{vi.clearAllMocks();m.prior=null;m.context.mockResolvedValue({orgId:'org',key:{id:'key',capabilities:['chat'],source_types:[],data_source_ids:[],collection_ids:[]}});m.access.mockResolvedValue('verified@example.com');const card={consultant:'Kate Melody',date:'2026-12-08'};m.roster.mockResolvedValue({complete:true,documentIds:['a'],scorecard:[card],scorecardByDocument:new Map([['a',card]])});m.create.mockResolvedValue({id:'job',title:'Call research'});m.plan.mockResolvedValue(2);});
it('previews the complete selection without paid work',async()=>{const r=await POST(request());expect(r.status).toBe(200);expect((await r.json()).preview).toMatchObject({workflow:'call_research',calls:1});expect(m.create).not.toHaveBeenCalled();});
it('snapshots exact call IDs with the original deliverable, verified owner and budget',async()=>{const r=await POST(request({action:'start',maxBudgetUsd:3,requestId:'b67c0cf0-1530-4a16-bef1-b945bf3fc402'}));expect(r.status).toBe(201);expect(m.create.mock.calls[0][0]).toMatchObject({type:'call_research',params:{query,requesterEmail:'verified@example.com',selectedCalls:[{documentId:'a'}],maxBudgetUsd:3}});});
it('does not start an ambiguous latest-N selection or substitute another set',async()=>{const card={consultant:'Kate Melody'};m.roster.mockResolvedValue({complete:true,documentIds:['a'],scorecard:[card],scorecardByDocument:new Map([['a',card]]),undated:1});const r=await POST(request({query:'Analyze the last 30 high ticket calls and write a video'}));expect(r.status).toBe(409);expect((await r.json()).selectionChoices[0]).toContain('verified recording times');expect(m.create).not.toHaveBeenCalled();});
it('does not start a paid job without explicit budget and request ID',async()=>{expect((await POST(request({action:'start'}))).status).toBe(400);expect(m.create).not.toHaveBeenCalled();});
it('does not re-dispatch a saved paid job on retry',async()=>{m.prior={id:'saved',params:{apiKeyId:'key',query,maxBudgetUsd:3,requesterEmail:'verified@example.com'}};const r=await POST(request({action:'start',maxBudgetUsd:3,requestId:'b67c0cf0-1530-4a16-bef1-b945bf3fc402'}));expect((await r.json()).job.id).toBe('saved');expect(m.create).not.toHaveBeenCalled();expect(m.dispatch).not.toHaveBeenCalled();});
it('checks current user permissions before reading call data',async()=>{m.access.mockRejectedValue(Error('denied'));expect((await POST(request())).status).toBe(503);expect(m.roster).not.toHaveBeenCalled();});
