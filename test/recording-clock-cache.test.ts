import {it,expect,vi,beforeEach} from 'vitest';
import {readFileSync} from 'node:fs';
const m=vi.hoisted(()=>({fetch:vi.fn()}));vi.mock('@/lib/ingest-adapters/fetch',()=>({guardedFetch:m.fetch}));
import {recordingSourceKey,recordingSourceFingerprint,preloadRecordingClocks,saveRecordingClock,RECORDING_CLOCK_POLICY} from '@/lib/connectors/recording-clock-cache';
import {latestRecordingRows,type CallRecord} from '@/lib/connectors/scoring-call-time';
const row=(id:string):CallRecord=>({document_id:id,metadata:{source_updated_at:'2026-12-10T00:00:00Z',source_record_id:id,call_date:'2026-12-10',call_date_basis:'source',recording_links:['https://fathom.video/share/'+id]}});
const cached=(r:CallRecord,n=0)=>({org_id:'org',document_id:r.document_id,source_fingerprint:recordingSourceFingerprint(r),policy_version:RECORDING_CLOCK_POLICY,recording_started_at:new Date(Date.parse('2026-12-10T04:00:00Z')+n*1000).toISOString(),recording_url:'https://fathom.video/share/'+r.document_id,recording_id:String(100+n),verified_at:'2026-12-10T05:00:00Z'});
function database(records:any[],error:unknown=null){const reads:any[]=[],writes:any[]=[];return {reads,writes,rpc:(name:string,args:any)=>{reads.push([name,args]);const data=records.filter(r=>args.p_requests.some((k:any)=>k.document_id===r.document_id&&k.source_fingerprint===r.source_fingerprint));const q:any={abortSignal:()=>q,then:(resolve:any)=>Promise.resolve({data,error}).then(resolve)};return q;},from:(table:string)=>{let ids:string[]|undefined,fps:string[]|undefined;const q:any={select:()=>q,eq:(...args:any[])=>{reads.push([table,...args]);return q;},in:(field:string,values:string[])=>{if(field==='document_id')ids=values;if(field==='source_fingerprint')fps=values;reads.push([field,values]);return q;},limit:()=>q,abortSignal:()=>q,upsert:(value:any,options:any)=>{writes.push({value,options});return q;},then:(resolve:any)=>Promise.resolve({data:records.filter(r=>(!ids||ids.includes(r.document_id))&&(!fps||fps.includes(r.source_fingerprint))),error}).then(resolve)};return q;}};}
beforeEach(()=>{vi.clearAllMocks();m.fetch.mockResolvedValue({status:200,truncated:false,text:''});});
it('ranks all 1000 cached calls across preload pages without Fathom recrawls or the live-miss cap',async()=>{
 const rows=Array.from({length:1000},(_,i)=>row('call-'+i)),db=database(rows.map((r,i)=>cached(r,i)));
 const result=await latestRecordingRows(db as any,'org',rows,undefined,1000,true);
 expect(result.selectionComplete).toBe(true);expect(result.rows).toHaveLength(1000);expect(m.fetch).not.toHaveBeenCalled();
 expect(db.reads.filter(r=>r[0]==='preload_scoring_recording_times')).toHaveLength(4);expect(db.reads.every(r=>r[1].p_org_id==='org'&&r[1].p_requests.length<=250)).toBe(true);
});
it('rejects another org, changed source revision/URL/date, malformed or non-recording provenance',async()=>{
 const r=row('a'),entries=[cached(r),{...cached(r),org_id:'another'},{...cached(r),recording_url:'https://evil.example/share/a'},{...cached(r),recording_started_at:'2020-01-01T00:00:00Z'},{...cached(r),policy_version:'scheduled'}];
 for(const entry of entries.slice(1)){const cache=new Map();await preloadRecordingClocks(database([entry]) as any,'org',[r],cache);expect(cache.size).toBe(0);}
 for(const changed of [{source_updated_at:'new'},{recording_links:['https://fathom.video/share/changed']},{call_date:'2026-12-09'}]){const current={...r,metadata:{...r.metadata,...changed}},cache=new Map();await preloadRecordingClocks(database([cached(r)]) as any,'org',[current],cache);expect(cache.size).toBe(0);}
});
it('treats cache errors as soft misses and still reads the canonical Fathom clock',async()=>{
 const r=row('a'),db=database([],Error('missing table'));m.fetch.mockResolvedValue({status:200,truncated:false,text:'<div data-page="'+JSON.stringify({props:{call:{id:123,recording:{started_at:'2026-12-10T04:00:00Z'}}}}).replace(/"/g,'&quot;')+'"></div>'});
 const result=await latestRecordingRows(db as any,'org',[r],undefined,1,true);expect(result.rows).toHaveLength(1);expect(m.fetch).toHaveBeenCalledTimes(1);
});
it('never saves null/scheduled/arbitrary source clocks and inserts verified facts without overwriting',async()=>{
 const r=row('a'),db=database([]);
 expect(await saveRecordingClock(db as any,'org',r,{startedAt:'2020-01-01T00:00:00Z',url:'https://fathom.video/share/a',recordingId:'123'})).toBe(false);
 expect(db.writes).toHaveLength(0);
 expect(await saveRecordingClock(db as any,'org',r,{startedAt:'2026-12-10T04:00:00Z',url:'https://fathom.video/share/a',recordingId:'123'})).toBe(true);
 expect(db.writes[0].options).toMatchObject({ignoreDuplicates:true,onConflict:'org_id,document_id,source_fingerprint'});
});
it('keeps the 200-source-fetch ceiling for true misses, not cached candidates',async()=>{
 const rows=Array.from({length:1001},(_,i)=>row('call-'+i)),db=database(rows.slice(0,1000).map((r,i)=>cached(r,i)));
 const result=await latestRecordingRows(db as any,'org',rows,undefined,1000,true);expect(result.selectionComplete).toBe(true);expect(result.rows).toHaveLength(1000);expect(m.fetch).not.toHaveBeenCalled();expect(result.selectionStats).toMatchObject({policy:'current_verified_index',unknownTimesExcluded:1});
 m.fetch.mockClear();const misses=await latestRecordingRows(database([]) as any,'org',rows.slice(0,201),undefined,201,true);expect(misses.selectionComplete).toBe(false);expect(m.fetch).not.toHaveBeenCalled();
});
it('canonical link order and URL variants do not create incompatible clock identity',()=>{
 const r=row('a'),variant={...r,metadata:{...r.metadata,recording_links:['https://fathom.video/share/a?ignored=1','https://fathom.video/share/a']}};
 expect(recordingSourceKey(r)).toBe(recordingSourceKey(variant));
});
it('migration enables RLS, grants only service access and denies update of immutable clocks',()=>{
 const sql=readFileSync(new URL('../supabase/migrations/20261210091555_scoring_recording_clock_cache.sql',import.meta.url),'utf8');
 expect(sql).toContain('enable row level security');expect(sql).toContain('from public,anon,authenticated');expect(sql).toContain('grant select,insert,delete');expect(sql).not.toMatch(/grant[^;]*update/i);expect(sql).toContain('foreign key(org_id,document_id)');
});

it('uses only the current verified index when enough facts exist, explicitly excluding newer unindexed membership',async()=>{
 const rows=Array.from({length:1000},(_,i)=>row('call-'+i)),newer={...row('newer'),metadata:{...row('newer').metadata,call_date:'2026-12-11'}},db=database(rows.map((r,i)=>cached(r,i)));
 const result=await latestRecordingRows(db as any,'org',[newer,...rows],undefined,1000,true);
 expect(result.rows).toHaveLength(1000);expect(m.fetch).not.toHaveBeenCalled();
 expect(result.selectionStats).toMatchObject({policy:'current_verified_index',totalSourceRecords:1001,indexedClockRecords:1000,unknownTimesExcluded:1,unindexedAtOrAfterCutoff:1});
 expect(result.selectionStats?.clockEvidenceCheckedFrom).toBe('2026-12-10T05:00:00.000Z');
});
it('does not use the verified-index shortcut when unknown-time records must remain candidates',async()=>{
 const a=row('a'),b=row('b'),db=database([cached(a)]);
 const result=await latestRecordingRows(db as any,'org',[a,b],undefined,1,false);
 expect(m.fetch).toHaveBeenCalledTimes(1);expect(result.rows.map(row=>row.document_id)).toContain('b');
 expect(result.selectionStats?.policy).toBeUndefined();
});
it('retains all verified ties at the Nth boundary instead of arbitrarily dropping a record',async()=>{
 const rows=[row('a'),row('b'),row('c')],db=database([cached(rows[0],10),cached(rows[1],5),cached(rows[2],5)]);
 const result=await latestRecordingRows(db as any,'org',rows,undefined,2,true);
 expect(result.rows).toHaveLength(3);expect(result.selectionStats?.requested).toBe(2);expect(m.fetch).not.toHaveBeenCalled();
});

it('invalidates a changed source revision before the index shortcut',async()=>{
 const original=row('a'),changed={...original,metadata:{...original.metadata,source_updated_at:'changed'}},entry=cached(original),cache=new Map([[original.document_id,{key:recordingSourceKey(original),value:{startedAt:entry.recording_started_at,url:entry.recording_url,recordingId:entry.recording_id}}]]);
 const result=await latestRecordingRows(database([entry]) as any,'org',[changed],cache,1,true);
 expect(m.fetch).toHaveBeenCalledTimes(1);expect(result.rows).toHaveLength(0);expect(result.selectionStats?.policy).toBeUndefined();
});

it('ranks eight canonical verified recording clocks even when the scoring calendar date is missing',async()=>{
 const rows=Array.from({length:8},(_,i)=>({...row('undated-'+i),metadata:{...row('undated-'+i).metadata,call_date:null,call_date_basis:null}})),unknown={...row('unknown'),metadata:{...row('unknown').metadata,call_date:null,call_date_basis:null}};
 const result=await latestRecordingRows(database(rows.map((r,i)=>cached(r,i))) as any,'org',[unknown,...rows],undefined,8,true);
 expect(result.rows).toHaveLength(8);expect(result.rows.every(row=>row.metadata.call_time_basis==='fathom_recording'&&row.metadata.call_date===null)).toBe(true);
 expect(result.selectionStats).toMatchObject({indexedClockRecords:8,totalSourceRecords:9,unknownTimesExcluded:1,undatedRecordsRanked:8,undatedRecordsExcluded:1});
 expect(result.rows[0].metadata.call_started_at).toBe('2026-12-10T04:00:07.000Z');expect(m.fetch).not.toHaveBeenCalled();
});

it('renders missing-calendar calls using actual recording-start local dates and counts only genuinely unrankable undated rows',async()=>{
 const {fetchCallsByFilter}=await import('@/lib/call-review'),{renderCallReport}=await import('@/lib/call-report');
 const rows=Array.from({length:8},(_,i)=>({...row('undated-'+i),metadata:{...row('undated-'+i).metadata,call_date:null,call_date_basis:null,consultant_name:'Verified consultant'}})),unknown={...row('unknown'),metadata:{...row('unknown').metadata,call_date:null,call_date_basis:null}},docs=[...rows,unknown].map(row=>({id:row.document_id,metadata:row.metadata})),base=database(rows.map((r,i)=>cached(r,i)));
 const db={...base,from:(table:string)=>{if(table!=='documents')return base.from(table);let start=0,end=499;const q:any={select:()=>q,eq:()=>q,or:()=>q,order:()=>q,range:(a:number,b:number)=>{start=a;end=b;return q;},then:(resolve:any)=>Promise.resolve({data:docs.slice(start,end+1),error:null}).then(resolve)};return q;}};
 const filter={isReview:true,latest:true,latestCount:8,verifiedTimesOnly:true},result=await fetchCallsByFilter(db as any,'org',filter,{maxCalls:0,maxTokens:0,metadataOnly:true,timeZone:'Asia/Karachi'});
 expect(result.scorecard).toHaveLength(8);expect(result.scorecard.every(row=>row.date==='2026-12-10'&&row.startedAt&&row.time?.startsWith('09:00:'))).toBe(true);expect(result.undated).toBe(1);
 const text=renderCallReport(result.scorecard,filter,'Asia/Karachi',true,result.undated,result.selectionStats);
 expect(text).toContain('Across the entire verified index, 8 records');expect(text).toContain('Among the selected calls, 8 lack a Scoring calendar date');expect(text).toContain('1 undated record(s) cannot be ranked');expect(m.fetch).not.toHaveBeenCalled();
});

it('separates index-wide missing-date counts from the selected latest cohort',async()=>{
 const dated=row('dated'),missing=Array.from({length:2},(_,i)=>({...row('missing-'+i),metadata:{...row('missing-'+i).metadata,call_date:null,call_date_basis:null}}));
 const result=await latestRecordingRows(database([cached(dated,10),...missing.map((r,i)=>cached(r,i))]) as any,'org',[dated,...missing],undefined,1,true);
 expect(result.rows.map(r=>r.document_id)).toEqual(['dated']);expect(result.selectionStats).toMatchObject({undatedRecordsRanked:2,selectedUndatedRecords:0});
 const {verifiedIndexCoverage}=await import('@/lib/connectors/recording-index-policy');const text=verifiedIndexCoverage(result.selectionStats);expect(text).toContain('entire verified index, 2 records');expect(text).toContain('selected calls, 0 lack');expect(m.fetch).not.toHaveBeenCalled();
});
it('does not infer a selected missing-date total from an older index-only snapshot',async()=>{
 const {verifiedIndexCoverage}=await import('@/lib/connectors/recording-index-policy');const text=verifiedIndexCoverage({requested:200,checkedRecordingTimes:2324,unknownTimesExcluded:364,olderRecordsNotInspected:0,policy:'current_verified_index',indexedClockRecords:2324,totalSourceRecords:2688,undatedRecordsRanked:70});
 expect(text).toContain('70 records');expect(text).toContain('index-wide count, not the selected-cohort count');expect(text).not.toContain('Among the selected calls');
});
