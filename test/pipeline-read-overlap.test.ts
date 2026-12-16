import {it,expect,vi,beforeEach} from 'vitest';
const m=vi.hoisted(()=>({embed:vi.fn(),route:vi.fn(),search:vi.fn(),rewrite:vi.fn()}));
vi.mock('@/lib/embeddings',()=>({embed:m.embed}));vi.mock('@/lib/router',()=>({routeQueryLLM:m.route}));
vi.mock('@/lib/retrieval',()=>({hybridSearchScoped:m.search,expandParents:async(c:unknown)=>c}));
vi.mock('@/lib/query-transform',()=>({rewriteQueries:m.rewrite}));vi.mock('@/lib/prompts-db',()=>({getActivePrompts:async()=>({router:'router',query_rewrite:'rewrite'})}));vi.mock('@/lib/rerank',()=>({rerank:vi.fn()}));
import {runRetrieval} from '@/lib/pipeline';import {DEFAULT_SETTINGS} from '@/lib/settings';
const scope={sourceTypes:['document'],dataSourceIds:['allowed-source'],collectionIds:['allowed-collection']};
const options=()=>({orgId:'org',query:'coach using our playbook',scope,settings:{...DEFAULT_SETTINGS,features:{...DEFAULT_SETTINGS.features,queryRewrite:false,llmRouter:true,rerank:false},retrieval:{...DEFAULT_SETTINGS.retrieval,expandParents:false}}});
function deferred<T>(){let resolve!:(v:T)=>void,reject!:(e:unknown)=>void;const promise=new Promise<T>((a,b)=>{resolve=a;reject=b;});return{promise,resolve,reject};}
beforeEach(()=>{vi.clearAllMocks();m.embed.mockResolvedValue([0.25,0.5]);m.route.mockResolvedValue(['document']);m.search.mockResolvedValue([]);m.rewrite.mockResolvedValue(['query-one','query-two']);});
it('starts vector generation while routing is blocked, but never searches before current scope is resolved',async()=>{
 const router=deferred<string[]>(),vector=deferred<number[]>();m.route.mockReturnValue(router.promise);m.embed.mockReturnValue(vector.promise);
 const work=runRetrieval(options());await vi.waitFor(()=>{expect(m.route).toHaveBeenCalledOnce();expect(m.embed).toHaveBeenCalledOnce();});expect(m.search).not.toHaveBeenCalled();vector.resolve([0.1,0.2]);await Promise.resolve();expect(m.search).not.toHaveBeenCalled();router.resolve(['transcript','document']);await work;
 expect(m.search).toHaveBeenCalledWith(expect.objectContaining({orgId:'org',sourceTypes:['document'],scope,queryEmbedding:[0.1,0.2]}));
});
it('embeds each rewritten subquery once, preserving history rewriting and authorized multi-topic search',async()=>{
 const o=options();o.settings.features.queryRewrite=true;await runRetrieval({...o,history:[{role:'user',content:'Earlier question'},{role:'assistant',content:'Earlier draft'}]});expect(m.rewrite).toHaveBeenCalledOnce();expect(m.embed.mock.calls.map(c=>c[0])).toEqual(['query-one','query-two']);expect(m.search).toHaveBeenCalledTimes(2);expect(m.search.mock.calls.every(c=>c[0].scope===scope&&c[0].queryEmbedding[0]===0.25)).toBe(true);
});
it('keeps no-router behavior and provider zero-vector semantics intact',async()=>{
 const o=options();o.settings.features.llmRouter=false;await runRetrieval(o);expect(m.embed).not.toHaveBeenCalled();expect(m.search.mock.calls[0][0]).not.toHaveProperty('queryEmbedding');m.search.mockClear();o.settings.features.llmRouter=true;m.embed.mockResolvedValue([0,0]);await runRetrieval(o);expect(m.search.mock.calls[0][0].queryEmbedding).toEqual([0,0]);
});
it('propagates embedding failure after observing concurrent work without source search or silent fallback',async()=>{
 m.embed.mockRejectedValue(Error('embedding failed'));await expect(runRetrieval(options())).rejects.toThrow('embedding failed');expect(m.search).not.toHaveBeenCalled();expect(m.route).toHaveBeenCalledOnce();
});
it('observes in-flight embedding rejection when routing fails first',async()=>{
 const vector=deferred<number[]>();m.embed.mockReturnValue(vector.promise);m.route.mockRejectedValue(Error('router failed'));await expect(runRetrieval(options())).rejects.toThrow('router failed');vector.reject(Error('embedding also failed'));await Promise.resolve();expect(m.search).not.toHaveBeenCalled();
});
