import {afterEach,expect,it,vi}from 'vitest';
import {createKeyUsageRecorder}from '@/lib/auth/key-usage';
import {grantedManifestConnectors}from '@/lib/auth/manifest-connectors';
afterEach(()=>{vi.useRealTimers();vi.restoreAllMocks();});
function database(outcomes:any[]){
 const calls:any[]=[];
 const db={from:(table:string)=>{
  const call:any={table,filters:[]};calls.push(call);
  const result=()=>{const next=outcomes.shift();return typeof next==='function'?next(call):Promise.resolve(next);};
  const builder:any={update:(value:any)=>{call.update=value;return builder;},select:(columns:string)=>{call.columns=columns;return builder;},eq:(key:string,value:unknown)=>{call.filters.push([key,value]);return builder;},abortSignal:(signal:AbortSignal)=>{call.signal=signal;return builder;},maybeSingle:result,then:(resolve:any,reject:any)=>result().then(resolve,reject)};
  return builder;
 }};
 return{db:db as any,calls};
}
it('coalesces100 simultaneous usage stamps into one bounded compare-and-set update',async()=>{
 vi.useFakeTimers();const {db,calls}=database([{data:{request_count:107},error:null}]),record=createKeyUsageRecorder(()=>db);
 const requests=Array.from({length:100},()=>record({id:'key-a',org_id:'org-a',request_count:7}));
 expect(calls).toHaveLength(0);await vi.advanceTimersByTimeAsync(25);await Promise.all(requests);
 expect(calls).toHaveLength(1);expect(calls[0].update.request_count).toBe(107);expect(calls[0].filters).toEqual([['org_id','org-a'],['id','key-a'],['request_count',7]]);
 expect(calls[0].signal).toBeInstanceOf(AbortSignal);
});
it('refreshes only after definite zero-row CAS and never overwrites a newer counter',async()=>{
 vi.useFakeTimers();const {db,calls}=database([{data:null,error:null},{data:{request_count:1000},error:null},{data:{request_count:1001},error:null}]),record=createKeyUsageRecorder(()=>db);
 const done=record({id:'k',org_id:'o',request_count:7});await vi.advanceTimersByTimeAsync(25);await done;
 expect(calls).toHaveLength(3);expect(calls[0].filters).toContainEqual(['request_count',7]);expect(calls[2].filters).toContainEqual(['request_count',1000]);expect(calls[2].update.request_count).toBe(1001);
});
it('does not replay an unknown failed write and isolates different org/key stamps',async()=>{
 vi.useFakeTimers();vi.spyOn(console,'warn').mockImplementation(()=>{});
 const {db,calls}=database([()=>Promise.reject(new DOMException('deadline','TimeoutError')),{data:{request_count:2},error:null}]),record=createKeyUsageRecorder(()=>db);
 const one=record({id:'k',org_id:'org-one',request_count:0}),two=record({id:'k',org_id:'org-two',request_count:1});
 await vi.advanceTimersByTimeAsync(25);await Promise.all([one,two]);expect(calls).toHaveLength(2);
 expect(calls[0].filters).toContainEqual(['org_id','org-one']);expect(calls[1].filters).toContainEqual(['org_id','org-two']);
});
it('keeps usage best effort under repeated contention without caching a completed key',async()=>{
 vi.useFakeTimers();vi.spyOn(console,'warn').mockImplementation(()=>{});
 const {db,calls}=database([{data:null,error:null},{data:{request_count:8},error:null},{data:null,error:null},{data:{request_count:10},error:null}]),record=createKeyUsageRecorder(()=>db);
 const first=record({id:'k',org_id:'o',request_count:7});await vi.advanceTimersByTimeAsync(25);await first;
 const second=record({id:'k',org_id:'o',request_count:9});await vi.advanceTimersByTimeAsync(25);await second;
 expect(calls).toHaveLength(4);expect(calls[3].update.request_count).toBe(10);
});
it('reads connector grants and current same-org connectors in one query without selecting secrets',async()=>{
 const {db,calls}=database([{data:[
  {connector:{id:'c1',org_id:'o',slug:'approved',name:'Approved',kind:'http_api',is_active:true}},
  {connector:{id:'c2',org_id:'other',slug:'foreign',name:'Foreign',kind:'mcp',is_active:true}},
  {connector:{id:'c3',org_id:'o',slug:'inactive',name:'Inactive',kind:'mcp',is_active:false}}
 ],error:null}]);
 expect(await grantedManifestConnectors('o','k',undefined,db)).toEqual([{slug:'approved',name:'Approved',kind:'http_api'}]);
 expect(calls).toHaveLength(1);expect(calls[0].filters).toEqual([['org_id','o'],['api_key_id','k'],['connector.org_id','o']]);
 expect(calls[0].columns).toBe('connector:connectors!inner(id,org_id,slug,name,kind,is_active)');expect(calls[0].columns).not.toMatch(/config|secret/);
});
it('observes connector-grant revocation on the next read and fails closed on lookup failure',async()=>{
 const {db,calls}=database([{data:[{connector:{id:'c',org_id:'o',slug:'c',name:'C',kind:'mcp',is_active:true}}],error:null},{data:[],error:null},{data:null,error:{message:'timeout'}}]);
 expect(await grantedManifestConnectors('o','k',undefined,db)).toHaveLength(1);
 expect(await grantedManifestConnectors('o','k',undefined,db)).toEqual([]);
 expect(await grantedManifestConnectors('o','k',undefined,db)).toEqual([]);expect(calls).toHaveLength(3);
});
