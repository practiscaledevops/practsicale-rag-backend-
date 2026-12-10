import {z} from 'zod';
import {supabaseAdmin} from '@/lib/supabase';
import {requireCurrentWorkerAccess} from './worker-access';
import {stableEvidenceJson} from './stable-evidence';
import {digest,splitTranscript,validateEvidence,EXTRACTION_POLICY,type Chunk} from './historical/schema';
import {VERIFICATION_POLICY,VERIFIED_SEGMENT_POLICY_VERSION} from './historical/verified-segment';
import type {CallAnalysis} from './historical/report';
import type {Job} from './engine';

const hash=z.string().regex(/^[a-f0-9]{64}$/);
const uuid=z.string().uuid();
export const VERIFIED_READER_CACHE_VERSION=1;
/** Bump the manual version when schema, splitting, repair or verifier semantics
 * change. Actual extraction/verifier prompts and selected model IDs are hashed
 * too; old policy-less checkpoints are never promoted into a current cache. */
export function verifiedReaderPolicyFingerprint(input:{extractorModelId:string;verificationModelId:string;readerKind:string}){
 return digest(stableEvidenceJson({format:VERIFIED_READER_CACHE_VERSION,manualVersion:VERIFIED_SEGMENT_POLICY_VERSION,schema:'segmentResult-v1',parentChars:18000,adaptiveChars:6000,extractorPolicy:EXTRACTION_POLICY,verifierPolicy:VERIFICATION_POLICY,...input}));
}
type Source={chunks:Chunk[];metadata:Record<string,unknown>};
export type ReaderCacheContext={job:Pick<Job,'id'|'org_id'|'type'|'params'>;documentId:string;source:Source;card:CallAnalysis['card'];policyFingerprint:string;signal:AbortSignal};
export type CacheableCallAnalysis=CallAnalysis & {verificationPolicyFingerprint?:string};
export function verifiedReaderCacheKey(context:ReaderCacheContext){
 return {org_id:uuid.parse(context.job.org_id),document_id:uuid.parse(context.documentId),source_fingerprint:digest(stableEvidenceJson(context.source)),card_fingerprint:digest(stableEvidenceJson(context.card)),policy_fingerprint:hash.parse(context.policyFingerprint)};
}
/** A permission denial is not a cache miss: it must stop reuse before the DB
 * lookup. Cache transport/table failures alone are optional optimization misses. */
export async function readVerifiedReaderCache(context:ReaderCacheContext):Promise<(CacheableCallAnalysis & {cacheProvenance:{verifiedAt:string;sourceJobId:string|null;sourceTaskId:string|null;sourceFingerprint:string;policyFingerprint:string}})|null>{
 await requireCurrentWorkerAccess(context.job,context.signal);
 try{
  const key=verifiedReaderCacheKey(context);
  const response=await supabaseAdmin().from('verified_reader_cache').select('analysis,verified_at,source_job_id,source_task_id,format_version').match(key).abortSignal(AbortSignal.any([context.signal,AbortSignal.timeout(3000)])).maybeSingle();
  if(response.error||!response.data||response.data.format_version!==VERIFIED_READER_CACHE_VERSION)return null;
  const analysis=validatedAnalysis(response.data.analysis,context,true);if(!analysis)return null;
  const stamp=z.string().datetime({offset:true}).safeParse(response.data.verified_at);if(!stamp.success)return null;
  return {...analysis,cacheProvenance:{verifiedAt:stamp.data,sourceJobId:uuid.nullable().parse(response.data.source_job_id),sourceTaskId:uuid.nullable().parse(response.data.source_task_id),sourceFingerprint:key.source_fingerprint,policyFingerprint:key.policy_fingerprint}};
 }catch{return null;}
}
/** Only complete policy-stamped findings from the current source are eligible.
 * The stamp must have been checkpointed before extraction; this function never
 * creates it and cannot certify legacy or mixed-policy accepted findings. */
export function validatedAnalysis(value:unknown,context:ReaderCacheContext,matchedStableSourceKey=false):CacheableCallAnalysis|null{
 try{
  const parsed=z.object({documentId:z.string(),card:z.record(z.unknown()),metadata:z.record(z.unknown()),fingerprint:z.string(),segmentCount:z.number().int().positive(),missingTranscript:z.literal(false),verificationPolicyFingerprint:hash,segments:z.array(z.object({index:z.number().int().nonnegative(),finding:z.unknown(),error:z.unknown().optional()}))}).parse(value);
  if(parsed.documentId!==context.documentId||parsed.verificationPolicyFingerprint!==context.policyFingerprint||stableEvidenceJson(parsed.card)!==stableEvidenceJson(context.card)||stableEvidenceJson(parsed.metadata)!==stableEvidenceJson(context.source.metadata))return null;
  if(!matchedStableSourceKey&&parsed.fingerprint!==digest(JSON.stringify(context.source)))return null;
  const parts=splitTranscript(context.source.chunks);
  if(parts.length!==parsed.segmentCount||parsed.segments.length!==parts.length||new Set(parsed.segments.map(segment=>segment.index)).size!==parts.length||parsed.segments.some(segment=>segment.index>=parts.length||!segment.finding||segment.error!==undefined))return null;
  const segments=parsed.segments.map(segment=>{
   // Adaptive recovery splits an original 18k part again at 6k. Reconstruct
   // those exact nested IDs, not guessed UUID-prefix matches.
   const chunks=[...parts[segment.index],...splitTranscript(parts[segment.index],6000).flat(),{id:'source-metadata',content:JSON.stringify(context.source.metadata),metadata:{source_kind:'consultant_report'}}];
   const finding=validateEvidence(structuredClone(segment.finding),chunks);
   const warnings=(segment.finding as {verificationWarnings?:unknown}).verificationWarnings;
   return {index:segment.index,finding:{...finding,...(Array.isArray(warnings)&&warnings.every(warning=>typeof warning==='string')?{verificationWarnings:warnings}:{})}};
  }).sort((a,b)=>a.index-b.index);
  return {documentId:context.documentId,card:structuredClone(context.card),metadata:structuredClone(context.source.metadata),fingerprint:digest(JSON.stringify(context.source)),segmentCount:parts.length,missingTranscript:false,verificationPolicyFingerprint:context.policyFingerprint,segments};
 }catch{return null;}
}
export async function writeVerifiedReaderCache(context:ReaderCacheContext,analysis:CacheableCallAnalysis,sourceTaskId:string):Promise<boolean>{
 try{
  const clean=validatedAnalysis(analysis,context);if(!clean)return false;
  await requireCurrentWorkerAccess(context.job,context.signal);
  const key=verifiedReaderCacheKey(context);
  const result=await supabaseAdmin().from('verified_reader_cache').upsert({...key,format_version:VERIFIED_READER_CACHE_VERSION,analysis:clean,segment_count:clean.segmentCount,source_job_id:uuid.parse(context.job.id),source_task_id:uuid.parse(sourceTaskId)},{onConflict:'org_id,document_id,source_fingerprint,card_fingerprint,policy_fingerprint',ignoreDuplicates:true}).abortSignal(AbortSignal.any([context.signal,AbortSignal.timeout(3000)]));
  return !result.error;
 }catch{return false;}
}
