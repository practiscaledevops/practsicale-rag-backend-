import {it,expect,vi,afterEach} from 'vitest';
import {clockForDocument,syncRecordingClocks} from '@/lib/connectors/sync-recording-clocks';
import {validRecordingForSource,validIndexedRecording,recordingSourceFingerprint,preloadRecordingClocks} from '@/lib/connectors/recording-clock-cache';
import {latestRecordingRows} from '@/lib/connectors/scoring-call-time';
const record='d78d37e4-9a96-482c-8783-eabf663817f2',url='https://fathom.video/share/abc_X',updated='2025-01-10T04:30:38.231145Z';
const row={document_id:'tx',metadata:{source_record_id:record,source_updated_at:updated,call_date_basis:'source',call_date:'2025-01-09',recording_links:[]}};
const fact={report_id:record,recording_url:url,recording_id:'1345',status:'verified',started_at:'2025-01-09T21:31:08.001+00:00',checked_at:'2025-01-11T04:31:00Z',source_updated_at:updated};
const time={url,startedAt:fact.started_at,recordingId:'1345'};
afterEach(()=>{vi.unstubAllGlobals();vi.unstubAllEnvs()});
it('matches header-derived clocks only from the verified feed and immutable revision cache',async()=>{
 expect(validRecordingForSource(row,time)).toBe(false);
 expect(validIndexedRecording(row,time)).toBe(true);
 const clock=clockForDocument(row,fact);
 expect(clock).toMatchObject({document_id:'tx',source_fingerprint:recordingSourceFingerprint(row),recording_url:url,recording_started_at:fact.started_at});
 const db={rpc:async()=>({data:[{...clock,org_id:'org'}]})};
 const ranked=await latestRecordingRows(db as any,'org',[row],undefined,1,true);
 expect(ranked.rows[0].metadata.call_started_at).toBe('2025-01-09T21:31:08.001Z');
 const cache=new Map();
 await preloadRecordingClocks(db as any,'org',[{...row,metadata:{...row.metadata,source_updated_at:'2025-01-10T04:30:38.231146Z'}}],cache);
 expect(cache.size).toBe(0);
});
it.each([{status:'pending'},{source_updated_at:'2025-01-10T04:30:38.231146Z'},{recording_id:'0'},{recording_url:'https://example.com/share/abc'},{started_at:'2025-01-25T21:00:00Z'},{started_at:'2025-02-30T00:00:00Z'},{report_id:'c78d37e4-9a96-482c-8783-eabf663817f2'},{started_at:null,scheduled_at:fact.started_at},{checked_at:'2025-01-08T12:00:00Z'}])('rejects unusable source evidence %j',change=>expect(clockForDocument(row,{...fact,...change})).toBeNull());
it('rejects conflicts, ambiguous links and missing revisions',()=>{
 for(const patch of [{recording_links:[url,url+'x']},{recording_links:[url+'x']},{source_updated_at:null}])expect(clockForDocument({...row,metadata:{...row.metadata,...patch}},fact)).toBeNull();
 expect(clockForDocument({...row,metadata:{...row.metadata,recording_links:[url]}},fact)).not.toBeNull();
});
it('isolates source and org, requests only the authenticated clock feed and never writes a report',async()=>{
 vi.stubEnv('SCORING_API_KEY','test-clock');
 const fetcher=vi.fn(async()=>Response.json({ok:true,recording_times_version:1,data:[fact]}));
 vi.stubGlobal('fetch',fetcher);
 const writes:any[]=[];
 const db={from:(table:string)=>{
  const where:Record<string,string>={};
  const q:any={select:()=>q,eq:(key:string,value:string)=>{where[key]=value;return q},in:()=>q,order:()=>q,limit:()=>q,
  upsert:(rows:any,options:any)=>{writes.push({table,rows,options});return q},abortSignal:async()=>{
   if(table==='data_sources')return {data:[{...where,id:'source',org_id:'org',auth_type:'api_key',auth_secret_ref:'SCORING_API_KEY'}]};
   if(table==='documents'){expect(where).toEqual({org_id:'org',data_source_id:'source',source_type:'transcript'});return {data:[{id:'tx',metadata:row.metadata}]}}
   return {data:[{document_id:'tx'}]};
  }};return q;
 }};
 const result=await syncRecordingClocks(db as any,{signal:new AbortController().signal,checkedSince:updated});
 expect(result).toEqual({sources:1,verified:1,matched:1,skipped:0,inserted:1});
 expect(fetcher).toHaveBeenCalledOnce();
 fetcher.mockClear().mockRejectedValueOnce(new TypeError('connect timeout'));
 const replay=await syncRecordingClocks(db as any,{signal:new AbortController().signal,checkedSince:updated,dryRun:true});
 expect(replay.matched).toBe(1);
 expect(fetcher).toHaveBeenCalledTimes(2);
 fetcher.mockClear().mockResolvedValueOnce(new Response(null,{status:403}));
 await expect(syncRecordingClocks(db as any,{signal:new AbortController().signal,checkedSince:updated})).rejects.toThrow('403');
 expect(fetcher).toHaveBeenCalledOnce();
 const args=(fetcher.mock.calls as unknown as [URL,RequestInit][])[0];
 expect(args[0].searchParams.get('recording_times_only')).toBe('true');
 expect(args[0].searchParams.get('checked_since')).toBe(updated);
 expect(args[1].redirect).toBe('error');
 expect(writes).toHaveLength(1);
 expect(writes[0]).toMatchObject({table:'scoring_recording_times',options:{ignoreDuplicates:true},rows:[{org_id:'org',document_id:'tx',recording_url:url}]});
});
