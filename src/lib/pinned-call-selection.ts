import {readSavedCallSnapshot} from './jobs/saved-call-snapshot';
import {inFlightRead} from './connectors/inflight-read';
import {preloadRecordingClocks,recordingSourceKey,validIndexedRecording} from './connectors/recording-clock-cache';
import type {RecordingCache} from './connectors/scoring-call-time';
import type {SupabaseClient} from '@supabase/supabase-js';import type {ScopeFilters} from './auth/scope';import {toScorecardRow,type ScorecardRow} from './call-review';
const clients=new WeakMap<SupabaseClient,number>();
let clientSequence=0;
/** The signed reference is membership only. Source/card state is loaded anew. */
export async function fetchPinnedCallSelection(db:SupabaseClient,orgId:string,ids:string[],scope:ScopeFilters,timeZone:string,signal:AbortSignal){
 if(ids.length<1||ids.length>25||new Set(ids).size!==ids.length||scope.dataSourceIds.length||scope.collectionIds.length||scope.sourceTypes.length&&!scope.sourceTypes.includes('transcript'))throw Error('Saved call membership is outside the current source scope.');
 // The caller authenticated and verified the actor-bound signature. Share
 // only overlapping identical reads on the same server client. Results are
 // cloned per caller. No completed response, transcript or clock is cached.
 if(!clients.has(db))clients.set(db,++clientSequence);
 const key=JSON.stringify(['pinned-source',clients.get(db),orgId,scope,ids,timeZone]);
 return inFlightRead(key,signal,()=>loadCurrentCards(db,orgId,ids,timeZone,AbortSignal.timeout(20000)));
}
async function loadCurrentCards(db:SupabaseClient,orgId:string,ids:string[],timeZone:string,signal:AbortSignal){
 const docs=await db.from('documents').select('id,org_id,source_type,data_source_id,metadata').eq('org_id',orgId).eq('source_type','transcript').in('id',ids).abortSignal(signal);if(docs.error||docs.data?.length!==ids.length)throw Error('A call in the saved selection is missing or unavailable. No replacement call was selected.');
 const sourceIds=[...new Set(docs.data.map(d=>d.data_source_id))];const sources=await db.from('data_sources').select('id,org_id,is_active,source_type').eq('org_id',orgId).in('id',sourceIds).abortSignal(signal);if(sources.error)throw Error('Current saved-call source access is unavailable.');
 const rows=ids.map(id=>docs.data!.find(d=>d.id===id));if(rows.some(d=>!d||d.org_id!==orgId||d.source_type!=='transcript'||!sources.data?.some(s=>s.id===d.data_source_id&&s.org_id===orgId&&s.is_active===true&&s.source_type==='call_score')))throw Error('A saved call source is inactive or inaccessible. No replacement call was selected.');
 return currentCards(db,orgId,ids,timeZone,signal,rows.map(d=>({document_id:d!.id,metadata:d!.metadata??{}})));
}

// Only after signature, session, lineage and call access checks. The existing
// RPC joins active Scoring sources, transcript identities and sections in one
// statement. Never reuse a completed read between requests.
export async function pinnedScoringSnapshot(db:SupabaseClient,orgId:string,ids:string[],scope:ScopeFilters,timeZone:string,signal:AbortSignal,copyOnly=false){
 if(ids.length>20)return;
 if(!ids.length||new Set(ids).size!==ids.length||scope.dataSourceIds.length||scope.collectionIds.length||
    scope.sourceTypes.length&&(!scope.sourceTypes.includes('transcript')||!scope.sourceTypes.includes('call_score')))throw Error('Scoring is outside this selection');
 if(!clients.has(db))clients.set(db,++clientSequence);
 const key=JSON.stringify(['scoring-snapshot',clients.get(db),orgId,scope,ids,timeZone,copyOnly]);
 return inFlightRead(key,signal,async()=>{
  const deadline=AbortSignal.timeout(20000);
  const snapshot=await readSavedCallSnapshot(db,orgId,ids,deadline);
  if(!snapshot)return;
  const rows=ids.map(id=>{
   const doc=snapshot.docs.data.find(d=>d.id===id);
   if(!doc)throw Error('A saved call is no longer accessible');
   return {document_id:id,metadata:doc.metadata};
  });
  return {snapshot,cards:await currentCards(db,orgId,ids,timeZone,deadline,rows,copyOnly)};
 });
}
async function currentCards(db:SupabaseClient,orgId:string,ids:string[],timeZone:string,signal:AbortSignal,current:{document_id:string;metadata:Record<string,unknown>}[],copyOnly=false){
 const clocks:RecordingCache=new Map();
 // A wording-only edit never ranks or describes recording times. Keep all
 // actor, membership, document and source checks and suppress raw clocks.
 if(!copyOnly)await preloadRecordingClocks(db,orgId,current,clocks,signal);
 const cards=new Map<string,ScorecardRow>(current.map(row=>{const entry=clocks.get(row.document_id),time=entry?.key===recordingSourceKey(row)&&entry.value&&validIndexedRecording(row,entry.value)?entry.value:null;const metadata={...row.metadata,call_started_at:time?.startedAt??null,call_time_basis:time?'fathom_recording':null,call_time_source_url:time?.url??null,call_time_recording_id:time?.recordingId??null};return[row.document_id,toScorecardRow(metadata,timeZone)];}));const missingTimes=[...cards.values()].filter(card=>!card.startedAt).length;return{chunks:[],callCount:ids.length,note:(copyOnly?'Recording times were not requested or loaded for this copy edit. Do not infer dates or times. ':missingTimes+' selected call(s) currently lack a source-matching verified recording clock; missing times are not inferred. ')+'Exact membership retained from the saved call selection. Current metadata and QA reports are reloaded under current permissions; scores, outcomes, source versions and recording-date availability may have changed since selection. This is not a fresh latest-call ranking.',scorecard:ids.map(id=>cards.get(id)!),totalMatched:ids.length,complete:true,undated:0,documentIds:[...ids],scorecardByDocument:cards};
}
