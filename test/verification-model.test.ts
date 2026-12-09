import {beforeEach,expect,it,vi} from 'vitest';
const m=vi.hoisted(()=>({key:vi.fn(),model:vi.fn()}));
vi.mock('@/lib/secrets',()=>({getProviderKey:m.key}));
vi.mock('@/lib/llm',()=>({getModel:m.model}));
import {resolveVerificationModel} from '@/lib/verification-model';
const sol={modelId:'gpt-6.1-sol'} as any;
beforeEach(()=>{vi.clearAllMocks();m.key.mockResolvedValue('fixture-configured-key');m.model.mockResolvedValue(sol);});
it.each(['gpt-6-luna','gpt-6-astra','claude-haiku-4-5','claude-sonnet-4-6','claude-opus-5','gpt-4o-mini','gpt-4o','gpt-5'])('uses one configured factual-auditor policy without replacing writer %s',async id=>{
 const writer={modelId:id} as any;expect(await resolveVerificationModel(id,writer)).toBe(sol);expect(writer.modelId).toBe(id);expect(m.key).toHaveBeenCalledWith('openai');expect(m.model).toHaveBeenCalledTimes(1);expect(m.model).toHaveBeenCalledWith('gpt-6.1-sol');
});
it('reuses an already resolved Sol writer as judge without extra credential reads',async()=>{expect(await resolveVerificationModel(sol.modelId,sol)).toBe(sol);expect(m.key).not.toHaveBeenCalled();expect(m.model).not.toHaveBeenCalled();});
it.each(['claude-haiku-4-5','claude-sonnet-4-6'])('preserves configured writer %s when an OpenAI judge is unavailable',async id=>{const writer={modelId:id} as any;m.key.mockResolvedValue(undefined);expect(await resolveVerificationModel(id,writer)).toBe(writer);expect(m.model).not.toHaveBeenCalled();});
it('does not turn unavailable credential metadata into unverified certification',async()=>{const writer={modelId:'claude-haiku-4-5'} as any;m.key.mockRejectedValue(Error('metadata unavailable'));expect(await resolveVerificationModel(writer.modelId,writer)).toBe(writer);expect(m.model).not.toHaveBeenCalled();});
