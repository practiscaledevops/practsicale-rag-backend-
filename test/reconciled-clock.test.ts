import {it,expect} from 'vitest';
import {recoveredClockFingerprint,validIndexedRecording,validRecordingForSource} from '@/lib/connectors/recording-clock-cache';
import {latestRecordingSnapshot} from '@/lib/connectors/latest-recording-snapshot';
import {latestRecordingRows} from '@/lib/connectors/scoring-call-time';

const row={document_id:'a52ae540-c016-454c-83d8-c8fd79daf339',metadata:{source_record_id:'report',source_updated_at:'2025-07-29T00:00:00Z',call_date_basis:'source',call_date:'2025-07-22',recording_links:['https://fathom.video/share/a']}};
const value={startedAt:'2025-07-20T16:43:12.999Z',url:'https://fathom.video/calls/2231',recordingId:'2231'};
it('requires separate evidence keys and refuses stale revisions, unrelated links and invalid IDs',()=>{
 const proof=recoveredClockFingerprint(row);
 expect(validIndexedRecording(row,value,proof)).toBe(true);
 expect(validIndexedRecording(row,value)).toBe(false);
 expect(validRecordingForSource(row,value)).toBe(false);
 for(const patch of [{source_updated_at:'2025-07-30T00:00:00Z'},{source_record_id:'other'},{recording_links:[]},{call_date:'2025-07-23'}])expect(validIndexedRecording({...row,metadata:{...row.metadata,...patch}},value,proof)).toBe(false);
 for(const patch of [{recordingId:'1'},{url:'https://fathom.video/share/a'},{startedAt:'2023-01-01T00:00:00Z'}])expect(validIndexedRecording(row,{...value,...patch},proof)).toBe(false);
});
it('agrees in normal and fast selection, scoped to the same org and source revision',async()=>{
 const clock={org_id:'org',document_id:row.document_id,recording_id:value.recordingId,recording_url:value.url,recording_started_at:value.startedAt,verified_at:'2025-08-12T00:00:00Z',policy_version:'fathom-recording-start-v1',source_fingerprint:recoveredClockFingerprint(row)};
 const db:any={rpc:(name:string,args:any)=>{const response={data:name.startsWith('read_latest')?{complete:true,rows:[{...row,org_id:'org',clocks:[clock]}]}:args.p_requests.some((a:any)=>a.source_fingerprint===clock.source_fingerprint)?[clock]:[]};return Object.assign(Promise.resolve(response),{abortSignal:()=>Promise.resolve(response)});}};
 expect((await latestRecordingSnapshot(db,'org',{latest:true,latestCount:1,verifiedTimesOnly:true} as any))?.rows[0].metadata.call_started_at).toBe(value.startedAt);
 expect((await latestRecordingRows(db,'org',[row],undefined,1,true)).rows[0].metadata.call_started_at).toBe(value.startedAt);
});
