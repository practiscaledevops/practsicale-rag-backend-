import {it,expect,vi} from 'vitest';
import {readFileSync} from 'node:fs';
const m=vi.hoisted(()=>({roster:vi.fn()}));
vi.mock('@/lib/call-review',async orig=>({...await orig<typeof import('@/lib/call-review')>(),fetchCallsByFilter:m.roster}));
import {isNicheCallLookup,nicheCallReport,requestedNiches} from '@/lib/niche-call-report';
import {planPayrollReports} from '@/lib/connectors/payroll-live';
import {needsExhaustiveAnalysis} from '@/lib/exhaustive-analysis';
const query='1. Behavioral Health, Psychology, Psychiatry, Counselor, Clinical Social Worker, Marriage & Family Therapist\n2. DME\n3. Pharmacy\n4. Physical Therapy\n5. Sober Living / Recovery Residence, Substance Use Disorder Counselor\n\nShare the calls you have for these niches, November 2026';
it('recognizes the exact five-niche request without a Payroll plan',()=>{expect(isNicheCallLookup(query)).toBe(true);expect(requestedNiches(query)).toHaveLength(5);expect(planPayrollReports(query,'Asia/Karachi')).toBe(null);});
it('keeps explicit writing and historical audits out of niche lookup',()=>{expect(isNicheCallLookup('Write a pharmacy script using calls')).toBe(false);expect(isNicheCallLookup('Analyze all Pharmacy calls in batches')).toBe(false);const brief=readFileSync(new URL('./fixtures/creative-video-brief.txt',import.meta.url),'utf8');expect(needsExhaustiveAnalysis(brief)).toBe(false);});
const card={date:'2026-11-20',consultant:'Kate',prospect:'Example',practice:'Other'};
function database(pages:any[][]){
 const scopes:any[]=[];let index=0;
 const b:any={select:vi.fn(()=>b),eq:vi.fn((...v)=>{scopes.push(v);return b}),in:vi.fn(()=>b),or:vi.fn(()=>b),textSearch:vi.fn(()=>b),order:vi.fn(()=>b),range:vi.fn(()=>b),abortSignal:vi.fn(async()=>({data:pages[index++]??[],error:null}))};
 return {db:{from:vi.fn(()=>b)} as any,b,scopes};
}
function roster(){m.roster.mockResolvedValue({complete:true,totalMatched:2,documentIds:['d1','d2'],scorecardByDocument:new Map([['d1',card],['d2',{...card,prospect:'Second'}]])});}
it('reads all chunk pages, deduplicates repeated chunks, and distinguishes mentions from taxonomy',async()=>{
 roster();const rows=Array.from({length:500},(_,i)=>({id:String(i),document_id:'d1',content:'The prospect operates a pharmacy.'}));
 const {db,b,scopes}=database([rows,[{id:'501',document_id:'d2',content:'I run a sober living residence.'}]]);
 const result=await nicheCallReport(db,'authorized-org',query,'Asia/Karachi',new AbortController().signal);
 expect(b.range.mock.calls).toEqual([[0,499],[500,999]]);expect(scopes.filter(v=>v[0]==='org_id')).toEqual([['org_id','authorized-org'],['org_id','authorized-org']]);
 expect(result).toContain('Found 2 call records');expect(result).toContain('| Pharmacy | 1 |');expect(result).toContain('| Recovery / substance use | 1 |');expect(result).toContain('not verified prospect niche classifications');expect(result).toContain('Second');
 expect(m.roster.mock.calls.at(-1)?.[2]).toMatchObject({dateFrom:'2026-11-01',dateTo:'2026-11-30'});
});
it('rejects incomplete inventory instead of returning zero',async()=>{m.roster.mockResolvedValue({complete:false});const {db}=database([]);await expect(nicheCallReport(db,'org',query,'UTC',new AbortController().signal)).rejects.toThrow('inventory');expect(db.from).not.toHaveBeenCalled();});
it('rejects a failed later page instead of returning partial matches',async()=>{roster();const {db,b}=database([]);b.abortSignal.mockResolvedValue({data:null,error:{message:'timeout'}});await expect(nicheCallReport(db,'org',query,'UTC',new AbortController().signal)).rejects.toThrow('incomplete');});
it('does not match DME inside an unrelated word',async()=>{roster();const {db}=database([[{id:'x',document_id:'d1',content:'badmedication'}]]);expect(await nicheCallReport(db,'org','Share DME calls in November 2026','UTC',new AbortController().signal)).toContain('Found 0 call records');});

it('starts independent id batches concurrently without skipping pages',async()=>{
 m.roster.mockResolvedValue({complete:true,totalMatched:201,documentIds:Array.from({length:201},(_,i)=>'d'+i),scorecardByDocument:new Map()});
 const {db,b}=database([]);let active=0,max=0;const release:Array<()=>void>=[];
 b.abortSignal.mockImplementation(()=>new Promise(resolve=>{active++;max=Math.max(max,active);release.push(()=>{active--;resolve({data:[],error:null});});if(release.length===3)release.forEach(done=>done());}));
 await nicheCallReport(db,'org',query,'UTC',new AbortController().signal);expect(max).toBe(3);expect(b.in.mock.calls.map((args:any[])=>args[1].length)).toEqual([100,100,1]);
});

it('uses indexed AND tokens as a superset candidate search, retaining exact source-text checks',async()=>{
 roster();const {db,b}=database([[{id:'x',document_id:'d1',content:'We operate a mental-health practice.'}]]);
 const result=await nicheCallReport(db,'org',query,'UTC',new AbortController().signal);
 expect(b.textSearch.mock.calls[0][1]).toContain('(mental & health)');expect(b.textSearch.mock.calls[0][2]).toMatchObject({config:'english'});expect(b.textSearch.mock.calls[0][2].type).toBeUndefined();expect(result).toContain('| Behavioral health | 1 |');
});
