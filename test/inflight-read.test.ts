import {it,expect,vi} from 'vitest';
import {inFlightRead} from '@/lib/connectors/inflight-read';
it('shares 100 simultaneous reads, not their mutable response objects or completed results',async()=>{
 let release!:(v:{rows:number[]})=>void;const work=vi.fn(()=>new Promise<{rows:number[]}>(r=>release=r));
 const reads=Array.from({length:100},()=>inFlightRead('same-authorized-read',new AbortController().signal,work));
 await Promise.resolve();expect(work).toHaveBeenCalledTimes(1);release({rows:[127,617]});
 const out=await Promise.all(reads);out[0].rows[0]=0;for(const row of out.slice(1))expect(row.rows).toEqual([127,617]);
 const fresh=vi.fn(async()=>({rows:[128,618]}));expect(await inFlightRead('same-authorized-read',new AbortController().signal,fresh)).toEqual({rows:[128,618]});expect(fresh).toHaveBeenCalledTimes(1);
});
it('keeps identity, period, permission failures and caller cancellation isolated',async()=>{
 let release!:(v:string)=>void;const work=vi.fn(()=>new Promise<string>(r=>release=r));const a=new AbortController();
 const cancelled=inFlightRead('cancel-isolated',a.signal,work);const survivor=inFlightRead('cancel-isolated',new AbortController().signal,work);
 const rejection=expect(cancelled).rejects.toThrow('stop');await Promise.resolve();a.abort(new Error('stop'));await rejection;release('current');expect(await survivor).toBe('current');
 await expect(inFlightRead('denied',new AbortController().signal,async()=>{throw Error('denied');})).rejects.toThrow('denied');
 expect(await inFlightRead('denied',new AbortController().signal,async()=>'rechecked')).toBe('rechecked');
 const different=vi.fn(async()=>'separate');await Promise.all(['identity-a','identity-b','period-b'].map(k=>inFlightRead(k,new AbortController().signal,different)));expect(different).toHaveBeenCalledTimes(3);
});
