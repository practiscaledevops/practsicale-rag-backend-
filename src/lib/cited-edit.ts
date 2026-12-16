import type {SupabaseClient} from '@supabase/supabase-js';
import type {ScopeFilters} from '@/lib/auth/scope';
import type {KnowledgeScopeDef} from '@/lib/knowledge-scopes';
import {extractCitationIds} from '@/lib/faithfulness';
import {eligibleKnowledge,evidenceLabel} from '@/lib/knowledge-evidence';
import {loadSavedAnswerSources} from '@/lib/saved-answer-followup';
import {inFlightRead} from '@/lib/connectors/inflight-read';
import type {RetrievedChunk} from '@/lib/retrieval';

type Turn={role:string;content:string};
// Scope the shortcut to transformations of an existing, cited response. No
// report, outside reference, new source or fresh information is inferred.
export function editReferences(turns:readonly Turn[]){
 const [old,last]=turns.filter(x=>x.role!=='system').slice(-2);
 if(old?.role!=='assistant'||last?.role!=='user'||old.content.length>12000||last.content.length>720)return;
 const task=last.content.trim();
 if(!/^(?:please\s+)?(?:(?:turn|make|rewrite|rephrase|shorten|polish|revise|translate|convert|adapt|edit|condense|reword|format|put)\s+(?:it|that|this|the (?:same|above|last|previous)|your (?:advice|answer|reply)|my (?:draft|message))\b|based on (?:that|the) same (?:company )?(?:advice|guidance|lesson)\b)/i.test(task))return;
 if(/\b(?:about|instead|using (?:the|our)|from (?:another|other)|payroll|reports?|statistics|calls?|recordings?|scorecards?|ghl|crm|find|search|fresh|new (?:sources?|data|information)|another (?:topic|document)|latest|current|recheck|look up|compare|other (?:documents?|sources?)|verify|update|today|yesterday|research|this (?:month|week)|also (?:add|check|use)|according to|from (?:the |our )?(?:kb|playbook|document|database))\b|https?:|[\d]{4}-\d{2}/i.test(task))return;
 const ids=[...new Set(extractCitationIds(old.content).map(x=>x.toLowerCase()))];
 if(ids.length<1||ids.length>10||ids.some(id=>!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id)))return;
 return ids;
}

export async function authorizedEditChunks(db:SupabaseClient,orgId:string,scope:ScopeFilters,knowledge:KnowledgeScopeDef,ids:string[],signal:AbortSignal):Promise<RetrievedChunk[]|null>{
 const args={p_org_id:orgId,p_ids:ids,p_source_types:['document'],p_data_source_ids:scope.dataSourceIds,p_collections:scope.collectionIds};
 if(scope.sourceTypes.length&&!scope.sourceTypes.includes('document'))return null;
 try{
  const key=JSON.stringify([args,scope,knowledge.retrieval]);
  const [sources,refs]=await inFlightRead('edit-docs:'+key,signal,async()=>{
   const deadline=AbortSignal.timeout(10000);
   return Promise.all([loadSavedAnswerSources(db,orgId,scope,knowledge,ids,deadline),
    Promise.resolve().then(()=>db.rpc('read_research_references',args).abortSignal(deadline))]);
  });
  if(!sources||sources.length!==ids.length||refs.error||!Array.isArray(refs.data)||refs.data.length!==ids.length)return null;
  const chunks:RetrievedChunk[]=[];
  for(const s of sources){
   const row=refs.data.find((r:any)=>r.id===s.id);
   if(!row||row.org_id!==orgId||row.document_id!==s.document_id||row.source_type!=='document'||!s.content.trim())return null;
   const src=row.source_record,obj=row.object_record;
   if(row.data_source_id&&(!src||src.org_id!==orgId||src.id!==row.data_source_id||src.is_active!==true||src.source_type!=='document'))return null;
   if(row.object_id&&(!obj||obj.org_id!==orgId||obj.id!==row.object_id||!eligibleKnowledge(obj)))return null;
   chunks.push({id:s.id,documentDate:s.documents.updated_at??s.documents.created_at,parent_id:null,document_id:s.document_id,source_type:'document',
    content:'Source: '+s.documents.title+'\n'+(obj?evidenceLabel(obj):'Unclassified document, no approval implied.')+'\n'+s.content,
    metadata:{title:s.documents.title,intelligence_class:row.intelligence_class,internal_validation:obj?.internal_validation}});
  }
  return chunks.reduce((n,c)=>n+c.content.length,0)<=32000?chunks:null;
 }catch{return null;}
}
