import {isJobStoppedError} from '@/lib/jobs/job-stop-error';
import {digest,splitTranscript,type Chunk,type SegmentResult} from './schema';
import {stableEvidenceJson} from '../stable-evidence';
import {recoverableSegmentError,segmentHasRecovery,type SegmentRecovery} from '../research-budget';

export type AdaptivePart={index:number;attempts:number;running?:boolean;finding?:SegmentResult;error?:string};
export type AdaptiveSegment={version:1;fingerprint:string;partCount:number;parts:AdaptivePart[];history:{index:number;attempt:number;error:string;unknownPaidOutcome:boolean}[]};
export type AdaptiveRecovery={adaptiveSegments?:Record<string,AdaptiveSegment>};
type ReaderResult={segments:{index:number;finding?:SegmentResult;error?:string}[]}&SegmentRecovery&AdaptiveRecovery;

/** Exposed to queue recovery: complete siblings and exhausted child attempts
 * are not restarted. Authorization/source-version checks remain in the worker.
 */
export function readerHasRecoverableWork(result:ReaderResult){
 if(segmentHasRecovery(result))return true;
 return result.segments.some(s=>!s.finding&&!!s.error&&recoverableSegmentError(s.error)&&(result.segmentAttempts?.[s.index]??1)>=3&&adaptiveCanContinue(result.adaptiveSegments?.[s.index]));
}
function adaptiveCanContinue(state:AdaptiveSegment|undefined){return !state||state.parts.every(p=>!!p.finding||p.attempts<2);}
const unique=<T>(items:T[])=>[...new Map(items.map(item=>[stableEvidenceJson(item),item])).values()];
/** Every child has independently passed literal and model verification. Merge
 * supported spans, never splice quotes or infer a whole-call causal conclusion.
 */
export function mergeAdaptiveFindings(findings:SegmentResult[]):SegmentResult{
 if(!findings.length)throw Error('No verified adaptive findings');
 const scalar=(key:'qualification'|'willing'|'financiallyAble'|'paymentAttempt')=>{const values=unique(findings.map(f=>f[key]));return values.length===1?values[0]:'undetermined';};
 const accuracy=unique(findings.map(f=>f.reportingAccuracy));
 const offers=unique(findings.map(f=>f.offerVersion));
 return {
  clientStated:unique(findings.flatMap(f=>f.clientStated)),consultantReported:unique(findings.flatMap(f=>f.consultantReported)),reasons:unique(findings.flatMap(f=>f.reasons)),executionFailures:unique(findings.flatMap(f=>f.executionFailures)),successfulBehaviors:unique(findings.flatMap(f=>f.successfulBehaviors)),reportingEvidence:unique(findings.flatMap(f=>f.reportingEvidence)),
  reportingAccuracy:accuracy.length===1?accuracy[0]:'unverifiable',qualification:scalar('qualification') as SegmentResult['qualification'],willing:scalar('willing') as SegmentResult['willing'],financiallyAble:scalar('financiallyAble') as SegmentResult['financiallyAble'],paymentAttempt:scalar('paymentAttempt') as SegmentResult['paymentAttempt'],offerVersion:offers.length===1?offers[0]:null,
 };
}

export async function advanceAdaptiveReader(input:{chunks:Chunk[];metadata:Record<string,unknown>;payload:Record<string,unknown>;state?:AdaptiveSegment;hasTime:()=>boolean;save:(state:AdaptiveSegment)=>Promise<void>;extract:(payload:Record<string,unknown>,chunks:Chunk[])=>Promise<SegmentResult>}){
 const pieces=splitTranscript(input.chunks,6000),fingerprint=digest(stableEvidenceJson({pieces,metadata:input.metadata,payload:input.payload}));
 const state:AdaptiveSegment=input.state?structuredClone(input.state):{version:1,fingerprint,partCount:pieces.length,parts:pieces.map((_,index)=>({index,attempts:0})),history:[]};
 if(state.version!==1||state.fingerprint!==fingerprint||state.partCount!==pieces.length)throw Error('Adaptive transcript version changed; verified evidence retained');
 if(!pieces.length)throw Error('Adaptive source is empty');
 for(const part of state.parts){
  if(part.finding)continue;
  if(part.running){state.history.push({index:part.index,attempt:part.attempts,error:'Interrupted adaptive attempt; provider outcome unknown. Prior reservation retained.',unknownPaidOutcome:true});part.running=false;}
  if(part.attempts>=2)return {state,error:'Adaptive reader exhausted two attempts for a subpart. No unverified findings accepted.'};
  if(!input.hasTime()){await input.save(state);return {state,continuation:true};}
  part.attempts++;part.running=true;delete part.error;await input.save(state);
  try{
   part.finding=await input.extract({...input.payload,adaptivePart:part.index+1,adaptiveParts:pieces.length,previousFailureRecovery:true},[...pieces[part.index],{id:'source-metadata',content:JSON.stringify(input.metadata),metadata:{source_kind:'consultant_report'}}]);
   part.running=false;await input.save(state);
  }catch(error){
   if(isJobStoppedError(error))throw error;
   // Checkpoint/source fencing errors must propagate; do not record a lost
   // lease as a provider failure or continue spending under an old lease.
   if(error instanceof Error&&/checkpoint lease lost|version changed|access.*denied/i.test(error.message))throw error;
   part.running=false;part.error=error instanceof Error?error.message.slice(0,500):'Adaptive provider failure';
   state.history.push({index:part.index,attempt:part.attempts,error:part.error,unknownPaidOutcome:error instanceof Error&&/Timeout|Abort/.test(error.name)});await input.save(state);
   return part.attempts<2?{state,continuation:true}:{state,error:'Adaptive reader exhausted two attempts for a subpart. No unverified findings accepted.'};
  }
 }
 return {state,finding:mergeAdaptiveFindings(state.parts.map(p=>p.finding!))};
}
