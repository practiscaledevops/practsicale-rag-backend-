import {beforeEach,expect,it,vi} from 'vitest';
const load=vi.hoisted(()=>vi.fn());
vi.mock('@/lib/jobs/saved-scoring-reports',()=>({loadSavedScoringBatch:load}));
import {loadLatestScoringEvidence,latestScoringInScope,LATEST_SAVED_SCORING_BASIS} from '@/lib/latest-scoring-evidence';
const scope={sourceTypes:[],dataSourceIds:[],collectionIds:[]},signal=new AbortController().signal;
const call=(n:number)=>({documentId:'tx-'+n,card:{consultant:'Consultant',score:40}});
const report=(n:number)=>({callId:'tx-'+n,card:{},reportId:'report-'+n,sourceId:'source',recordId:'record-'+n,sourceHash:'hash',sourceUpdatedAt:'2026-12-10T00:00:00Z',metadata:{overall_score:40,phase_scores:{close:4}},fingerprint:'fingerprint',sections:[{id:'section-'+n,heading:'QA SUMMARY',content:'Saved QA judgment, not new transcript extraction.',hash:'hash'}]});
beforeEach(()=>{load.mockReset();load.mockImplementation(async(_db,_org,calls)=>({basis:'saved_scoring_reports',expectedCallIds:calls.map((c:any)=>c.documentId),reportsRead:calls.length,reports:calls.map((c:any)=>report(Number(c.documentId.split('-')[1]))),missingReports:[]}));});
it('reuses complete linked QA sections with real report and citation IDs and no transcript evidence',async()=>{
 const r=await loadLatestScoringEvidence({db:{} as any,orgId:'org',scope,calls:[call(1)],signal});
 expect(load).toHaveBeenCalledOnce();expect(r).toMatchObject({basis:'saved_scoring_reports',reportsRead:1,reportIds:['report-1']});
 expect(r.chunks[0]).toMatchObject({id:'section-1',document_id:'report-1',source_type:'call_score',content:'Saved QA judgment, not new transcript extraction.',metadata:{selected_transcript_document_id:'tx-1',source_record_id:'record-1',overall_score:40}});
 expect(LATEST_SAVED_SCORING_BASIS).toContain('not independently verified transcript');
});
it('batches21 calls into20+1 and preserves every section rather than a top-k sample',async()=>{
 const r=await loadLatestScoringEvidence({db:{} as any,orgId:'org',scope,calls:Array.from({length:21},(_,i)=>call(i)),signal});
 expect(load.mock.calls.map(c=>c[2].length)).toEqual([20,1]);expect(r.chunks).toHaveLength(21);expect(r.reportIds).toHaveLength(21);
});
it.each([{...scope,sourceTypes:['transcript']},{...scope,sourceTypes:['call_score']},{...scope,dataSourceIds:['source']},{...scope,collectionIds:['collection']}])('fails closed on an unsupported current structured scope before a source read',async denied=>{
 expect(latestScoringInScope(denied)).toBe(false);
 await expect(loadLatestScoringEvidence({db:{} as any,orgId:'org',scope:denied,calls:[call(1)],signal})).rejects.toThrow('outside the current source scope');
 expect(load).not.toHaveBeenCalled();
});
it('does not use a partial report batch or substitute raw transcripts',async()=>{
 load.mockResolvedValue({reportsRead:0,reports:[],missingReports:[{callId:'tx-1',reason:'body missing'}]});
 await expect(loadLatestScoringEvidence({db:{} as any,orgId:'org',scope,calls:[call(1)],signal})).rejects.toThrow('no raw transcript was substituted');
});
it('rejects out-of-selection results even when the batch count matches',async()=>{
 load.mockResolvedValue({reportsRead:1,reports:[report(2)],missingReports:[]});
 await expect(loadLatestScoringEvidence({db:{} as any,orgId:'org',scope,calls:[call(1)],signal})).rejects.toThrow('coverage is unavailable');
});
it('does not silently truncate oversized complete reports',async()=>{
 await expect(loadLatestScoringEvidence({db:{} as any,orgId:'org',scope,calls:[call(1)],signal,maxTokens:1})).rejects.toThrow('No report was truncated');
});
it('rejects duplicate selected identities before reading',async()=>{
 await expect(loadLatestScoringEvidence({db:{} as any,orgId:'org',scope,calls:[call(1),call(1)],signal})).rejects.toThrow('unique');
 expect(load).not.toHaveBeenCalled();
});

