import type {SupabaseClient} from "@supabase/supabase-js";
const uuid=(value:unknown):value is string=>typeof value==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value);

/** Called only after document publication, including an unchanged-body replay.
 * SQL is a no-op unless an active scoring source currently has missing vectors. */
export async function enqueueScoringEmbeddingRecovery(db:SupabaseClient,params:{orgId:string;dataSourceId?:string|null;sourceType:string;metadata?:Record<string,unknown>}){
 const record=params.metadata?.source_record_id;
 if(!params.dataSourceId||!['call_score','transcript'].includes(params.sourceType)||!uuid(record))return;
 const result=await db.rpc('enqueue_scoring_embedding_repair',{p_org_id:params.orgId,p_source_id:params.dataSourceId,p_record_id:record});
 if(result.error)throw Error('Embedding recovery could not be durably scheduled');
}

