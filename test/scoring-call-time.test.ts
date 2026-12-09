import {it,expect,vi,beforeEach} from 'vitest';
const m=vi.hoisted(()=>({fetch:vi.fn()}));vi.mock('@/lib/ingest-adapters/fetch',()=>({guardedFetch:m.fetch}));
import {parseRecordingTime,latestRecordingRows,type CallRecord} from '@/lib/connectors/scoring-call-time';
const page=(recording:unknown,scheduled='2026-12-07T23:00:00Z')=>'<div data-page="'+JSON.stringify({props:{call:{id:123,started_at:scheduled,recording}}}).replace(/&/g,'&amp;').replace(/"/g,'&quot;')+'"></div>';
const row=(id:string,date='2026-12-07'):CallRecord=>({document_id:id,metadata:{call_date:date,call_date_basis:'source',recording_links:['https://fathom.video/share/'+id],source_updated_at:'revision-1'}});
beforeEach(()=>{vi.clearAllMocks();});
it('uses actual recording start rather than scheduled time and preserves UTC offset meaning',()=>{expect(parseRecordingTime(page({started_at:'2026-12-07T20:07:16.817138Z'}))?.startedAt).toBe('2026-12-07T20:07:16.817Z');expect(parseRecordingTime(page({started_at:'2026-12-08T01:07:16+05:00'}))?.startedAt).toBe('2026-12-07T20:07:16.000Z');});
it.each([null,{}, {started_at:'2026-12-07'},{started_at:'2026-12-07T20:00:00'}])('does not substitute scheduled/upload dates for missing genuine start: %j',recording=>expect(parseRecordingTime(page(recording))).toBeNull());
it('does not extract a timestamp from arbitrary page prose',()=>expect(parseRecordingTime('recording started_at 2026-12-07T20:00:00Z')).toBeNull());
it('selects the real latest instant rather than scheduled, UUID or import order',async()=>{m.fetch.mockImplementation(async(url:string)=>({status:200,text:page({started_at:url.endsWith('/a')?'2026-12-07T15:00:00Z':'2026-12-07T20:00:00Z'}),truncated:false}));const r=await latestRecordingRows({} as any,'org',[row('b'),row('a')]);expect(r.rows.map(x=>x.document_id)).toEqual(['b']);expect(r.rows[0].metadata.call_started_at).toBe('2026-12-07T20:00:00.000Z');expect(r.rows[0].metadata.call_time_basis).toBe('fathom_recording');});
it('keeps an unresolved same-day call as a candidate instead of falsely claiming a unique latest',async()=>{m.fetch.mockImplementation(async(url:string)=>({status:200,text:page(url.endsWith('/a')?{started_at:'2026-12-07T20:00:00Z'}:null),truncated:false}));const r=await latestRecordingRows({} as any,'org',[row('a'),row('missing')]);expect(r.rows).toHaveLength(2);});
it('checks a previous source day when it can overlap in UTC and retains same-instant ties',async()=>{m.fetch.mockImplementation(async()=>({status:200,text:page({started_at:'2026-12-07T01:00:00Z'}),truncated:false}));const r=await latestRecordingRows({} as any,'org',[row('a'),row('b','2026-12-06')]);expect(r.rows).toHaveLength(2);expect(m.fetch).toHaveBeenCalledTimes(2);});
it('reuses only a request-local cache and rechecks changed source revisions',async()=>{m.fetch.mockResolvedValue({status:200,text:page({started_at:'2026-12-07T20:00:00Z'}),truncated:false});const source=row('a'),first=await latestRecordingRows({} as any,'org',[source]);await latestRecordingRows({} as any,'org',[source],first.cache);expect(m.fetch).toHaveBeenCalledTimes(1);await latestRecordingRows({} as any,'org',[{...source,metadata:{...source.metadata,source_updated_at:'revision-2'}}],first.cache);expect(m.fetch).toHaveBeenCalledTimes(2);});
it('rejects a recording outside its possible source calendar day',async()=>{m.fetch.mockResolvedValue({status:200,text:page({started_at:'2026-09-21T20:00:00Z'}),truncated:false});const r=await latestRecordingRows({} as any,'org',[row('a')]);expect(r.rows[0].metadata.call_started_at).toBeUndefined();});

it('selects two newest actual instants and preserves a tie on the Nth boundary',async()=>{const t:Record<string,string>={a:'2026-12-07T20:00:00Z',b:'2026-12-07T19:00:00Z',c:'2026-12-07T19:00:00Z',d:'2026-12-07T18:00:00Z'};m.fetch.mockImplementation(async(url:string)=>({status:200,text:page({started_at:t[url.split('/').pop()!]}),truncated:false}));const out=await latestRecordingRows({} as any,'org',['a','b','c','d'].map(id=>row(id)),undefined,2);expect(out.rows.map(r=>r.document_id)).toEqual(['a','b','c']);});
it('does not scan old years when the newest date has unresolved times',async()=>{m.fetch.mockResolvedValue({status:200,text:page(null),truncated:false});const out=await latestRecordingRows({} as any,'org',[row('new'),row('ancient','2020-01-01')],undefined,1);expect(out.rows.map(r=>r.document_id)).toEqual(['new']);expect(m.fetch).toHaveBeenCalledTimes(1);});

it('excludes missing times only with explicit permission and expands dates to find enough verified calls',async()=>{
 m.fetch.mockImplementation(async(url:string)=>({status:200,text:page(url.endsWith('/missing')?null:{started_at:url.endsWith('/new')?'2026-12-07T20:00:00Z':'2026-12-06T19:00:00Z'}),truncated:false}));
 const out=await latestRecordingRows({} as any,'org',[row('missing'),row('new'),row('older','2026-12-06')],undefined,2,true);
 expect(out.rows.map(r=>r.document_id)).toEqual(['new','older']);expect(m.fetch).toHaveBeenCalledTimes(3);
});

it('honors caller cancellation instead of waiting through every recording page',async()=>{
 m.fetch.mockImplementation(()=>new Promise(()=>{}));const signal=AbortSignal.timeout(10);
 await expect(latestRecordingRows({} as any,'org',[row('a')],undefined,1,false,signal)).rejects.toHaveProperty('name','TimeoutError');
 expect(m.fetch).toHaveBeenCalledTimes(1);
});
