import { expect, it, vi } from "vitest";
const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase", () => ({ supabaseAdmin: () => ({ rpc }) }));
vi.mock('@/lib/embeddings',()=>({embed:vi.fn(async()=>[0.9])}));
import {embed} from '@/lib/embeddings';
import { hybridSearchScoped,hybridSearchLane } from "@/lib/retrieval";

it("retries a timed-out vector search with the same scope and keyword ranking", async () => {
  rpc.mockReturnValueOnce({ abortSignal: async () => ({ error: { code: "57014" } }) })
    .mockReturnValueOnce({ abortSignal: async () => ({ data: [{ id: "a" }, { id: "b" }, { id: "c" }] }) });
  const rows = await hybridSearchLane({
    orgId: "org", query: "sales", queryEmbedding: [1], classes: ["playbook"],
    scope: { sourceTypes: ["document"], dataSourceIds: ["source"], collectionIds: ["collection"] },
  });
  expect(rows).toHaveLength(3);
  expect(rpc.mock.calls[1]).toEqual(["hybrid_search_lane", {
    ...rpc.mock.calls[0][1], semantic_weight: 0, full_text_weight: 1,
  }]);
});

it('retries a keyword-only transient read once without altering any authorized scope filter',async()=>{rpc.mockReset();rpc.mockReturnValueOnce({abortSignal:async()=>({error:{code:'57014'}})}).mockReturnValueOnce({abortSignal:async()=>({data:[{id:'a'},{id:'b'},{id:'c'}]})});const rows=await hybridSearchLane({orgId:'org',query:'referrals',queryEmbedding:Array(1024).fill(0),classes:['playbook'],domains:['sales'],objectIds:['object'],scope:{sourceTypes:['__none__'],dataSourceIds:['source'],collectionIds:['00000000-0000-0000-0000-000000000000']}});expect(rows).toHaveLength(3);expect(rpc).toHaveBeenCalledTimes(2);expect(rpc.mock.calls[1]).toEqual(rpc.mock.calls[0]);});

it.each([[[0.1,0.2]],[[0,0]]])('reuses supplied query vectors once without changing source filters: %j',async vector=>{
 rpc.mockReset();vi.mocked(embed).mockClear();rpc.mockReturnValueOnce({abortSignal:async()=>({data:[{id:'a'},{id:'b'},{id:'c'}],error:null})});
 await hybridSearchScoped({orgId:'org',query:'public question',queryEmbedding:vector,scope:{sourceTypes:['document'],dataSourceIds:['source'],collectionIds:['collection']}});
 expect(embed).not.toHaveBeenCalled();expect(rpc).toHaveBeenCalledOnce();expect(rpc.mock.calls[0][0]).toBe('hybrid_search_scoped');expect(rpc.mock.calls[0][1]).toMatchObject({p_org_id:'org',p_source_types:['document'],p_data_source_ids:['source'],p_collection_ids:['collection'],query_embedding:vector});if(vector.every(v=>v===0))expect(rpc.mock.calls[0][1].semantic_weight).toBe(0);
});
