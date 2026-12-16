import type {JobTask} from './engine';
import {supabaseAdmin} from '../supabase';
import {renderVerified,type SeriesCheckpoint} from './script-batches';
import {readScript} from '../script-series';
import {scriptCapacityIssue} from '../script-workload';

/** Project only completed scripts. Neither per-section drafts nor verifier
 * feedback, the creative plan or source material belong on a progress feed. */
export function verifiedProgress(series?:SeriesCheckpoint){
  if(!series || series.format!==2 || !series.spec || !Array.isArray(series.items) ||
    series.spec.count!==series.items.length || scriptCapacityIssue(series.spec))return [];
  const total=series.spec.count;
  const sections=Math.max(1,Math.ceil(series.spec.minutes/8));
  return series.items.flatMap((row,i)=>{
    if(row?.verified!==true || row.pending)return [];
    const parts=sections===1?[row.draft]:row.parts;
    if(!Array.isArray(parts)||parts.length!==sections||
       !parts.every(part=>typeof part==='string'&&readScript(part))||
       (sections===1&&row.parts?.length))return [];
    const text=renderVerified(series,i);
    return text?[{type:'verified_script' as const,number:i+1,total,text}]:[];
  });
}

/** Call only after the current owner and source grant have been checked.
 * Fetch a single compose checkpoint only when the verified count advances. */
export async function readVerifiedProgress(orgId:string,jobId:string,tasks:JobTask[],seen:string|null){
  if(seen===null||!/^\d{1,8}$/.test(seen))return;
  const task=tasks.find(t=>t.phase==='compose' && (t.status==='queued'||t.status==='running'));
  const count=Number(task?.label.match(/^(\d+) of \d+ scripts verified\b/)?.[1]);
  if(!task || !count || count===Number(seen))return;
  const {data,error}=await supabaseAdmin().from('job_tasks').select('series:result->series')
    .eq('org_id',orgId).eq('job_id',jobId).eq('id',task.id).in('status',['queued','running']).maybeSingle();
  if(error||!data)return;
  return verifiedProgress((data as unknown as {series?:SeriesCheckpoint}).series);
}
