import {createHash} from 'node:crypto';
import {z} from 'zod';
import type {SupabaseClient} from '@supabase/supabase-js';
import {parseFathomUrl} from '@/lib/ingest-adapters/fathom';
import {recordedCallDate} from '@/lib/call-dates';
import type {CallRecord,RecordingTime,RecordingCache} from './scoring-call-time';
export const RECORDING_CLOCK_POLICY='fathom-recording-start-v1';
export function canonicalRecordingLinks(meta:Record<string,unknown>):string[]{
 return [...new Set([...(Array.isArray(meta.recording_links)?meta.recording_links:[]),meta.fathom_url].filter((v):v is string=>typeof v==='string').flatMap(v=>{const p=parseFathomUrl(v);return p?['https://fathom.video/share/'+p.shareId]:[]}))].sort();
}
export function recordingSourceKey(row:CallRecord):string {
 return JSON.stringify([RECORDING_CLOCK_POLICY,row.metadata.source_updated_at??null,row.metadata.source_record_id??null,canonicalRecordingLinks(row.metadata),row.metadata.call_date_basis??null,recordedCallDate(row.metadata)]);
}
export function recordingSourceFingerprint(row:CallRecord):string{return createHash('sha256').update(recordingSourceKey(row)).digest('hex');}
export function validRecordingForSource(row:CallRecord,value:RecordingTime):boolean{
 const urls=canonicalRecordingLinks(row.metadata);
 return urls.length===1&&value.url===urls[0]&&validRecordingInstant(row,value);
}
function validRecordingInstant(row:CallRecord,value:RecordingTime):boolean{
 const date=recordedCallDate(row.metadata),time=Date.parse(value.startedAt);
 if(!/^\d+$/.test(value.recordingId)||!Number.isSafeInteger(Number(value.recordingId))||Number(value.recordingId)<=0||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(value.startedAt)||!Number.isFinite(time))return false;
 if(date){const delta=time-Date.parse(date+'T00:00:00Z');if(delta< -14*3600000||delta>=36*3600000)return false;}
 return true;
}
/** Source-authenticated cache entries can carry a transcript-header URL absent
 * from the old feed. Never accept that URL on a generic live-clock write.
 * Both the signed-in feed import and cache reads bind the exact source revision. */
export function recoveredClockFingerprint(row:CallRecord):string{
 return createHash('sha256').update('recording-match-v1|'+recordingSourceKey(row)).digest('hex');
}
// A one-to-one source reconciliation can establish that an imported date or
// an old form link was wrong. Only the privileged recovery writer publishes
// these exact revision keys. A regular sync or live lookup cannot mint one.
export function validIndexedRecording(row:CallRecord,value:RecordingTime,proof?:string):boolean{
 if(proof!==undefined){
  const m=row.metadata, date=recordedCallDate(m),instant=Date.parse(value.startedAt);
  return typeof m.source_record_id==='string'&&!!m.source_record_id&&typeof m.source_updated_at==='string'&&
   Number.isFinite(Date.parse(m.source_updated_at))&&proof===recoveredClockFingerprint(row)&&
   value.url==='https://fathom.video/calls/'+value.recordingId&&/^[1-9]\d*$/.test(value.recordingId)&&
   Number.isSafeInteger(Number(value.recordingId))&&Number.isFinite(instant)&&instant<=Date.now()+60000&&
   (!date||Math.abs(instant-Date.parse(date+'T00:00:00Z'))<45*86400000);
 }
 const m=row.metadata,links=canonicalRecordingLinks(m);
 if(links.length===1&&validRecordingForSource(row,value))return true;
 if(typeof m.source_record_id!=='string'||!m.source_record_id||
   typeof m.source_updated_at!=='string'||!Number.isFinite(Date.parse(m.source_updated_at)))return false;
 // Only the exact-revision, authenticated Scoring feed may resolve a header
 // or private transcript ID. Generic live writes remain single-link only.
 const privateUrl='https://fathom.video/calls/'+value.recordingId;
 const isPrivate=value.url===privateUrl;
 if(!isPrivate&&!/^https:\/\/fathom\.video\/share\/[A-Za-z0-9_-]+$/.test(value.url))return false;
 const fields=[...(Array.isArray(m.recording_links)?m.recording_links:[]),m.fathom_url].filter((u):u is string=>typeof u==='string');
 if(links.length){
   const relevant=[...new Set(fields.filter(u=>!!parseFathomUrl(u)))];
   if(relevant.length!==1)return false;
   const raw=relevant[0].trim();
   const compound=raw.split(/\s+/).filter(u=>/^https:\/\/fathom\.video\/share\/[A-Za-z0-9_-]+$/.test(u));
   if(raw!==privateUrl&&!(compound.length>=2&&compound.includes(value.url)))return false;
 }
 return validRecordingInstant(row,value);
}
const cached=z.object({org_id:z.string(),document_id:z.string(),source_fingerprint:z.string().regex(/^[a-f0-9]{64}$/),policy_version:z.literal(RECORDING_CLOCK_POLICY),recording_started_at:z.string(),recording_url:z.string(),recording_id:z.string(),verified_at:z.string()});
/** Soft misses preserve source lookup behavior during rollout/outage. This is not an authorization cache. */
export async function preloadRecordingClocks(db:SupabaseClient,orgId:string,rows:CallRecord[],cache:RecordingCache,signal?:AbortSignal):Promise<number>{
 let loaded=0;
 async function readPages(rows:CallRecord[],recovered:boolean){
 const fingerprint=recovered?recoveredClockFingerprint:recordingSourceFingerprint;
 for(let offset=0;offset<rows.length;offset+=1000){
  await Promise.all([0,250,500,750].filter(delta=>offset+delta<rows.length).map(async delta=>{
  signal?.throwIfAborted();const page=rows.slice(offset+delta,offset+delta+250),byId=new Map(page.map(row=>[row.document_id,row]));
  try{
   const query=db.rpc('preload_scoring_recording_times',{p_org_id:orgId,p_requests:page.map(row=>({document_id:row.document_id,source_fingerprint:fingerprint(row)}))});
   const result=await (signal?query.abortSignal(signal):query);if(result.error)return;
   for(const raw of result.data??[]){
    const parsed=cached.safeParse(raw);if(!parsed.success)continue;const value=parsed.data,row=byId.get(value.document_id);
    if(value.org_id!==orgId||!row||value.source_fingerprint!==fingerprint(row)||!Number.isFinite(Date.parse(value.verified_at)))continue;
    if(!Number.isFinite(Date.parse(value.recording_started_at)))continue;
    const clock={startedAt:new Date(value.recording_started_at).toISOString(),url:value.recording_url,recordingId:value.recording_id};
    const proof=recovered?value.source_fingerprint:undefined;
    if(!validIndexedRecording(row,clock,proof)||Date.parse(clock.startedAt)>Date.parse(value.verified_at)+60000)continue;
    cache.set(row.document_id,{key:recordingSourceKey(row),value:clock,proof,verifiedAt:new Date(value.verified_at).toISOString()});loaded++;
   }
  }catch{signal?.throwIfAborted();}
  }));
 }
 }
 await readPages(rows,false);
 // Fetch additional proof only for misses, with the same org and page bound.
 await readPages(rows.filter(row=>row.metadata.source_record_id&&cache.get(row.document_id)?.key!==recordingSourceKey(row)),true);
 return loaded;
}
/** Insert only source-validated positive immutable clock facts. No null/error/scheduled-time entry. */
export async function saveRecordingClock(db:SupabaseClient,orgId:string,row:CallRecord,value:RecordingTime,signal?:AbortSignal):Promise<boolean>{
 if(!validRecordingForSource(row,value))return false;
 signal?.throwIfAborted();
 try{const query=db.from('scoring_recording_times').upsert({org_id:orgId,document_id:row.document_id,source_fingerprint:recordingSourceFingerprint(row),policy_version:RECORDING_CLOCK_POLICY,recording_started_at:value.startedAt,recording_url:value.url,recording_id:value.recordingId,verified_at:new Date().toISOString()},{onConflict:'org_id,document_id,source_fingerprint',ignoreDuplicates:true});const result=await(signal?query.abortSignal(signal):query);return !result.error;}catch{signal?.throwIfAborted();return false;}
}
