import {it,expect,vi,afterEach} from 'vitest';
vi.mock('@/lib/secrets',()=>({getProviderKey:vi.fn()}));
vi.mock('@/lib/model-runtime',()=>({boundModel:vi.fn((model)=>model)}));
afterEach(()=>{vi.unstubAllEnvs();vi.resetModules();vi.clearAllMocks();});
it('blocks all adapter entrypoints before resolving credentials or constructing provider requests',async()=>{
 const {getModel,modelWithProviderKey,model}=await import('@/lib/llm');
 const {getProviderKey}=await import('@/lib/secrets');
 await expect(getModel('gpt-5')).rejects.toMatchObject({name:'ModelRetiredError',code:'MODEL_RETIRED',modelId:'gpt-5'});
 expect(()=>modelWithProviderKey('gpt-5','test-placeholder')).toThrow('Choose an enabled model');
 expect(()=>model('gpt-5')).toThrow('deprecated');expect(getProviderKey).not.toHaveBeenCalled();
});
it('does not silently remap an old tier configuration to another model',async()=>{
 vi.stubEnv('RECOMMENDED_CHAT_MODEL','gpt-5');const {getModel,modelForTier,resolveModelId}=await import('@/lib/llm');
 expect(resolveModelId('recommended')).toBe('gpt-5');
 await expect(getModel('recommended')).rejects.toMatchObject({code:'MODEL_RETIRED'});
 expect(()=>modelForTier('recommended')).toThrow('Choose an enabled model');
});
