import type {SupabaseClient} from '@supabase/supabase-js';
import {eligibleKnowledge} from './knowledge-evidence';
import {inFlightRead} from './connectors/inflight-read';

// Split uploads may have identical titles. Use the indexed author and the
// complete, unique series. Never infer document IDs from a surname.
export function namedClass(task:string){
 const name=/\b([a-z]{3,36})(?:['’]s)?\s+(?:(?:sales|selling|closing|copywriting)\s+)?master\s*class\b/i.exec(task)?.[1];
 return name&&!/^(?:the|our|this|that|sales|your|from|use|using|apply|video|new|saved)$/i.test(name)?name.toLowerCase():undefined;
}

export async function classRefs(db:SupabaseClient,org:string,author:string){
 if(!/^[a-z]{3,36}$/.test(author))return [];
 return inFlightRead(JSON.stringify(['training-series',org,author]),AbortSignal.timeout(6500),async()=>{
  const result=await db.from('knowledge_objects')
    .select('name,ref,source_expert,status,effective_from,effective_until,internal_validation')
    .eq('org_id',org).eq('intelligence_class','playbook').eq('object_type','framework')
    .eq('status','active').ilike('source_expert','%'+author)
    .limit(33).abortSignal(AbortSignal.timeout(5500));
  if(result.error||!result.data||result.data.length>32)return [];
  const rows=result.data.filter(r=>eligibleKnowledge(r,'current')&&r.source_expert?.toLowerCase().split(/\s+/).at(-1)===author);
  if(new Set(rows.map(r=>JSON.stringify([r.source_expert,r.name]))).size!==1)return [];
  return rows.map(r=>r.ref as string).sort();
 }).catch(()=>[]);
}
