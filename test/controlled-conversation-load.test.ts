vi.mock('@/lib/chat-setup',()=>({loadChatSetup:async(orgId:string,tier?:string)=>{const {loadSettings}=await import('@/lib/settings');const {getActivePrompt}=await import('@/lib/prompts-db');const {getModel}=await import('@/lib/llm');const {resolveVerificationModel}=await import('@/lib/verification-model');const [{settings},groundingPrompt]=await Promise.all([loadSettings(orgId),getActivePrompt(orgId,'chat')]);const resolvedModel=await getModel(tier??settings.generation.defaultTier);return{settings,groundingPrompt,resolvedModel,resolvedVerifierModel:await resolveVerificationModel(resolvedModel.modelId,resolvedModel)};}}));
vi.mock('@/lib/connectors/shared-source-read',()=>({sharedSourceRead:(_key:string,signal:AbortSignal,work:(signal:AbortSignal)=>Promise<unknown>)=>work(signal)}));
import {readFileSync} from 'node:fs';
import { describe, it, expect, vi, beforeEach } from "vitest";

// POST /api/v1/chat — `capabilities` (the spoke user's resolved grants) can only
// NARROW a request, and Performance Memory reaches a caller only when call
// scores are in their effective scope. The key lookup, DB, orchestrator,
// learning detector and model are mocked (no network); the route runs for real.
const m = vi.hoisted(() => ({
  bridge: false,
  judge:vi.fn(),
  selectedPayrollCoverage:vi.fn(),
  pinned:vi.fn(),
  completed: vi.fn(),
  payroll: vi.fn(),
  scoring: vi.fn(),
  savedScoring: vi.fn(),
  resolveContext: vi.fn(),
  orchestrate: vi.fn(),
  insert: vi.fn(),
  detect: vi.fn(),
  streamText: vi.fn(),
  readDocumentDates: vi.fn(),
  readSavedChunks: vi.fn(),
  requireSourceIdentity: vi.fn(),
  requireSourcePermission: vi.fn(),
  readGhlOpportunity: vi.fn(),
}));

vi.mock("@/lib/auth/context", async (orig) => ({
  ...(await orig<typeof import("@/lib/auth/context")>()),
  resolveContext: m.resolveContext,
}));
vi.mock("@/lib/supabase", () => ({
  supabaseAdmin: () => ({
    from: (table: string) => {
      if (table === "documents") return { select: () => ({ eq: () => ({ in: m.readDocumentDates }) }) };
      if (table === "chunks") {
        const builder = { select: () => builder, eq: () => builder, in: () => builder, limit: () => builder, abortSignal: m.readSavedChunks };
        return builder;
      }
      return { insert: m.insert };
    },
  }),
}));
vi.mock("@/lib/orchestrator", async (orig) => ({
  ...(await orig<typeof import("@/lib/orchestrator")>()),
  runOrchestratedRetrieval: m.orchestrate,
}));
vi.mock("@/lib/learning-detect", () => ({ looksLikeLearning: () => true, detectLearning: m.detect }));
vi.mock("ai", async (orig) => ({ ...(await orig<typeof import("ai")>()), streamText: m.streamText }));
vi.mock("@/lib/llm", () => ({ getModel: vi.fn(async () => ({ modelId: "claude-haiku-4-5" })) }));
vi.mock("@/lib/prompts-db", () => ({ getActivePrompt: vi.fn(async () => "Answer only from the context.") }));
vi.mock("@/lib/query-log", () => ({ logQuery: vi.fn(async () => {}) }));
vi.mock("@/lib/chunk-retrieval-log", () => ({ logChunkRetrievals: vi.fn(async () => {}) }));
vi.mock("@vercel/functions", () => ({ waitUntil: vi.fn() }));
vi.mock("@/lib/settings", async (orig) => {
  const real = await orig<typeof import("@/lib/settings")>();
  const settings = {
    ...real.DEFAULT_SETTINGS,
    features: { ...real.DEFAULT_SETTINGS.features, orchestrator: true, groundOrRefuse: true, learningDetection: true, faithfulnessCheck: true },
  };
  return { ...real, loadSettings: vi.fn(async () => ({ settings, updatedAt: null })) };
});

vi.mock('@/lib/connectors/payroll-report',()=>({payrollAccess:()=>m.bridge}));
vi.mock('@/lib/connectors/source-access',()=>({requireWorkerSourcePermission:vi.fn(async()=>{}),requireSourceReportGrants:vi.fn(async(...args)=>({email:await m.requireSourceIdentity(...args),permissions:['*']})),requireSourcePermission:m.requireSourcePermission,requireSourceIdentity:m.requireSourceIdentity}));
vi.mock('@/lib/connectors/ghl-opportunity',async orig=>({...await orig<typeof import('@/lib/connectors/ghl-opportunity')>(),readGhlOpportunity:m.readGhlOpportunity}));
vi.mock('@/lib/connectors/payroll-live',async orig=>({...await orig<typeof import('@/lib/connectors/payroll-live')>(),readLivePayroll:m.payroll}));
vi.mock("@/lib/call-review", async orig => ({
  ...(await orig<typeof import("@/lib/call-review")>()),
  fetchCallsByFilter: m.scoring, knownConsultants:async()=>[],
}));
vi.mock('@/lib/latest-scoring-evidence',async orig=>({...await orig<typeof import('@/lib/latest-scoring-evidence')>(),loadLatestScoringEvidence:m.savedScoring}));
vi.mock('@/lib/jobs/research-followup',async orig=>({...await orig<typeof import('@/lib/jobs/research-followup')>(),readCompletedResearch:m.completed}));
vi.mock('@/lib/jobs/completed-research-sources',async orig=>({...await orig<typeof import('@/lib/jobs/completed-research-sources')>(),completedResearchSources:async()=>({chunks:[{id:'ch-1',document_id:'doc-1',source_type:'call_score',content:'Saved QA concern with its qualification.',metadata:{evidence_basis:'completed_job_snapshot'}}],focused:true})}));
vi.mock('@/lib/pinned-call-selection',async orig=>({...await orig<typeof import('@/lib/pinned-call-selection')>(),fetchPinnedCallSelection:m.pinned}));
vi.mock('@/lib/connectors/selected-payroll-coverage',async orig=>({...await orig<typeof import('@/lib/connectors/selected-payroll-coverage')>(),selectedPayrollCoverage:m.selectedPayrollCoverage}));
import { POST as chat } from "@/app/api/v1/chat/route";
import { GET as readCitation } from "@/app/api/v1/citations/[id]/route";
import { demoSavedAnswerSources as savedSources } from "@/lib/demo/stream";
import { UnsupportedPayrollTicketReportError } from '@/lib/connectors/payroll-live';


// Controlled I/O dependency test; ACTUAL production route runs. No network is allowed.
import {mkdirSync,writeFileSync} from 'node:fs';
import {dirname,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {afterEach} from 'vitest';
afterEach(()=>vi.unstubAllGlobals());
vi.mock('@/lib/faithfulness',async orig=>({...await orig<typeof import('@/lib/faithfulness')>(),checkFaithfulness:m.judge}));
vi.mock('@/lib/task-guidance',()=>({taskGuidance:async()=>({chunks:[]})}));
vi.mock('@/lib/verification-model',()=>({resolveVerificationModel:async()=>({modelId:'claude-haiku-4-5'})}));
const delay=(ms:number)=>new Promise(resolve=>setTimeout(resolve,ms));
const caps=['chat.knowledge','chat.source_scope','chat.call_review','knowledge.conflicts'];
const uuid=(i:number)=>'33333333-3333-4333-8333-'+String(i).padStart(12,'0');
const states=new Map<string,{tenant:number;selected:any;ids:string[];marker:string;selectionReads:number}>();
const frozenSelections=new Map<string,any>();
const calls=Array.from({length:1000},(_,i)=>({i,practice:i%3===0?'NEMT':'Home Care',ticket:i%4===0?'high_ticket':'low_ticket',status:i%5===0?'closed':'not_closed',startedAt:new Date(Date.UTC(2026,11,15,0,0,i)).toISOString()}));
const initial='Analyze the latest 10 not-closed low-ticket Home Care calls using saved Scoring reports. Give one coaching priority under 100 words.';
const followup='For these same calls, give one practical coaching drill under 90 words.';
function contextFor(tenant:number){const orgId=uuid(tenant),marker='tenant_'+String(tenant).padStart(5,'0');let state=states.get(orgId);if(!state){const eligible=calls.filter(c=>c.practice==='Home Care'&&c.ticket==='low_ticket'&&c.status==='not_closed'),selectedCalls=eligible.slice(-10).reverse();const ids=selectedCalls.map(c=>uuid(tenant*10000+c.i));const scorecard=selectedCalls.map(c=>({date:'2026-12-15',time:'00:00:00',startedAt:c.startedAt,consultant:'Synthetic consultant',prospect:'Synthetic prospect',practice:'Home Care',outcome:'Not Closed',score:50,band:'Synthetic',duration:30,closingType:'Low Ticket'}));state={tenant,marker,ids,selectionReads:0,selected:{complete:true,documentIds:ids,scorecard,chunks:[],note:'Synthetic indexed snapshot.',selectionStats:{requested:10,checkedRecordingTimes:eligible.length,unknownTimesExcluded:0,olderRecordsNotInspected:0,policy:'current_verified_index',indexedClockRecords:eligible.length,totalSourceRecords:eligible.length,unindexedAtOrAfterCutoff:0}}};states.set(orgId,state);frozenSelections.set(orgId,structuredClone(state.selected));}return{orgId,rateLimit:{ok:true,limit:1000,remaining:999,retryAfter:60},key:{id:uuid(tenant+2000000),capabilities:['chat'],rate_limit_per_min:1000,source_types:[],data_source_ids:[],collection_ids:[]}};}
function streamEvents(raw:string){return raw.split('\n').filter(l=>l.startsWith('2:')).flatMap(l=>JSON.parse(l.slice(2)) as any[]);}
function configure(){
 vi.stubGlobal('fetch',vi.fn(async()=>{throw Error('CONTROLLED_LOAD_NETWORK_FORBIDDEN');}));
 m.resolveContext.mockImplementation(async(req:Request)=>{await delay(1);return contextFor(Number(req.headers.get('x-controlled-tenant')));});
 m.requireSourceIdentity.mockImplementation(async(token:string)=>{await delay(1);return token+'@synthetic.invalid';});m.requireSourcePermission.mockImplementation(async(token:string)=>token+'@synthetic.invalid');m.insert.mockResolvedValue({error:null});m.readDocumentDates.mockResolvedValue({data:[],error:null});m.detect.mockResolvedValue(null);
 m.scoring.mockImplementation(async(_db:any,org:string,filter:any)=>{await delay(3);const s=states.get(org)!;s.selectionReads++;expect(filter).toMatchObject({latest:true,latestCount:10,practiceType:'Home Care',ticketCategory:'low_ticket',crmStatus:'not_closed'});return structuredClone(s.selected);});
 m.pinned.mockImplementation(async(_db:any,org:string,ids:string[])=>{await delay(2);const s=states.get(org)!;expect(ids).toEqual(s.ids);return structuredClone(frozenSelections.get(org));});
 m.savedScoring.mockImplementation(async(input:any)=>{await delay(3);const s=states.get(input.orgId)!;expect(input.calls.map((c:any)=>c.documentId)).toEqual(s.ids);const chunks=s.ids.map((id,i)=>({id:uuid(s.tenant*10000+5000+i),document_id:uuid(s.tenant*10000+7000+i),parent_id:null,source_type:'call_score',metadata:{source_basis:'saved_scoring_reports',synthetic_tenant:s.marker},content:'SYNTHETIC_MARKER '+s.marker+'. The source reports that clarification was missing. '+('Supporting synthetic source detail remains qualified and belongs only to '+s.marker+'. ').repeat(120)}));return{basis:'saved_scoring_reports',reportsRead:10,reportIds:chunks.map((c:any)=>c.document_id),chunks,structuredReports:[],projection:{profile:'full_reports',selectedCalls:10}};});
 m.orchestrate.mockImplementation(()=>{throw Error('Exact selected QA task must not use semantic retrieval');});
 m.streamText.mockImplementation((input:any)=>{const markers=[...new Set(input.system.match(/tenant_\d{5}/g))];expect(markers).toHaveLength(1);const citation=input.system.match(/\[([0-9a-f-]{36})\]/i)?.[1];expect(citation).toBeTruthy();const text='The source reports that clarification was missing for '+markers[0]+'. Proposed drill: ask one clarifying question before recommending a next step. ['+citation+']';return{textStream:(async function*(){for(const part of text.match(/.{1,45}/g)??[]){await delay(2);yield part;}})(),finishReason:Promise.resolve('stop'),usage:Promise.resolve({promptTokens:30000,completionTokens:45})};});
 m.judge.mockImplementation(async(context:string,answer:string)=>{await delay(3);const markers=[...new Set(context.match(/tenant_\d{5}/g))];const marker=answer.match(/tenant_\d{5}/)?.[0],citation=answer.match(/\[([0-9a-f-]{36})\]/i)?.[1];const grounded=markers.length===1&&markers[0]===marker&&!!citation&&context.includes('['+citation+']')&&answer.includes('Proposed drill:');return{checked:true,grounded,unsupported:grounded?[]:['Synthetic tenant or evidence mismatch']};});
}
async function request(tenant:number,messages:any[],token?:string){const start=performance.now();const res=await chat(new Request('http://localhost/api/v1/chat',{method:'POST',headers:{authorization:'Bearer synthetic-key-'+tenant,'content-type':'application/json','x-controlled-tenant':String(tenant),'x-chatbot-user-token':'synthetic-'+tenant},body:JSON.stringify({messages,capabilities:caps,mode:'sales_coach',timeZone:'Asia/Karachi',...(token?{callSelectionToken:token}:{})})}));let text='',firstTextMs:number|null=null,buffer='';const reader=res.body!.getReader(),decoder=new TextDecoder();for(;;){const next=await reader.read();if(next.done)break;const chunk=decoder.decode(next.value,{stream:true});text+=chunk;buffer+=chunk;if(firstTextMs===null&&/(?:^|\n)0:/.test(buffer))firstTextMs=performance.now()-start;}const events=streamEvents(text),answer=text.split('\n').filter(l=>l.startsWith('0:')).map(l=>JSON.parse(l.slice(2))).join('');return{status:res.status,elapsedMs:performance.now()-start,firstTextMs,answer,receipt:events.find(e=>e.type==='generation_receipt'),errors:text.split('\n').filter(l=>l.startsWith('3:'))};}
function stats(values:number[]){const sorted=[...values].sort((a,b)=>a-b),q=(p:number)=>sorted[Math.max(0,Math.ceil(sorted.length*p)-1)];return{count:sorted.length,p50Ms:q(.5),p95Ms:q(.95),p99Ms:q(.99),maxMs:sorted.at(-1),minMs:sorted[0]};}
it('runs reproducible 1 versus 100 concurrent isolated two-turn conversations through actual chat routing',async()=>{
 configure();const report:any={startedAt:new Date().toISOString(),kind:'Controlled actual-production-route concurrency test with isolated synthetic I/O. NOT live production, real provider latency, or100x infrastructure certification.',syntheticCorpusPerTenant:1000,selectedCallsPerConversation:10,sourceDetailCharactersPerSelectedCall:('SYNTHETIC_MARKER tenant_01000. The source reports that clarification was missing. '+('Supporting synthetic source detail remains qualified and belongs only to tenant_01000. ').repeat(120)).length,controlledDelayMs:{auth:1,selection:3,sourceHydration:3,streamChunk:2,judge:3},waves:[]};
 for(const concurrency of [1,100]){const offset=concurrency===1?1:1000,start=performance.now();const tasks=Array.from({length:100},(_,i)=>async()=>{const tenant=offset+i,origin={role:'user',content:initial,createdAt:'2026-12-16T00:00:00Z'};const first=await request(tenant,[origin]);expect(first.status).toBe(200);expect(first.errors).toEqual([]);expect(first.receipt?.faithfulness).toBe('Checked against supplied evidence');expect(typeof first.receipt.callSelectionToken).toBe('string');const state=states.get(uuid(tenant))!,ids=[...state.ids];state.selected={...state.selected,documentIds:[uuid(tenant*10000+9999),...state.ids.slice(0,9)],scorecard:[{...state.selected.scorecard[0],startedAt:'2026-12-16T00:00:00Z'},...state.selected.scorecard.slice(0,9)],note:'A newer call now exists outside the frozen member IDs.'};const second=await request(tenant,[origin,{role:'assistant',content:first.answer},{role:'user',content:followup,createdAt:'2026-12-16T00:01:00Z'}],first.receipt.callSelectionToken);
 expect(second.status).toBe(200);expect(second.errors).toEqual([]);expect(second.receipt).toMatchObject({faithfulness:'Checked against supplied evidence',callSelectionMode:'same_membership_current_facts',callSelectionToken:first.receipt.callSelectionToken});expect(state.selectionReads).toBe(1);expect(state.ids).toEqual(ids);for(const reply of [first,second]){expect([...new Set(reply.answer.match(/tenant_\d{5}/g))]).toEqual([state.marker]);expect(reply.answer.split(/\s+/).length).toBeLessThan(90);}return{tenant,first,followup:second,selectionReads:state.selectionReads};});const results=[];for(let at=0;at<tasks.length;at+=concurrency)results.push(...await Promise.all(tasks.slice(at,at+concurrency).map(work=>work())));
 const elapsedMs=performance.now()-start,all=results.flatMap(r=>[r.first,r.followup]);report.waves.push({concurrency,conversations:results.length,replies:all.length,elapsedMs,repliesPerSecond:all.length/(elapsedMs/1000),latency:stats(all.map(r=>r.elapsedMs)),firstText:stats(all.map(r=>r.firstTextMs!)),initial:stats(results.map(r=>r.first.elapsedMs)),followup:stats(results.map(r=>r.followup.elapsedMs)),verified:all.filter(r=>r.receipt?.faithfulness==='Checked against supplied evidence').length,errors:all.flatMap(r=>r.errors),results});
 }
 const firstTenant=1000,otherTenant=1001,a=report.waves[1].results[0];const denied=await request(otherTenant,[{role:'user',content:initial},{role:'assistant',content:'Synthetic earlier report.'},{role:'user',content:followup}],a.first.receipt.callSelectionToken);expect(denied.answer).toContain('previous call selection is expired, invalid');expect(denied.receipt).toBeUndefined();report.crossTenantTokenRejected=true;expect(fetch).not.toHaveBeenCalled();report.networkCalls=0;report.finishedAt=new Date().toISOString();report.summary={conversations:200,replies:400,verified:400,assertionsPassed:true};const file=process.env.CONTROLLED_LOAD_REPORT??resolve(tmpdir(),'practiscale-controlled-load-'+Date.now()+'.json');mkdirSync(dirname(file),{recursive:true});writeFileSync(file,JSON.stringify(report,null,2),{flag:'wx'});console.log('CONTROLLED_LOAD_REPORT '+file);
},120000);
