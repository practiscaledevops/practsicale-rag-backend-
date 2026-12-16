import {it,expect,vi} from 'vitest';
import {loadSavedScoringBatch} from '@/lib/jobs/saved-scoring-reports';
function deferred<T>(){let resolve!:(v:T)=>void,reject!:(e:unknown)=>void;const promise=new Promise<T>((a,b)=>{resolve=a;reject=b;});return{promise,resolve,reject};}
function fixture(){
 const active=deferred<any>(),candidate=deferred<any>(),started:string[]=[],filters:Record<string,unknown[][]>={};
 const db={from(table:string){let type='';const scope:unknown[][]=[];const q:any={select:()=>q,eq:(key:string,value:unknown)=>{scope.push(['eq',key,value]);if(key==='source_type')type=String(value);return q;},in:(key:string,value:unknown)=>{scope.push(['in',key,value]);return q;},order:()=>q,range:()=>q,abortSignal:()=>q,then(resolve:any,reject:any){const name=table+':'+type;started.push(name);filters[name]=scope;if(table==='documents'&&type==='transcript')return Promise.resolve({data:[{id:'call1',data_source_id:'source1',metadata:{source_record_id:'record1'}}],error:null}).then(resolve,reject);if(table==='data_sources')return active.promise.then(resolve,reject);if(table==='documents')return candidate.promise.then(resolve,reject);return Promise.resolve({data:[{id:'section',document_id:'report1',parent_id:null,metadata:{heading:'QA SUMMARY'},content:'Complete original report body.'}],error:null}).then(resolve,reject);}};return q;}};
 const goodActive={data:[{id:'source1',source_type:'call_score',is_active:true}],error:null};const goodCandidate={data:[{id:'report1',data_source_id:'source1',content_hash:'hash',metadata:{source_record_id:'record1',source_index_state:'ready',source_updated_at:'2026-12-10T00:00:00Z',source_body_updated_at:'2026-12-10T00:00:00Z'}}],error:null};
 return{db,active,candidate,started,filters,goodActive,goodCandidate};
}
it('starts both exact scoped identity reads before either completes and waits for both before bodies',async()=>{
 const f=fixture(),work=loadSavedScoringBatch(f.db as any,'org1',[{documentId:'call1',card:{}}],AbortSignal.timeout(1000));
 await vi.waitFor(()=>expect(f.started).toEqual(['documents:transcript','data_sources:','documents:call_score']));
 expect(f.filters['data_sources:']).toContainEqual(['eq','org_id','org1']);expect(f.filters['data_sources:']).toContainEqual(['in','id',['source1']]);
 expect(f.filters['documents:call_score']).toContainEqual(['eq','org_id','org1']);expect(f.filters['documents:call_score']).toContainEqual(['in','data_source_id',['source1']]);expect(f.filters['documents:call_score']).toContainEqual(['in','metadata->>source_record_id',['record1']]);
 f.active.resolve(f.goodActive);await Promise.resolve();expect(f.started).not.toContain('chunks:call_score');f.candidate.resolve(f.goodCandidate);
 const result=await work;expect(result.reportsRead).toBe(1);expect(result.reports[0].sections[0].content).toBe('Complete original report body.');
});
it('consumes both rejected independent reads and never starts body hydration',async()=>{
 const f=fixture(),work=loadSavedScoringBatch(f.db as any,'org1',[{documentId:'call1',card:{}}],AbortSignal.timeout(1000));
 await vi.waitFor(()=>expect(f.started).toHaveLength(3));f.active.reject(Error('source read failed'));f.candidate.reject(Error('candidate read failed'));
 await expect(work).rejects.toThrow('Current Scoring source access temporarily unavailable');expect(f.started).not.toContain('chunks:call_score');
});
it('retains current source deactivation checks when the candidate lookup wins the race',async()=>{
 const f=fixture(),work=loadSavedScoringBatch(f.db as any,'org1',[{documentId:'call1',card:{}}],AbortSignal.timeout(1000));await vi.waitFor(()=>expect(f.started).toHaveLength(3));f.candidate.resolve(f.goodCandidate);f.active.resolve({data:[{...f.goodActive.data[0],is_active:false}],error:null});const result=await work;expect(result.reportsRead).toBe(0);expect(result.missingReports[0].reason).toContain('authorized linked Scoring');
});
