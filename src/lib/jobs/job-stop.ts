import {supabaseAdmin} from '@/lib/supabase';
import {JobStoppedError} from './job-stop-error';
export {JobStoppedError,isJobStoppedError} from './job-stop-error';
export async function requireRunningJob(job:{id:string;org_id:string},signal:AbortSignal):Promise<void>{
 const result=await supabaseAdmin().from('jobs').select('status').eq('id',job.id).eq('org_id',job.org_id).abortSignal(signal).maybeSingle();
 if(result.error||!result.data)throw new Error('Current saved-job status is unavailable');
 if(result.data.status!=='running')throw new JobStoppedError();
}
