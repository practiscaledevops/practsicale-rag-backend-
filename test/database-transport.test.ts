import {it,expect,vi} from 'vitest';import {createDatabaseFetch} from '@/lib/database-transport';
it('completes 100 requests with bounded concurrency and unchanged JSON/status/auth',async()=>{
 let active=0,peak=0;const fetcher=vi.fn(async(_input:any,init:any)=>{active++;peak=Math.max(peak,active);expect(new Headers(init.headers).get('authorization')).toBe('Bearer fixture');await new Promise(r=>setTimeout(r,5));active--;return Response.json({rows:[127,617],warning:'Not confirmed no-shows'},{status:206,headers:{'content-range':'0-1/2'}});});
 const pool=createDatabaseFetch(4,fetcher as any);const rows=await Promise.all(Array.from({length:100},()=>pool('https://fixture.supabase.co/rest/v1/data',{headers:{authorization:'Bearer fixture'}}).then(async r=>({status:r.status,range:r.headers.get('content-range'),data:await r.json()}))));
 expect(peak).toBe(4);expect(fetcher).toHaveBeenCalledTimes(100);for(const row of rows)expect(row).toEqual({status:206,range:'0-1/2',data:{rows:[127,617],warning:'Not confirmed no-shows'}});
});
it('removes cancelled waiters and releases the pool after errors',async()=>{
 let release!:(r:Response)=>void;const fetcher=vi.fn().mockImplementationOnce(()=>new Promise<Response>(r=>release=r)).mockResolvedValue(Response.json({fresh:true}));const pool=createDatabaseFetch(1,fetcher);const first=pool('https://fixture.supabase.co/rest/v1/a');await Promise.resolve();const abort=new AbortController();const queued=pool('https://fixture.supabase.co/rest/v1/b',{signal:abort.signal});const rejected=expect(queued).rejects.toThrow('cancel');abort.abort(new Error('cancel'));await rejected;release(Response.json({first:true}));await first;expect(await (await pool('https://fixture.supabase.co/rest/v1/c')).json()).toEqual({fresh:true});expect(fetcher).toHaveBeenCalledTimes(2);
});
it('keeps storage streams and empty HTTP responses valid',async()=>{const f=vi.fn(async()=>new Response(null,{status:204}));const pool=createDatabaseFetch(1,f);expect((await pool('https://fixture.supabase.co/rest/v1/a')).status).toBe(204);await pool('https://fixture.supabase.co/storage/v1/object');expect(f).toHaveBeenCalledTimes(2);});

it('reuses bounded real sockets while preserving POST bodies and isolated cancellation',async()=>{
 const {createServer}=await import('node:http');
 const sockets=new Set();let calls=0;
 const server=createServer(async(req,res)=>{
  sockets.add(req.socket);let body='';for await(const chunk of req)body+=chunk;
  calls++;await new Promise(r=>setTimeout(r,5));
  res.writeHead(200,{'content-type':'application/json'});
  res.end(JSON.stringify({body:JSON.parse(body),auth:req.headers.authorization}));
 });
 await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
 try{
  const address=server.address() as import('node:net').AddressInfo;
  const pool=createDatabaseFetch();
  const rows=await Promise.all(Array.from({length:20},(_,i)=>pool('http://127.0.0.1:'+address.port+'/rest/v1/rpc/fixture',{method:'POST',headers:{authorization:'Bearer local-fixture','content-type':'application/json'},body:JSON.stringify({i})}).then(r=>r.json())));
  expect(calls).toBe(20);expect(sockets.size).toBeLessThanOrEqual(2);
  rows.forEach((row,i)=>expect(row).toEqual({body:{i},auth:'Bearer local-fixture'}));
 }finally{server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()));}
});


it('enforces its deadline when headers ignore abort, releases the slot, and never replays a write',async()=>{
 const timeout=vi.spyOn(AbortSignal,'timeout').mockImplementation(()=>{const c=new AbortController();setTimeout(()=>c.abort(new DOMException('DB deadline','TimeoutError')),25);return c.signal;});
 let late!:(r:Response)=>void;const cancel=vi.fn();const fetcher=vi.fn().mockImplementationOnce(()=>new Promise<Response>(r=>late=r)).mockImplementation(async()=>Response.json({ok:true}));const pool=createDatabaseFetch(1,fetcher);
 try{const start=Date.now();await expect(pool('https://fixture.supabase.co/rest/v1/rpc/write',{method:'POST',body:'{"once":true}'})).rejects.toThrow('DB deadline');expect(Date.now()-start).toBeLessThan(500);expect(fetcher).toHaveBeenCalledTimes(1);expect(await(await pool('https://fixture.supabase.co/rest/v1/read')).json()).toEqual({ok:true});late({body:{cancel:()=>{cancel();return Promise.resolve();}}} as unknown as Response);await Promise.resolve();await Promise.resolve();expect(cancel).toHaveBeenCalledTimes(1);expect(fetcher).toHaveBeenCalledTimes(2);}finally{timeout.mockRestore();}
});
it('enforces its deadline on an abort-ignoring body and removes a queued request at the same deadline',async()=>{
 const timeout=vi.spyOn(AbortSignal,'timeout').mockImplementation(()=>{const c=new AbortController();setTimeout(()=>c.abort(new DOMException('DB deadline','TimeoutError')),25);return c.signal;});
 const cancel=vi.fn(async()=>{});const fetcher=vi.fn().mockResolvedValueOnce({arrayBuffer:()=>new Promise(()=>{}),body:{cancel}}).mockImplementation(async()=>Response.json({ok:true}));const pool=createDatabaseFetch(1,fetcher);
 try{const first=pool('https://fixture.supabase.co/rest/v1/slow'),second=pool('https://fixture.supabase.co/rest/v1/queued');const results=await Promise.allSettled([first,second]);expect(results[0].status).toBe('rejected');expect(cancel).toHaveBeenCalledTimes(1);expect(await(await pool('https://fixture.supabase.co/rest/v1/after')).json()).toEqual({ok:true});expect(fetcher.mock.calls.filter(c=>c[0]==='https://fixture.supabase.co/rest/v1/slow')).toHaveLength(1);}finally{timeout.mockRestore();}
});

import {shareScopedMetadata} from '@/lib/database-transport';
it('joins concurrent scoped metadata only for identical filters and credentials, giving every caller a complete body',async()=>{
 const fetcher=vi.fn(async()=>Response.json({test:true}));
 const read=shareScopedMetadata(fetcher as typeof fetch);
 const path='https://db.example/rest/v1/chunks?id=in.(1,2)&org_id=eq.a';
 const group=Array.from({length:100},()=>read(path));
 const a=read(path+'&limit=1'),b=read(path,{headers:{authorization:'Bearer other'}}),c=read(path.replace('eq.a','eq.b'));
 expect(fetcher).toHaveBeenCalledTimes(4);
 const rows=await Promise.all([...group,a,b,c].map(async q=>(await q).json()));
 expect(rows).toEqual(Array(103).fill({test:true}));
 await read(path);expect(fetcher).toHaveBeenCalledTimes(5);
 await Promise.all([read(path,{method:'POST'}),read(path,{method:'POST'}),read(path.split('&')[0]),read(path.split('&')[0])]);
 expect(fetcher).toHaveBeenCalledTimes(9);
});
it('shares bounded saved lookups but a cancelled owner never cancels a peer or caches a grant',async()=>{
 const url='https://db.example/rest/v1/jobs?id=eq.1&org_id=eq.org&params->>apiKeyId=eq.key&type=eq.call_research&select=deliverable:result->>deliverable';
 let release!:(r:Response)=>void;
 let signal:AbortSignal|undefined;
 const fetcher=vi.fn((_:unknown,init?:RequestInit)=>new Promise<Response>(r=>{release=r;signal=init?.signal??undefined;}));
 const read=shareScopedMetadata(fetcher as typeof fetch);
 const controller=new AbortController();
 const a=read(url,{signal:controller.signal}).catch(e=>e);
 const b=read(url);controller.abort(Error('disconnect'));
 expect((await a).message).toBe('disconnect');
 expect(signal?.aborted).toBe(false);
 expect(fetcher).toHaveBeenCalledTimes(1);
 release(Response.json({answer:'verified'}));
 expect(await (await b).json()).toEqual({answer:'verified'});
 const next=read(url);expect(fetcher).toHaveBeenCalledTimes(2);release(new Response(null,{status:403}));expect((await next).status).toBe(403);
});

import {routeDatabaseRequests} from '@/lib/database-transport';
it('holds bookkeeping back without blocking a source grant or a scoped read, and never replays a write',async()=>{
 let release!:()=>void;const busy=new Promise<void>(r=>release=r);
 const log=vi.fn(async()=>{await busy;return Response.json({written:true})});
 const content=vi.fn(async()=>Response.json({content:true}));
 const account=vi.fn(async()=>Response.json({allowed:true}));
 const dispatch=routeDatabaseRequests(createDatabaseFetch(1,content),createDatabaseFetch(1,account),createDatabaseFetch(1,log));
 const base='https://example.invalid/rest/v1/';
 const writes=['usage_events','query_log','chunk_retrievals'].map(table=>dispatch(base+table,{method:'POST',body:table}));
 await Promise.all([dispatch(base+'admin_users'),dispatch(base+'profiles'),dispatch(base+'documents')]);
 expect(account).toHaveBeenCalledTimes(2);expect(content).toHaveBeenCalledTimes(1);expect(log).toHaveBeenCalledTimes(1);
 release();await Promise.all(writes);expect(log).toHaveBeenCalledTimes(3);
});
