import {readSavedCallSnapshot,type SavedSnapshot} from './saved-call-snapshot';
import type {SupabaseClient} from '@supabase/supabase-js';
import {digest} from './historical/schema';
import {stableEvidenceJson} from './stable-evidence';
import type {RawConcern} from './semantic-concerns';

export type SavedScoringSelection={documentId:string;card:Record<string,unknown>};
export type SavedScoringSection={id:string;heading:string;content:string;hash:string};
export type SavedScoringReport={callId:string;card:Record<string,unknown>;reportId:string;sourceId:string;recordId:string;sourceHash:string;sourceUpdatedAt:string;metadata:Record<string,unknown>;sections:SavedScoringSection[];fingerprint:string};
export type SavedScoringBatch={basis:'saved_scoring_reports';expectedCallIds:string[];reportsRead:number;reports:SavedScoringReport[];missingReports:{callId:string;reason:string}[]};
const record=(value:unknown):Record<string,any>=>value&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,any>:{};
const unique=<T>(rows:T[])=>[...new Set(rows)];
const sameTime=(a:unknown,b:unknown)=>typeof a==='string'&&typeof b==='string'&&Number.isFinite(Date.parse(a))&&Date.parse(a)===Date.parse(b);
const finite=(value:unknown):value is number=>typeof value==='number'&&Number.isFinite(value);
export function savedScoringSections(chunks:{id:string;content:string;parent_id?:string|null;metadata?:Record<string,unknown>}[]):SavedScoringSection[]{
 const ids=new Set(chunks.map(c=>c.id));
 if(chunks.some(c=>c.parent_id&&!ids.has(c.parent_id)))throw Error('Saved Scoring report has missing parent sections');
 const seen=new Set<string>();return chunks.filter(c=>(c.metadata?.is_parent===true||!c.parent_id)&&c.metadata?.is_summary!==true).sort((a,b)=>a.id.localeCompare(b.id)).flatMap(c=>{
  if(!c.content.trim())return [];
  const hash=digest(c.content);if(seen.has(hash))return [];seen.add(hash);
  return [{id:c.id,heading:String(c.metadata?.heading??c.content.match(/^#{1,6}\s+(.+)$/m)?.[1]??'Saved report section'),content:c.content,hash}];
 });
}
/** No embeddings, extraction, rescoring or transcript reads. Exact indexed source identity only. */
export async function loadSavedScoringBatch(db:SupabaseClient,orgId:string,calls:SavedScoringSelection[],signal:AbortSignal,current?:SavedSnapshot):Promise<SavedScoringBatch>{
 if(!calls.length||calls.length>20||unique(calls.map(c=>c.documentId)).length!==calls.length)throw Error('Saved report batch must contain 1–20 unique calls');
 if(current&&(current.org!==orgId||current.docs.data.length!==calls.length||
  !calls.every(c=>current.docs.data.some(d=>d.id===c.documentId))))throw Error('Scoring snapshot membership changed');
 const snapshot=current??await readSavedCallSnapshot(db,orgId,calls.map(c=>c.documentId),signal);
 const {docs,candidates,allowed,chunks}=snapshot??await readScoringPages(db,orgId,calls,signal);
 return assembleSavedReports(calls,docs.data??[],candidates.data??[],allowed,chunks);
}

async function readScoringPages(db:SupabaseClient,orgId:string,calls:SavedScoringSelection[],signal:AbortSignal){
 const docs=await db.from('documents').select('id,org_id,data_source_id,source_type,metadata').eq('org_id',orgId).eq('source_type','transcript').in('id',calls.map(c=>c.documentId)).abortSignal(signal);
 if(docs.error)throw Error('Selected source identities temporarily unavailable');
 const sources=unique((docs.data??[]).map(d=>d.data_source_id).filter(Boolean));
 const recordIds=unique((docs.data??[]).map(d=>record(d.metadata).source_record_id).filter((v):v is string=>typeof v==='string'&&!!v));
 // Independent identity checks share the same exact org/source scope. Neither
 // result can release report bodies before BOTH current reads have settled.
 const [activeRead,candidateRead]=await Promise.allSettled([
  db.from('data_sources').select('id,org_id,is_active,source_type').eq('org_id',orgId).in('id',sources).abortSignal(signal),
  recordIds.length?db.from('documents').select('id,org_id,data_source_id,source_type,metadata,content_hash').eq('org_id',orgId).eq('source_type','call_score').in('data_source_id',sources).in('metadata->>source_record_id',recordIds).abortSignal(signal):Promise.resolve({data:[],error:null}),
 ]);
 if(activeRead.status==='rejected'||activeRead.value.error)throw Error('Current Scoring source access temporarily unavailable');
 if(candidateRead.status==='rejected'||candidateRead.value.error)throw Error('Saved Scoring reports temporarily unavailable');
 const active=activeRead.value,candidates=candidateRead.value;
 const allowed=new Set((active.data??[]).filter(s=>s.is_active===true&&s.source_type==='call_score').map(s=>s.id));
 const reportIds=(candidates.data??[]).map(d=>d.id),chunks:{id:string;document_id:string;content:string;parent_id:string|null;metadata:Record<string,unknown>}[]=[];
 if(reportIds.length)for(let offset=0;;offset+=500){signal.throwIfAborted();const page=await db.from('chunks').select('id,document_id,content,parent_id,metadata').eq('org_id',orgId).eq('source_type','call_score').in('document_id',reportIds).order('id').range(offset,offset+499).abortSignal(signal);if(page.error)throw Error('Complete saved Scoring report sections temporarily unavailable');chunks.push(...(page.data??[]));if((page.data?.length??0)<500)break;}
 return {docs,candidates,allowed,chunks};
}

type LinkedDoc={id:string;data_source_id:string;metadata:unknown};
function assembleSavedReports(calls:SavedScoringSelection[],docs:LinkedDoc[],candidates:(LinkedDoc&{content_hash:string|null})[],allowed:Set<string>,chunks:{id:string;document_id:string;content:string;parent_id:string|null;metadata:Record<string,unknown>}[]):SavedScoringBatch{
 const reports:SavedScoringReport[]=[],missingReports:SavedScoringBatch['missingReports']=[];
 for(const call of calls){
  const doc=docs.find(d=>d.id===call.documentId),meta=record(doc?.metadata),matches=candidates.filter(d=>doc&&d.data_source_id===doc.data_source_id&&record(d.metadata).source_record_id===meta.source_record_id);
  const fail=(reason:string)=>missingReports.push({callId:call.documentId,reason});
  if(!doc||!allowed.has(doc.data_source_id)||typeof meta.source_record_id!=='string'){fail('Current authorized linked Scoring identity unavailable');continue;}
  if(matches.length!==1){fail(matches.length?'Ambiguous linked Scoring report':'Linked saved Scoring report missing');continue;}
  const report=matches[0],m=record(report.metadata);
  if(m.source_index_state!=='ready'||!sameTime(m.source_updated_at,m.source_body_updated_at)||typeof report.content_hash!=='string'||!report.content_hash){fail('Saved Scoring report is not indexed at its current recorded body revision');continue;}
  let sections:SavedScoringSection[];try{sections=savedScoringSections(chunks.filter(c=>c.document_id===report.id));}catch{fail('Saved Scoring report section coverage incomplete');continue;}
  if(!sections.length){fail('Saved Scoring analysis body missing');continue;}
  const fields=['consultant_id','consultant_name','overall_score','performance_band','phase_scores','deductions','talk_ratio','call_duration_minutes','call_sequence','call_date','practice_type','call_outcome','call_status','ticket_category','closing_type'];
  const metadata=Object.fromEntries(fields.filter(k=>m[k]!==undefined).map(k=>[k,m[k]]));
  const source={callId:call.documentId,card:call.card,reportId:report.id,sourceId:doc.data_source_id,recordId:meta.source_record_id,sourceHash:report.content_hash,sourceUpdatedAt:m.source_updated_at,metadata,sections};
  reports.push({...source,fingerprint:digest(stableEvidenceJson(source))});
 }
 return {basis:'saved_scoring_reports',expectedCallIds:calls.map(c=>c.documentId),reportsRead:reports.length,reports,missingReports};
}
/** Source statements remain source judgments; a QA heading is not a transcript-verified fact. */
export function aggregateSavedScoring(batches:SavedScoringBatch[],expectedCallIds:string[]){
 const reports=batches.flatMap(b=>b.reports);if(unique(reports.map(r=>r.callId)).length!==reports.length||reports.some(r=>!expectedCallIds.includes(r.callId)))throw Error('Duplicate or out-of-scope saved Scoring result');
 const missing=expectedCallIds.filter(id=>!reports.some(r=>r.callId===id));
 const stats=(rows:SavedScoringReport[])=>{
  const scores=rows.map(r=>r.metadata.overall_score).filter(finite);
  const phases:Record<string,{recorded:number;sum:number;mean:number|null}>={};
  for(const r of rows)for(const [key,v]of Object.entries(record(r.metadata.phase_scores)))if(finite(v)){const p=phases[key]??={recorded:0,sum:0,mean:null};p.recorded++;p.sum+=v;p.mean=p.sum/p.recorded;}
  const counts=(key:string)=>Object.fromEntries(unique(rows.map(r=>String(r.metadata[key]??'Unknown'))).sort().map(label=>[label,rows.filter(r=>String(r.metadata[key]??'Unknown')===label).length]));
  return {reportCount:rows.length,recordedOverallScores:scores.length,meanOverallScore:scores.length?scores.reduce((n,v)=>n+v,0)/scores.length:null,phaseScores:phases,currentCrmStatuses:counts('call_status'),originalCallOutcomes:counts('call_outcome'),ticketClassifications:counts('ticket_category')};
 };
 const groups=new Map<string,RawConcern>();
 for(const r of reports){
  const eligible=r.sections.filter(s=>/^(?:MAIN REASON THE CALL DID NOT CLOSE|ROOT CAUSE|TOP 3 PRIORITIES)$/i.test(s.heading.replace(/^[#\s]+/g,'').trim()));
  const rank=(s:SavedScoringSection)=>/MAIN REASON/i.test(s.heading)?0:/ROOT CAUSE/i.test(s.heading)?1:2;
  const chosen=eligible.sort((a,b)=>rank(a)-rank(b)||a.id.localeCompare(b.id))[0];
  if(!chosen)continue;
  const s=chosen;
  const heading=s.heading.replace(/^[#\s]+/g,'').trim();
  const reason=s.content.trim(),category=/MAIN REASON/i.test(heading)?'Source-reported closing blocker':/ROOT CAUSE/i.test(heading)?'Source QA root-cause judgment':/BUYING JOURNEY/i.test(heading)?'Source QA buying-journey judgment':'Source QA coaching priority';
  const key=category+'\u0000'+reason.toLowerCase().replace(/\s+/g,' ');const group=groups.get(key)??{category,reason,kind:'source_report_judgment',callIds:[],proposedActions:[],evidence:[]};
  if(!group.callIds.includes(r.callId))group.callIds.push(r.callId);group.evidence.push({callId:r.callId,chunkId:s.id,quote:s.content,interpretation:'Existing Scoring report judgment, not newly verified transcript evidence.',timestamp:null});groups.set(key,group);
 }
 const consultantKey=(r:SavedScoringReport)=>typeof r.metadata.consultant_id==='string'&&r.metadata.consultant_id.trim()?'scoring:'+r.sourceId+':'+r.metadata.consultant_id:'unknown:'+r.sourceId;
 const coverage={basis:'saved_scoring_reports' as const,selectedCalls:expectedCallIds.length,reportsRead:reports.length,complete:reports.length===expectedCallIds.length,missingReportCallIds:missing};
 return {coverage,statistics:{department:stats(reports),consultants:unique(reports.map(consultantKey)).sort().map(key=>{const rows=reports.filter(r=>consultantKey(r)===key),labels=unique(rows.map(r=>String(r.metadata.consultant_name??'Unknown'))).sort(),id=rows[0].metadata.consultant_id;return{consultantKey:key,consultantId:typeof id==='string'&&id.trim()?id:null,sourceId:rows[0].sourceId,consultant:typeof id==='string'&&id.trim()?labels[0]:'Unknown Scoring consultant ID',displayLabels:labels,identityBasis:typeof id==='string'&&id.trim()?'Scoring consultant_id within source':'Unknown ID bucket; display names do not establish identity',...stats(rows)};})},rawConcerns:[...groups.values()].sort((a,b)=>a.category.localeCompare(b.category)||a.reason.localeCompare(b.reason)),reports,sourceReportJudgments:{basis:'Existing Scoring app analysis and QA judgments. Reports were reused; transcripts were not reanalyzed or rescored.',reportCount:reports.length,sourceSections:reports.reduce((n,r)=>n+r.sections.length,0),rawJudgmentGroups:groups.size,primaryJudgmentCallCount:new Set([...groups.values()].flatMap(g=>g.callIds)).size,missingPrimaryJudgmentCallIds:reports.filter(r=>![...groups.values()].some(g=>g.callIds.includes(r.callId))).map(r=>r.callId)},qualifications:['Scoring judgments remain attributed to the source; they are not independent proof of buyer psychology, causation, or verified transcript claims.','Original call outcomes and current CRM statuses are separate. Call records are not unique clients, Payroll revenue or confirmed distinct deals.','Source report sections are complete indexed parent/standalone sections, not reconstructed original order. Snapshots are taken when read, not an atomic external source snapshot.','Phase means use recorded raw phase scores only; differing phase maxima and rubric versions are not normalized or inferred. Do not rank weakest phases across different or unknown score maxima. Consultant groups use Scoring IDs within source, never Payroll IDs or display-name equality; missing IDs remain an explicitly unknown bucket.']};
}
