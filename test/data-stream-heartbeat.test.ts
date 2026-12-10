import {afterEach,expect,it,vi} from 'vitest';
import {dataStreamHeartbeat} from '@/lib/data-stream-heartbeat';
afterEach(()=>vi.useRealTimers());
it('keeps a silent provider stream alive without changing verified answer bytes or finish parts',async()=>{
 vi.useFakeTimers();let upstream!:ReadableStreamDefaultController<Uint8Array>;const source=new ReadableStream<Uint8Array>({start(c){upstream=c;}});const reader=dataStreamHeartbeat(source).getReader();
 await vi.advanceTimersByTimeAsync(10000);expect(new TextDecoder().decode((await reader.read()).value)).toBe('2:[{"type":"heartbeat"}]\n');
 const answer='0:"Verified 30/48; not buyer psychology."\nd:{"finishReason":"stop","usage":{"promptTokens":1,"completionTokens":1}}\n';upstream.enqueue(new TextEncoder().encode(answer));expect(new TextDecoder().decode((await reader.read()).value)).toBe(answer);upstream.close();expect((await reader.read()).done).toBe(true);expect(vi.getTimerCount()).toBe(0);
});
it('cancels provider transport and clears heartbeat timers on request abort',async()=>{
 vi.useFakeTimers();const cancel=vi.fn();const controller=new AbortController();const reader=dataStreamHeartbeat(new ReadableStream({cancel}),controller.signal).getReader();const read=expect(reader.read()).rejects.toThrow('Stopped');controller.abort(new Error('Stopped'));await read;expect(cancel).toHaveBeenCalledOnce();expect(vi.getTimerCount()).toBe(0);
});
it('propagates consumer cancellation rather than leaving a timer or source reader running',async()=>{
 vi.useFakeTimers();const cancel=vi.fn();const reader=dataStreamHeartbeat(new ReadableStream({cancel})).getReader();await reader.cancel('left chat');expect(cancel).toHaveBeenCalledWith('left chat');expect(vi.getTimerCount()).toBe(0);
});
