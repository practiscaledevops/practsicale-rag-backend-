import {it,expect,vi} from 'vitest';
import {latestRecordingSnapshot,latestSnapshotEligible} from '@/lib/connectors/latest-recording-snapshot';
import {fetchCallsByFilter} from '@/lib/call-review';
import {latestRecordingRows} from '@/lib/connectors/scoring-call-time';
import {recordingSourceFingerprint,RECORDING_CLOCK_POLICY} from '@/lib/connectors/recording-clock-cache';
const org='11111111-1111-4111-8111-111111111111',filter={isReview:true,latest:true,latestCount:2,verifiedTimesOnly:true,practiceType:'Home Care',ticketCategory:'low_ticket' as const,crmStatus:'not_closed' as const,originalOutcome:'FOLLOW_UP' as const};
function row(i:number,seconds=i){const document_id='22222222-2222-4222-8222-'+String(i).padStart(12,'0'),metadata:any={source_record_id:'record'+i,source_updated_at:'2026-12-15T00:00:00Z',call_date:'2026-12-15',call_date_basis:'source',recording_links:['https://fathom.video/share/abc'+i],practice_type:'Home Care',ticket_category:'low_ticket',call_status:'not_closed',call_outcome:'FOLLOW_UP'};const call={document_id,metadata};return{...call,org_id:org,clocks:[{org_id:org,document_id,source_fingerprint:recordingSourceFingerprint(call),policy_version:RECORDING_CLOCK_POLICY,recording_started_at:new Date(Date.UTC(2026,11,15,0,0,seconds)).toISOString(),recording_url:metadata.recording_links[0],recording_id:String(i+1),verified_at:'2026-12-16T00:00:00Z'}]};}
function dbFor(rows:any[],options:{complete?:boolean;error?:boolean}={}){return{rpc:vi.fn((_name:string,_params:any)=>({abortSignal:vi.fn(async()=>({data:{complete:options.complete??true,rows},error:options.error?{code:'PGRST202'}:null}))})),from:vi.fn(()=>{throw Error('Unexpected extra DB roundtrip');})};}
const statFields=(v:any)=>{const {sourceMetadataCheckedAt,...rest}=v;return rest;};
it('selects over1000 current rows in one snapshot RPC with identical current-index tie/unknown statistics',async()=>{
 const rows=Array.from({length:1001},(_,i)=>row(i));rows[999].clocks[0].recording_started_at=rows[1000].clocks[0].recording_started_at;const unknown=row(1001);unknown.clocks=[];rows.push(unknown);const missingDate=row(1002,1003);delete missingDate.metadata.call_date;delete missingDate.metadata.call_date_basis;missingDate.clocks[0].source_fingerprint=recordingSourceFingerprint(missingDate);rows.push(missingDate);
 const db=dbFor(rows),fast=await latestRecordingSnapshot(db as any,org,filter);expect(db.rpc).toHaveBeenCalledOnce();expect(fast?.rows).toHaveLength(3); // cutoff tie retained
 const legacyDb={rpc:vi.fn((_name:string,p:any)=>({abortSignal:async()=>({error:null,data:rows.flatMap(r=>r.clocks).filter(c=>p.p_requests.some((q:any)=>q.document_id===c.document_id&&q.source_fingerprint===c.source_fingerprint))})}))};
 const legacy=await latestRecordingRows(legacyDb as any,org,rows.map(({document_id,metadata})=>({document_id,metadata})),new Map(),2,true,AbortSignal.timeout(1000));expect(fast?.rows).toEqual(legacy.rows);expect(statFields(fast!.selectionStats)).toEqual(statFields(legacy.selectionStats));expect(fast!.selectionStats.selectedUndatedRecords).toBe(1);
});
it('integrates one-roundtrip metadata-only selection without running legacy roster or clock reads',async()=>{
 const db=dbFor([row(1),row(2),row(3)]),out=await fetchCallsByFilter(db as any,org,filter,{maxCalls:2,maxTokens:0,metadataOnly:true});expect(out.complete).toBe(true);expect(out.documentIds).toHaveLength(2);expect(db.rpc).toHaveBeenCalledOnce();expect(db.from).not.toHaveBeenCalled();expect(out.selectionStats?.totalSourceRecords).toBe(3);
 expect(db.rpc).toHaveBeenCalledWith('read_latest_scoring_recording_snapshot',{p_org_id:org,p_filters:{practice_type:'Home Care',ticket_category:'low_ticket',crm_status:'not_closed',original_outcome:'FOLLOW_UP'}});
});
it.each(['org','duplicate','filter','revision','invalidclock','oversized','incomplete','missingrpc'])('falls back rather than fabricating coverage for %s',async kind=>{
 const rows=[row(1),row(2)];if(kind==='org')rows[0].org_id='other';if(kind==='duplicate')rows[1]=rows[0];if(kind==='filter')rows[0].metadata.ticket_category='high_ticket';if(kind==='revision')rows[0].metadata.source_updated_at='2026-12-16T00:00:00Z';if(kind==='invalidclock')rows[0].clocks[0].recording_url='https://example.com/untrusted';if(kind==='oversized')rows[0].clocks=Array.from({length:33},()=>rows[0].clocks[0]);
 expect(await latestRecordingSnapshot(dbFor(rows,{complete:kind!=='incomplete',error:kind==='missingrpc'}) as any,org,filter)).toBeNull();
});
it('uses legacy roster if migration is absent, without converting source errors to cached zero',async()=>{
 const db:any=dbFor([],{error:true});db.from=vi.fn(()=>{const q:any={select:()=>q,eq:()=>q,ilike:()=>q,or:()=>q,gte:()=>q,lte:()=>q,lt:()=>q,order:()=>q,range:()=>q,then:(resolve:any)=>Promise.resolve({data:[],error:null}).then(resolve)};return q;});const out=await fetchCallsByFilter(db,org,filter,{maxCalls:2,maxTokens:0,metadataOnly:true});expect(db.from).toHaveBeenCalledOnce();expect(out.complete).toBe(true);expect(out.documentIds).toEqual([]);
});
it('skips unsupported date, consultant, explicit-membership, transcript and strict-unknown scopes',()=>{
 expect(latestSnapshotEligible(filter,{metadataOnly:true})).toBe(true);for(const change of [{date:'2026-12-15'},{dateBasis:'outcome' as const},{consultants:['Kate']},{verifiedTimesOnly:false}])expect(latestSnapshotEligible({...filter,...change},{metadataOnly:true})).toBe(false);expect(latestSnapshotEligible(filter,{metadataOnly:false})).toBe(false);expect(latestSnapshotEligible(filter,{metadataOnly:true,documentIds:['id']})).toBe(false);
});
it('preserves parent cancellation instead of falling back to another selection',async()=>{const stop=new AbortController();stop.abort(Error('Stopped'));await expect(latestRecordingSnapshot(dbFor([]) as any,org,filter,stop.signal)).rejects.toThrow('Stopped');});
