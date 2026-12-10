import {it,expect,vi,beforeEach} from 'vitest';
const m=vi.hoisted(()=>({requests:[] as any[],fail:false}));
vi.mock('@/lib/jobs/handlers',()=>({JOB_HANDLERS:{}}));
vi.mock('@/lib/supabase',()=>({supabaseAdmin:()=>({from:()=>{let start=0,end=499;const q:any={select:(columns:string)=>{m.requests.push({columns});return q},eq:()=>q,order:()=>q,range:(a:number,b:number)=>{start=a;end=b;return q},then:(resolve:any)=>Promise.resolve({data:Array.from({length:2501},(_,i)=>({id:String(i),idx:i})).slice(start,end+1),error:m.fail?{message:'unavailable'}:null}).then(resolve)};return q}})}));
import {allJobTasks} from '@/lib/jobs/engine';
beforeEach(()=>{m.requests=[];m.fail=false;});
it('does not truncate final aggregation at the PostgREST default page size',async()=>{expect(await allJobTasks('job','org')).toHaveLength(2501);expect(m.requests).toHaveLength(6);expect(m.requests.every(r=>r.columns.split(',').map((c:string)=>c.trim()).includes('result'))).toBe(true);});
it('uses a light column projection for progress, retaining complete result reads for finalization',async()=>{await allJobTasks('job','org',false);expect(m.requests).toHaveLength(6);const expected=['id','job_id','org_id','idx','label','status','phase:input->>phase','callCount:input->callCount','reportsRead:result->reportsRead'];for(const request of m.requests){const columns=request.columns.split(',').map((c:string)=>c.trim());expect(columns).toEqual(expected);expect(columns).not.toContain('result');expect(columns).not.toContain('input');expect(columns).not.toContain('error');}});
it('fails closed instead of computing a partial job total on page errors',async()=>{m.fail=true;await expect(allJobTasks('job','org')).rejects.toThrow('Complete job task');});
