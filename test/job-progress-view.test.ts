import {it,expect,vi} from 'vitest';
const m=vi.hoisted(()=>({columns:'',fail:false}));
vi.mock('@/lib/supabase',()=>({supabaseAdmin:()=>({from:()=>{const q:any={select:(c:string)=>{m.columns=c;return q},eq:()=>q,maybeSingle:async()=>({error:m.fail?{message:'timeout'}:null,data:{id:'job',type:'call_research',requesterEmail:'owner',apiKeyId:'key',progress_coverage:{analyzedCalls:60,snapshotCalls:61},progress_deliverable:null,progress_request:'brief'}})};return q}})}));
vi.mock('@/lib/jobs/engine',()=>({allJobTasks:async()=>[{idx:0,status:'completed'}]}));
import {getJobProgress} from '@/lib/jobs/progress-view';
it('projects only bounded progress fields before the database transfer',async()=>{const r=await getJobProgress('job','org');expect(r?.job.result).toMatchObject({coverage:{analyzedCalls:60,snapshotCalls:61},request:'brief',detailsAvailable:true});expect(r?.job.params).toEqual({requesterEmail:'owner',apiKeyId:'key'});expect(m.columns.split(',')).not.toContain('result');expect(m.columns.split(',')).not.toContain('params');expect(m.columns).not.toMatch(/researchContext|reports|selectedCalls|semanticConcerns/);});
it('never substitutes empty progress on database failure',async()=>{m.fail=true;await expect(getJobProgress('job','org')).rejects.toThrow('temporarily unavailable');});
