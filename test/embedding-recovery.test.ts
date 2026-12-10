import {beforeEach,afterEach,expect,it,vi} from 'vitest';
const m=vi.hoisted(()=>({rpc:vi.fn(),embed:vi.fn(),writes:[] as any[],filters:[] as any[],leases:[] as boolean[]}));
vi.mock('@/lib/supabase',()=>({supabaseAdmin:()=>({})}));
vi.mock('@/lib/embeddings',()=>({embedForIngest:m.embed}));
import {drainScoringEmbeddingRecovery,embeddingRetryDelay} from '@/lib/connectors/embedding-recovery';
import {enqueueScoringEmbeddingRecovery} from '@/lib/connectors/embedding-recovery-enqueue';
const event={id:'event',org_id:'org',data_source_id:'source',record_id:'record',attempts:1};
const row={id:'chunk',data_source_id:'source',content:'Complete source content',context:'Source context',model:'text-embedding-3-large',embedding_version:1,fingerprint:'a'.repeat(32)};
function query(table:string){
 let patch:any=null;const q:any={eq:(...args:any[])=>{m.filters.push(args);return q;},gt:(...args:any[])=>{m.filters.push(args);return q;},select:()=>q,abortSignal:()=>q,update:(value:any)=>{patch=value;m.writes.push({table,patch:value});return q;},delete:()=>q,maybeSingle:async()=>({data:(m.leases.length?m.leases.shift():true)?{id:event.id}:null,error:null}),then:(done:any)=>Promise.resolve({error:null}).then(done)};return q;
}
const db=()=>({from:query,rpc:(...args:any[])=>{const promise=m.rpc(...args);return {abortSignal:()=>promise,then:(...f:any[])=>promise.then(...f)};}} as any);
beforeEach(()=>{vi.clearAllMocks();m.writes=[];m.filters=[];m.leases=[];vi.stubEnv('SCORING_WEBHOOK_SECRET','');m.embed.mockResolvedValue([Array(1024).fill(0.01)]);m.rpc.mockImplementation(async(name:string)=>name==='discover_scoring_embedding_repairs'?{data:0}:name==='claim_scoring_embedding_repair'?{data:[event]}:name==='read_scoring_record_embedding_repairs'?{data:[]}:{data:[]});});
afterEach(()=>vi.unstubAllEnvs());
it('does no provider work when there are no missing vectors, even without an external webhook secret',async()=>{
 expect(await drainScoringEmbeddingRecovery(Date.now()+60_000,db())).toEqual({discovered:0,repaired:0});expect(m.embed).not.toHaveBeenCalled();expect(m.writes[0].patch.status).toBe('completed');
 expect(m.rpc).toHaveBeenCalledWith('discover_scoring_embedding_repairs',{p_limit:5});
});
it('repairs a bounded record-scoped batch using the database fingerprint and current lease',async()=>{
 let reads=0;m.rpc.mockImplementation(async(name:string)=>name==='claim_scoring_embedding_repair'?{data:[event]}:name==='read_scoring_record_embedding_repairs'?{data:reads++===0?[row]:[]}:name==='repair_missing_scoring_embeddings'?{data:[{id:row.id}]}:{data:0});
 expect((await drainScoringEmbeddingRecovery(Date.now()+60_000,db())).repaired).toBe(1);
 expect(m.rpc).toHaveBeenCalledWith('read_scoring_record_embedding_repairs',{p_org_id:'org',p_source_id:'source',p_record_id:'record',p_limit:25});
 expect(m.rpc).toHaveBeenCalledWith('repair_missing_scoring_embeddings',{p_org_id:'org',p_rows:[expect.objectContaining({id:'chunk',data_source_id:'source',fingerprint:row.fingerprint})]});
 expect(m.embed).toHaveBeenCalledWith(['Source context\n\nComplete source content'],{strict:true,signal:expect.any(AbortSignal)});
 expect(m.filters).toContainEqual(['lease_token',expect.any(String)]);expect(m.filters).toContainEqual(['status','running']);
});
it('persists bounded provider retry/backoff and terminal failure without touching source content',async()=>{
 m.rpc.mockImplementation(async(name:string)=>name==='claim_scoring_embedding_repair'?{data:[{...event,attempts:8}]}:name==='read_scoring_record_embedding_repairs'?{data:[row]}:{data:0});
 m.embed.mockRejectedValue({status:429,headers:new Headers({'retry-after':'300'})});
 await drainScoringEmbeddingRecovery(Date.now()+60_000,db());
 expect(m.writes[0].patch.status).toBe('failed');expect(Date.parse(m.writes[0].patch.next_attempt_at)).toBeGreaterThan(Date.now()+3_500_000);
 expect(m.rpc).not.toHaveBeenCalledWith('repair_missing_scoring_embeddings',expect.anything());
 expect(m.writes.every(write=>write.table==='scoring_sync_events')).toBe(true);
 expect(embeddingRetryDelay(1,{headers:new Headers({'retry-after':'300'})})).toBe(300_000);
});
it('refuses stale workers, wrong-source rows and mismatched model config before writes/provider use',async()=>{
 m.leases=[false];await drainScoringEmbeddingRecovery(Date.now()+60_000,db());expect(m.embed).not.toHaveBeenCalled();expect(m.writes).toEqual([]);
 m.rpc.mockImplementation(async(name:string)=>name==='claim_scoring_embedding_repair'?{data:[event]}:name==='read_scoring_record_embedding_repairs'?{data:[{...row,data_source_id:'other-source'}]}:{data:0});
 await drainScoringEmbeddingRecovery(Date.now()+60_000,db());expect(m.embed).not.toHaveBeenCalled();
 m.rpc.mockImplementation(async(name:string)=>name==='claim_scoring_embedding_repair'?{data:[event]}:name==='read_scoring_record_embedding_repairs'?{data:[row]}:{data:0});vi.stubEnv('EMBEDDING_MODEL','different-model');await drainScoringEmbeddingRecovery(Date.now()+60_000,db());expect(m.embed).not.toHaveBeenCalled();
});
it('does not publish vectors after losing the queue lease during a provider call',async()=>{
 m.leases=[true,true,false];m.rpc.mockImplementation(async(name:string)=>name==='claim_scoring_embedding_repair'?{data:[event]}:name==='read_scoring_record_embedding_repairs'?{data:[row]}:{data:0});
 await drainScoringEmbeddingRecovery(Date.now()+60_000,db());expect(m.embed).toHaveBeenCalledOnce();expect(m.rpc).not.toHaveBeenCalledWith('repair_missing_scoring_embeddings',expect.anything());expect(m.writes).toEqual([]);
});
it('enqueues only an explicit scoring identity and leaves deduplication to the atomic service RPC',async()=>{
 const params={orgId:'org',dataSourceId:'source',sourceType:'transcript',metadata:{source_record_id:'11111111-1111-4111-8111-111111111111'}};
 await enqueueScoringEmbeddingRecovery(db(),params);expect(m.rpc).toHaveBeenCalledWith('enqueue_scoring_embedding_repair',{p_org_id:'org',p_source_id:'source',p_record_id:params.metadata.source_record_id});
 m.rpc.mockClear();await enqueueScoringEmbeddingRecovery(db(),{...params,sourceType:'document'});await enqueueScoringEmbeddingRecovery(db(),{...params,metadata:{source_record_id:'invalid'}});expect(m.rpc).not.toHaveBeenCalled();
});
