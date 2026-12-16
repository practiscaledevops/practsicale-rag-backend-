import type {SupabaseClient} from '@supabase/supabase-js';
import type {ScopeFilters} from '@/lib/auth/scope';
import type {KnowledgeScopeDef} from '@/lib/knowledge-scopes';
import {LANE_CLASS,type Lane} from '@/lib/work-modes';
import {eligibleKnowledge} from '@/lib/knowledge-evidence';
import type {RetrievedChunk} from '@/lib/retrieval';

type Evidence={guidance?:unknown;guidanceWarning?:unknown;research:Record<string,unknown>;projectionCoverage?:{followupMode?:unknown};fullSavedResearchJobId:string};
type Candidate={id:string;content:string;kind:'guidance'|'call_score'|'transcript'};
class SavedScoringAccessError extends Error {}
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const object=(v:unknown):Record<string,any>|null=>v&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,any>:null;
/** After the completed-job owner/grant check, resolve at most16 saved references
 * against current scoped metadata. No vector/search/model work or cached grants.
 * Content remains the WHOLE original historical snapshot, never today's policy. */
export async function completedResearchSources(db:SupabaseClient,orgId:string,scope:ScopeFilters,knowledge:KnowledgeScopeDef,evidence:Evidence,signal:AbortSignal){
 const focused=evidence.projectionCoverage?.followupMode==='focused_edit';
 const sourceKind=object(evidence.research.coverage)?.basis==='saved_scoring_reports'?'call_score' as const:'transcript' as const;
 const candidates:Candidate[]=[];
 const add=(id:unknown,content:unknown,kind:Candidate['kind'])=>{if(candidates.length>=16||typeof id!=='string'||!uuid.test(id)||typeof content!=='string'||!content.trim()||content.length>12000||candidates.some(c=>c.id===id))return;candidates.push({id,content,kind});};
 const focus=Array.isArray(evidence.research.focusConcerns)?evidence.research.focusConcerns:[];
 for(const group of focus){const rows=object(group)?.evidence;if(Array.isArray(rows))for(const row of rows){const e=object(row);if(e)add(e.chunkId,e.quote,sourceKind);}}
 if(focused&&Array.isArray(evidence.guidance))for(const raw of evidence.guidance){const g=object(raw);if(g)add(g.id,g.content,'guidance');}
 const warnings:string[]=[];
 if(typeof evidence.guidanceWarning==='string'&&evidence.guidanceWarning)warnings.push(evidence.guidanceWarning);
 const omitted='Some saved source references are unavailable, inactive or outside the current scope. Their citations and guidance were omitted; no fresh source was substituted.';
 if(!candidates.length)return{chunks:[] as RetrievedChunk[],focused,warning:warnings.join(' ')||undefined};
 try{
  let q=db.from('chunks').select('id,org_id,document_id,data_source_id,source_type,object_id,intelligence_class,documents!inner(id,org_id,source_type,data_source_id)').eq('org_id',orgId).eq('documents.org_id',orgId).in('id',candidates.map(c=>c.id));
  if(scope.sourceTypes.length)q=q.in('source_type',scope.sourceTypes).in('documents.source_type',scope.sourceTypes);
  if(scope.dataSourceIds.length)q=q.in('data_source_id',scope.dataSourceIds);
  if(scope.collectionIds.length)q=q.overlaps('collection_ids',scope.collectionIds);
  const result=await q.limit(16).abortSignal(signal);if(result.error)throw Error('metadata unavailable');
  const rows=(result.data??[]) as unknown as Record<string,any>[];
  const sourceIds=[...new Set(rows.map(r=>r.data_source_id).filter((id):id is string=>typeof id==='string'))];
  const objectIds=[...new Set(rows.map(r=>r.object_id).filter((id):id is string=>typeof id==='string'))];
  const [sources,objects]=await Promise.all([
   sourceIds.length?db.from('data_sources').select('id,org_id,is_active,source_type').eq('org_id',orgId).in('id',sourceIds).limit(16).abortSignal(signal):Promise.resolve({data:[],error:null}),
   objectIds.length?db.from('knowledge_objects').select('id,org_id,status,internal_validation,effective_from,effective_until,intelligence_class').eq('org_id',orgId).in('id',objectIds).limit(16).abortSignal(signal):Promise.resolve({data:[],error:null}),
  ]);if(sources.error||objects.error)throw Error('source eligibility unavailable');
  const lanes=knowledge.retrieval.lanes;
  const classes=lanes?Object.keys(lanes).flatMap(lane=>LANE_CLASS[lane as Lane]??[]):[...LANE_CLASS.reality,...LANE_CLASS.learning,...LANE_CLASS.playbook,...LANE_CLASS.platform];
  if(knowledge.retrieval.raw==='always')classes.push('raw_archive');
  const chunks:RetrievedChunk[]=[];
  for(const candidate of candidates){
   const row=rows.find(r=>r.id===candidate.id),doc=object(row?.documents);
   if(!row||row.org_id!==orgId||!doc||doc.org_id!==orgId||doc.id!==row.document_id||doc.source_type!==row.source_type||doc.data_source_id!==row.data_source_id)continue;
   if(row.data_source_id&&!sources.data?.some((s:any)=>s.id===row.data_source_id&&s.org_id===orgId&&s.is_active===true&&(s.source_type===row.source_type||(row.source_type==='transcript'&&s.source_type==='call_score'))))continue;
   if(candidate.kind!=='guidance'&&(row.source_type!==candidate.kind||knowledge.retrieval.callReview==='off'))continue;
   if(candidate.kind==='guidance'){
    if(row.source_type!=='document'||!classes.includes(row.intelligence_class??'business_reality'))continue;
    if(row.object_id){const obj=objects.data?.find((o:any)=>o.id===row.object_id&&o.org_id===orgId);if(!obj||!eligibleKnowledge(obj))continue;}
   }
   chunks.push({id:row.id,document_id:row.document_id,parent_id:null,source_type:row.source_type,content:'SAVED JOB SNAPSHOT — historical source content, not a fresh policy/source read. '+(candidate.kind==='call_score'?'Existing Scoring QA judgment, not an independently verified client quotation.':candidate.kind==='transcript'?'Historical transcript excerpt from the completed analysis; not a fresh transcript read or new scoring.':'Original company guidance retained for this edit.')+'\n'+candidate.content,metadata:{saved_job_id:evidence.fullSavedResearchJobId,evidence_basis:'completed_job_snapshot',current_metadata_access_checked:true}});
  }
  if(candidates.some(candidate=>candidate.kind!=='guidance'&&!chunks.some(chunk=>chunk.id===candidate.id)))throw new SavedScoringAccessError('Saved call references cannot be authorized under the current source scope. No follow-up was generated.');
  if(chunks.length<candidates.length)warnings.push(omitted);
  return{chunks,focused,warning:warnings.join(' ')||undefined};
 }catch(error){if(error instanceof SavedScoringAccessError)throw error;signal.throwIfAborted();if(candidates.some(c=>c.kind!=='guidance'))throw new SavedScoringAccessError('Saved call source access is unavailable; no follow-up was generated.');warnings.push(omitted);return{chunks:[] as RetrievedChunk[],focused,warning:warnings.join(' ')};}
}

export async function completedGuidanceFor(sources:{chunks:RetrievedChunk[];focused:boolean;warning?:string},fresh:()=>Promise<{chunks:RetrievedChunk[];warning?:string}>){
 const current=sources.focused?{chunks:[] as RetrievedChunk[],warning:undefined}:await fresh();
 const chunks=[...new Map([...current.chunks,...sources.chunks].map(chunk=>[chunk.id,chunk])).values()];
 return{chunks,warning:[sources.warning,current.warning].filter(Boolean).join(' ')||undefined};
}
export function scopedCompletedEvidence<T extends Evidence>(evidence:T,chunks:RetrievedChunk[]):T{
 const allowed=new Set(chunks.map(c=>c.id));
 return{...evidence,snapshotPolicyNote:'The completed draft is retained as historical output, not current company policy. Only currently eligible saved references are included below; omitted guidance must not be reconstructed from the draft.',guidance:chunks.filter(c=>c.source_type==='document'&&c.metadata.evidence_basis==='completed_job_snapshot').map(c=>({id:c.id,content:c.content})),research:{...evidence.research,focusConcerns:Array.isArray(evidence.research.focusConcerns)?evidence.research.focusConcerns.map(raw=>{const group=object(raw);return group?{...group,evidence:Array.isArray(group.evidence)?group.evidence.filter(raw=>allowed.has(object(raw)?.chunkId)):[]}:raw;}):evidence.research.focusConcerns}};
}

/** Start independent, currently scoped guidance while source-reference eligibility
 * is checked. A focused edit never starts fresh retrieval. No result is released
 * until the reference gate has succeeded; an early guidance rejection is handled. */
export async function parallelCompletedGuidance(
 sourceWork:Promise<{chunks:RetrievedChunk[];focused:boolean;warning?:string}>,
 focusedHint:boolean|undefined,
 fresh:()=>Promise<{chunks:RetrievedChunk[];warning?:string}>
){
 const pending=focusedHint===false?Promise.resolve().then(fresh):null;
 pending?.catch(()=>{});
 const sources=await sourceWork;
 const guidance=await completedGuidanceFor(sources,()=>pending??fresh());
 return {sources,guidance};
}
