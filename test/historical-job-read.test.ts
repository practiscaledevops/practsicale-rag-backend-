import {it,expect,vi,beforeEach} from 'vitest';
const m=vi.hoisted(()=>({context:vi.fn(),read:vi.fn(),progress:vi.fn(),access:vi.fn()}));
vi.mock('@/lib/auth/context',()=>({resolveContext:m.context,AuthError:class extends Error{status=401}}));
vi.mock('@/lib/jobs/engine',()=>({getJobWithTasks:m.read}));
vi.mock('@/lib/jobs/progress-view',()=>({getJobProgress:m.progress}));
vi.mock('@/lib/connectors/source-access',()=>({requireSourcePermission:m.access}));
import {GET} from '@/app/api/v1/jobs/[id]/route';
const progress=vi.hoisted(()=>vi.fn());
vi.mock('@/lib/jobs/verified-progress',()=>({readVerifiedProgress:progress}));
const data={job:{id:'job',type:'historical_sales_analysis',params:{requesterEmail:'verified@example.com',apiKeyId:'key'},result:{reports:{A:[]}},status:'completed'},tasks:[{input:{documentId:'call'},status:'completed',result:{segments:[{quote:'exact evidence'}]}}]};
const req=(suffix='')=>new Request('http://localhost/api/v1/jobs/job'+suffix,{headers:{'x-chatbot-user-token':'real-session'}});
const ctx={params:Promise.resolve({id:'job'})};
beforeEach(()=>{vi.clearAllMocks();m.context.mockResolvedValue({orgId:'org',key:{id:'key'}});m.read.mockResolvedValue(data);m.progress.mockResolvedValue({...data,job:{...data.job,result:{coverage:{analyzedCalls:60,snapshotCalls:61},detailsAvailable:true}}});m.access.mockResolvedValue('verified@example.com');});
it('reads saved progress using current user permission and lightweight task columns',async()=>{const res=await GET(req(),ctx);expect(res.status).toBe(200);const result=(await res.json()).job.result;expect(result.detailsAvailable).toBe(true);expect(result.reports).toBeUndefined();expect(m.progress).toHaveBeenCalledWith('job','org');expect(m.read).not.toHaveBeenCalled();expect(m.access.mock.calls[0][0]).toBe('real-session');});
it('streams every saved call result in an authenticated evidence download',async()=>{const res=await GET(req('?download=json'),ctx);const lines=(await res.text()).trim().split('\n').map(line=>JSON.parse(line));expect(res.headers.get('Content-Type')).toBe('application/x-ndjson');expect(lines).toHaveLength(2);expect(lines[1].result.segments[0].quote).toBe('exact evidence');expect(m.read).toHaveBeenCalledWith('job','org',true);});
it.each(['other@example.com',null])('denies a different or revoked source identity: %s',async email=>{if(email)m.access.mockResolvedValue(email);else m.access.mockRejectedValue(Error('revoked'));expect((await GET(req(),ctx)).status).toBe(403);});
it('does not leak a report to another scoped API key',async()=>{m.context.mockResolvedValue({orgId:'org',key:{id:'another-key'}});expect((await GET(req(),ctx)).status).toBe(403);});

it('loads complete saved report details only when explicitly requested',async()=>{const res=await GET(req('?view=report'),ctx);expect((await res.json()).job.result.reports).toHaveProperty('A');expect(m.read).toHaveBeenCalledWith('job','org',false);expect(m.progress).not.toHaveBeenCalled();});

it.each([new DOMException('timed out','TimeoutError'),{code:'payroll_grants_http_503'},new TypeError('fetch failed')])('keeps interrupted checks retryable without returning any saved data',async error=>{
 m.access.mockRejectedValueOnce(error);const failed=await GET(req(),ctx);
 expect(failed.status).toBe(503);expect(await failed.json()).not.toHaveProperty('job');
 expect((await GET(req(),ctx)).status).toBe(200);
});
it('checks current access and owner before reading a live script checkpoint',async()=>{
 m.progress.mockResolvedValue({...data,job:{...data.job,type:'call_research',status:'running'}});
 const read=()=>GET(req('?scriptsSeen=0'),ctx);
 m.access.mockRejectedValueOnce({code:'source_user_http_403'}).mockResolvedValueOnce('someone-else@example.com');
 expect((await read()).status).toBe(403);
 expect((await read()).status).toBe(403);
 expect(progress).not.toHaveBeenCalled();
 progress.mockResolvedValueOnce([{number:2}]);
 expect((await (await read()).json()).verifiedScripts).toEqual([{number:2}]);
 expect(progress).toHaveBeenCalledTimes(1);
});
it('keeps a source permission denial final',async()=>{
 m.access.mockRejectedValueOnce({code:'source_user_http_403'});
 expect((await GET(req(),ctx)).status).toBe(403);
});
it('coalesces simultaneous permission reads only for the same signed session',async()=>{
 await Promise.all([GET(req(),ctx),GET(req(),ctx)]);
 expect(m.access).toHaveBeenCalledTimes(1);
 await GET(req(),ctx);expect(m.access).toHaveBeenCalledTimes(2);
});
