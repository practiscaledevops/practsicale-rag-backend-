import {classifiedTickets} from '../call-filter-intent';
import {selectScoringDays} from './scoring-days';
import type {SupabaseClient} from '@supabase/supabase-js';
import type {CallReviewFilter} from '@/lib/call-review';
import {recordedCallDate} from '@/lib/call-dates';
import {RECORDING_CLOCK_POLICY,recordingSourceFingerprint,recordingSourceKey,validIndexedRecording} from './recording-clock-cache';
import type {CallRecord,RecordingCache,RecordingSelectionStats} from './scoring-call-time';
const object=(v:unknown):v is Record<string,any>=>!!v&&typeof v==='object'&&!Array.isArray(v);
export function latestSnapshotEligible(filter:CallReviewFilter,opts:{metadataOnly?:boolean;documentIds?:string[];recordingTimes?:RecordingCache}){
 return !!opts.metadataOnly&&!!filter.latest&&(filter.byScoringDay||!!filter.verifiedTimesOnly)&&!opts.documentIds&&!opts.recordingTimes&&!filter.date&&!filter.dateFrom&&!filter.dateTo&&!filter.dateBasis&&!filter.consultants?.length&&!filter.closingCountOnly&&Number.isSafeInteger(filter.latestCount??1)&&(filter.latestCount??1)>0&&(filter.latestCount??1)<=10000;
}
/** One current roster/clock snapshot, no authorization or external-clock cache.
 * Missing rollout RPC, malformed/oversized snapshot or insufficient positive
 * clocks returns null so the unchanged legacy path retains its recovery. */
export async function readRecordingRoster(db:SupabaseClient,orgId:string,filter:Pick<CallReviewFilter,'practiceType'|'ticketCategory'|'crmStatus'|'originalOutcome'>,signal?:AbortSignal):Promise<{rows:CallRecord[];cache:RecordingCache}|null>{
 try{
  signal?.throwIfAborted();const read=db.rpc('read_latest_scoring_recording_snapshot',{p_org_id:orgId,p_filters:{practice_type:filter.practiceType??null,ticket_category:filter.ticketCategory==='both'?null:filter.ticketCategory??null,crm_status:filter.crmStatus??null,original_outcome:filter.originalOutcome??null}});
  const result=await read.abortSignal(AbortSignal.any([...(signal?[signal]:[]),AbortSignal.timeout(5000)]));
  if(result.error||!object(result.data)||result.data.complete!==true||!Array.isArray(result.data.rows)||result.data.rows.length>10000)return null;
  const rows:CallRecord[]=[],cache:RecordingCache=new Map(),seen=new Set<string>();
  for(const raw of result.data.rows){
   if(!object(raw)||raw.org_id!==orgId||typeof raw.document_id!=='string'||!/^[a-f0-9-]{36}$/i.test(raw.document_id)||seen.has(raw.document_id)||!object(raw.metadata)||!Array.isArray(raw.clocks)||raw.clocks.length>32)return null;
   seen.add(raw.document_id);
   // The RPC accepts one category. Apply the union before ranking the complete snapshot.
   if(filter.ticketCategory==='both'&&!classifiedTickets.some(t=>raw.metadata.ticket_category===t))continue;
   const row={document_id:raw.document_id,metadata:raw.metadata};rows.push(row);
   // Defend snapshot scope and filter parity even against a malformed RPC result.
   if(filter.practiceType&&String(raw.metadata.practice_type??'').toLowerCase()!==filter.practiceType.toLowerCase()||filter.ticketCategory&&filter.ticketCategory!=='both'&&raw.metadata.ticket_category!==filter.ticketCategory||filter.originalOutcome&&raw.metadata.call_outcome!==filter.originalOutcome||filter.crmStatus&&(filter.crmStatus==='pending'?raw.metadata.call_status!=null&&raw.metadata.call_status!=='pending':raw.metadata.call_status!==filter.crmStatus))return null;
   for(const clock of raw.clocks){
    if(!object(clock)||clock.org_id!==orgId||clock.document_id!==row.document_id||typeof clock.source_fingerprint!=='string'||clock.policy_version!==RECORDING_CLOCK_POLICY||typeof clock.recording_started_at!=='string'||typeof clock.recording_url!=='string'||typeof clock.recording_id!=='string'||typeof clock.verified_at!=='string'||!Number.isFinite(Date.parse(clock.verified_at))||!Number.isFinite(Date.parse(clock.recording_started_at)))continue;
    const value={startedAt:new Date(clock.recording_started_at).toISOString(),url:clock.recording_url,recordingId:clock.recording_id};
    const proof=clock.source_fingerprint===recordingSourceFingerprint(row)?undefined:clock.source_fingerprint;
    if(proof&&cache.has(row.document_id))continue;
    if(validIndexedRecording(row,value,proof)&&Date.parse(value.startedAt)<=Date.parse(clock.verified_at)+60000)cache.set(row.document_id,{key:recordingSourceKey(row),value,proof,verifiedAt:new Date(clock.verified_at).toISOString()});
   }
  }
  return {rows,cache};
 }catch{signal?.throwIfAborted();return null;}
}

export async function latestRecordingSnapshot(db:SupabaseClient,orgId:string,filter:CallReviewFilter,signal?:AbortSignal):Promise<{rows:CallRecord[];cache:RecordingCache;selectionStats:RecordingSelectionStats}|null>{
 try{
  const roster=await readRecordingRoster(db,orgId,filter,signal);
  if(!roster)return null;
  const {rows,cache}=roster;
  if(filter.byScoringDay)return selectScoringDays(rows,cache,filter.latestCount??1);
  const count=filter.latestCount??1,indexed=rows.flatMap(row=>{const entry=cache.get(row.document_id);return entry?.value?[{row,time:entry.value,verifiedAt:entry.verifiedAt}]:[];});
  if(indexed.length<count)return null;
  indexed.sort((a,b)=>Date.parse(b.time.startedAt)-Date.parse(a.time.startedAt));
  const threshold=Date.parse(indexed[count-1].time.startedAt),selected=indexed.filter(entry=>Date.parse(entry.time.startedAt)>=threshold),ids=new Set(indexed.map(entry=>entry.row.document_id)),unindexed=rows.filter(row=>!ids.has(row.document_id)),checks=indexed.flatMap(entry=>entry.verifiedAt?[entry.verifiedAt]:[]).sort();
  const selectionStats:RecordingSelectionStats={requested:count,checkedRecordingTimes:indexed.length,unknownTimesExcluded:unindexed.length,olderRecordsNotInspected:0,policy:'current_verified_index',indexedClockRecords:indexed.length,totalSourceRecords:rows.length,unindexedAtOrAfterCutoff:unindexed.filter(row=>{const date=recordedCallDate(row.metadata);return !date||Date.parse(date+'T00:00:00Z')+36*3600000>=threshold;}).length,undatedRecordsRanked:indexed.filter(entry=>!recordedCallDate(entry.row.metadata)).length,selectedUndatedRecords:selected.filter(entry=>!recordedCallDate(entry.row.metadata)).length,undatedRecordsExcluded:unindexed.filter(row=>!recordedCallDate(row.metadata)).length,sourceMetadataCheckedAt:new Date().toISOString(),clockEvidenceCheckedFrom:checks[0],clockEvidenceCheckedThrough:checks.at(-1)};
  return{rows:selected.map(({row,time})=>({...row,metadata:{...row.metadata,call_started_at:time.startedAt,call_time_basis:'fathom_recording',call_time_source_url:time.url,call_time_recording_id:time.recordingId}})),cache,selectionStats};
 }catch{signal?.throwIfAborted();return null;}
}
