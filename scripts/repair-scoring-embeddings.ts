// Repair only missing vectors for one explicitly selected organization. Restart
// resumes from NULL rows; writes never replace existing vectors or source text.
import { loadEnvConfig } from '@next/env';
import {REPAIR_MODEL,repairInput,validateRepairCandidates,buildRepairUpdates,type RepairCandidate} from '../src/lib/scoring-embedding-repair';
loadEnvConfig(process.cwd());
process.env.EMBEDDINGS_STRICT='1';
const option=(name:string)=>{const at=process.argv.indexOf(name);return at<0?undefined:process.argv[at+1];};
async function main(){
  const org=option('--org');
  if(!org||!/^[0-9a-f-]{36}$/i.test(org))throw Error('An explicit --org UUID is required; all-organization repair is forbidden');
  const size=Number(option('--batch-size')??100),maxBatches=Number(option('--max-batches')??1000);
  if(!Number.isInteger(size)||size<1||size>100||!Number.isInteger(maxBatches)||maxBatches<1||maxBatches>1000)throw Error('Invalid bounded repair batch options');
  if((process.env.EMBEDDING_MODEL??REPAIR_MODEL)!==REPAIR_MODEL||Number(process.env.EMBEDDING_DIM??1024)!==1024)throw Error('Repair requires configured text-embedding-3-large at1024 dimensions');
  const apply=process.argv.includes('--apply');
  const {supabaseAdmin}=await import('../src/lib/supabase');
  const db=supabaseAdmin();let after:string|null=null,repaired=0,skipped=0,scanned=0;
  for(let batch=0;batch<maxBatches;batch++){
    const result=await db.rpc('read_missing_scoring_embeddings',{p_org_id:org,p_limit:size,p_after:after});
    if(result.error)throw Error(result.error.message);
    const rows=(result.data??[]) as RepairCandidate[];
    if(!rows.length)break;
    validateRepairCandidates(rows);scanned+=rows.length;after=rows.at(-1)!.id;
    if(apply){
      // Import only after the explicit scoped selection has been validated.
      const {embedForIngest}=await import('../src/lib/embeddings');
      const vectors=await embedForIngest(rows.map(repairInput));
      const updates=buildRepairUpdates(rows,vectors);
      let write;
      for(let attempt=0;attempt<3;attempt++){
        write=await db.rpc('repair_missing_scoring_embeddings',{p_org_id:org,p_rows:updates});
        if(!write.error)break;
        if(attempt===2)throw Error(write.error.message);
      }
      const changed=write?.data?.length??0;repaired+=changed;skipped+=rows.length-changed;
    }
    console.log(JSON.stringify({org,batch:batch+1,scanned,repaired,skipped,dryRun:!apply}));
  }
  const sources=await db.from('data_sources').select('id').eq('org_id',org).eq('source_type','call_score').eq('is_active',true);
  if(sources.error)throw Error(sources.error.message);
  const ids=(sources.data??[]).map(source=>source.id);
  const remaining=ids.length?await db.from('chunks').select('id',{count:'exact',head:true}).eq('org_id',org).in('data_source_id',ids).is('embedding',null):{error:null,count:0};
  if(remaining.error)throw Error(remaining.error.message);
  console.log(JSON.stringify({org,scanned,repaired,skipped,remainingActiveScoringNull:remaining.count,dryRun:!apply}));
  if(apply&&(remaining.count??0)>0)throw Error('Repair pass incomplete; rerun the same scoped command to resume remaining NULL vectors');
}
main().catch(error=>{console.error(error instanceof Error?error.message:'Repair failed');process.exitCode=1;});
