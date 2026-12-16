import {inFlightRead} from './connectors/inflight-read';
import {createHash} from 'node:crypto';
import {getObjectsByIds} from '@/lib/knowledge-store';
import {supabaseAdmin} from '@/lib/supabase';
import {eligibleKnowledge,evidenceLabel} from '@/lib/knowledge-evidence';
import {hybridSearchLane,type RetrievedChunk} from '@/lib/retrieval';
import {narrowSourceTypes,type ScopeFilters} from '@/lib/auth/scope';
import {requestedDeliverable} from '@/lib/request-plan';

/** Selected calls establish facts; company documents establish guidance. This
 * bounded lexical supplement never embeds, classifies or changes the call set. */
export async function taskGuidance(orgId:string,query:string,scope:ScopeFilters,options:{shortAdvisory?:boolean}={}):Promise<{chunks:RetrievedChunk[];warning?:string}>{
 const allowed=narrowSourceTypes(scope,['document']);
 if(allowed.sourceTypes.includes('__none__'))return {chunks:[],warning:'Company documents are outside the selected source scope.'};
 const terms=[...new Set((query.toLowerCase().match(/\b(?:referrals?|research|implementation|objections?|trust|proof|sales|scripts?|vsl|video|email|discovery|closing|coaching|pricing|follow.up|value|guarantees?|healthcare|marketing)\b/g)??[]))].slice(0,16);
 if(!terms.length)terms.push(requestedDeliverable(query)==='writing'?'copywriting':'sales','guidance');
 try{
  // This lookup depends only on these terms and the full effective scope.
  // Conversation, draft and answer generation are always independent.
  const key=createHash('sha256').update(JSON.stringify([orgId,terms,allowed,!!options.shortAdvisory,process.env.EMBEDDING_DIM])).digest('hex');
  return await inFlightRead('task-guidance:'+key,AbortSignal.timeout(15000),async()=>{
  const chunks=await hybridSearchLane({orgId,query:terms.join(' OR '),scope:allowed,
   classes:options.shortAdvisory?['playbook','organizational_learning']:['playbook','organizational_learning','platform_intelligence','business_reality','raw_archive'],sourceTypes:allowed.sourceTypes,
   queryEmbedding:new Array(Number(process.env.EMBEDDING_DIM??1024)).fill(0),semanticWeight:0,fullTextWeight:1,matchCount:32});
  const objects=await getObjectsByIds(supabaseAdmin(),orgId,[...new Set(chunks.map(c=>c.object_id).filter((id):id is string=>!!id))]);
  const eligible=chunks.filter(c=>{
   const object=c.object_id?objects.get(c.object_id):null;
   // Current structured reports already establish business reality. Short
   // advice needs active source teaching, not old founder content or raw dumps.
   if(options.shortAdvisory)return !!object&&eligibleKnowledge(object)&&['playbook','organizational_learning'].includes(object.intelligence_class);
   return !c.object_id||!!object&&eligibleKnowledge(object);
  });
  const chosen:typeof chunks=[],counts=new Map<string,number>();let usedChars=0;const maxGuidanceChars=options.shortAdvisory?14000:32000;const maxChunks=options.shortAdvisory?3:8;
  const add=(c:typeof chunks[number],max:number)=>{if(chosen.some(row=>row.id===c.id)||(counts.get(c.document_id)??0)>=max||chosen.length>=maxChunks||usedChars+c.content.length+256>maxGuidanceChars)return;usedChars+=c.content.length+256;chosen.push(c);counts.set(c.document_id,(counts.get(c.document_id)??0)+1);};
  // Preserve both company reality and source teaching when the query finds both.
  for(const cls of options.shortAdvisory?['playbook','organizational_learning']:['business_reality','playbook']){const candidate=eligible.find(c=>c.intelligence_class===cls);if(candidate)add(candidate,1);}
  eligible.forEach(c=>add(c,1));eligible.forEach(c=>add(c,2));
  const selected=chosen.map(c=>{
   const object=c.object_id?objects.get(c.object_id):null;
   return object?{...c,content:'SOURCE ROLE: '+evidenceLabel(object)+'\n'+c.content,metadata:{...c.metadata,internal_validation:object.internal_validation,object_ref:object.ref,object_version:object.version,evidence_class:object.intelligence_class}}:{...c,content:'SOURCE ROLE: Unclassified source material; do not infer human approval or tested results.\n'+c.content};
  });
  return {chunks:selected,...(!selected.length?{warning:'No matching authorized company guidance was found. Do not invent a playbook or policy.'}:{})};
  });
 }catch{return {chunks:[],warning:'Company guidance lookup is temporarily unavailable. Selected call evidence remains available; do not claim playbooks were checked.'};}
}
