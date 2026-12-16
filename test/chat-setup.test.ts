import {it,expect,vi,beforeEach} from 'vitest';
const m=vi.hoisted(()=>({rpc:vi.fn(),error:null as unknown,row:{settings:{data:{},updated_at:'2026-12-10'},prompt:{content:'Current organization policy'},credentials:{openai:'encrypted-current'}} as any,models:vi.fn((id:string,key:string)=>({modelId:id,key})),keys:vi.fn((p:string,c:string)=>c?p+'-resolved':undefined)}));
vi.mock('@/lib/supabase',()=>({supabaseAdmin:()=>({rpc:(...args:unknown[])=>{const override=m.rpc(...args);return{abortSignal:async()=>{if(override)return override;await new Promise(r=>setTimeout(r,5));return{data:structuredClone(m.row),error:m.error};}};}})}));
vi.mock('@/lib/llm',()=>({resolveModelId:(id?:string)=>id==='fast'?'gpt-6-luna':id==='recommended'||!id?'gpt-6.1-sol':id,modelWithProviderKey:m.models}));
vi.mock('@/lib/secrets',()=>({resolveSnapshotProviderKey:m.keys}));
import {loadChatSetup} from '@/lib/chat-setup';
beforeEach(()=>{m.rpc.mockClear();m.error=null;m.models.mockClear();m.keys.mockClear();m.row={settings:{data:{},updated_at:'2026-12-10'},prompt:{content:'Current organization policy'},credentials:{openai:'encrypted-current'}};});
it('coalesces current same-org/provider setup reads and rereads changed policy after settlement',async()=>{const all=await Promise.all(Array.from({length:100},()=>loadChatSetup('org-a','gpt-6.1-sol')));expect(m.rpc).toHaveBeenCalledTimes(1);expect(m.rpc).toHaveBeenCalledWith('current_chat_setup',{p_org_id:'org-a',p_use_case:'chat',p_providers:['openai']});expect(all[0].groundingPrompt).toContain('Current organization policy');expect(all[0].resolvedModel).toEqual({modelId:'gpt-6.1-sol',key:'openai-resolved'});expect(all[0].resolvedVerifierModel).toEqual(all[0].resolvedModel);m.row.prompt.content='Updated policy';expect((await loadChatSetup('org-a','gpt-6.1-sol')).groundingPrompt).toContain('Updated policy');expect(m.rpc).toHaveBeenCalledTimes(2);});
it('recovers a stalled snapshot once for all concurrent waiters, never from a stale value',async()=>{
 vi.useFakeTimers();
 try{
   m.rpc.mockReturnValueOnce(new Promise(()=>{}));
   const cohort=Promise.all(Array.from({length:100},()=>loadChatSetup('org-a','gpt-6.1-sol')));
   await vi.advanceTimersByTimeAsync(2999);
   expect(m.rpc).toHaveBeenCalledTimes(1);
   m.row.prompt.content='Policy now current';
   await vi.advanceTimersByTimeAsync(10);
   expect((await cohort).every(value=>value.groundingPrompt.includes('Policy now current'))).toBe(true);
   expect(m.rpc).toHaveBeenCalledTimes(2);
   expect(m.rpc.mock.calls[1]).toEqual(m.rpc.mock.calls[0]);
 }finally{vi.useRealTimers();}
});
it('does not retry a denied snapshot even when the error mentions timeout',async()=>{
 m.error={code:'42501',message:'timeout operation denied'};
 await expect(loadChatSetup('org-a','gpt-6.1-sol')).rejects.toThrow('Current chat configuration unavailable');
 expect(m.rpc).toHaveBeenCalledTimes(1);expect(m.models).not.toHaveBeenCalled();
});
it('limits repeated transient setup failures to two reads and no generation',async()=>{
 m.error={code:'57014',message:'timeout'};
 await expect(loadChatSetup('org-a','gpt-6.1-sol')).rejects.toThrow('Current chat configuration unavailable');
 expect(m.rpc).toHaveBeenCalledTimes(2);expect(m.models).not.toHaveBeenCalled();
});
it('keeps org and provider setup dimensions separate and leaves selected writer unchanged',async()=>{const [a,b]=await Promise.all([loadChatSetup('org-a','claude-haiku-4-5'),loadChatSetup('org-b','gpt-6.1-sol')]);expect(m.rpc).toHaveBeenCalledTimes(2);expect(m.rpc.mock.calls.map(c=>c[1].p_org_id)).toEqual(['org-a','org-b']);expect(a.resolvedModel.modelId).toBe('claude-haiku-4-5');expect(a.resolvedVerifierModel.modelId).toBe('gpt-6.1-sol');expect(b.resolvedModel.modelId).toBe('gpt-6.1-sol');});
it('uses built-in defaults only when a current snapshot proves rows are missing',async()=>{m.row={settings:null,prompt:null,credentials:{}};const r=await loadChatSetup('org-a','gpt-6.1-sol');expect(r.groundingPrompt.length).toBeGreaterThan(200);expect(r.settings.generation.defaultTier).toBeDefined();});
it('rejects unexpected credential scope rather than exposing or using it',async()=>{m.row.credentials.anthropic='out-of-scope';await expect(loadChatSetup('org-a','gpt-6.1-sol')).rejects.toThrow('Unexpected credential scope');expect(m.models).not.toHaveBeenCalled();});

it('fails closed on unavailable current settings or active policy instead of inventing a fallback snapshot',async()=>{m.error={code:'fixture-unavailable'};await expect(loadChatSetup('org-a','gpt-6.1-sol')).rejects.toThrow('Current chat configuration unavailable');expect(m.models).not.toHaveBeenCalled();});
it('cancels only its waiter while an independently authorized peer receives the shared current snapshot',async()=>{const c=new AbortController();const one=loadChatSetup('org-a','gpt-6.1-sol',c.signal),two=loadChatSetup('org-a','gpt-6.1-sol');const rejected=expect(one).rejects.toThrow('cancelled caller');c.abort(new Error('cancelled caller'));await rejected;expect((await two).groundingPrompt).toContain('Current organization policy');expect(m.rpc).toHaveBeenCalledTimes(1);});
