import {taskGuidance} from '../task-guidance';
import type {ScopeFilters} from '../auth/scope';
import {supabaseAdmin} from '../supabase';
import {writingDirection,resolveWritingFramework} from '../writing-framework';
import {stableEvidenceJson} from './stable-evidence';

// Preserve the complete versioned framework with the job. Its sections must
// never compete with (or displace) the bounded call evidence and raw counts.
export type ResearchGuidance=Awaited<ReturnType<typeof taskGuidance>>&{writingFramework?:{ref:string;version:number;context:string}};
export async function researchGuidance(org:string,query:string,scope:ScopeFilters):Promise<ResearchGuidance>{
 const d=writingDirection(query);
 const [base,selected]=await Promise.all([taskGuidance(org,query,scope),
  d?resolveWritingFramework(supabaseAdmin(),org,scope,d):null]);
 const guide=selected?.guide;
 if(!guide){
  if(selected?.required)throw Error('The requested writing framework is unavailable in the selected sources.');
  return base;
 }
 return {...base,chunks:base.chunks.filter(c=>c.document_id!==guide.object.document_id),
  writingFramework:{ref:guide.object.ref,version:guide.object.version,context:guide.context}};
}

// The saved follow-up projection retains its original size and authorization
// checks. The composition fingerprint also covers the editorial source.
export function compositionPrompt(snapshot:string,guidance:ResearchGuidance){
 return guidance.writingFramework?stableEvidenceJson({...JSON.parse(snapshot),writingFramework:guidance.writingFramework}):snapshot;
}
