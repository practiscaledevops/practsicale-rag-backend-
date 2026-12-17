import {it,expect,vi} from 'vitest';
import {loadSavedScoringBatch} from '@/lib/jobs/saved-scoring-reports';
import {readSavedCallSnapshot} from '@/lib/jobs/saved-call-snapshot';
import {pinnedScoringSnapshot} from '@/lib/pinned-call-selection';
import {randomUUID} from 'node:crypto';
const org=randomUUID(),call=randomUUID(),source=randomUUID(),report=randomUUID();
const meta={source_record_id:'x',source_index_state:'ready',source_updated_at:'2026-12-16T00:00:00Z',source_body_updated_at:'2026-12-16T00:00:00Z'};
const data={org,docs:[{id:call,data_source_id:source,metadata:meta}],reports:[{id:report,data_source_id:source,metadata:meta,content_hash:'abc'}],chunks:[{id:randomUUID(),document_id:report,content:'Full section.',parent_id:null,metadata:{heading:'QA SUMMARY'}}]};
const db=(data:unknown,error?:unknown)=>({rpc:vi.fn(()=>({abortSignal:async()=>({data,error})})),from:vi.fn()});
const signal=AbortSignal.timeout(30000);
const read=(x:any)=>loadSavedScoringBatch(x,org,[{documentId:call,card:{}}],signal);
it('shares a single authorized snapshot between pinned cards and bodies only within this turn',async()=>{
 const scope={sourceTypes:[],collectionIds:[],dataSourceIds:[]};
 const rpc=vi.fn((name:string)=>({abortSignal:async()=>({data:name==='read_saved_call_evidence'?data:[],error:null})}));
 const d={rpc,from:vi.fn()} as any;
 const result=await pinnedScoringSnapshot(d,org,[call],scope,'Asia/Karachi',signal);
 expect(result?.cards.documentIds).toEqual([call]);
 const calls=[{documentId:call,card:{}}];
 expect((await loadSavedScoringBatch(d,org,calls,signal,result?.snapshot)).reportsRead).toBe(1);
 await expect(loadSavedScoringBatch(d,randomUUID(),calls,signal,result?.snapshot)).rejects.toThrow('membership');
 await expect(pinnedScoringSnapshot(d,org,[call],{...scope,collectionIds:['restricted']},'Asia/Karachi',signal)).rejects.toThrow('outside');
 expect(rpc.mock.calls.filter(([name])=>name==='read_saved_call_evidence')).toHaveLength(1);
 expect(d.from).not.toHaveBeenCalled();
 await pinnedScoringSnapshot(d,org,[call],scope,'Asia/Karachi',signal);
 expect(rpc.mock.calls.filter(([name])=>name==='read_saved_call_evidence')).toHaveLength(2);
});
it('keeps the full source read for a copy edit and skips only unrequested recording clocks',async()=>{
 const d=db(data);
 const result=await pinnedScoringSnapshot(d as any,org,[call],{sourceTypes:[],dataSourceIds:[],collectionIds:[]},'Asia/Karachi',signal,true);
 expect(result?.cards.scorecard[0].startedAt).toBeNull();
 expect(result?.cards.note).toContain('not requested');
 expect(result?.snapshot.chunks).toHaveLength(1);
 expect(d.rpc).toHaveBeenCalledTimes(1);
});
it('uses a single read and keeps the identity, source-revision and parent-section checks',async()=>{
 const d=db(data);
 const batch=await read(d);
 expect(d.rpc).toHaveBeenCalledTimes(1);expect(d.from).not.toHaveBeenCalled();
 expect(batch.reports[0].sections[0].content).toEqual('Full section.');
 for(const invalid of [{docs:[],reports:[],chunks:[]},{chunks:[]},{reports:[{...data.reports[0],metadata:{...meta,source_index_state:'pending'}}]},{chunks:[{...data.chunks[0],parent_id:randomUUID()}]},{reports:[...data.reports,{...data.reports[0],id:randomUUID()}]}]){
  expect((await read(db({...data,...invalid}))).reportsRead).toBe(0);
 }
});
it('rejects tampered scope, broken response and denied access without a second read',async()=>{
 for(const fixture of [db({...data,org:randomUUID()}),db({}),db({...data,chunks:[{...data.chunks[0],document_id:call}]}),db(null,{code:'42501'})]){
  await expect(read(fixture)).rejects.toThrow();expect(fixture.from).not.toHaveBeenCalled();
 }
 expect(await readSavedCallSnapshot(db(null,{code:'PGRST202'}) as any,org,[call],signal)).toBeNull();
});
