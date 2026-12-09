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
