import {it,expect,vi,beforeEach,afterEach} from 'vitest';
const m=vi.hoisted(()=>({key:null as any,error:null as unknown,fetch:vi.fn(),permission:vi.fn(),queries:[] as unknown[][]}));
vi.mock('@/lib/supabase',()=>({supabaseAdmin:()=>({from:()=>{const q:any={select:()=>q,eq:(...args:unknown[])=>{m.queries.push(args);return q;},limit:()=>q,abortSignal:async()=>({data:m.key?[m.key]:[],error:m.error})};return q;}})}));
vi.mock('@/lib/database-transport',()=>({databaseFetch:m.fetch}));
vi.mock('@/lib/connectors/source-access',()=>({requireWorkerSourcePermission:m.permission}));
import {requireCurrentWorkerAccess} from '@/lib/jobs/worker-access';
const id='00000000-0000-4000-8000-000000000001',org='00000000-0000-4000-8000-000000000002',user='00000000-0000-4000-8000-000000000003';
const job=()=>({org_id:org,type:'call_research',params:{apiKeyId:id,requesterEmail:'source@example.com',scope:{sourceTypes:[],dataSourceIds:[],collectionIds:[]}}});
beforeEach(()=>{vi.clearAllMocks();m.queries=[];m.error=null;m.key={id,org_id:org,capabilities:['chat'],source_types:[],data_source_ids:[],collection_ids:[],revoked_at:null,expires_at:null};vi.stubEnv('WORKER_ACCESS_BRIDGE_KEY','fixture-only-secret-'.repeat(3));vi.stubEnv('CHATBOT_WORKER_ACCESS_URL','https://brain.example/api/internal/worker-access');vi.stubEnv('SOURCE_ACCOUNT_ALIASES','{}');m.fetch.mockImplementation(async()=>Response.json({userId:user,active:true}));m.permission.mockResolvedValue(undefined);});
afterEach(()=>vi.unstubAllEnvs());
it('rechecks key ownership, live Brain identity and Payroll permissions without a stored user token',async()=>{await requireCurrentWorkerAccess(job(),new AbortController().signal);expect(m.queries).toContainEqual(['id',id]);expect(m.queries).toContainEqual(['org_id',org]);expect(JSON.parse(m.fetch.mock.calls[0][1].body)).toEqual({email:'source@example.com'});expect(m.permission).toHaveBeenCalledWith('source@example.com','reporting.view',expect.any(AbortSignal));});
it('resolves existing saved source aliases to immutable Brain identity',async()=>{vi.stubEnv('SOURCE_ACCOUNT_ALIASES',JSON.stringify({[user]:'source@example.com'}));await requireCurrentWorkerAccess(job(),new AbortController().signal);expect(JSON.parse(m.fetch.mock.calls[0][1].body)).toEqual({userId:user});});
it('uses a newly saved immutable requester ID rather than a reusable email',async()=>{await requireCurrentWorkerAccess({...job(),params:{...job().params,requesterUserId:user}},new AbortController().signal);expect(JSON.parse(m.fetch.mock.calls[0][1].body)).toEqual({userId:user});});
it.each([
 {revoked_at:'2026-01-01'},
 {expires_at:'2020-01-01'},
 {expires_at:'not a date'},
 {org_id:'00000000-0000-4000-8000-000000000004'},
 {capabilities:[]},
 {source_types:['document']},
 {data_source_ids:[id]},
 {collection_ids:[id]},
 {source_types:['transcript']},
])('stops a revoked, expired, cross-org or narrowed current key: %j',async change=>{await requireCurrentWorkerAccess(job(),new AbortController().signal);Object.assign(m.key,change);await expect(requireCurrentWorkerAccess(job(),new AbortController().signal)).rejects.toThrow('Current worker access');});
it('permits an already snapshotted transcript-only grant without widening it',async()=>{m.key.source_types=['transcript'];await expect(requireCurrentWorkerAccess({...job(),params:{...job().params,scope:{sourceTypes:['transcript']}}},new AbortController().signal)).resolves.toBeUndefined();});
it('fails closed for current profile denial or source permission revocation',async()=>{m.fetch.mockResolvedValueOnce(Response.json({error:'denied'},{status:403}));await expect(requireCurrentWorkerAccess(job(),new AbortController().signal)).rejects.toThrow();m.permission.mockRejectedValueOnce(Error('Source access denied'));await expect(requireCurrentWorkerAccess(job(),new AbortController().signal)).rejects.toThrow();});
it('does not accept a mismatched immutable user ID from the bridge',async()=>{m.fetch.mockResolvedValueOnce(Response.json({userId:id,active:true}));await expect(requireCurrentWorkerAccess({...job(),params:{...job().params,requesterUserId:user}},new AbortController().signal)).rejects.toThrow();});
it('does not guess among ambiguous aliases or proceed without configured bridge access',async()=>{vi.stubEnv('SOURCE_ACCOUNT_ALIASES',JSON.stringify({[user]:'source@example.com',[id]:'source@example.com'}));await expect(requireCurrentWorkerAccess(job(),new AbortController().signal)).rejects.toThrow();vi.stubEnv('SOURCE_ACCOUNT_ALIASES','{}');vi.stubEnv('WORKER_ACCESS_BRIDGE_KEY','');await expect(requireCurrentWorkerAccess(job(),new AbortController().signal)).rejects.toThrow();expect(m.fetch).not.toHaveBeenCalled();});
it('leaves unrelated legacy job handlers unchanged',async()=>{await requireCurrentWorkerAccess({org_id:org,type:'deep_call_audit',params:{}},new AbortController().signal);expect(m.fetch).not.toHaveBeenCalled();expect(m.permission).not.toHaveBeenCalled();});

