import { beforeEach, describe, expect, it, vi } from "vitest";
const m = vi.hoisted(()=>({ctx:vi.fn(),from:vi.fn(),roster:vi.fn(),version:"old",count:2,dbError:null as unknown,clockVersion:"2026-12-10T10:00:00Z",clockError:null as unknown,capabilities:["chat"],sourceTypes:[] as string[],collections:[] as string[], sources:[] as string[]}));
vi.mock("@/lib/auth/context",async importOriginal=>({...await importOriginal<typeof import("@/lib/auth/context")>(),resolveContext:m.ctx}));
vi.mock("@/lib/supabase",()=>({supabaseAdmin:()=>({from:m.from})}));
vi.mock("@/lib/call-review",async importOriginal=>({...await importOriginal<typeof import("@/lib/call-review")>(),knownConsultants:async()=>[],fetchCallsByFilter:m.roster}));
vi.mock("@/lib/ratelimit",()=>({checkRateLimit:()=>({ok:true}),rateLimitHeaders:()=>({})}));
import { POST } from "@/app/api/v1/call-reports/route";
import { AuthError } from "@/lib/auth/context";
const request=(body:Record<string,unknown>={})=>new Request("https://brain.test/api/v1/call-reports",{method:"POST",body:JSON.stringify({query:"check calls on 2026-10-20",timeZone:"Asia/Karachi",...body})});
beforeEach(()=>{
  vi.clearAllMocks(); m.version="old";m.count=2;m.dbError=null;m.clockVersion="2026-12-10T10:00:00Z";m.clockError=null;m.capabilities=["chat"];m.sourceTypes=[];m.collections=[];m.sources=[];
  m.ctx.mockImplementation(async()=>({orgId:"tenant",key:{id:"key",capabilities:m.capabilities,source_types:m.sourceTypes,collection_ids:m.collections,data_source_ids:m.sources}}));
  m.from.mockImplementation((table:string)=>{const q:any={select:()=>q,eq:vi.fn(()=>q),ilike:()=>q,or:()=>q,gte:()=>q,lte:()=>q,lt:()=>q,order:()=>q,limit:()=>q,abortSignal:()=>q,then:(resolve:any)=>Promise.resolve({data:[table==="scoring_recording_times"?{document_id:"clock",source_fingerprint:"fingerprint",verified_at:m.clockVersion}:{id:"d",updated_at:m.version}],count:table==="scoring_recording_times"?1:m.count,error:table==="scoring_recording_times"?m.clockError:m.dbError}).then(resolve)};return q;});
  m.roster.mockResolvedValue({scorecard:[],totalMatched:0,complete:true});
});
describe("live call reports",()=>{
  it("uses the conversation's date for a clarification and includes the resolved filter in the live version",async()=>{
    const history=[{role:"user",content:"total LT calls from 1 to 11 November 2026"},{role:"user",content:"number of 10 nov calls"}];
    const res=await POST(request({query:"yes all calls",history}));expect(res.status).toBe(200);expect((await res.json()).filter).toEqual({isReview:true,date:"2026-11-10"});
  });
  it("authenticates and refuses capabilities/source/collection scope widening before reading",async()=>{
    m.ctx.mockRejectedValueOnce(new AuthError("Unauthorized",401));expect((await POST(request())).status).toBe(401);
    m.capabilities=[];expect((await POST(request())).status).toBe(403);
    m.capabilities=["chat"];m.sourceTypes=["document"];expect((await POST(request())).status).toBe(403);
    m.sourceTypes=[];m.collections=["11111111-1111-4111-8111-111111111111"];expect((await POST(request())).status).toBe(403);
    m.collections=[];m.sources=["source"];expect((await POST(request())).status).toBe(403);
    m.sources=[];expect((await POST(request({capabilities:["chat.knowledge"]}))).status).toBe(403);
    expect(m.from).not.toHaveBeenCalled();
  });
  it("rejects unbounded and non-report queries",async()=>{
    expect((await POST(request({query:"x".repeat(8001)}))).status).toBe(400);
    expect((await POST(request({waitMs:20001}))).status).toBe(400);
    expect((await POST(request({query:"write a post about calls"}))).status).toBe(400);
  });
  it("uses server tenant/date filters, private caching and no roster read when unchanged",async()=>{
    const first=await POST(request());expect(first.headers.get("cache-control")).toContain("no-store");
    const data=await first.json();expect(data.version).toBeTruthy();expect(data.content).toContain("No matching calls");
    const q=m.from.mock.results[0].value;expect(q.eq).toHaveBeenCalledWith("org_id","tenant");
    m.roster.mockClear();const next=await (await POST(request({version:data.version}))).json();expect(next.unchanged).toBe(true);expect(m.roster).not.toHaveBeenCalled();
  });
  it("detects deletions and status revisions and retries an overlapping write",async()=>{
    const first=await (await POST(request())).json();m.count=1;
    expect((await (await POST(request({version:first.version}))).json()).version).not.toBe(first.version);
    m.roster.mockClear();m.roster.mockImplementationOnce(async()=>{m.version="new";return {scorecard:[],totalMatched:0,complete:true};});
    expect((await POST(request())).status).toBe(200);expect(m.roster).toHaveBeenCalledTimes(2);
  });
  it("replaces the report with an empty roster when its final call is deleted",async()=>{
    m.count=1;m.roster.mockResolvedValueOnce({scorecard:[{consultant:"Test",prospect:"Disposable",date:"2026-10-20",time:"19:00",practice:"Home Care",score:40,band:null,outcome:"Closed",closingType:"High Ticket",originalOutcome:"Follow Up",callSequence:"Call 1",duration:2}],totalMatched:1,complete:true});
    const before=await (await POST(request())).json();expect(before.content).toContain("Disposable");
    m.count=0;const after=await (await POST(request({version:before.version}))).json();expect(after.version).not.toBe(before.version);expect(after.count).toBe(0);expect(after.content).toContain("No matching calls");expect(after.content).not.toContain("Disposable");
  });
  it("returns a changed snapshot when the first new call enters a formerly empty roster",async()=>{
    m.count=0;const empty=await (await POST(request())).json();expect(empty.content).toContain("No matching calls");
    m.count=1;m.version="first-call";m.roster.mockResolvedValueOnce({scorecard:[{consultant:"Verification",prospect:"New call",date:"2026-10-20",time:"19:00",practice:"Home Care",score:40,band:null,outcome:"Pending",closingType:"High Ticket",originalOutcome:"Follow Up",callSequence:"Call 1",duration:2,indexingPending:true}],totalMatched:1,complete:true});
    const inserted=await (await POST(request({version:empty.version}))).json();expect(inserted.version).not.toBe(empty.version);expect(inserted.count).toBe(1);expect(inserted.content).toContain("New call");expect(inserted.content).toContain("still indexing");expect(inserted.content).toContain("| Total | 1 | 1 | 0 | 0 | 0 | 0 | 1 |");
  });
  it("returns unavailable rather than a fabricated zero report on database failure",async()=>{
    m.roster.mockResolvedValueOnce({scorecard:[],totalMatched:0,complete:false});expect((await POST(request())).status).toBe(503);
    m.dbError={message:"private database detail"};const res=await POST(request());expect(res.status).toBe(503);expect(await res.text()).not.toContain("private database");
  });
  it("waits for a changed revision and returns it without a fresh user request",async()=>{
    const first=await (await POST(request())).json();const pending=POST(request({version:first.version,waitMs:1500}));
    const change=setTimeout(()=>{m.version="changed";},30);
    const next=await (await pending).json();clearTimeout(change);expect(next.version).not.toBe(first.version);expect(next.unchanged).not.toBe(true);
  });
});

it('refreshes latest reports when verified clocks change even if document metadata is unchanged',async()=>{
 const query='Show the latest 1 company-wide call with verified recording times only';
 const first=await(await POST(request({query}))).json();m.roster.mockClear();
 m.clockVersion='2026-12-10T10:01:00Z';const changed=await(await POST(request({query,version:first.version}))).json();
 expect(changed.unchanged).not.toBe(true);expect(changed.version).not.toBe(first.version);expect(m.roster).toHaveBeenCalled();
 const reads=m.from.mock.calls.map(([table])=>table);expect(reads).toContain('scoring_recording_times');
});
it('does not read clock revisions for calendar reports and fails closed if a latest clock revision is unavailable',async()=>{
 await POST(request());expect(m.from.mock.calls.some(([table])=>table==='scoring_recording_times')).toBe(false);
 m.clockError=Error('private clock db detail');const response=await POST(request({query:'Show latest 1 company-wide call'}));expect(response.status).toBe(503);expect(await response.text()).not.toContain('private clock');
});
