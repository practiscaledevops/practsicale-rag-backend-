import {it,expect,vi} from 'vitest';
const m=vi.hoisted(()=>({structured:vi.fn(),search:vi.fn(),embed:vi.fn()}));
vi.mock('@/lib/supabase',()=>({supabaseAdmin:()=>({})}));
vi.mock('@/lib/prompts-db',()=>({getActivePrompts:async()=>({intent_classify:'Classify the requested deliverable',query_rewrite:'Rewrite'})}));
vi.mock('@/lib/structured',()=>({structured:m.structured}));
vi.mock('@/lib/embeddings',()=>({embed:m.embed}));
vi.mock('@/lib/retrieval',async orig=>({...await orig<typeof import('@/lib/retrieval')>(),hybridSearchLane:m.search}));
import {runOrchestratedRetrieval} from '@/lib/orchestrator';
import {DEFAULT_SETTINGS} from '@/lib/settings';
it('supports a real semantic clarification before lane search, embeddings or answer generation',async()=>{
 m.structured.mockResolvedValue({object:{work_mode:'general',intent_kind:'advise',primary_domain:null,related_domains:[],problem:'Ambiguous reference',goal:'',key_concepts:[],entities:[],needs_numbers:false,time_scope:'any',lanes:{reality:1,learning:0.5,playbook:0.5,platform:0,performance:0},search_queries:[],clarification_question:'Which customer group should this campaign address?'},via:'native',model:'mock',durationMs:0});
 const result=await runOrchestratedRetrieval({orgId:'org',query:'Make it for the other group instead',history:[],scope:{sourceTypes:[],dataSourceIds:[],collectionIds:[]},settings:{...DEFAULT_SETTINGS,features:{...DEFAULT_SETTINGS.features,autoWorkMode:true}},requestedMode:'auto'});
 expect(result.intent.clarification).toBe('Which customer group should this campaign address?');expect(result.chunks).toEqual([]);expect(m.search).not.toHaveBeenCalled();expect(m.embed).not.toHaveBeenCalled();
});
