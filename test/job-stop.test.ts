import {it,expect,vi} from 'vitest';
const m=vi.hoisted(()=>({status:'running',error:null as any,queries:[] as any[]}));
vi.mock('@/lib/supabase',()=>({supabaseAdmin:()=>({from:()=>{const q:any={select:()=>q,eq:(...args:any[])=>{m.queries.push(args);return q;},abortSignal:()=>q,maybeSingle:async()=>({data:{status:m.status},error:m.error})};return q;}})}));
import {requireRunningJob,isJobStoppedError} from '@/lib/jobs/job-stop';
it('checks current org/job status and stops canceled work',async()=>{m.status='running';await requireRunningJob({id:'job',org_id:'org'},new AbortController().signal);expect(m.queries).toContainEqual(['org_id','org']);m.status='canceled';await expect(requireRunningJob({id:'job',org_id:'org'},new AbortController().signal)).rejects.toSatisfy(isJobStoppedError);});
it('fails closed when current status cannot be verified',async()=>{m.error=Error('db');await expect(requireRunningJob({id:'job',org_id:'org'},new AbortController().signal)).rejects.toThrow('unavailable');});
