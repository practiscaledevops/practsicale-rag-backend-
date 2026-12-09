import type {SupabaseClient} from '@supabase/supabase-js';
import type {ScopeFilters} from '@/lib/auth/scope';
/** An edit reopens server-stored evidence, not prior assistant claims. */
export function completedResearchReference(query:string,history:readonly {role:string;content:string}[]):string|null {
 if(!/\b(rewrite|revise|shorten|expand|translate|polish|warmer|tone|turn (?:it|that|this)|make (?:it|that|this))\b/i.test(query)||/\b(today|yesterday|latest|new calls?|refresh|current|ghl|crm|payroll|20\d{2})\b/i.test(query))return null;
 const answer=[...history].reverse().find(t=>t.role==='assistant')?.content??'';
 return /\[Completed research job: ([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\]/i.exec(answer)?.[1]??null;
}
export async function readCompletedResearch(db:SupabaseClient,orgId:string,keyId:string,email:string,id:string,scope:ScopeFilters){
 const r=await db.from('jobs').select('type,status,params,result,finished_at').eq('id',id).eq('org_id',orgId).maybeSingle();
 if(r.error||!r.data||r.data.type!=='call_research'||r.data.status!=='completed'||r.data.params?.apiKeyId!==keyId||r.data.params?.requesterEmail!==email||!r.data.result?.deliverable||!r.data.result?.researchContext)throw Error('Completed research is unavailable or outside your current access.');
 const same=(a:unknown,b:string[])=>Array.isArray(a)&&JSON.stringify([...a].sort())===JSON.stringify([...b].sort());
 const old=r.data.params.scope;
 if(!old||!same(old.sourceTypes,scope.sourceTypes)||!same(old.dataSourceIds,scope.dataSourceIds)||!same(old.collectionIds,scope.collectionIds))throw Error('Source scope changed; reopen the result under its authorized scope.');
 return {verifiedAt:r.data.finished_at,selectionLimitation:r.data.result.selectionLimitation,request:r.data.result.request,completedDraft:r.data.result.deliverable,research:{...r.data.result.researchContext,semanticConcerns:r.data.result.semanticConcerns??r.data.result.researchContext.semanticConcerns??null},note:'Completed job evidence snapshot, not a fresh call or CRM query. Use for the requested edit; do not present it as current live data.'};
}
