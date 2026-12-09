import {it,expect,vi} from 'vitest';
import {createChatAccessBatcher} from '@/lib/auth/batched-chat-access';
const response=(data:unknown,error:unknown=null)=>({abortSignal:async()=>({data,error})});
const key={id:'key',org_id:'company',source_types:['document'],data_source_ids:['private-source']};
const signal=()=>new AbortController().signal;
it('100 requests need four bounded RPCs but retain 100 distinct rate decisions and isolated scopes',async()=>{
 let hit=0;const rpc=vi.fn((_name,args)=>response({key,slots:args.p_request_ids.map((id:string)=>({id,rateLimit:{ok:++hit<=80,limit:80,remaining:Math.max(0,80-hit),retryAfter:60}}))}));
 const access=createChatAccessBatcher(()=>({rpc}) as any);
 const rows=await Promise.all(Array.from({length:100},()=>access('prefix','hash',signal())));
 expect(rpc).toHaveBeenCalledTimes(4);expect(rows.filter(r=>r?.rateLimit?.ok)).toHaveLength(80);
 expect(new Set(rpc.mock.calls.flatMap(c=>c[1].p_request_ids)).size).toBe(100);
 expect(rpc.mock.calls.every(c=>c[1].p_request_ids.length<=32)).toBe(true);
 rows[0]!.key!.source_types.push('transcript');expect(rows[1]!.key!.source_types).toEqual(['document']);
 await access('prefix','hash',signal());expect(rpc).toHaveBeenCalledTimes(5);
});
it('does not share requests across API secrets and excludes cancelled pending arrivals',async()=>{
 const rpc=vi.fn((_name,args)=>response({key,slots:args.p_request_ids.map((id:string)=>({id,rateLimit:{ok:true}}))}));
 const access=createChatAccessBatcher(()=>({rpc}) as any),cancel=new AbortController();
 const first=access('prefix','one',cancel.signal),rejected=expect(first).rejects.toThrow('cancel');cancel.abort(new Error('cancel'));await rejected;
 await Promise.all([access('prefix','two',signal()),access('prefix','three',signal())]);
 expect(rpc).toHaveBeenCalledTimes(2);expect(rpc.mock.calls.map(c=>c[1].p_hash).sort()).toEqual(['three','two']);
});
it('retries transient transport failure with the exact IDs and no cached key snapshot',async()=>{
 const rpc=vi.fn().mockReturnValueOnce(response(null,{code:'PGRST003'})).mockImplementation((_name,args)=>response({key,slots:args.p_request_ids.map((id:string)=>({id,rateLimit:{ok:true}}))}));
 const access=createChatAccessBatcher(()=>({rpc}) as any);await access('prefix','one',signal());
 expect(rpc).toHaveBeenCalledTimes(2);expect(rpc.mock.calls[1][1]).toEqual(rpc.mock.calls[0][1]);
 rpc.mockReturnValue(response({key:{...key,revoked_at:'2026-01-01'},slots:[]}));
 expect((await access('prefix','one',signal()))?.key?.revoked_at).toBe('2026-01-01');
});
it('one cancelled dispatched waiter cannot abort an authorized peer',async()=>{
 let finish!:(r:unknown)=>void;let args:any;
 const rpc=vi.fn((_name,input)=>{args=input;return {abortSignal:()=>new Promise(r=>finish=r)};});
 const access=createChatAccessBatcher(()=>({rpc}) as any),cancel=new AbortController();
 const one=access('p','h',cancel.signal),rejected=expect(one).rejects.toThrow('cancel');const two=access('p','h',signal());
 await new Promise(r=>setTimeout(r,50));cancel.abort(new Error('cancel'));await rejected;
 finish({data:{key,slots:args.p_request_ids.map((id:string)=>({id,rateLimit:{ok:true}}))},error:null});
 expect((await two)?.rateLimit?.ok).toBe(true);expect(rpc).toHaveBeenCalledTimes(1);
});
it('does not retry explicit database rejection or invalid credentials',async()=>{
 const rpc=vi.fn().mockReturnValue(response(null,{code:'42501',message:'denied'}));const access=createChatAccessBatcher(()=>({rpc}) as any);
 await expect(access('p','h',signal())).rejects.toThrow('unavailable');expect(rpc).toHaveBeenCalledTimes(1);
 rpc.mockReturnValue(response(null));expect(await access('p','wrong',signal())).toBeNull();
});
