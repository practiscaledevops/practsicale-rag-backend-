import type {SupabaseClient} from '@supabase/supabase-js';
/** Invalidation signal only: it grants no access and supplies no report facts.
 * Rendering still rechecks current org/source fingerprints and requested filters.
 * Any org clock change may cause a harmless refresh; no foreign-org state enters.
 */
export async function recordingIndexRevision(db:SupabaseClient,orgId:string,signal:AbortSignal){
 const deadline=AbortSignal.any([signal,AbortSignal.timeout(8000)]);
 const result=await db.from('scoring_recording_times').select('document_id,source_fingerprint,verified_at',{count:'exact'}).eq('org_id',orgId).order('verified_at',{ascending:false}).order('document_id').order('source_fingerprint').limit(1).abortSignal(deadline);
 if(result.error||result.count==null)throw Error('Verified clock index revision unavailable');
 return {policy:'current-verified-recording-index-v2',count:result.count,latest:result.data?.[0]??null};
}
