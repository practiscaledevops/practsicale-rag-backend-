import {it,expect} from 'vitest';
import {selectScoringDays} from '@/lib/connectors/scoring-days';
import {recordingSourceKey} from '@/lib/connectors/recording-clock-cache';
import {toScorecardRow,parseCallReviewFilter} from '@/lib/call-review';
import {verifiedIndexCoverage} from '@/lib/connectors/recording-index-policy';
const row=(id:string,day:string|null)=>({document_id:id,metadata:{source_record_id:id,call_date_basis:'source',call_date:day,source_updated_at:'2024-03-03T12:00:00Z'}});
const a=row('a','2024-03-01'), b=row('b','2024-03-02'), c=row('c','2024-03-02'), d=row('d',null);
const clock={startedAt:'2024-03-01T23:10:00.000Z',url:'https://fathom.video/calls/1',recordingId:'1'};
it('keeps the original date after midnight in PKT and does not exclude date-only calls',()=>{
 const result=selectScoringDays([a,b,c,d],new Map([['a',{key:recordingSourceKey(a),value:clock}]]),3);
 expect(result.rows.map(r=>r.document_id)).toEqual(['c','b','a']);
 expect(toScorecardRow(result.rows[2].metadata,'Asia/Karachi')).toMatchObject({date:'2024-03-01',time:null});
 expect(result.selectionStats).toMatchObject({selectedMissingTimes:2,undatedRecordsExcluded:1});
});
it('discloses uncertain ties and uses the same source IDs across refreshes',()=>{
 for(const list of [[b,c],[c,b]]){
  const r=selectScoringDays(list,new Map(),1);
  expect(r.rows[0].document_id).toBe('c');
  expect(verifiedIndexCoverage(r.selectionStats)).toContain('Exact within-day order is unknown');
 }
});
it('accepts verified dates for otherwise undated reports only with current evidence',()=>{
 const entry={key:recordingSourceKey(d),value:clock};
 expect(selectScoringDays([d],new Map([['d',entry]]),1).selectionStats.selectedUndatedRecords).toBe(1);
 expect(selectScoringDays([d],new Map([['d',{...entry,key:'stale'}]]),1).rows).toHaveLength(0);
});
it('separates date-based batches from a requested exact recording-time ranking',()=>{
 const detail=parseCallReviewFilter('Analyze the latest 30 company-wide calls by Scoring date across all outcomes. Use the saved Call Scoring reports. Give me the current Closed and Not Closed counts, one supported coaching priority and a short coaching script. Under 120 words.');
 expect(detail.consultants).toBeUndefined();
 expect(detail.crmStatus).toBeUndefined();
 expect(parseCallReviewFilter('last 30 calls by Kate Melody by Scoring date').consultants).toEqual(['Kate Melody']);
 expect(parseCallReviewFilter('Analyse my last 30 calls')).toMatchObject({byScoringDay:true,verifiedTimesOnly:false});
 expect(parseCallReviewFilter('Analyse last 30 calls with verified recording times only')).toMatchObject({verifiedTimesOnly:true});
});
