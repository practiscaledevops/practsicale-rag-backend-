import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ resolveContext: vi.fn(), retrieve: vi.fn() }));
vi.mock("@/lib/auth/context", async (original) => ({ ...(await original<typeof import("@/lib/auth/context")>()), resolveContext: mocks.resolveContext }));
vi.mock("@/lib/pipeline", () => ({ runRetrieval: mocks.retrieve }));
vi.mock("@/lib/ratelimit", () => ({ checkRateLimit: () => ({ ok: true }), rateLimitHeaders: () => ({}) }));
vi.mock("@/lib/settings", async (original) => {
  const real = await original<typeof import("@/lib/settings")>();
  return { ...real, loadSettings: vi.fn(async () => ({ settings: real.DEFAULT_SETTINGS })) };
});
import { POST } from "@/app/api/v1/retrieve/route";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.resolveContext.mockResolvedValue({ orgId: "org", key: { capabilities: ["retrieve"] } });
  mocks.retrieve.mockResolvedValue({ chunks: [], effectiveQuery: "company", rewritten: false, confidence: null });
});

describe("public retrieval request validation", () => {
  it.each(["{", "null", "[]", "42", "{}", '{"query":12}', '{"query":"  "}'])("rejects malformed JSON or query: %s", async (body) => {
    const res = await POST(new Request("http://localhost/api/v1/retrieve", { method: "POST", headers: { "content-type": "application/json" }, body }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBeTruthy();
    expect(mocks.retrieve).not.toHaveBeenCalled();
  });

  it("keeps valid scoped retrieval working and clamps the candidate count", async () => {
    const res = await POST(new Request("http://localhost/api/v1/retrieve", { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ query: "  company  ", matchCount: 100000, expandParents: false }) }));
    expect(res.status).toBe(200);
    expect(mocks.retrieve).toHaveBeenCalledWith(expect.objectContaining({ orgId: "org", query: "company",
      settings: expect.objectContaining({ retrieval: expect.objectContaining({ matchCount: 200, expandParents: false }) }) }));
  });
});

it('returns retryableJSON503 rather than HTML or an empty200 when scoped retrieval is unavailable',async()=>{mocks.retrieve.mockRejectedValueOnce(new Error('private database details'));const response=await POST(new Request('http://localhost/api/v1/retrieve',{method:'POST',body:JSON.stringify({query:'company guidance'})}));expect(response.status).toBe(503);expect(response.headers.get('retry-after')).toBe('2');const body=await response.json();expect(body).toMatchObject({code:'SOURCE_RETRIEVAL_UNAVAILABLE',retryable:true});expect(body.results).toBeUndefined();expect(JSON.stringify(body)).not.toContain('private database details');});

it('settles caller cancellation even if retrieval ignores abort without returning empty results',async()=>{mocks.retrieve.mockImplementationOnce(()=>new Promise(()=>{}));const c=new AbortController();const pending=POST(new Request('http://localhost/api/v1/retrieve',{method:'POST',signal:c.signal,body:JSON.stringify({query:'company guidance'})}));await vi.waitFor(()=>expect(mocks.retrieve).toHaveBeenCalledTimes(1));c.abort(new Error('cancelled'));const response=await pending;expect(response.status).toBe(499);expect(await response.json()).toMatchObject({code:'REQUEST_CANCELLED'});});
