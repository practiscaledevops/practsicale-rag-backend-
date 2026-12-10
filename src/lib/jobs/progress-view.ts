import {supabaseAdmin} from '@/lib/supabase';
import {allJobTasks,type Job} from './engine';
type ProgressJob=Pick<Job,'id'|'org_id'|'type'|'title'|'status'|'total_tasks'|'completed_tasks'|'failed_tasks'|'finished_at'|'params'|'result'>;
// Project JSONB fields in Postgres: polling must not transfer the full evidence
// inventory, source roster, or raw transcript findings through either server.
const fields=['coverage','deliverable','deliverableError','request','selectionLimitation','totalCalls','consultants'] as const;
export const PROGRESS_COLUMNS=['id','org_id','type','title','status','total_tasks','completed_tasks','failed_tasks','finished_at',
 'requesterEmail:params->>requesterEmail','apiKeyId:params->>apiKeyId','evidenceMode:params->>evidenceMode','selectedCallCount:params->selectedCallCount',...fields.map(k=>'progress_'+k+':result->'+k)].join(',');
export async function getJobProgress(jobId:string,orgId:string){
 const r=await supabaseAdmin().from('jobs').select(PROGRESS_COLUMNS).eq('id',jobId).eq('org_id',orgId).maybeSingle();
 if(r.error)throw Error('Saved job progress is temporarily unavailable');
 if(!r.data)return null;
 const row=r.data as unknown as Omit<ProgressJob,'params'|'result'> & Record<string,unknown>;
 const result:Record<string,unknown>={};for(const field of fields)if(row['progress_'+field]!=null)result[field]=row['progress_'+field];
 result.detailsAvailable=!!result.coverage;
 const tasks=await allJobTasks(jobId,orgId,false);
 return {job:{...row,params:{requesterEmail:row.requesterEmail,apiKeyId:row.apiKeyId},result} as ProgressJob,tasks};
}
