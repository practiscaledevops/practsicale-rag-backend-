import {it,expect} from 'vitest';
import {savedCountAnswer} from '@/lib/jobs/saved-count-answer';
const evidence=()=>({research:{coverage:{basis:'saved_scoring_reports',complete:true,reportsRead:30,selectedCalls:30,missingReportCallIds:[]},
 statistics:{department:{reportCount:30,ticketClassifications:{high_ticket:4,low_ticket:26},currentCrmStatuses:{closed:2,not_closed:28},originalCallOutcomes:{LOST:5,CLOSED:2,FOLLOW_UP:23}}}}}) as any;
const q='For those same 30 calls, how many were high ticket and how many low ticket? Count all outcomes. Just the two counts.';
it('uses complete counts directly, keeping separate status dimensions',()=>{
 expect(savedCountAnswer(q,evidence())).toMatch(/\*\*4\*\*[\s\S]+\*\*26\*\*/);
 expect(savedCountAnswer('From those same 30 calls, how many were originally Follow Up and how many are currently Closed? Answer in under 30 words.',evidence())).toMatch(/23[\s\S]+2/);
 expect(savedCountAnswer('Of those calls how many were Closed vs Not Closed?',evidence())).toContain('28');
});
it('does not reuse marginal counts for other scopes, analysis requests or unverified totals',()=>{
 for(const other of [q+' Explain why',q.replace('30','20'),q+' for Kate',q.replace('high ticket','closed high ticket'),q+' today'])expect(savedCountAnswer(other,evidence())).toBeUndefined();
 const partial=evidence();partial.research.coverage.complete=false;
 expect(savedCountAnswer(q,partial)).toBeUndefined();
 const stale=evidence();stale.research.statistics.department.ticketClassifications.low_ticket=22;
 expect(savedCountAnswer(q,stale)).toBeUndefined();
});
