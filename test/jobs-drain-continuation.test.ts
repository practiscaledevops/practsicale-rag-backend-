import {beforeEach,expect,it,vi} from 'vitest';
const m=vi.hoisted(()=>({queue:[] as any[],run:vi.fn(),updates:[] as any[],job:{id:'job',org_id:'org',type:'call_research',status:'running',total_tasks:100}}));
vi.mock('@/lib/jobs/handlers',()=>({JOB_HANDLERS:{call_research:{runTask:m.run}}}));
vi.mock('@/lib/supabase',()=>({supabaseAdmin:()=>({
 rpc:async(name:string)=>name==='jobs_ready_to_finalize'?{data:[],error:null}:{data:m.queue.length?[m.queue.shift()]:[],error:null},
 from:(table:string)=>{
  const builder:any={select:()=>builder,eq:()=>builder,gt:()=>builder,update:(v:any)=>{m.updates.push({table,...v});return builder;},maybeSingle:async()=>({data:m.job,error:null}),then:(resolve:any)=>Promise.resolve({data:[],count:0,error:null}).then(resolve)};
  return builder;
 }
})}));
import {drainTasks} from '@/lib/jobs/engine';
beforeEach(()=>{m.queue=['a','b','c'].map(id=>({id,job_id:'job',org_id:'org',status:'running',attempts:1,input:{}}));m.run.mockReset();m.updates=[];});
it('lets other workers drain remaining calls after one task checkpoints a continuation',async()=>{
 m.run.mockImplementation(async(_job:any,task:any)=>{if(task.id==='a')return {continuation:true};if(task.id==='b')await new Promise(r=>setTimeout(r,15));return {verified:true};});
 expect(await drainTasks({orgId:'org',maxTasks:3,concurrency:2})).toBe(3);
 expect(m.run.mock.calls.map(c=>c[1].id).sort()).toEqual(['a','b','c']);
 expect(m.updates.some(u=>u.table==='job_tasks'&&u.status==='queued'&&u.attempts===0)).toBe(true);
});
it('returns the continuing worker instead of creating a same-task hot loop',async()=>{
 m.queue=[m.queue[0]];m.run.mockResolvedValue({continuation:true});expect(await drainTasks({orgId:'org',concurrency:1})).toBe(1);expect(m.run).toHaveBeenCalledTimes(1);
});

it('claims newly unlocked composition after idle peers see no eligible task',async()=>{
 const reader={id:'reader',job_id:'job',org_id:'org',status:'running',attempts:1,input:{phase:'saved_reports'}};
 const composer={...reader,id:'composer',input:{phase:'compose'}};m.queue=[reader];
 m.run.mockImplementation(async(_job:any,task:any)=>{if(task.id==='reader'){await new Promise(r=>setTimeout(r,15));m.queue.push(composer);}return {complete:true};});
 expect(await drainTasks({orgId:'org',maxTasks:2,concurrency:2})).toBe(2);
 expect(m.run.mock.calls.map(c=>c[1].id)).toEqual(['reader','composer']);
});
