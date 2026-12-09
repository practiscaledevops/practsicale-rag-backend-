import {it,expect} from 'vitest';
import {automaticResearch,researchBudget,recoverBudgetDeniedSegments} from '@/lib/jobs/research-budget';
import {reserveRequestCost} from '@/lib/request-budget';
it('automatic mode does not split a tiny historical cap across actual transcripts',()=>{
 expect(automaticResearch({budgetMode:'automatic'})).toBe(true);
 expect(researchBudget({budgetMode:'automatic'},0,()=>{reserveRequestCost(2);return 'provider ledger still applies';})).toBe('provider ledger still applies');
 expect(()=>researchBudget({},0.01,()=>reserveRequestCost(2))).toThrow('Request model budget reached');
});
it('only retries known pre-provider local-budget failures, retaining verified findings and unknown attempts',()=>{
 const source={fingerprint:'unchanged',segmentCount:4,attempted:[0,1,2,3],segments:[{index:0,finding:{literal:'verified'}},{index:1,error:'Request model budget reached'},{index:2,error:'Interrupted paid attempt; outcome unknown. Not automatically charged again.'},{index:3,error:'Daily model budget reached'}]};
 const recovered=recoverBudgetDeniedSegments(source);
 expect(recovered.fingerprint).toBe('unchanged');expect(recovered.segments.map(s=>s.index)).toEqual([0,2,3]);expect(recovered.attempted).toEqual([0,2,3]);
 expect(source.segments).toHaveLength(4);
});
