import {describe,expect,it,vi} from 'vitest';
import {boundModel,withModelRequest} from '@/lib/model-runtime';
import {CreditRecovery,creditRefusal} from '@/lib/credit-recovery';
import type {LanguageModelV1} from 'ai';

const sol='gpt-6.1-sol',sonnet='claude-sonnet-4-6';
const rejected=Object.assign(new Error('quota'),{responseBody:'{"code":"insufficient_quota"}',statusCode:429});
const usage={promptTokens:10,completionTokens:4};
const success={text:'verified',usage,finishReason:'stop'};
const params={prompt:[{role:'system',content:'approved framework'},{role:'user',content:'keep this offer'}],mode:{type:'regular'},maxTokens:148} as any;
function fixture(modelId:string,doGenerate:Function,doStream?:Function){
 return {specificationVersion:'v1',provider:modelId===sol?'openai':'anthropic',modelId,doGenerate,doStream} as unknown as LanguageModelV1;
}
const run=<T>(work:()=>PromiseLike<T>,recovery?:CreditRecovery)=>withModelRequest(AbortSignal.timeout(3000),work,recovery);
const frames=(...items:any[])=>({stream:new ReadableStream({start(c){for(const i of items)c.enqueue(i);c.close();}})});
const delta={type:'text-delta',textDelta:'ok'},failure={type:'error',error:rejected};
describe('per-request credit recovery',()=>{
 it.each([[sol,sonnet],[sonnet,sol]])('retains prompt, limits and context on %s rejection',async(id,other)=>{
  const first=vi.fn().mockRejectedValue(rejected),second=vi.fn().mockResolvedValue(success);
  const original=fixture(id,first),backup=boundModel(fixture(other,second));
  const policy=new CreditRecovery(id===sol?{anthropic:()=>backup}:{openai:()=>backup});
  await run(async()=>{
   expect((await boundModel(original,'writer').doGenerate(params)).text).toBe('verified');
   expect((await boundModel(original,'reviewer').doGenerate(params)).text).toBe('verified');
  },policy);
  expect(first).toHaveBeenCalledOnce();
  expect(second).toHaveBeenCalledTimes(2);
  expect(second.mock.calls[0][0]).toMatchObject(params);
  expect(policy.receipt()).toEqual({providerFallback:{reason:'credits',writer:other,reviewer:other}});
  await expect(run(()=>boundModel(original).doGenerate(params))).rejects.toThrow('MODEL_CREDITS_UNAVAILABLE');
  expect(first).toHaveBeenCalledTimes(2);
 });
 it('terminates if both providers refuse, without ping-pong',async()=>{
  const first=vi.fn().mockRejectedValue(rejected),second=vi.fn().mockRejectedValue(rejected);
  const primary=boundModel(fixture(sol,first)),alternate=boundModel(fixture(sonnet,second));
  const policy=new CreditRecovery({openai:()=>primary,anthropic:()=>alternate});
  await expect(run(()=>primary.doGenerate(params),policy)).rejects.toThrow('MODEL_CREDITS_UNAVAILABLE');
  expect(first).toHaveBeenCalledOnce();expect(second).toHaveBeenCalledOnce();
 });
 it('handles in-band credit rejection before any content but never splices a partial reply',async()=>{
  const backup=vi.fn(async()=>frames(delta,{type:'finish',finishReason:'stop',usage}));
  const alternate=boundModel(fixture(sonnet,vi.fn(),backup));
  const model=boundModel(fixture(sol,vi.fn(),vi.fn()
   .mockResolvedValueOnce(frames({type:'response-metadata'},failure))
   .mockResolvedValueOnce(frames(delta,failure))),'writer');
  for(const beforeContent of [true,false]){
   const policy=new CreditRecovery({anthropic:()=>alternate});
   const {stream}=await run(()=>model.doStream(params),policy);
   const reader=stream.getReader();
   expect((await reader.read()).value).toEqual(delta);
   expect((await reader.read()).value?.type).toBe(beforeContent?'finish':'error');
   expect(policy.model('writer')).toBe(beforeContent?sonnet:undefined);
  }
  expect(backup).toHaveBeenCalledOnce();
 });
 it('never bypasses budget, cancellation, auth, timeout or rate limits',async()=>{
  const next=vi.fn(),policy=new CreditRecovery({anthropic:next});
  for(const error of [new Error('budget exceeded'),new Error('timeout'),{statusCode:401,message:'insufficient_quota'},{statusCode:429,message:'rate limited'}]){
   expect(creditRefusal(error)).toBe(false);
   await expect(run(()=>boundModel(fixture(sol,async()=>{throw error})).doGenerate(params),policy)).rejects.toBe(error);
  }
  const stop=new AbortController();stop.abort();
  await expect(run(()=>boundModel(fixture(sol,vi.fn())).doGenerate({...params,abortSignal:stop.signal}),policy)).rejects.toThrow();
  expect(next).not.toHaveBeenCalled();
 });
 it('recognizes billing refusal independent of a generic HTTP message',()=>{
  expect(creditRefusal({statusCode:400,message:'Your credit balance is too low to access the Anthropic API'})).toBe(true);
  expect(creditRefusal({statusCode:402,error:{message:'No credits remaining'}})).toBe(true);
  expect(creditRefusal({statusCode:429,data:{error:{code:'credit_balance_exhausted'}}})).toBe(true);
  expect(creditRefusal({statusCode:429,code:'insufficient_quota'})).toBe(true);
 });
});
