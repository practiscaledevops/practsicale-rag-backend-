import {checkStreamStart,creditRefusal,type CreditRecovery,type ProviderRole} from './credit-recovery';
import { reserveUsage } from "@/lib/provider-usage";
import { AsyncLocalStorage } from "node:async_hooks";
import { wrapLanguageModel, type LanguageModelV1 } from "ai";

// Every model call in a request inherits its cancellation and total deadline.
// Standalone ingestion/helpers also get a finite provider deadline.
type RequestState={signal:AbortSignal;fail:(error:Error)=>void;fatal?:Error;recovery?:CreditRecovery};
const requests = new AsyncLocalStorage<RequestState>();
// Internal queued-writer override only. No request body/header controls this context.
const trustedGenerateTimeout = new AsyncLocalStorage<number>();
export function withTrustedGenerateTimeout<T>(timeoutMs:number,work:()=>T):T{
 if(!Number.isSafeInteger(timeoutMs)||timeoutMs<=0||timeoutMs>120000)throw Error('Invalid trusted generate timeout');
 return trustedGenerateTimeout.run(timeoutMs,work);
}
export function providerFailure(error:unknown):never {
 if(creditRefusal(error)){
  const failure=new Error('MODEL_CREDITS_UNAVAILABLE');const state=requests.getStore();if(state){state.fatal=failure;state.fail(failure);}throw failure;
 }
 throw error;
}
export function withModelRequest<T>(signal: AbortSignal, work: () => T,recovery=requests.getStore()?.recovery): T {
  const cancel=new AbortController();
  let fail!:(error:Error)=>void;
  const fatal=new Promise<never>((_,reject)=>{fail=reject;});fatal.catch(()=>{});
  return requests.run({recovery,signal:AbortSignal.any([signal,cancel.signal]),fail:(error)=>{cancel.abort(error);fail(error);}},()=>{const result=work();return result instanceof Promise?Promise.race([result,fatal]) as T:result;});
}
export function currentReviewerModel(id:string){return requests.getStore()?.recovery?.model('reviewer')??id;}
export function currentModelRequestSignal(): AbortSignal | undefined {
  return requests.getStore()?.signal;
}
export function modelSignal(timeoutMs: number, caller?: AbortSignal): AbortSignal {
  const request = requests.getStore();
  const signals = [AbortSignal.timeout(timeoutMs)];
  if(request?.fatal) throw request.fatal;
  if (request) signals.push(request.signal);
  if (caller) signals.push(caller);
  return AbortSignal.any(signals);
}
export function boundModel(model: LanguageModelV1,role:ProviderRole='helper'): LanguageModelV1 {
  return wrapLanguageModel({ model, middleware: {
    transformParams: async ({ type, params }) => {
      const abortSignal = modelSignal(type === "stream" ? 85_000 : trustedGenerateTimeout.getStore() ?? 45_000, params.abortSignal);
      abortSignal.throwIfAborted();
      return { ...params, maxTokens: params.maxTokens ?? 8192, abortSignal };
    },
    wrapGenerate: async ({ doGenerate, params }) => {
      const recovery=requests.getStore()?.recovery;
      const switchProvider=async(error:unknown)=>{
        params.abortSignal?.throwIfAborted();
        const backup=recovery?.alternate(model.modelId);
        if(!backup||!recovery)return providerFailure(error);
        const result=await backup.doGenerate(params);
        const record=recovery.record(role,model.modelId,backup.modelId);
        record(result.usage);return result;
      };
      if(recovery?.exhausted(model.modelId))return switchProvider({code:'insufficient_quota'});
      const settle = await reserveUsage(model.provider, model.modelId, Buffer.byteLength(JSON.stringify(params)) + 1024, (params.maxTokens ?? 8192) + (/^gpt-[5-9](?:[.-]|$)/.test(model.modelId) ? 2048 : 0), params.abortSignal);
      params.abortSignal?.throwIfAborted();
      let result:Awaited<ReturnType<typeof doGenerate>>;
      try{
        result=await doGenerate();
      }catch(error){
        if(!creditRefusal(error))throw error;
        // Only an explicit pre-output credit refusal has known zero usage.
        // The alternate makes its own full reservation within the same budgets.
        await settle(0,0);
        return switchProvider(error);
      }
      await settle(result.usage.promptTokens, result.usage.completionTokens);
      return result;
    },
    wrapStream: async ({ doStream, params }) => {
      const recovery=requests.getStore()?.recovery;
      const switchProvider=async(error:unknown)=>{
        params.abortSignal?.throwIfAborted();
        const backup=recovery?.alternate(model.modelId);
        if(!backup||!recovery)return providerFailure(error);
        const result=await backup.doStream(params);
        const record=recovery.record(role,model.modelId,backup.modelId);
        return {...result,stream:result.stream.pipeThrough(new TransformStream({
          transform(part,controller){if(part.type==='finish')record(part.usage);controller.enqueue(part);}
        }))};
      };
      if(recovery?.exhausted(model.modelId))return switchProvider({code:'insufficient_quota'});
      const settle = await reserveUsage(model.provider, model.modelId, Buffer.byteLength(JSON.stringify(params)) + 1024, (params.maxTokens ?? 8192) + (/^gpt-[5-9](?:[.-]|$)/.test(model.modelId) ? 2048 : 0), params.abortSignal);
      params.abortSignal?.throwIfAborted();
      let result:Awaited<ReturnType<typeof doStream>>;
      try{
        result=await doStream();
        if(recovery?.canSwitch(model.modelId))result=await checkStreamStart(result,params.abortSignal);
      }catch(error){
        if(!creditRefusal(error))throw error;
        // Only an explicit pre-output credit refusal has known zero usage.
        // The alternate makes its own full reservation within the same budgets.
        await settle(0,0);
        return switchProvider(error);
      }
      return { ...result, stream: result.stream.pipeThrough(new TransformStream({
        async transform(part, controller) {
          if (part.type === "finish") await settle(part.usage.promptTokens, part.usage.completionTokens);
          controller.enqueue(part);
        },
      })) };
    },
  } });
}

/** Reject on cancellation even when an SDK promise fails to settle. */
export function abortableModelWork<T>(work:PromiseLike<T>,signal:AbortSignal):Promise<T>{
 if(signal.aborted)return Promise.reject(signal.reason??new Error('MODEL_REPLY_TIMEOUT'));
 return new Promise<T>((resolve,reject)=>{
  const abort=()=>{cleanup();reject(signal.reason??new Error('MODEL_REPLY_TIMEOUT'));};
  const cleanup=()=>signal.removeEventListener('abort',abort);
  signal.addEventListener('abort',abort,{once:true});
  Promise.resolve(work).then(value=>{cleanup();resolve(value);},error=>{cleanup();reject(error);});
  if(signal.aborted)abort();
 });
}
export async function* boundedModelText<T>(source:AsyncIterable<T>,signal:AbortSignal):AsyncGenerator<T>{
 const iterator=source[Symbol.asyncIterator]();let finished=false;
 try{for(;;){signal.throwIfAborted();const next=await abortableModelWork(iterator.next(),signal);if(next.done){finished=true;return;}yield next.value;}}
 finally{if(!finished&&iterator.return)void Promise.resolve(iterator.return()).catch(()=>{});}
}
