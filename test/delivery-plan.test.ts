import {it,expect} from 'vitest';
import {deliveryPlan} from '@/lib/delivery-plan';
it('fits the actual concern-analysis task without injecting an operational roster',()=>{
 const p=deliveryPlan('Analyze last 10 from Low ticket calls from home care niche, and take out the concerns for not closing.');
 expect(p).toMatchObject({kind:'analysis',includeRoster:false,targetWords:500,wordLimit:null});
});
it('uses only the latest output request rather than an earlier roster',()=>{
 expect(deliveryPlan('Show a full consultant-wise call report. Follow-up requested: Give me top 3 coaching priorities under 150 words.')).toMatchObject({kind:'coaching',includeRoster:false,wordLimit:149,targetWords:null});
});
it.each(['Give a consultant-wise summary of the latest 10 calls','Create a call report for yesterday'])('preserves explicit reporting: %s',q=>expect(deliveryPlan(q).includeRoster).toBe(true));
it('preserves detailed analysis without a default brevity target',()=>expect(deliveryPlan('Give a detailed analysis of each call')).toMatchObject({detailed:true,targetWords:null}));
it('does not impose the advisory length on a five-minute script',()=>expect(deliveryPlan('Write a full 5 minute video script with title and thumbnail text')).toMatchObject({kind:'writing',targetWords:null,includeRoster:false}));
it('preserves a requested per-call analysis table',()=>expect(deliveryPlan('Analyze these calls with per-call concerns')).toMatchObject({kind:'analysis',includeRoster:true,targetWords:null}));
