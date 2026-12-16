import type {SupabaseClient} from '@supabase/supabase-js';
import {recordedCallDate} from '@/lib/call-dates';
import {toScorecardRow} from '@/lib/call-review';
import {localDate} from '@/lib/timezone';
import {readRecordingRoster} from './latest-recording-snapshot';
import type {CallRecord, RecordingCache} from './scoring-call-time';

// Keep the Scoring dashboard's reporting date intact. A recording instant can
// fall on another day. Count each basis independently from the same snapshot.
export function countClosedByDateBasis(
  roster: {rows: CallRecord[]; cache: RecordingCache},
  range: {from:string;through:string}, timeZone:string,
) {
  const inPeriod=(date:string|null)=>!!date&&date>=range.from&&date<=range.through;
  const rows=[];
  const starts={high:0,low:0,entered:0,left:0,missing:0};
  for(const call of roster.rows){
    const metadata=call.metadata;
    if(metadata.call_status!=='closed'||metadata.call_date_basis!=='source'&&recordedCallDate(metadata))return null;
    const card=toScorecardRow(metadata,timeZone);
    if(card.outcome!=='Closed')return null;
    const inReport=inPeriod(recordedCallDate(metadata));
    if(inReport) rows.push({closingType:card.closingType,outcome:card.outcome});
    if(card.closingType!=='High Ticket'&&card.closingType!=='Low Ticket')continue;
    const start=roster.cache.get(call.document_id)?.value?.startedAt;
    if(!start){starts.missing++;continue;}
    const inRecordingWindow=inPeriod(localDate(start,timeZone));
    if(inRecordingWindow){
      if(card.closingType==='High Ticket')starts.high++;
      else starts.low++;
      if(!inReport)starts.entered++;
    }else if(inReport)starts.left++;
  }
  return {rows,complete:true,starts};
}

export async function readClosedComparison(db:SupabaseClient,orgId:string,range:{from:string;through:string},timeZone:string,signal:AbortSignal){
  const roster=await readRecordingRoster(db,orgId,{crmStatus:'closed'},signal);
  return roster?countClosedByDateBasis(roster,range,timeZone):null;
}
