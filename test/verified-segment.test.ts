
import {it,expect,vi} from 'vitest';
const m=vi.hoisted(()=>({generate:vi.fn()}));
vi.mock('ai',async orig=>({...await orig<typeof import('ai')>(),generateObject:m.generate}));
import {verifiedSegment} from '@/lib/jobs/historical/verified-segment';
const evidence={chunkId:'chunk',quote:'What is the total price?',timestamp:null,interpretation:'Asks about total cost',confidence:'high'};
const finding={clientStated:[evidence],consultantReported:[],reasons:[],executionFailures:[],successfulBehaviors:[],reportingAccuracy:'accurate',reportingEvidence:[evidence],qualification:'undetermined',willing:'undetermined',financiallyAble:'undetermined',paymentAttempt:'undetermined',offerVersion:null};
it('retains supported client concerns when a separate reporting judgment fails, only after independent re-verification',async()=>{
 m.generate.mockResolvedValueOnce({object:finding}).mockResolvedValueOnce({object:{supported:false,issues:['Completed transaction not established'],unsupportedFields:['reportingAccuracy']}}).mockResolvedValueOnce({object:{supported:true,issues:[]}});
 const r=await verifiedSegment({} as any,{},[{id:'chunk',content:'What is the total price?',metadata:{}}]);
 expect(r.clientStated).toEqual([evidence]);expect(r.reportingAccuracy).toBe('unverifiable');expect(r.reportingEvidence).toEqual([]);expect((r as any).verificationWarnings[0]).toContain('reportingAccuracy');expect(m.generate).toHaveBeenCalledTimes(3);
});
