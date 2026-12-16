import {canonicalRecordingLinks,recordingSourceKey,preloadRecordingClocks,saveRecordingClock,validIndexedRecording} from './recording-clock-cache';
import {abortableModelWork} from '@/lib/model-runtime';
import type {SupabaseClient} from '@supabase/supabase-js';
import {guardedFetch} from '@/lib/ingest-adapters/fetch';
import {decodeEntities} from '@/lib/ingest-adapters/url';
import {parseFathomUrl} from '@/lib/ingest-adapters/fathom';
import {recordedCallDate,validCallDate} from '@/lib/call-dates';
export type CallRecord={document_id:string;metadata:Record<string,unknown>};
export type RecordingTime={startedAt:string;url:string;recordingId:string};
export type RecordingCache=Map<string,{key:string;value:RecordingTime|null;proof?:string;verifiedAt?:string}>;
export type RecordingSelectionStats={requested:number;checkedRecordingTimes:number;unknownTimesExcluded:number;olderRecordsNotInspected:number;policy?:'current_verified_index'|'scoring_day';selectedCount?:number;selectedMissingTimes?:number;uncertainBoundary?:boolean;indexedClockRecords?:number;totalSourceRecords?:number;unindexedAtOrAfterCutoff?:number;undatedRecordsRanked?:number;selectedUndatedRecords?:number;undatedRecordsExcluded?:number;sourceMetadataCheckedAt?:string;clockEvidenceCheckedFrom?:string;clockEvidenceCheckedThrough?:string};

/** Only the recording clock is evidence of occurrence. call.started_at can be scheduled time. */
export function parseRecordingTime(html:string):Omit<RecordingTime,'url'>|null{
 try{const raw=html.match(/\bdata-page="([^"]+)"/)?.[1];if(!raw)return null;const call=JSON.parse(decodeEntities(raw)).props?.call;const value=call?.recording?.started_at;
 if(typeof value!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(value)||!validCallDate(value.slice(0,10))||!Number.isFinite(Date.parse(value))||!Number.isSafeInteger(call.id)||call.id<=0)return null;
 return {startedAt:new Date(value).toISOString(),recordingId:String(call.id)};}catch{return null;}
}
async function readTime(db:SupabaseClient,orgId:string,row:CallRecord,signal?:AbortSignal):Promise<RecordingTime|null>{
 signal?.throwIfAborted();
 let urls=canonicalRecordingLinks(row.metadata);
 if(!urls.length&&row.metadata.source_record_id){
  // Some scoring rows omitted recording_links but retained the source link in the transcript header.
  const head=await db.from('chunks').select('content').eq('org_id',orgId).eq('document_id',row.document_id).eq('source_type','transcript').order('created_at').order('id').limit(3);
  if(head.error)return null;
  urls=[...new Set((head.data??[]).flatMap(c=>String(c.content).slice(0,12000).match(/https:\/\/fathom\.video\/share\/[A-Za-z0-9_-]+/g)??[]))];
 }
 if(urls.length!==1)return null; // Multiple recordings need explicit call/part linkage.
 try{const request=guardedFetch(urls[0],{timeoutMs:4000,maxBytes:1024*1024,maxRedirects:2});const page=await (signal?abortableModelWork(request,signal):request);if(page.status!==200||page.truncated)return null;const time=parseRecordingTime(page.text);if(!time)return null;
 const date=recordedCallDate(row.metadata);if(date){const delta=Date.parse(time.startedAt)-Date.parse(date+'T00:00:00Z');if(delta< -14*3600000||delta>=36*3600000)return null;}
 return {...time,url:urls[0]};}catch{return null;}
}
/** Rank actual instants; retain unresolved calls whose date could still place them later. No import timestamps. */
export async function latestRecordingRows(db:SupabaseClient,orgId:string,rows:CallRecord[],cache:RecordingCache=new Map(),count=1,verifiedOnly=false,signal?:AbortSignal):Promise<{rows:CallRecord[];cache:RecordingCache;selectionComplete:boolean;selectionStats?:RecordingSelectionStats}>{
 signal?.throwIfAborted();
 await preloadRecordingClocks(db,orgId,rows,cache,signal);
 const dated=rows.filter(r=>recordedCallDate(r.metadata));
 const days=[...new Set(dated.map(r=>recordedCallDate(r.metadata)!))].sort().reverse();
 // A verified-only request selects the current source-matching verified index.
 // Unknown/unindexed records are explicitly outside this policy, not zero calls
 // or proof of an exact global latest ranking. Never re-fetch every unresolved
 // recording on the interactive path when the index already satisfies N.
 if(verifiedOnly){
  const indexed=rows.flatMap(row=>{const entry=cache.get(row.document_id);return entry?.key===recordingSourceKey(row)&&entry.value&&validIndexedRecording(row,entry.value,entry.proof)?[{row,time:entry.value,verifiedAt:entry.verifiedAt}]:[];});
  if(indexed.length>=count){
   indexed.sort((a,b)=>Date.parse(b.time.startedAt)-Date.parse(a.time.startedAt));
   const threshold=Date.parse(indexed[count-1].time.startedAt),indexedIds=new Set(indexed.map(entry=>entry.row.document_id));
   const selected=indexed.filter(entry=>Date.parse(entry.time.startedAt)>=threshold);
   const evidenceChecks=indexed.flatMap(entry=>entry.verifiedAt?[entry.verifiedAt]:[]).sort();
   const unindexed=rows.filter(row=>!indexedIds.has(row.document_id));
   const unindexedAtOrAfterCutoff=unindexed.filter(row=>{const date=recordedCallDate(row.metadata);return !date||Date.parse(date+'T00:00:00Z')+36*3600000>=threshold;}).length;
   const selectionStats:RecordingSelectionStats={requested:count,checkedRecordingTimes:indexed.length,unknownTimesExcluded:unindexed.length,olderRecordsNotInspected:0,policy:'current_verified_index',indexedClockRecords:indexed.length,totalSourceRecords:rows.length,unindexedAtOrAfterCutoff,undatedRecordsRanked:indexed.filter(entry=>!recordedCallDate(entry.row.metadata)).length,selectedUndatedRecords:selected.filter(entry=>!recordedCallDate(entry.row.metadata)).length,undatedRecordsExcluded:unindexed.filter(row=>!recordedCallDate(row.metadata)).length,sourceMetadataCheckedAt:new Date().toISOString(),clockEvidenceCheckedFrom:evidenceChecks[0],clockEvidenceCheckedThrough:evidenceChecks.at(-1)};
   return {rows:selected.map(({row,time})=>({...row,metadata:{...row.metadata,call_started_at:time.startedAt,call_time_basis:'fathom_recording',call_time_source_url:time.url,call_time_recording_id:time.recordingId}})),cache,selectionComplete:true,selectionStats};
  }
 }

 if(!days.length)return {rows:[],cache,selectionComplete:true};
 const times=new Map<string,RecordingTime|null>();
 const ranked=()=>[...times.values()].flatMap(t=>t?[Date.parse(t.startedAt)]:[]).sort((a,b)=>b-a);
 const orderedDates=dated.map(r=>recordedCallDate(r.metadata)!).sort().reverse();
 const lowerBound=verifiedOnly?-Infinity:Date.parse(orderedDates[Math.min(count,orderedDates.length)-1]+'T00:00:00Z')-14*3600000;
 const cutoff=()=>Math.max(lowerBound,ranked()[count-1]??-Infinity);
 let checked=0,selectionComplete=true;
 for(const day of days){
  signal?.throwIfAborted();
  // Source calendar dates may overlap in UTC; inspect every day that could
  // still contain an instant newer than the Nth verified recording.
  if(Date.parse(day+'T00:00:00Z')+36*3600000<cutoff())break;
  const set=dated.filter(row=>recordedCallDate(row.metadata)===day);
  const misses=set.filter(row=>cache.get(row.document_id)?.key!==recordingSourceKey(row)).length;
  if(checked+misses>200){selectionComplete=false;break;}
  for(let i=0;i<set.length;i+=8){await Promise.all(set.slice(i,i+8).map(async row=>{
   const key=recordingSourceKey(row);
   const old=cache.get(row.document_id),value=old?.key===key?old.value:await readTime(db,orgId,row,signal);
   times.set(row.document_id,value);cache.set(row.document_id,{key,value});
   if(value&&old?.key!==key)await saveRecordingClock(db,orgId,row,value,signal);
  }));signal?.throwIfAborted();}checked+=misses;
 }
 const threshold=cutoff();
 const selected=dated.filter(row=>{
  const time=times.get(row.document_id);
  if(time)return Date.parse(time.startedAt)>=threshold;
  return !verifiedOnly&&Date.parse(recordedCallDate(row.metadata)!+'T00:00:00Z')+36*3600000>=threshold;
 });
 if(!selectionComplete)return {rows:[],cache,selectionComplete:false};
 return {selectionStats:{requested:count,checkedRecordingTimes:times.size,unknownTimesExcluded:rows.length-dated.length+[...times.values()].filter(t=>!t).length,olderRecordsNotInspected:dated.length-times.size},rows:selected.map(row=>{const time=times.get(row.document_id);return time?{...row,metadata:{...row.metadata,call_started_at:time.startedAt,call_time_basis:'fathom_recording',call_time_source_url:time.url,call_time_recording_id:time.recordingId}}:row;}),cache,selectionComplete:true};
}

/** Best-effort source-ingestion warm: one canonical clock only, no model calls. */
export async function warmRecordingClock(db:SupabaseClient,orgId:string,row:CallRecord,signal?:AbortSignal):Promise<boolean>{
 const cache:RecordingCache=new Map();await preloadRecordingClocks(db,orgId,[row],cache,signal);if(cache.get(row.document_id)?.value)return true;
 const value=await readTime(db,orgId,row,signal);signal?.throwIfAborted();return value?saveRecordingClock(db,orgId,row,value,signal):false;
}
