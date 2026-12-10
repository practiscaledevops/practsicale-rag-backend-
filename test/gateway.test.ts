import {it,expect,vi,afterEach} from 'vitest';
import {createGatewayHandler,operationQuery} from '../supabase/functions/brain-chat-runtime-v1/handler';
import {criticalDatabaseCall} from '@/lib/critical-database';
import {randomUUID} from 'node:crypto';
afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals();});
const args=()=>({p_prefix:'fixture',p_hash:'0'.repeat(64),p_request_ids:[randomUUID()]});
it('rejects unauthorized callers and arbitrary SQL before a database call',async()=>{
 const execute=vi.fn(),handler=createGatewayHandler('server-secret',execute);
 expect((await handler(new Request('https://fixture',{method:'POST',body:JSON.stringify({operation:'resolve_chat_access_batch',args:args()})}))).status).toBe(401);
 expect((await handler(new Request('https://fixture',{method:'POST',headers:{authorization:'Bearer server-secret'},body:JSON.stringify({operation:'select * from api_keys',args:{}})}))).status).toBe(400);
 expect(execute).not.toHaveBeenCalled();
});
it('uses fixed parameterized SQL, bounded IDs, and JSON text without double encoding',()=>{
 const a=args(),query=operationQuery('resolve_chat_access_batch',a)!;
 expect(query.sql).not.toContain(a.p_hash);expect(query.sql).toContain('$3::text::jsonb');expect(JSON.parse(query.values[2] as string)).toEqual(a.p_request_ids);
 expect(operationQuery('resolve_chat_access_batch',{...a,p_request_ids:Array(33).fill(randomUUID())})).toBeNull();
 expect(operationQuery('resolve_chat_access_batch',{...a,p_hash:"'; select 1"})).toBeNull();
});
it('returns current protected results without exposing database error text',async()=>{
 const execute=vi.fn().mockResolvedValueOnce({allowed:true}).mockRejectedValueOnce(Object.assign(Error('private URL/password detail'),{code:'53300'}));
 const handler=createGatewayHandler('server-secret',execute),request=()=>new Request('https://fixture',{method:'POST',headers:{authorization:'Bearer server-secret'},body:JSON.stringify({operation:'resolve_chat_access_batch',args:args()})});
 const good=await handler(request());expect(good.headers.get('cache-control')).toBe('no-store');expect(await good.json()).toEqual({data:{allowed:true},error:null});
 const bad=await handler(request());expect(bad.status).toBe(503);expect(await bad.text()).not.toContain('private URL');
});
it('uses the same operation IDs for fallback and never sends server keys to another host',async()=>{
 vi.stubEnv('BRAIN_DIRECT_DB_GATEWAY','1');vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL','https://fixture.supabase.co');vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY','server-secret');
 const f=vi.fn().mockResolvedValue(new Response('{}',{status:503}));vi.stubGlobal('fetch',f);
 const a=args(),fallback=vi.fn(async()=>({data:{from:'fallback'},error:null}));
 expect(await criticalDatabaseCall('resolve_chat_access_batch',a,new AbortController().signal,fallback)).toEqual({data:{from:'fallback'},error:null});
 expect(JSON.parse(f.mock.calls[0][1].body).args).toEqual(a);expect(f.mock.calls[0][0]).toBe('https://fixture.supabase.co/functions/v1/brain-chat-runtime-v1');expect(f.mock.calls[0][1].headers['x-region']).toBe('ap-southeast-1');
 vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL','https://attacker.test');await criticalDatabaseCall('resolve_chat_access_batch',a,new AbortController().signal,fallback);expect(f).toHaveBeenCalledTimes(1);
});
it('does not bypass a gateway authorization denial or continue network work after cancellation',async()=>{
 vi.stubEnv('BRAIN_DIRECT_DB_GATEWAY','1');vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL','https://fixture.supabase.co');vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY','server-secret');
 const f=vi.fn().mockResolvedValue(new Response('{}',{status:401}));vi.stubGlobal('fetch',f);const fallback=vi.fn(async()=>({data:null,error:null}));
 expect((await criticalDatabaseCall('resolve_chat_access_batch',args(),new AbortController().signal,fallback)).error?.code).toBe('GATEWAY_DENIED');expect(fallback).not.toHaveBeenCalled();
 const cancel=new AbortController();f.mockImplementation(async()=>{cancel.abort(new DOMException('timeout','TimeoutError'));throw Error('abort');});
 expect((await criticalDatabaseCall('resolve_chat_access_batch',args(),cancel.signal,fallback)).error?.code).toBe('57014');expect(fallback).not.toHaveBeenCalled();
});


it('limits current setup to service-authenticated parameterized org/chat/model-provider reads',async()=>{
 const id='00000000-0000-4000-8000-000000000001',args={p_org_id:id,p_use_case:'chat',p_providers:['openai']};
 const q=operationQuery('current_chat_setup',args);expect(q?.sql).toBe('select public.current_chat_setup($1::uuid,$2::text,array(select jsonb_array_elements_text($3::text::jsonb))) as value');expect(q?.values).toEqual([id,'chat','["openai"]']);
 for(const override of [{p_org_id:'invalid uuid'},{p_use_case:'arbitrary-policy'},{p_providers:['cohere']},{p_providers:['openai','openai']},{p_providers:[]},{p_providers:['openai;select private']}])expect(operationQuery('current_chat_setup',{...args,...override})).toBeNull();
 const execute=vi.fn(async()=>({settings:null,prompt:null,credentials:{}})),handler=createGatewayHandler('fixture-server-key',execute);
 const anonymous=await handler(new Request('https://fixture.invalid',{method:'POST',body:JSON.stringify({operation:'current_chat_setup',args})}));expect(anonymous.status).toBe(401);expect(execute).not.toHaveBeenCalled();
 const accepted=await handler(new Request('https://fixture.invalid',{method:'POST',headers:{authorization:'Bearer fixture-server-key'},body:JSON.stringify({operation:'current_chat_setup',args})}));expect(accepted.status).toBe(200);expect(accepted.headers.get('cache-control')).toBe('no-store');expect(execute).toHaveBeenCalledWith(q);
});


const searchArgs=()=>({p_org_id:'00000000-0000-4000-8000-000000000001',query_text:"referral partners' concerns",query_embedding:Array(1024).fill(.01),p_source_types:['document'],p_data_source_ids:['00000000-0000-4000-8000-000000000002'],p_collection_ids:['00000000-0000-4000-8000-000000000003'],p_classes:['playbook'],p_domains:['sales'],p_object_ids:['00000000-0000-4000-8000-000000000004'],match_count:40,full_text_weight:1,semantic_weight:.5,rrf_k:50});
it('binds every scoped lane dimension without interpolation or filter collapse',()=>{const a=searchArgs(),q=operationQuery('hybrid_search_lane',a)!;expect(q).not.toBeNull();expect(q.sql).not.toContain(a.query_text);expect(q.values.slice(0,2)).toEqual([a.p_org_id,a.query_text]);expect(JSON.parse(q.values[2] as string)).toEqual(a.query_embedding);[a.p_source_types,a.p_data_source_ids,a.p_collection_ids,a.p_classes,a.p_domains,a.p_object_ids].forEach((v,i)=>expect(JSON.parse(q.values[i+3] as string)).toEqual(v));expect(q.values.slice(9)).toEqual([40,1,.5,50]);});
it('preserves unrestricted arrays versus match-none sentinels and rejects null or malformed filters',()=>{const a=searchArgs();const unrestricted=operationQuery('hybrid_search_lane',{...a,p_source_types:[],p_collection_ids:[]})!;expect(unrestricted.values[3]).toBe('[]');expect(unrestricted.values[5]).toBe('[]');const none=operationQuery('hybrid_search_lane',{...a,p_source_types:['__none__'],p_collection_ids:['00000000-0000-0000-0000-000000000000']})!;expect(JSON.parse(none.values[3] as string)).toEqual(['__none__']);expect(JSON.parse(none.values[5] as string)).toEqual(['00000000-0000-0000-0000-000000000000']);for(const patch of [{p_source_types:null},{p_collection_ids:null},{p_data_source_ids:['invalid']},{query_embedding:null},{query_embedding:Array(1023).fill(0)},{query_embedding:[NaN,...Array(1023).fill(0)]},{query_embedding:[Infinity,...Array(1023).fill(0)]}])expect(operationQuery('hybrid_search_lane',{...a,...patch})).toBeNull();});
it('keeps the scoped search signature and refuses unsupported extra narrowing instead of ignoring it',()=>{const {p_classes,p_domains,p_object_ids,...a}=searchArgs();const q=operationQuery('hybrid_search_scoped',a)!;expect(q.sql).toContain('public.hybrid_search_scoped');expect(q.sql).toContain('with ordinality');expect(q.values).toEqual([a.p_org_id,a.query_text,JSON.stringify(a.query_embedding),JSON.stringify(a.p_source_types),JSON.stringify(a.p_data_source_ids),JSON.stringify(a.p_collection_ids),40,1,.5,50]);expect(operationQuery('hybrid_search_scoped',{...a,p_classes:['playbook']})).toBeNull();});
it('limits provider/configuration metadata to known providers and parameterized current org/use-case reads',()=>{expect(operationQuery('provider_secret',{p_provider:'openai'})?.values).toEqual(['openai']);expect(operationQuery('provider_secret',{p_provider:'unknown'})).toBeNull();const org=searchArgs().p_org_id;expect(operationQuery('current_settings',{p_org_id:org})?.values).toEqual([org]);expect(operationQuery('current_active_prompt',{p_org_id:org,p_use_case:'faithfulness'})?.values).toEqual([org,'faithfulness']);expect(operationQuery('current_active_prompt',{p_org_id:org,p_use_case:"chat';select secret"})).toBeNull();expect(operationQuery('current_active_prompts',{p_org_id:org,p_use_cases:['intent_classify','query_rewrite']})?.values).toEqual([org,'["intent_classify","query_rewrite"]']);});
