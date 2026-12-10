
import {it,expect,vi,beforeEach} from 'vitest';
const m=vi.hoisted(()=>({readers:[] as any[],checkpoints:[] as any[],extract:vi.fn(),permission:vi.fn(),text:vi.fn(),verify:vi.fn(),db:vi.fn()}));
vi.mock('@/lib/jobs/engine',()=>({allJobTasks:async()=>m.readers}));
vi.mock('@/lib/jobs/historical/handler',()=>({historicalAnalysisHandler:{runTask:m.extract}}));
vi.mock('@/lib/jobs/semantic-concerns',async orig=>{const actual=await orig<typeof import('@/lib/jobs/semantic-concerns')>();return {...actual,semanticConcernStep:async(raw:any[],previous:any,deps:any)=>actual.semanticConcernStep(raw,previous,{...deps,classify:async(input:any)=>({groups:input.rawGroups.map((r:any)=>({canonicalId:null,label:r.category,meaning:r.reason,remedy:'Clarify',memberIds:[r.id]}))}),verify:async()=>({accepted:true,rejectedGroupIds:[],issues:[]})})};});
vi.mock('@/lib/jobs/worker-access',()=>({requireCurrentWorkerAccess:m.permission}));
vi.mock('@/lib/llm',()=>({getModel:async()=>({modelId:'gpt-6.1-sol'})}));
vi.mock('@/lib/task-guidance',()=>({taskGuidance:async()=>({chunks:[]})}));
vi.mock('@/lib/supabase',()=>({supabaseAdmin:()=>({from:m.db})}));
vi.mock('ai',()=>({generateText:m.text,generateObject:m.verify}));
import {callResearchHandler,researchEvidence} from '@/lib/jobs/call-research';
import {needsCallResearchJob} from '@/lib/request-plan';
const finding={clientStated:[],consultantReported:[],reasons:[{category:'Price',reason:'Price concern',quote:'What is the total price?',chunkId:'source:0',timestamp:null,interpretation:'Asked about total price',confidence:'high',primary:false,party:'prospect',preventability:'undetermined',action:'Explain scope'}],executionFailures:[],successfulBehaviors:[],reportingAccuracy:'unverifiable',reportingEvidence:[],qualification:'undetermined',willing:'undetermined',financiallyAble:'undetermined',paymentAttempt:'undetermined',offerVersion:null};
const call=(id:string)=>({documentId:id,card:{consultant:'Kate',date:'2026-12-01',originalOutcome:'Closed',closingType:'High Ticket'},metadata:{},segments:[{index:0,finding},{index:1,finding}],segmentCount:2,missingTranscript:false,fingerprint:'fingerprint'});
const job:any={id:'job',org_id:'org',params:{query:'Analyze all calls and write a video script',maxBudgetUsd:5,requesterEmail:'verified',scope:{sourceTypes:[],dataSourceIds:[],collectionIds:[]},selectedCalls:[{documentId:'a',card:call('a').card},{documentId:'b',card:call('b').card}]}};
const task:any={id:'task',job_id:'job',org_id:'org',attempts:1,input:{phase:'compose',budgetUsd:1},result:null};
beforeEach(()=>{vi.clearAllMocks();m.readers=[];m.checkpoints=[];m.text.mockResolvedValue({text:'A useful finished script.',finishReason:'stop'});m.verify.mockResolvedValue({object:{supported:true,issues:[]}});m.db.mockImplementation(()=>{const q:any={update:(value:any)=>{m.checkpoints.push(structuredClone(value.result));return q;},eq:()=>q,gt:()=>q,select:async()=>({data:[{id:'task'}],error:null})};return q;});});
it('counts a concern once per fully analyzed call, including closed calls, instead of once per transcript segment',()=>{const r=researchEvidence([call('a'),call('b')] as any,['a','b']);expect(r.context.concernGroups[0]).toMatchObject({count:2,denominator:2});expect(r.report.coverage.complete).toBe(true);});
it('does not treat failed or missing segments as analyzed evidence',()=>{const bad=call('b');bad.segments=[{index:0,finding}] as any;const r=researchEvidence([call('a'),bad] as any,['a','b','missing']);expect(r.context.concernGroups[0]).toMatchObject({count:1,denominator:1});expect(r.report.coverage.complete).toBe(false);});
it('plans every selected call plus a separate composition task without exceeding the total budget',async()=>{const p=await callResearchHandler.plan(job);expect(p.map(t=>t.input.documentId??t.input.phase)).toEqual(['a','b','compose']);expect(p.reduce((n,t)=>n+Number(t.input.budgetUsd),0)).toBeLessThanOrEqual(5);});
it('waits durably for source tasks rather than composing from a partial roster',async()=>{m.readers=[{status:'running',input:{documentId:'a'}}];expect(await callResearchHandler.runTask(job,task)).toEqual({continuation:true});expect(m.text).not.toHaveBeenCalled();});
it('does not automatically repeat an uncertain charged composition attempt',async()=>{m.readers=[];expect(await callResearchHandler.runTask(job,{...task,result:{generationAttempted:true}})).toHaveProperty('error');expect(m.text).not.toHaveBeenCalled();});
it('creates and verifies a finished deliverable after every call is accounted for',async()=>{m.readers=['a','b'].map(id=>({status:'completed',input:{documentId:id},result:call(id)}));expect(await callResearchHandler.runTask(job,task)).toMatchObject({answer:'A useful finished script.',verified:true});expect(m.text).toHaveBeenCalledTimes(1);expect(m.verify).toHaveBeenCalledTimes(1);});
it('retains a partial status when composition fails even if all transcripts were processed',async()=>{const readers=['a','b'].map(id=>({status:'completed',input:{documentId:id},result:call(id)}));const r=await callResearchHandler.finalize(job,[...readers,{status:'failed',input:{phase:'compose'},error:'Provider unavailable'}] as any);expect(r.status).toBe('partial');expect((r.result as any).deliverable).toBeNull();expect((r.result as any).coverage.complete).toBe(true);});
it('does not hijack general creative briefs or Reports A–H into generic call research',()=>{
 expect(needsCallResearchJob('Write all 10 video scripts. Do not analyze any calls.')).toBe(false);
 expect(needsCallResearchJob('Analyze all available historical sales calls and every available transcript in batches.')).toBe(false);
 expect(needsCallResearchJob('Analyze the last 30 calls and create a 5 minute video script')).toBe(true);
});

it('routes all calls within a named niche to saved research as well as an unqualified all-call request',()=>expect(needsCallResearchJob('Analyze all Assisted Living calls by Kate Melody on December 8, 2026 and create a video script')).toBe(true));

it('enforces the entire requested word limit, including any evidence notes, before verifying and releasing a draft',async()=>{
 m.readers=['a','b'].map(id=>({status:'completed',input:{documentId:id},result:call(id)}));
 m.text.mockResolvedValueOnce({text:'word '.repeat(165),finishReason:'stop'}).mockResolvedValueOnce({text:'word '.repeat(120),finishReason:'stop'});
 const r=await callResearchHandler.runTask({...job,params:{...job.params,query:job.params.query+' Under 160 words.'}},task) as any;
 expect(r.verified).toBe(true);expect(r.answer.trim().split(/\s+/)).toHaveLength(120);expect(m.text).toHaveBeenCalledTimes(2);
});

it('plans automatic readers and composition without assigning artificial per-call dollar slices',async()=>{const p=await callResearchHandler.plan({...job,params:{...job.params,budgetMode:'automatic',maxBudgetUsd:undefined}});expect(p).toHaveLength(3);expect(p.every(t=>t.input.budgetUsd===null)).toBe(true);});

const fullReaders=()=>{m.readers=['a','b'].map(id=>({status:'completed',input:{documentId:id},result:call(id)}));};
it('durably saves a completed draft before verification and resumes without generating it again',async()=>{fullReaders();await callResearchHandler.runTask(job,task);const draft=m.checkpoints.find(c=>c.stage==='draft_saved');expect(draft.partialDraft).toBe('A useful finished script.');m.text.mockClear();m.verify.mockClear();const result:any=await callResearchHandler.runTask(job,{...task,attempts:2,result:draft});expect(result.verified).toBe(true);expect(m.text).not.toHaveBeenCalled();expect(m.verify).toHaveBeenCalledOnce();});
it('returns a durable verified answer after recovery without another paid operation',async()=>{fullReaders();const result=await callResearchHandler.runTask(job,task);m.text.mockClear();m.verify.mockClear();expect(await callResearchHandler.runTask(job,{...task,result})).toMatchObject({verified:true,answer:'A useful finished script.'});expect(m.text).not.toHaveBeenCalled();expect(m.verify).not.toHaveBeenCalled();});
it('makes one targeted repair after explicit verifier rejection and verifies the repaired draft',async()=>{fullReaders();m.verify.mockResolvedValueOnce({object:{supported:false,issues:['Remove unsupported guarantee.']}}).mockResolvedValueOnce({object:{supported:true,issues:[]}});const result:any=await callResearchHandler.runTask(job,task);expect(result.verified).toBe(true);expect(result.repairs).toBe(1);expect(m.text).toHaveBeenCalledTimes(2);expect(m.text.mock.calls[1][0].prompt).toContain('Remove unsupported guarantee');expect(m.verify).toHaveBeenCalledTimes(2);});
it('never loops indefinitely when a targeted repair remains unsupported',async()=>{fullReaders();m.verify.mockResolvedValue({object:{supported:false,issues:['unsupported']}});const result:any=await callResearchHandler.runTask(job,task);expect(result.verified).not.toBe(true);expect(result.error).toContain('one targeted repair');expect(m.text).toHaveBeenCalledTimes(2);expect(m.verify).toHaveBeenCalledTimes(2);});
it('automatically recovers a verifier interruption without discarding or regenerating the saved draft',async()=>{fullReaders();m.verify.mockRejectedValueOnce({statusCode:503,code:'server_is_overloaded'});const auto={...job,params:{...job.params,budgetMode:'automatic'}};const first:any=await callResearchHandler.runTask(auto,task);expect(first.continuation).toBe(true);expect(first.stage).toBe('verifying');m.text.mockClear();m.verify.mockResolvedValue({object:{supported:true,issues:[]}});const final:any=await callResearchHandler.runTask(auto,{...task,attempts:2,result:first});expect(final.verified).toBe(true);expect(final.continuation).toBeUndefined();expect(m.text).not.toHaveBeenCalled();expect(final.recoveryWarnings[0]).toContain('reservation remains');});
it('keeps unknown paid phase reservations and stops after three automatic attempts',async()=>{fullReaders();const auto={...job,params:{...job.params,budgetMode:'automatic'}};const result:any=await callResearchHandler.runTask(auto,{...task,result:{stage:'generating',generationAttempted:true,phaseAttempts:{generating:3}}});expect(result.error).toContain('recovery limit');expect(m.text).not.toHaveBeenCalled();});

it('reopens a JSONB-reordered saved draft with its guidance snapshot and no new generation',async()=>{
 fullReaders();await callResearchHandler.runTask(job,task);const draft=m.checkpoints.find(c=>c.stage==='draft_saved');
 const reorder=(v:any):any=>Array.isArray(v)?v.map(reorder):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().reverse().map(k=>[k,reorder(v[k])])):v;
 const saved=JSON.parse(JSON.stringify(reorder(draft)));m.text.mockClear();m.verify.mockClear();
 const result:any=await callResearchHandler.runTask(job,{...task,attempts:2,result:saved});expect(result.verified).toBe(true);expect(result.fingerprintVersion).toBe(2);expect(m.text).not.toHaveBeenCalled();expect(m.verify).toHaveBeenCalledOnce();
});
