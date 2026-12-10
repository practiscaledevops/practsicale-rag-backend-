import { describe, expect, it, vi } from "vitest";
import { boundModel, modelSignal, withModelRequest } from "@/lib/model-runtime";

describe("request cancellation reaches every model helper", () => {
  it("keeps concurrent requests isolated", async () => {
    const first = new AbortController(), second = new AbortController();
    const a = withModelRequest(first.signal, () => modelSignal(30_000));
    const b = withModelRequest(second.signal, () => modelSignal(30_000));
    first.abort();
    expect(a.aborted).toBe(true); expect(b.aborted).toBe(false);
  });
  it("honors a shorter caller deadline", async () => {
    const caller = new AbortController();
    const signal = modelSignal(30_000, caller.signal);
    caller.abort("short helper deadline"); expect(signal.reason).toBe("short helper deadline");
  });
  it("times out helper work without a request context", async () => {
    const signal = modelSignal(5);
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(signal.aborted).toBe(true); expect(signal.reason.name).toBe("TimeoutError");
  });
  it("never starts a provider call after the user canceled", async () => {
    const doGenerate = vi.fn();
    const model = boundModel({ specificationVersion: "v1", provider: "fixture", modelId: "fixture", doGenerate } as any);
    const abort = new AbortController(); abort.abort();
    await expect(withModelRequest(abort.signal, () => model.doGenerate({} as any))).rejects.toHaveProperty("name", "AbortError");
    expect(doGenerate).not.toHaveBeenCalled();
  });
  it("passes cancellation to a provider already in flight", async () => {
    let observed!: AbortSignal;
    const doGenerate = vi.fn(async (params: any) => {
      observed = params.abortSignal;
      return new Promise((_resolve, reject) => observed.addEventListener("abort", () => reject(observed.reason), { once: true }));
    });
    const model = boundModel({ specificationVersion: "v1", provider: "fixture", modelId: "fixture", doGenerate } as any);
    const abort = new AbortController();
    const result = withModelRequest(abort.signal, () => Promise.resolve(model.doGenerate({} as any))).catch(e => e);
    await vi.waitFor(() => expect(doGenerate).toHaveBeenCalledOnce());
    abort.abort();
    expect((await result).name).toBe("AbortError"); expect(observed.aborted).toBe(true);
  });
});

it('stops the request on exhausted credits even when a helper swallows its failure',async()=>{
 const doGenerate=vi.fn().mockRejectedValue(Object.assign(new Error('You have no credits remaining'),{statusCode:429,isRetryable:true}));
 const model=boundModel({specificationVersion:'v1',provider:'fixture',modelId:'fixture',doGenerate} as any);
 const signal=new AbortController().signal;
 const work=withModelRequest(signal,async()=>{try{await model.doGenerate({} as any);}catch{};await new Promise(r=>setTimeout(r,20));await model.doGenerate({} as any);});
 await expect(work).rejects.toThrow('MODEL_CREDITS_UNAVAILABLE');await new Promise(r=>setTimeout(r,30));expect(doGenerate).toHaveBeenCalledTimes(1);
});

describe('trusted queued generation timeout context',()=>{
 const fixture=()=>boundModel({specificationVersion:'v1',provider:'fixture',modelId:'fixture',doGenerate:async()=>({text:'fixture',finishReason:'stop',usage:{promptTokens:1,completionTokens:1}}),doStream:async()=>({stream:new ReadableStream({start(c){c.close();}})})} as any);
 it('keeps normal generate45s, ignores caller pseudo-overrides, and restores default after trusted70s',async()=>{const{withTrustedGenerateTimeout}=await import('@/lib/model-runtime');const spans:number[]=[];const spy=vi.spyOn(AbortSignal,'timeout').mockImplementation(ms=>{spans.push(ms);return new AbortController().signal;});try{const m=fixture();await m.doGenerate({generateTimeoutMs:120000} as any);await withTrustedGenerateTimeout(70000,()=>m.doGenerate({} as any));await m.doGenerate({} as any);expect(spans).toEqual([45000,70000,45000]);}finally{spy.mockRestore();}});
 it('never changes streaming85s even inside a trusted writer context',async()=>{const{withTrustedGenerateTimeout}=await import('@/lib/model-runtime');const spans:number[]=[];const spy=vi.spyOn(AbortSignal,'timeout').mockImplementation(ms=>{spans.push(ms);return new AbortController().signal;});try{await withTrustedGenerateTimeout(70000,()=>fixture().doStream({} as any));expect(spans).toEqual([85000]);}finally{spy.mockRestore();}});
 it('rejects unbounded trusted override values before invoking work',async()=>{const{withTrustedGenerateTimeout}=await import('@/lib/model-runtime'),work=vi.fn();for(const ms of [0,-1,120001,Infinity,NaN,70000.5])expect(()=>withTrustedGenerateTimeout(ms,work)).toThrow('Invalid trusted');expect(work).not.toHaveBeenCalled();});
 it('preserves shorter caller and inherited request cancellation under trusted generation',async()=>{const{withTrustedGenerateTimeout}=await import('@/lib/model-runtime');const first=new AbortController(),request=new AbortController(),provider=vi.fn();first.abort();const m=boundModel({specificationVersion:'v1',provider:'fixture',modelId:'fixture',doGenerate:provider} as any);await expect(withTrustedGenerateTimeout(70000,()=>m.doGenerate({abortSignal:first.signal} as any))).rejects.toHaveProperty('name','AbortError');request.abort();await expect(withModelRequest(request.signal,()=>withTrustedGenerateTimeout(70000,()=>m.doGenerate({} as any)))).rejects.toHaveProperty('name','AbortError');expect(provider).not.toHaveBeenCalled();});
});

it('trusted long background generation110s restores ordinary45s and85s streams and honors request cancellation',async()=>{const {withTrustedGenerateTimeout}=await import('@/lib/model-runtime');const spans:number[]=[];const spy=vi.spyOn(AbortSignal,'timeout').mockImplementation(ms=>{spans.push(ms);return new AbortController().signal;});const provider=vi.fn(async()=>({text:'fixture',usage:{promptTokens:1,completionTokens:1},finishReason:'stop'}));const model=boundModel({specificationVersion:'v1',provider:'fixture',modelId:'fixture',doGenerate:provider,doStream:async()=>({stream:new ReadableStream({start(c){c.close();}})})} as any);try{await withTrustedGenerateTimeout(110000,()=>model.doGenerate({} as any));await model.doGenerate({} as any);await withTrustedGenerateTimeout(110000,()=>model.doStream({} as any));expect(spans).toEqual([110000,45000,85000]);const cancel=new AbortController();cancel.abort();await expect(withModelRequest(cancel.signal,()=>withTrustedGenerateTimeout(110000,()=>model.doGenerate({} as any)))).rejects.toHaveProperty('name','AbortError');expect(provider).toHaveBeenCalledTimes(2);}finally{spy.mockRestore();}});
