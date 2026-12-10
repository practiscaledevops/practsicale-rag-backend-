import {it,expect,vi,beforeEach} from 'vitest';
const m=vi.hoisted(()=>({access:vi.fn(),cacheRead:vi.fn(),cacheWrite:vi.fn(),extract:vi.fn(),checkpoints:[] as any[],trace:[] as string[]}));
vi.mock('@/lib/jobs/worker-access',()=>({requireCurrentWorkerAccess:m.access}));
vi.mock('@/lib/jobs/verified-reader-cache',()=>({verifiedReaderPolicyFingerprint:()=> 'a'.repeat(64),readVerifiedReaderCache:m.cacheRead,writeVerifiedReaderCache:m.cacheWrite}));
vi.mock('@/lib/jobs/historical/verified-segment',()=>({verifiedSegment:m.extract}));
vi.mock('@/lib/llm',()=>({getModel:async(tier:string)=>({modelId:tier+'-v1'})}));
vi.mock('@/lib/supabase',()=>({supabaseAdmin:()=>({from:(table:string)=>{let update:any;const q:any={select:()=>q,eq:()=>q,gt:()=>q,order:()=>q,range:()=>q,update:(value:any)=>{update=structuredClone(value);return q;},single:async()=>{m.trace.push(table);return {data:table==='documents'?{metadata:{source:'scoring'}}:{status:'running'},error:null};},then:(resolve:any)=>{if(update)m.checkpoints.push(update);if(table==='chunks')m.trace.push('chunks');return Promise.resolve({data:table==='chunks'?[{id:'chunk',content:'12:34 I need to discuss this with my partner.',metadata:{}}]:[{id:'task'}],error:null}).then(resolve);}};return q;}})}));
import {historicalAnalysisHandler} from '@/lib/jobs/historical/handler';
import {digest,type SegmentResult} from '@/lib/jobs/historical/schema';
const finding:SegmentResult={clientStated:[],consultantReported:[],reasons:[],executionFailures:[],successfulBehaviors:[],reportingAccuracy:'unverifiable',reportingEvidence:[],qualification:'undetermined',willing:'undetermined',financiallyAble:'undetermined',paymentAttempt:'undetermined',offerVersion:null};
const card={date:'2026-12-10',time:null,consultant:'Kate',prospect:'Private',practice:'Home Care',score:60,band:'Developing',outcome:'Closed',originalOutcome:'FOLLOW_UP',closingType:'Low Ticket',duration:30};
const job:any={id:'job',org_id:'org',type:'call_research',params:{budgetMode:'automatic',requesterEmail:'verified@example.com'}},task:any={id:'task',job_id:'job',org_id:'org',label:'Reader',attempts:1,input:{documentId:'doc',card},result:null};
const source={chunks:[{id:'chunk',content:'12:34 I need to discuss this with my partner.',metadata:{}}],metadata:{source:'scoring'}};
beforeEach(()=>{vi.clearAllMocks();m.checkpoints=[];m.trace=[];m.access.mockImplementation(async()=>{m.trace.push('access');});m.cacheRead.mockImplementation(async()=>{m.trace.push('cache');return null;});m.cacheWrite.mockResolvedValue(true);m.extract.mockResolvedValue(finding);});
it('captures the new policy in a checkpoint before first paid extraction and caches only the completed result',async()=>{
 m.extract.mockImplementation(async()=>{expect(m.checkpoints.at(-1).result.verificationPolicyFingerprint).toBe('a'.repeat(64));return finding;});
 const result:any=await historicalAnalysisHandler.runTask(job,task);
 expect(m.trace.slice(0,4)).toEqual(['access','documents','chunks','cache']);
 expect(result.verificationPolicyFingerprint).toBe('a'.repeat(64));
 expect(m.cacheWrite).toHaveBeenCalledOnce();
 expect(m.cacheWrite.mock.calls[0][1].segments[0].finding).toEqual(finding);
});
it('does not relabel legacy accepted findings or populate the new policy cache from them',async()=>{
 const previous={documentId:'doc',card,metadata:source.metadata,fingerprint:digest(JSON.stringify(source)),segmentCount:1,missingTranscript:false,segments:[{index:0,finding}]};
 const result:any=await historicalAnalysisHandler.runTask(job,{...task,result:previous});
 expect(result.verificationPolicyFingerprint).toBeUndefined();
 expect(m.cacheRead).not.toHaveBeenCalled();expect(m.cacheWrite).not.toHaveBeenCalled();expect(m.extract).not.toHaveBeenCalled();
});
it('uses a complete current-source authorized cache hit without invoking extraction or writing a duplicate',async()=>{
 const cached={documentId:'doc',card,metadata:source.metadata,fingerprint:digest(JSON.stringify(source)),segmentCount:1,missingTranscript:false,verificationPolicyFingerprint:'a'.repeat(64),segments:[{index:0,finding}],cacheProvenance:{sourceJobId:'prior'}};
 m.cacheRead.mockImplementation(async()=>{m.trace.push('cache');return cached;});
 expect(await historicalAnalysisHandler.runTask(job,task)).toEqual(cached);
 expect(m.trace.slice(0,4)).toEqual(['access','documents','chunks','cache']);
 expect(m.extract).not.toHaveBeenCalled();expect(m.cacheWrite).not.toHaveBeenCalled();
});
