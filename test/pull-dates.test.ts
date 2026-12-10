vi.mock('@/lib/connectors/scoring-call-time',()=>({warmRecordingClock:m.warm}));
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// Pull-connector dates: metadata.call_date is normalised to created_at's date
// part (the isoDatePart regex once lacked its backslashes and never matched), while
// the transcript document's hashed body keeps the source's date string verbatim
// so an already-stored transcript is skipped, not re-ingested, on a back-fill.
const m = vi.hoisted(() => ({ ingestOne: vi.fn(), metadata: vi.fn(), warm:vi.fn() }));

vi.mock("@/lib/ingest", () => ({ ingestOne: m.ingestOne }));
vi.mock("@/lib/connectors/sync-document", () => ({ syncSourceDocument: m.ingestOne, syncSourceMetadata: m.metadata }));
vi.mock("@/lib/net-guard", () => ({ assertPublicUrl: vi.fn(async () => {}) }));
vi.mock("@/lib/supabase", () => ({ supabaseAdmin: () => ({}) }));

import { backfillTranscripts, runPull, syncScoringRecord, refreshScoringMetadata, deleteScoringRecord, type DataSourceRow } from "@/lib/connectors/pull";
import type { SupabaseClient } from "@supabase/supabase-js";

const SOURCE: DataSourceRow = {
  id: "ds-1",
  org_id: "org-1",
  name: "Call scoring",
  slug: "call-scoring",
  source_type: "call_score",
  kind: "pull",
  endpoint_url: "https://scoring.example.com/api/reports",
  http_method: "GET",
  auth_type: "none",
  auth_secret_ref: null,
  headers: null,
  query_params: null,
  records_path: null,
  record_id_field: "id",
  cursor_field: null,
  cursor_param: null,
  cursor_value: null,
};

function respondWith(records: unknown[]) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify(records), { status: 200, headers: { "content-type": "application/json" } }))
  );
}

type IngestParams = { title: string; text: string; metadata: Record<string, unknown> };
const ingested = (): IngestParams[] => m.ingestOne.mock.calls.map((c) => c[1] as IngestParams);

beforeEach(() => {
  vi.clearAllMocks();
  m.warm.mockResolvedValue(true);
  m.ingestOne.mockResolvedValue({ documentId: "doc-1", chunks: 3, skipped: false });
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("pull connector — call dates", () => {
  it("requires a successful empty exact lookup before publishing a signed deletion", async()=>{
    const rpc = vi.fn(async()=>({data:2,error:null})); const db={rpc} as unknown as SupabaseClient;
    respondWith([{id:"r1"}]); await expect(deleteScoringRecord(db,SOURCE,"r1","2026-10-20T10:00:00Z")).rejects.toThrow("not confirmed"); expect(rpc).not.toHaveBeenCalled();
    respondWith([{id:"wrong-report"}]); await expect(deleteScoringRecord(db,SOURCE,"r1","2026-10-20T10:00:00Z")).rejects.toThrow("not confirmed");
    vi.stubGlobal("fetch",vi.fn(async()=>new Response(null,{status:503}))); await expect(deleteScoringRecord(db,SOURCE,"r1","2026-10-20T10:00:00Z")).rejects.toThrow(); expect(rpc).not.toHaveBeenCalled();
    respondWith([]); expect(await deleteScoringRecord(db,SOURCE,"r1","2026-10-20T10:00:00Z")).toBe(2);
    expect(rpc).toHaveBeenCalledWith("delete_scoring_record",{p_org_id:SOURCE.org_id,p_source_id:SOURCE.id,p_record_id:"r1",p_deleted_at:"2026-10-20T10:00:00Z"});
    const url=new URL(vi.mocked(fetch).mock.calls[0][0] as string);expect(url.searchParams.get("report_id")).toBe("r1");expect(url.searchParams.get("metadata_only")).toBe("true");
  });
  it("acknowledges an older missing upsert only when a scoped deletion was already verified", async()=>{
    respondWith([]); const eq=vi.fn(); const q:any={select:()=>q,eq:(...args:unknown[])=>{eq(...args);return q;},maybeSingle:async()=>({data:{record_id:"r1"},error:null})};
    await syncScoringRecord({from:()=>q} as unknown as SupabaseClient,SOURCE,"r1");expect(eq).toHaveBeenCalledWith("org_id",SOURCE.org_id);expect(eq).toHaveBeenCalledWith("data_source_id",SOURCE.id);expect(eq).toHaveBeenCalledWith("record_id","r1");expect(m.ingestOne).not.toHaveBeenCalled();
  });
  it("fetches one authoritative scalar revision, preserving cleared status without reading or embedding transcripts", async()=>{
    respondWith([{id:"r1",created_at:"2026-10-19T10:00:00Z",updated_at:"2026-10-20T10:00:00Z",call_status:null,ticket_category:"high_ticket",overall_score:40,call_outcome:"FOLLOW_UP"}]);
    await refreshScoringMetadata({} as SupabaseClient,SOURCE,"r1");
    const url = new URL(vi.mocked(fetch).mock.calls[0][0] as string);
    expect(url.searchParams.get("metadata_only")).toBe("true");expect(url.searchParams.get("report_id")).toBe("r1");expect(fetch).toHaveBeenCalledOnce();
    expect(m.metadata).toHaveBeenCalledWith(expect.anything(),expect.objectContaining({recordId:"r1",metadata:expect.objectContaining({call_status:null,ticket_category:"high_ticket",source_updated_at:"2026-10-20T10:00:00Z",call_outcome:"FOLLOW_UP",overall_score:40})}));
    expect(m.ingestOne).not.toHaveBeenCalled();
  });
  it("hashes an identical transcript body through backfill and webhook despite outer padding", async () => {
    respondWith([{ id: "r1", created_at: "2026-10-19T10:00:00Z", updated_at: "2026-10-19T11:00:00Z", transcript: " \nConsultant: Complete evidence\nProspect: Answer\n " }]);
    await backfillTranscripts(SOURCE, { db: {} as SupabaseClient });
    const swept = ingested()[0].text;
    m.ingestOne.mockClear();
    await syncScoringRecord({} as SupabaseClient, SOURCE, "r1");
    expect(ingested()[1].text).toBe(swept);
    expect(swept.endsWith("Prospect: Answer")).toBe(true);
  });
  it("requests oldest-updated-first ordering even on a reset reconciliation cursor", async () => {
    respondWith([]);
    const q = {
      insert: () => q, select: () => q, update: () => q, eq: () => q,
      single: async () => ({ data: { id: "run" }, error: null }),
      then: (done: (value: unknown) => unknown) => Promise.resolve({ error: null }).then(done),
    };
    const result = await runPull({ ...SOURCE, kind: "pull_http", cursor_field: "updated_at", cursor_param: "updated_since", cursor_value: null }, { db: { from: () => q } as unknown as SupabaseClient });
    expect(result.status).toBe("success");
    expect(new URL(vi.mocked(fetch).mock.calls[0][0] as string).searchParams.get("updated_since")).toBe("1970-01-01T00:00:00.000Z");
  });

  it("bounds transcript-heavy pages and still fetches the complete backfill", async () => {
    const records = Array.from({ length: 26 }, (_, i) => ({ id: `r${i}`, transcript: "Consultant: Synthetic pagination check" }));
    vi.stubGlobal("fetch", vi.fn(async (input: string) => {
      const url = new URL(input);
      expect(url.searchParams.get("limit")).toBe("25");
      const offset = Number(url.searchParams.get("offset"));
      return Response.json(records.slice(offset, offset + 25));
    }));
    const result = await backfillTranscripts({ ...SOURCE, query_params: { limit: "500" } }, { db: {} as SupabaseClient });
    expect(result.calls).toBe(26);
    expect(fetch).toHaveBeenCalledTimes(2);
  });
  it("resumes within an equal-timestamp group after a deadline instead of replaying its first rows", async()=>{
    const revision="2026-10-19T19:35:08.358221+00:00";
    const ids=["11111111-1111-4111-8111-111111111111","22222222-2222-4222-8222-222222222222","33333333-3333-4333-8333-333333333333","44444444-4444-4444-8444-444444444444"];
    let now=1000; const clock=vi.spyOn(Date,"now").mockImplementation(()=>now);
    const rpc=vi.fn(async()=>({data:null,error:null}));
    const q:any={insert:()=>q,select:()=>q,update:()=>q,eq:()=>q,single:async()=>({data:{id:"run"},error:null}),then:(done:any)=>Promise.resolve({error:null}).then(done)};
    const db={from:()=>q,rpc} as unknown as SupabaseClient;
    const source={...SOURCE,kind:"pull_http",records_path:"data",cursor_field:"updated_at",cursor_param:"updated_since",cursor_value:revision};
    vi.stubGlobal("fetch",vi.fn(async(input:string)=>{
      const after=new URL(input).searchParams.get("updated_after_id")??"";
      return Response.json({cursor_version:2,data:ids.filter(id=>id>after).map(id=>({id,updated_at:revision,call_status:"pending"}))});
    }));
    m.ingestOne.mockImplementation(async()=>{now+=20;return {skipped:true,chunks:0};});
    try {
      const first=await runPull(source,{db,deadlineAt:1010});
      expect(first.documentsSkipped).toBe(3);
      expect(rpc).toHaveBeenLastCalledWith("advance_scoring_cursor",expect.objectContaining({p_cursor_value:revision,p_record_id:ids[2]}));
      const second=await runPull({...source,cursor_record_id:ids[2]},{db,deadlineAt:2000});
      expect(second.documentsSkipped).toBe(1);
      expect(rpc).toHaveBeenLastCalledWith("advance_scoring_cursor",expect.objectContaining({p_record_id:ids[3]}));
      expect(ingested().map(r=>r.metadata.source_record_id)).toEqual(ids);
    } finally {clock.mockRestore();}
  });
  it("never advances past an unsuccessful member of a concurrent scoring batch",async()=>{
    respondWith([1,2,3].map(id=>({id:String(id),updated_at:"2026-11-12T00:00:00Z"})));
    const q:any={insert:()=>q,select:()=>q,update:()=>q,eq:()=>q,single:async()=>({data:{id:"run"},error:null}),then:(done:any)=>Promise.resolve({error:null}).then(done)};
    const rpc=vi.fn();
    m.ingestOne.mockImplementation(async(_db,input)=>{if(input.recordId==="2")throw Error("failed record");return {chunks:0,skipped:true};});
    const result=await runPull({...SOURCE,kind:"pull_http",cursor_field:"updated_at",cursor_param:"updated_since",cursor_value:null},{db:{from:()=>q,rpc} as unknown as SupabaseClient});
    expect(result.status).toBe("error");expect(rpc).not.toHaveBeenCalled();expect(m.ingestOne).toHaveBeenCalledTimes(3);
  });
  it("does not silently replay a feed that ignores the composite checkpoint",async()=>{
    respondWith([]);
    const q:any={insert:()=>q,select:()=>q,update:()=>q,eq:()=>q,single:async()=>({data:{id:"run"},error:null}),then:(done:any)=>Promise.resolve({error:null}).then(done)};
    const rpc=vi.fn();
    const result=await runPull({...SOURCE,kind:"pull_http",cursor_field:"updated_at",cursor_param:"updated_since",cursor_value:"2026-11-12T00:00:00Z",cursor_record_id:"11111111-1111-4111-8111-111111111111"},{db:{from:()=>q,rpc} as unknown as SupabaseClient});
    expect(result.status).toBe("error");expect(result.error).toContain("composite checkpoints");expect(m.ingestOne).not.toHaveBeenCalled();expect(rpc).not.toHaveBeenCalled();
  });

  it("refreshes the exact current source row and its transcript, ignoring the old creation cursor", async () => {
    respondWith([{ id: "r1", consultant_name: "Test consultant", created_at: "2026-09-01T10:00:00Z", updated_at: "2026-10-19T10:00:00Z", call_status: "closed", call_outcome: "FOLLOW_UP", ticket_category: "high_ticket", transcript: "Consultant: A synthetic transcript" }]);
    await syncScoringRecord({} as SupabaseClient, { ...SOURCE, cursor_field: "created_at", cursor_param: "since", cursor_value: "2026-10-18T00:00:00Z" }, "r1");
    const requested = new URL(vi.mocked(fetch).mock.calls[0][0] as string);
    expect(requested.searchParams.get("report_id")).toBe("r1");
    expect(requested.searchParams.has("since")).toBe(false);
    expect(fetch).toHaveBeenCalledTimes(1);
    const [report, transcript] = ingested();
    for (const doc of [report, transcript]) {
      expect(doc.metadata).toMatchObject({ source_record_id: "r1", call_status: "closed", ticket_category: "high_ticket", source_updated_at: "2026-10-19T10:00:00Z" });
      expect(doc.text).toContain("Current CRM status: Closed");
      expect(doc.text).toContain("Closing type: High Ticket");
    }
  });

  it("fails without writing when the source API has no revision or ignores the report filter", async () => {
    respondWith([{ id: "r1" }]);
    await expect(syncScoringRecord({} as SupabaseClient, SOURCE, "r1")).rejects.toThrow("no revision");
    respondWith([{ id: "wrong-report", updated_at: "2026-10-19T10:00:00Z" }]);
    await expect(syncScoringRecord({} as SupabaseClient, SOURCE, "r1")).rejects.toThrow("requested report");
    expect(m.ingestOne).not.toHaveBeenCalled();
  });

  it("metadata retains the source call date and never invents one for historical imports", async () => {
    respondWith([
      { id: "r1", consultant_name: "James Ephrim", prospect_name: "Acme", created_at: "2026-09-25T01:10:00.000Z", call_date: "2026-09-24", transcript: "James: Hi" },
      { id: "r2", consultant_name: "David Park", prospect_name: "Beta", created_at: "2026-09-25T09:00:00Z", transcript: "David: Hello" },
    ]);
    await backfillTranscripts(SOURCE, { db: {} as SupabaseClient });
    const [a, b] = ingested();
    expect(a.metadata).toMatchObject({ call_date: "2026-09-24", reported_call_date: "2026-09-24", call_date_basis: "source", created_at: "2026-09-25T01:10:00.000Z" });
    expect(b.metadata).toMatchObject({ call_date: null, created_at: "2026-09-25T09:00:00Z" });
    expect(b.metadata).toHaveProperty("reported_call_date", null);
  });

  it("the transcript body keeps the source's date string verbatim (stable content hash)", async () => {
    respondWith([
      { id: "r1", consultant_name: "James Ephrim", prospect_name: "Acme", created_at: "2026-09-25T01:10:00.000Z", call_date: "2026-09-24", transcript: "James: Hi" },
      { id: "r2", consultant_name: "David Park", prospect_name: "Beta", created_at: "2026-09-25T09:00:00Z", transcript: "David: Hello" },
    ]);
    await backfillTranscripts(SOURCE, { db: {} as SupabaseClient });
    const [a, b] = ingested();
    expect(a.text).toContain("\nCall date: 2026-09-24\n");
    expect(b.text).toContain("\nCall date: 2026-09-25T09:00:00Z\n");
    expect(b.title).toBe("Transcript — David Park → Beta (2026-09-25T09:00:00Z)");
  });
});

it('warms the published transcript clock with the exact saved source revision and bounded deadline',async()=>{
 respondWith([{id:'r1',created_at:'2026-12-10T00:00:00Z',updated_at:'2026-12-10T01:00:00Z',call_date:'2026-12-10',recording_links:['https://fathom.video/share/exact'],transcript:'Actual source transcript'}]);
 await syncScoringRecord({} as SupabaseClient,SOURCE,'r1');
 expect(m.warm).toHaveBeenCalledOnce();
 expect(m.warm.mock.calls[0][1]).toBe(SOURCE.org_id);
 expect(m.warm.mock.calls[0][2]).toMatchObject({document_id:'doc-1',metadata:{source_updated_at:'2026-12-10T01:00:00Z',recording_links:['https://fathom.video/share/exact']}});
 expect(m.warm.mock.calls[0][3]).toBeInstanceOf(AbortSignal);
});
it('retains successful source publication if clock warming is unavailable',async()=>{
 m.warm.mockRejectedValueOnce(Error('clock unavailable'));
 respondWith([{id:'r1',created_at:'2026-12-10T00:00:00Z',updated_at:'2026-12-10T01:00:00Z',transcript:'Actual source transcript'}]);
 await expect(syncScoringRecord({} as SupabaseClient,SOURCE,'r1')).resolves.toBeUndefined();
 expect(m.ingestOne).toHaveBeenCalledTimes(2);
});
