import {createHash} from 'node:crypto';
import {beforeEach,expect,it,vi} from 'vitest';
const m=vi.hoisted(()=>({prepare:vi.fn()}));
vi.mock('@/lib/ingest',()=>({prepareChunkRows:m.prepare}));
import {syncSourceDocument} from '@/lib/connectors/sync-document';
const params={orgId:'org',dataSourceId:'source',recordId:'11111111-1111-4111-8111-111111111111',sourceType:'call_score',text:'Complete unchanged source'};
function db(hash:string){
 const rpc=vi.fn(async(name:string)=>({data:name==='sync_source_document'?[{document_id:'doc',chunks:1,skipped:true}]:'event',error:null}));
 const q:any={select:()=>q,eq:()=>q,order:async()=>({data:[{id:'doc',content_hash:hash,chunks:[{count:1}]}],error:null})};return {rpc,from:vi.fn(()=>q)} as any;
}
beforeEach(()=>{vi.clearAllMocks();m.prepare.mockResolvedValue([{id:'chunk',embedding:null,content:params.text}]);});
it('schedules embedding-only recovery for an unchanged body without regenerating chunks or source content',async()=>{
 const client=db(createHash('sha256').update(params.text).digest('hex'));
 await syncSourceDocument(client,params);
 expect(m.prepare).not.toHaveBeenCalled();
 expect(client.rpc).toHaveBeenCalledWith('sync_source_document',expect.objectContaining({p_chunks:null}));
 expect(client.rpc).toHaveBeenCalledWith('enqueue_scoring_embedding_repair',{p_org_id:'org',p_source_id:'source',p_record_id:params.recordId});
});
it('durably schedules NULL ingestion after source publication; scheduling failure is retryable rather than silent success',async()=>{
 const client=db('old-hash');await syncSourceDocument(client,params);expect(m.prepare).toHaveBeenCalledOnce();
 expect(client.rpc.mock.calls.map((call:any[])=>call[0])).toEqual(['sync_source_document','enqueue_scoring_embedding_repair']);
 client.rpc.mockImplementation(async(name:string)=>name==='enqueue_scoring_embedding_repair'?{error:{message:'temporary DB outage'}}:{data:[{document_id:'doc',chunks:1}]});
 await expect(syncSourceDocument(client,params)).rejects.toThrow('durably scheduled');
});
