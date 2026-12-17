import {taskGuidance} from '../task-guidance';
import type {ScopeFilters} from '../auth/scope';
import {supabaseAdmin} from '../supabase';
import {writingDirection} from '../writing-framework';
import {sourceBrief} from '../source-brief';
import {resolveSourceGuidance,sourceUse,referralUse} from '../source-guidance';
import {stableEvidenceJson} from './stable-evidence';

// Preserve the complete versioned framework with the job. Its sections must
// never compete with (or displace) the bounded call evidence and raw counts.
type GuideSnapshot={ref:string;version:number;context:string};
export type ResearchGuidance=Awaited<ReturnType<typeof taskGuidance>>&{
 writingFramework?:GuideSnapshot;
 sourceGuides?:GuideSnapshot[];
};
export async function researchGuidance(org:string,query:string,scope:ScopeFilters):Promise<ResearchGuidance>{
 const plan=sourceBrief(query);
 const d=writingDirection(plan.task);
 const [base,selected]=await Promise.all([taskGuidance(org,plan.task,scope),
  d||plan.process||plan.refs.length?resolveSourceGuidance(supabaseAdmin(),org,scope,plan,d):null]);
 if(!selected)return base;
 const {guide,support}=selected;
 if(!guide&&selected.required&&(!selected.explicit||!support.length))throw Error('The requested source or writing framework is unavailable in the selected sources.');
 if(!guide&&!support.length)return base;
 const documents=new Set([guide,...support].map(g=>g?.object.document_id));
 return {...base,chunks:base.chunks.filter(c=>!documents.has(c.document_id)),
  ...(guide?{writingFramework:{ref:guide.object.ref,version:guide.object.version,context:guide.context}}:{}),
  ...(support.length?{sourceGuides:support.map((g,i)=>({ref:g.object.ref,version:g.object.version,
    context:(i===0?sourceUse+' '+(plan.process?referralUse:'')+'\n':'')+g.context}))}:{})};
}

// The saved follow-up projection retains its original size and authorization
// checks. The composition fingerprint also covers the editorial source.
export function compositionPrompt(snapshot:string,guidance:ResearchGuidance){
 if(!guidance.writingFramework&&!guidance.sourceGuides?.length)return snapshot;
 return stableEvidenceJson({...JSON.parse(snapshot),
  ...(guidance.writingFramework?{writingFramework:guidance.writingFramework}:{}),
  ...(guidance.sourceGuides?.length?{sourceGuides:guidance.sourceGuides}:{})});
}
