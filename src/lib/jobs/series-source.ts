import type {SupabaseClient} from '@supabase/supabase-js';
import {scriptWorkload} from '../script-workload';
import {completedResearchReference} from './research-followup';
import {researchEvidenceMode} from './research-source-policy';
import type {SavedScoringSelection} from './saved-scoring-reports';

/** A same-set brief cannot be turned into a fresh "latest" lookup. */
export function seriesSource(task:string,history:readonly {role:string;content:string}[]){
 if(!/\b(?:(?:the |these |those )?same|those|these|previous|above)\s+(?:\d+\s+)?(?:calls|reports)\b/i.test(task))return;
 if(/\b(?:only (?:high|low)|high[ -]ticket|low[ -]ticket|closed|filter|instead|exclude|subset|except|from (?:last|this)|newest|between|dated|raw transcripts?)\b/i.test(task))return;
 if(!scriptWorkload(task)||researchEvidenceMode(task)!=='saved_scoring')return;
 return completedResearchReference(task,history)??undefined;
}
type Owner={orgId:string;keyId:string;userId:string;email:string;conversationId?:string};
export async function selectedSeriesSource(db:SupabaseClient,id:string,owner:Owner,task:string,signal:AbortSignal){
 if(!owner.conversationId)throw Error('Missing conversation');
 const r=await db.from('jobs').select('params').eq('id',id).eq('org_id',owner.orgId)
  .eq('status','completed').eq('type','call_research').eq('params->>conversationId',owner.conversationId)
  .eq('params->>requesterUserId',owner.userId).eq('params->>apiKeyId',owner.keyId)
  .eq('params->>requesterEmail',owner.email).eq('params->>evidenceMode','saved_scoring').abortSignal(signal).maybeSingle();
 const p=r.data?.params;
 const calls:SavedScoringSelection[]=p?.selectedCalls;
 const requested=/\b(?:same|those|these|previous|above)\s+(\d+)\s+(?:calls|reports)\b/i.exec(task);
 if(r.error||!Array.isArray(calls)||!calls.length||calls.length!==p.selectedCallCount||!p.scope||
    p.scope.dataSourceIds?.length||p.scope.collectionIds?.length||
    calls.some(c=>!c||!c.documentId||!c.card)||new Set(calls.map(c=>c.documentId)).size!==calls.length||
    requested&&Number(requested[1])!==calls.length)throw Error('Prior call selection unavailable');
 // Use only server-stored membership. The new job rechecks access and loads
 // the authorized saved reports for these IDs before matching any prior work.
 return {calls,filter:p.selectionFilter,selection:p.selection,limitation:p.selectionLimitation};
}
