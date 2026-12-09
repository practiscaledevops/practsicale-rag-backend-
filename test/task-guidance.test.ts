import {it,expect,vi,beforeEach} from 'vitest';
const m=vi.hoisted(()=>({search:vi.fn(),objects:vi.fn()}));
vi.mock('@/lib/retrieval',()=>({hybridSearchLane:m.search}));
vi.mock('@/lib/knowledge-store',()=>({getObjectsByIds:m.objects}));
vi.mock('@/lib/supabase',()=>({supabaseAdmin:()=>({})}));
import {taskGuidance} from '@/lib/task-guidance';
beforeEach(()=>vi.clearAllMocks());
const scope={sourceTypes:[],dataSourceIds:['source'],collectionIds:['collection']};
it('uses no embeddings and preserves every source-access dimension',async()=>{m.search.mockResolvedValue([{id:'c',document_id:'d',source_type:'document',content:'Teaching',object_id:'o'}]);m.objects.mockResolvedValue(new Map([['o',{ref:'PB-001',name:'A method',version:2,status:'active',internal_validation:'unvalidated',intelligence_class:'playbook',effective_from:null,effective_until:null}]]));const r=await taskGuidance('org','Write a referral VSL using the selected calls',scope);expect(r.chunks[0].content).toContain('Source teaching; not verified');const args=m.search.mock.calls[0][0];expect(args.scope).toEqual({...scope,sourceTypes:['document']});expect(args.orgId).toBe('org');expect(args.queryEmbedding.every((n:number)=>n===0)).toBe(true);expect(args.semanticWeight).toBe(0);});
it('does not widen a calls-only scope to company documents',async()=>{expect((await taskGuidance('org','Write a script',{...scope,sourceTypes:['transcript']})).chunks).toEqual([]);expect(m.search).not.toHaveBeenCalled();});
it('filters expired or missing compiled objects instead of promoting unverified metadata',async()=>{m.search.mockResolvedValue([{id:'a',object_id:'expired',content:'Old'},{id:'b',object_id:'missing',content:'Missing'}]);m.objects.mockResolvedValue(new Map([['expired',{status:'active',internal_validation:'validated',effective_until:'2020-01-01'}]]));expect((await taskGuidance('org','Write a script',scope)).chunks).toEqual([]);});
it('retains a specific limitation when guidance lookup fails',async()=>{m.search.mockRejectedValue(Error('database down'));expect((await taskGuidance('org','Write a script',scope)).warning).toContain('temporarily unavailable');});

it('bounds guidance context using complete source chunks without truncating their caveats',async()=>{
 const rows=Array.from({length:8},(_,i)=>({id:'chunk'+i,document_id:'doc'+i,source_type:'document',content:'Complete source '+i+' '+('x'.repeat(11000)),object_id:null}));
 m.search.mockResolvedValue(rows);m.objects.mockResolvedValue(new Map());
 const r=await taskGuidance('org','Coach a team using company guidance',scope);
 expect(r.chunks.length).toBeGreaterThan(0);expect(r.chunks.length).toBeLessThan(8);
 expect(r.chunks.reduce((n,c)=>n+c.content.length,0)).toBeLessThan(33000);
 for(const c of r.chunks)expect(c.content).toContain(rows.find(x=>x.id===c.id)!.content);
});

it('uses active compiled teaching for short advice and keeps current numbers out of old content examples',async()=>{
 const rows=Array.from({length:8},(_,i)=>({id:'short'+i,document_id:'doc'+i,source_type:'document',content:'Source '+i+' '+('x'.repeat(4200))+' CAVEAT: teaching, not tested proof.',object_id:'object'+i,intelligence_class:i===0?'business_reality':i===2?'organizational_learning':'playbook'}));
 m.search.mockResolvedValue(rows);m.objects.mockResolvedValue(new Map(rows.map(c=>[c.object_id,{status:'active',internal_validation:'unvalidated',effective_from:null,effective_until:null,intelligence_class:c.intelligence_class}])));
 const r=await taskGuidance('org','Coach Team Mike under 180 words',scope,{shortAdvisory:true});
 expect(r.chunks.length).toBe(3);for(const c of r.chunks)expect(c.content).toContain(rows.find(x=>x.id===c.id)!.content);
 expect(r.chunks.some(c=>c.id==='short0')).toBe(false);expect(r.chunks.some(c=>c.id==='short1')).toBe(true);expect(r.chunks.some(c=>c.id==='short2')).toBe(true);
 const args=m.search.mock.calls[0][0];expect(args.classes).toEqual(['playbook','organizational_learning']);expect(args.scope).toEqual({...scope,sourceTypes:['document']});
});
it('does not treat raw, expired or rejected source material as approved short-advice guidance',async()=>{
 m.search.mockResolvedValue([{id:'raw',object_id:null,content:'126 current salespeople'},...['expired','rejected','unclassified'].map(id=>({id,object_id:id,content:'Unusable teaching'}))]);
 m.objects.mockResolvedValue(new Map([['expired',{status:'active',internal_validation:'validated',intelligence_class:'playbook',effective_until:'2020-01-01'}],['rejected',{status:'active',internal_validation:'rejected',intelligence_class:'playbook'}],['unclassified',{status:'active',internal_validation:'unvalidated',intelligence_class:'raw_archive'}]]));
 const r=await taskGuidance('org','Coach Team Mike',scope,{shortAdvisory:true});expect(r.chunks).toEqual([]);expect(r.warning).toContain('No matching authorized company guidance');
});
