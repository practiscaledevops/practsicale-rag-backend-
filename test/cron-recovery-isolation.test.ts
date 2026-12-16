import {beforeEach,afterEach,expect,it,vi} from 'vitest';
const m=vi.hoisted(()=>({jobs:vi.fn(),scoring:vi.fn(),repair:vi.fn()}));
vi.mock('@/lib/jobs/engine',()=>({drainTasks:m.jobs}));
vi.mock('@/lib/connectors/scoring-events',()=>({drainScoringEvents:m.scoring}));
vi.mock('@/lib/connectors/embedding-recovery',()=>({drainScoringEmbeddingRecovery:m.repair}));
import {GET} from '@/app/api/cron/jobs/route';
beforeEach(()=>{vi.stubEnv('CRON_SECRET','test-secret');m.jobs.mockResolvedValue(4);m.scoring.mockResolvedValue(2);m.repair.mockResolvedValue({discovered:0,repaired:0});});afterEach(()=>{vi.unstubAllEnvs();vi.clearAllMocks();});
it('isolates unavailable maintenance from ordinary jobs without reporting a fake zero',async()=>{
 m.repair.mockRejectedValue(Error('DB unavailable'));const response=await GET(new Request('http://local/api/cron/jobs',{headers:{authorization:'Bearer test-secret'}}));const value=await response.json();
 expect(response.status).toBe(200);expect(value.ran).toBe(4);expect(value.embeddingRepairs).toBeNull();expect(value.unavailable).toEqual([{component:'embedding_recovery',error:expect.any(String)}]);
});
it('starts ordinary jobs immediately while scoring and maintenance remain pending',async()=>{
 let release!:()=>void;m.repair.mockImplementation(()=>new Promise(resolve=>{release=()=>resolve({discovered:0,repaired:0});}));
 const pending=GET(new Request('http://local/api/cron/jobs',{headers:{authorization:'Bearer test-secret'}}));expect(m.jobs).toHaveBeenCalledOnce();expect(m.scoring).toHaveBeenCalledOnce();expect(m.jobs.mock.calls[0][0].deadlineAt-Date.now()).toBeGreaterThan(220_000);release();expect((await pending).status).toBe(200);
});

it.each([1,2])('resumes jobs on minute %i while retaining maintenance cadence',async minute=>{
 vi.useFakeTimers();
 try{
  vi.setSystemTime(Date.UTC(2026,11,16,0,minute));
  const response=await GET(new Request('http://local/api/cron/jobs',{headers:{authorization:'Bearer test-secret','user-agent':'vercel-cron/1.0'}}));
  const payload=await response.json();
  expect(payload.ran).toBe(4);
  expect(m.jobs).toHaveBeenCalledOnce();
  expect(payload.maintenanceScheduled).toBe(minute===2);
  expect(m.repair).toHaveBeenCalledTimes(minute===2?1:0);
  expect(m.scoring).toHaveBeenCalledTimes(minute===2?1:0);
 }finally{vi.useRealTimers();}
});
