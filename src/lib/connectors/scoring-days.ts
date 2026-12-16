import {recordedCallDate,validCallDate} from '@/lib/call-dates';
import {localDate} from '@/lib/timezone';
import type {CallRecord,RecordingCache,RecordingSelectionStats} from './scoring-call-time';
import {recordingSourceKey,validIndexedRecording} from './recording-clock-cache';

// Same ordering as Scoring's call_report_chronology. Use a real source day
// first. A clock can supply a missing day but may never move a dated report.
export function selectScoringDays(rows:CallRecord[],cache:RecordingCache,count:number){
 const dated=rows.flatMap(row=>{
  const entry=cache.get(row.document_id);
  const clock=entry?.value&&entry.key===recordingSourceKey(row)&&validIndexedRecording(row,entry.value,entry.proof)?entry.value:null;
  const source=recordedCallDate(row.metadata);
  const day=source??(clock?validCallDate(localDate(clock.startedAt,'Asia/Karachi')):null);
  if(!day)return [];
  const id=String(row.metadata.source_record_id||row.document_id);
  return [{row,day,id,clock,derived:!source}];
 });
 dated.sort((a,b)=>b.day.localeCompare(a.day) ||
  (a.clock&&b.clock?Date.parse(b.clock.startedAt)-Date.parse(a.clock.startedAt):Number(!!b.clock)-Number(!!a.clock))||
  b.id.localeCompare(a.id)||b.row.document_id.localeCompare(a.row.document_id));
 const selected=dated.slice(0,count),last=selected.at(-1),next=dated[count];
 const tied=!!last&&!!next&&last.day===next.day&&(!last.clock||!next.clock||last.clock.startedAt===next.clock.startedAt);
 const selectionStats:RecordingSelectionStats={requested:count,policy:'scoring_day',checkedRecordingTimes:dated.filter(e=>e.clock).length,
  totalSourceRecords:rows.length,unknownTimesExcluded:rows.length-dated.length,undatedRecordsExcluded:rows.length-dated.length,
  olderRecordsNotInspected:0,selectedUndatedRecords:selected.filter(e=>e.derived).length,
  selectedMissingTimes:selected.filter(e=>!e.clock).length,selectedCount:selected.length,uncertainBoundary:tied};
 return {rows:selected.map(({row,clock})=>clock?{...row,metadata:{...row.metadata,call_started_at:clock.startedAt,call_time_basis:'fathom_recording',call_time_source_url:clock.url,call_time_recording_id:clock.recordingId}}:row),cache,selectionStats,selectionComplete:true};
}
