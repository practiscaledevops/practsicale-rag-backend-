import {afterEach,beforeEach,expect,it,vi} from 'vitest';
const m=vi.hoisted(()=>({create:vi.fn()}));
vi.mock('openai',()=>({default:class{embeddings={create:m.create}}}));
vi.mock('@/lib/secrets',()=>({getProviderKey:async()=> 'test-only'}));
vi.mock('@/lib/demo/mode',()=>({isDemo:()=>false}));
beforeEach(()=>{vi.resetModules();m.create.mockReset();vi.stubEnv('EMBEDDINGS_STRICT','0');});afterEach(()=>vi.unstubAllEnvs());
it('propagates the caller deadline through split inputs and never starts a later provider request',async()=>{
 const cancel=new AbortController();m.create.mockImplementationOnce(async({input},options)=>{expect(options.signal.aborted).toBe(false);cancel.abort();return {data:input.map((_:string,index:number)=>({index,embedding:Array(1024).fill(0.01)}))};});
 const {embedForIngest}=await import('@/lib/embeddings');
 await expect(embedForIngest(['x'.repeat(300_001)],{strict:true,signal:cancel.signal})).rejects.toMatchObject({name:'AbortError'});expect(m.create).toHaveBeenCalledOnce();
});
it('strict maintenance preserves provider Retry-After failures instead of swallowing them as NULLs',async()=>{
 const failure={status:429,headers:new Headers({'retry-after':'120'})};m.create.mockRejectedValue(failure);
 const {embedForIngest}=await import('@/lib/embeddings');await expect(embedForIngest(['source'],{strict:true})).rejects.toBe(failure);
});
