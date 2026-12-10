import type {SupabaseClient} from '@supabase/supabase-js';
import type {ScopeFilters} from '@/lib/auth/scope';
/** An edit reopens server-stored evidence, not prior assistant claims. */
export function completedResearchReference(query:string,history:readonly {role:string;content:string}[]):string|null {
 if(!/\b(rewrite|revise|shorten|expand|translate|polish|warmer|tone|turn (?:it|that|this)|make (?:it|that|this))\b/i.test(query)||/\b(today|yesterday|latest|new calls?|refresh|current|ghl|crm|payroll|20\d{2})\b/i.test(query))return null;
 const answer=[...history].reverse().find(t=>t.role==='assistant')?.content??'';
 return /\[Completed research job: ([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\]/i.exec(answer)?.[1]??null;
}
export async function readCompletedResearch(db:SupabaseClient,orgId:string,keyId:string,email:string,id:string,scope:ScopeFilters,latestTask?:string){
 const r=await db.from('jobs').select('type,status,params,result,finished_at').eq('id',id).eq('org_id',orgId).maybeSingle();
 if(r.error||!r.data||r.data.type!=='call_research'||r.data.status!=='completed'||r.data.params?.apiKeyId!==keyId||r.data.params?.requesterEmail!==email||!r.data.result?.deliverable||!r.data.result?.researchContext)throw Error('Completed research is unavailable or outside your current access.');
 const same=(a:unknown,b:string[])=>Array.isArray(a)&&JSON.stringify([...a].sort())===JSON.stringify([...b].sort());
 const old=r.data.params.scope;
 if(!old||!same(old.sourceTypes,scope.sourceTypes)||!same(old.dataSourceIds,scope.dataSourceIds)||!same(old.collectionIds,scope.collectionIds))throw Error('Source scope changed; reopen the result under its authorized scope.');
 const record=(value:unknown):Record<string,unknown>|null=>value&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:null;
 const snapshot=record(r.data.result.synthesisEvidence),projected=record(snapshot?.callEvidence);
 if(r.data.result.synthesisEvidence!=null&&(!snapshot||!projected||JSON.stringify(snapshot).length>60000))throw Error('Saved bounded research evidence is unavailable or invalid.');
 const focusedEdit=!!latestTask&&/\b(rewrite|revise|shorten|translate|polish|warmer|tone|voice[ -]?note|make (?:it|this|that)|turn (?:it|this|that))\b/i.test(latestTask)&&!/\b(analy[sz]e|analysis|compare|comparison|new calls?|fresh|latest|current|all concerns|every concern|all rankings|all canonical)\b/i.test(latestTask);
 let research:Record<string,unknown>;
 if(projected&&focusedEdit){
  research={};
  // A rewrite needs the validated focus and its qualifications, not every
  // canonical row or raw membership from the historical corpus.
  for(const field of ['focusConcerns','focusRanking','rankingSummary','coverage','statistics','semanticCoverage','semanticWarningSummary','qualifications'])if(Object.prototype.hasOwnProperty.call(projected,field))research[field]=projected[field];
 }else research=projected??{...r.data.result.researchContext,semanticConcerns:r.data.result.semanticConcerns??r.data.result.researchContext.semanticConcerns??null};
 return {verifiedAt:r.data.finished_at,selectionLimitation:r.data.result.selectionLimitation,request:r.data.result.request,completedDraft:r.data.result.deliverable,research,
  ...(snapshot&&projected?{guidance:Array.isArray(snapshot.guidance)?snapshot.guidance:[],guidanceWarning:typeof snapshot.guidanceWarning==='string'?snapshot.guidanceWarning:null,
   projectionCoverage:{...(record(snapshot.projectionCoverage)??{}),followupMode:focusedEdit?'focused_edit':'bounded_analysis',omittedForEdit:focusedEdit?['canonicalRanking','fullCountDistribution','fullFrequencyBins','executionInventory']:[]},
   projectionNote:focusedEdit?'Focused edit of the verified saved draft. Aggregate ranking tables, distributions and raw inventories were omitted from this rewrite context; full source analysis remains in the referenced saved job. Focus counts, coverage, warnings, guidance and qualifications are retained.':'Uses the saved bounded synthesis evidence; full raw source analysis remains in the referenced job.'}:{followupMode:'legacy_snapshot',guidance:undefined,guidanceWarning:undefined,projectionCoverage:undefined,projectionNote:undefined}),
  fullSavedResearchJobId:id,
  note:'Completed job evidence snapshot, not a fresh call or CRM query. Use for the requested edit; do not present it as current live data.'};

}
