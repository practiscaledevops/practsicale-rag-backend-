import {z} from 'zod';
import type {SupabaseClient} from '@supabase/supabase-js';
import type {ScopeFilters} from '@/lib/auth/scope';
import {databaseFetch} from '@/lib/database-transport';
import {readCallSelectionReference,hasCurrentCallSelectionLineage} from '@/lib/call-selection-reference';
import {latestScoringInScope} from '@/lib/latest-scoring-evidence';
import {requireSourcePermission} from './source-access';
export {isSelectedPayrollCoverage} from './selected-payroll-intent';

const identity=z.string().regex(/^[A-Za-z0-9_-]{1,120}$/);
const payrollRow=z.object({external_id:identity,score:z.number().int().nonnegative(),score_max:z.number().int().positive(),recording_time_verified:z.boolean().nullable(),updated_at:z.string().nullable()});
type CoverageRow={alias:string;externalId:string;inPayroll:boolean;transcriptText:boolean;transcriptLink:boolean;scoringScore:number|null;payrollScore:number|null;payrollScoreMax:number|null;scoreComparison:'same'|'different'|'unavailable_or_different_scale';recordingTimeVerified:boolean|null};
/** No source facts or permissions are cached in the signed membership reference.
 * Query only bounded scalar metadata; transcript bodies/URLs never leave Payroll. */
export async function selectedPayrollCoverage(input:{db:SupabaseClient;orgId:string;keyId:string;scope:ScopeFilters;secret:string;selectionToken:string;userToken:string|null;history:readonly {role:string;content:string;createdAt?:string}[];signal:AbortSignal}){
 if(!latestScoringInScope(input.scope))throw Error('Selected-call cross-check outside current scope');
 const deadline=AbortSignal.any([input.signal,AbortSignal.timeout(15000)]);
 const actor=await requireSourcePermission(input.userToken,'reporting.view',deadline,{adminOnly:true});
 const reference=readCallSelectionReference(input.selectionToken,{orgId:input.orgId,keyId:input.keyId,scope:input.scope,actor,secret:input.secret});
 if(!hasCurrentCallSelectionLineage(reference,input.history))throw Error('Selected membership superseded or unavailable');
 const docs=await input.db.from('documents').select('id,org_id,source_type,data_source_id,metadata').eq('org_id',input.orgId).eq('source_type','transcript').in('id',reference.ids).abortSignal(deadline);
 if(docs.error||docs.data?.length!==reference.ids.length||new Set(docs.data.map(d=>d.id)).size!==reference.ids.length)throw Error('Current exact call membership unavailable');
 const sourceIds=[...new Set(docs.data.map(d=>d.data_source_id))];
 const sources=await input.db.from('data_sources').select('id,org_id,is_active,source_type').eq('org_id',input.orgId).in('id',sourceIds).abortSignal(deadline);
 if(sources.error||docs.data.some(d=>d.org_id!==input.orgId||d.source_type!=='transcript'||!sources.data?.some(s=>s.id===d.data_source_id&&s.org_id===input.orgId&&s.is_active===true&&s.source_type==='call_score')))throw Error('Current Scoring source binding unavailable');
 const selected=reference.ids.map(id=>docs.data!.find(d=>d.id===id)!);
 const externalIds=selected.map(d=>identity.parse(d.metadata?.source_record_id));
 if(new Set(externalIds).size!==externalIds.length)throw Error('Ambiguous external call identities');
 const key=process.env.PAYROLL_REPORTS_SERVER_KEY;if(!key)throw Error('Payroll cross-check unavailable');
 const headers={apikey:key,...(key.startsWith('eyJ')?{Authorization:'Bearer '+key}:{})};
 const read=async(fields:string,presence?:'transcript'|'transcript_url')=>{
  const query=new URLSearchParams({select:fields,external_id:'in.('+externalIds.join(',')+')',deleted_at:'is.null',order:'external_id.asc',limit:'26'});
  if(presence)query.set('and','('+presence+'.not.is.null,'+presence+'.neq."")');
  const response=await databaseFetch('https://zxifguiyvzrafrqskeyq.supabase.co/rest/v1/call_scores?'+query,{headers,signal:deadline,cache:'no-store',redirect:'error'});
  if(!response.ok)throw Error('Payroll cross-check unavailable');
  const rows=z.array(presence?z.object({external_id:identity}):payrollRow).max(25).parse(await response.json());
  if(rows.some(row=>!externalIds.includes(row.external_id))||new Set(rows.map(row=>row.external_id)).size!==rows.length)throw Error('Payroll external identity mismatch');
  return rows;
 };
 const [raw,textRows,linkRows]=await Promise.all([read('external_id,score,score_max,recording_time_verified,updated_at'),read('external_id','transcript'),read('external_id','transcript_url')]);
 const payroll=z.array(payrollRow).parse(raw),texts=new Set(textRows.map(r=>r.external_id)),links=new Set(linkRows.map(r=>r.external_id));
 if([...texts,...links].some(id=>!payroll.some(row=>row.external_id===id)))throw Error('Payroll changed during cross-check; retry');
 const rows:CoverageRow[]=selected.map((d,index)=>{const p=payroll.find(row=>row.external_id===externalIds[index]);const score=d.metadata?.overall_score;const scoringScore=typeof score==='number'&&Number.isFinite(score)&&score>=0&&score<=100?score:null;return {alias:'Call '+(index+1),externalId:externalIds[index],inPayroll:!!p,transcriptText:texts.has(externalIds[index]),transcriptLink:links.has(externalIds[index]),scoringScore,payrollScore:p?.score??null,payrollScoreMax:p?.score_max??null,scoreComparison:p&&p.score_max===100&&scoringScore!==null?(p.score===scoringScore?'same':'different'):'unavailable_or_different_scale',recordingTimeVerified:p?.recording_time_verified??null};});
 return {basis:'selected_call_payroll_coverage' as const,selectedCalls:rows.length,payrollRecords:payroll.length,transcriptTextRecords:texts.size,transcriptLinkRecords:links.size,scoreDifferences:rows.filter(r=>r.scoreComparison==='different').length,rows,checkedAt:new Date().toISOString()};
}
export function renderSelectedPayrollCoverage(result:Awaited<ReturnType<typeof selectedPayrollCoverage>>){
 const comparable=result.rows.filter(row=>row.scoreComparison!=='unavailable_or_different_scale').length;
 const scores=comparable?result.scoreDifferences+' of '+comparable+' comparable scores differ.':'No scores could be compared on the same scale.';
 const table=['| Selected call | In Payroll | Transcript text | Link | Scoring /100 | Payroll score | Comparison |',
  '| --- | --- | --- | --- | ---: | --- | --- |',
  ...result.rows.map(r=>'| '+r.alias+' | '+(r.inPayroll?'Yes':'No')+' | '+(r.transcriptText?'Stored':'Not found')+' | '+(r.transcriptLink?'Stored':'Not found')+' | '+(r.scoringScore??'Unknown')+' | '+(r.payrollScore===null?'Unknown':r.payrollScore+'/'+r.payrollScoreMax)+' | '+(r.scoreComparison==='unavailable_or_different_scale'?'Unavailable or different scale':r.scoreComparison)+' |')
 ].join('\n');
 return ['**Sales Payroll contains '+result.payrollRecords+' of '+result.selectedCalls+' selected Scoring calls.** Stored transcripts · '+result.transcriptTextRecords+' | Transcript links · '+result.transcriptLinkRecords+'. '+scores,
  table,'I matched the same calls by recording report ID. This is a check for stored text, not a review of its completeness. These records are copies of call scores, not Payroll sales or earnings. The two sources were read separately. Checked '+result.checkedAt+'.'].join('\n\n');
}
