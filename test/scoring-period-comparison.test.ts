import {it,expect} from 'vitest';
import {countClosedByDateBasis} from '@/lib/connectors/scoring-period-comparison';
import {readPayrollScoringComparison} from '@/lib/connectors/payroll-scoring-comparison';
import type {RecordingCache} from '@/lib/connectors/scoring-call-time';
const range={from:'2026-12-01',through:'2026-12-16',closedOnly:true};
const rows=['2026-11-30','2026-12-16','2026-12-01','2026-12-01'].map((date,i)=>({
  document_id:String(i),metadata:{call_status:'closed',call_date:date,call_date_basis:'source',ticket_category:i===1?'high_ticket':'low_ticket'}
}));
const cache:RecordingCache=new Map(['2026-11-30T19:45:14.828Z','2026-12-16T19:00:00Z','2026-12-01T10:00:00Z'].map((startedAt,i)=>[String(i),{key:String(i),value:{startedAt,url:'url',recordingId:String(i)}}]));
it('separates reported dates, midnight shifts and unknown recording starts for the actual requested zone',async()=>{
 const result=countClosedByDateBasis({rows,cache},range,'Asia/Karachi')!;
 expect(result.rows).toHaveLength(3);
 expect(result.starts).toEqual({high:0,low:2,entered:1,left:1,missing:1});
 const utc=countClosedByDateBasis({rows,cache},range,'UTC')!;
 expect(utc.starts).toEqual({high:1,low:1,entered:0,left:0,missing:1});
 const text=await readPayrollScoringComparison(range,'Asia/Karachi',{payroll:async()=>({sales:[]}),scoring:async()=>result,signal:new AbortController().signal});
 expect(text).toContain('| Combined HT + LT | 0 | 3 | +3 |');
 expect(text).toContain('2 Closed calls (0 HT, 2 LT)');
 expect(text).toContain('Across all dates');
});
it('rejects out-of-scope or mixed-status snapshots',()=>{
 expect(countClosedByDateBasis({rows:[{document_id:'unrelated',metadata:{call_status:'pending'}}],cache},range,'UTC')).toBeNull();
});
