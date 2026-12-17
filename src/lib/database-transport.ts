import {createHash} from 'node:crypto';
import {Agent} from 'undici';
// Reuse a bounded set of TLS connections. HTTP/2 is negotiated when supported;
// HTTP/1.1 remains available without replaying failed writes. No global dispatcher
// is changed, so provider and GHL transports retain their existing behavior.
const databaseDispatcher = new Agent({connections:2,allowH2:true,maxConcurrentStreams:16,pipelining:1});
/** Await cancellation ourselves: a dispatcher or response body can ignore the
 * fetch signal. Never replay a timed-out request, especially a database write. */
function abortableWait<T>(pending:Promise<T>,signal:AbortSignal,onLate?:(value:T)=>void):Promise<T>{
 return new Promise<T>((resolve,reject)=>{
  let settled=false;
  const abort=()=>{if(settled)return;settled=true;signal.removeEventListener('abort',abort);reject(signal.reason??new Error('Database request cancelled'));};
  signal.addEventListener('abort',abort,{once:true});
  pending.then(value=>{if(settled){onLate?.(value);return;}settled=true;signal.removeEventListener('abort',abort);resolve(value);},error=>{if(settled)return;settled=true;signal.removeEventListener('abort',abort);reject(error);});
  if(signal.aborted)abort();
 });
}
const discardResponse=(response:Response)=>{void response.body?.cancel().catch(()=>{});};
/** Bound REST fan-out through complete response bodies, not just headers.
 * No data or credentials are cached. Storage streams bypass this JSON-only pool. */
export function createDatabaseFetch(limit=16,fetcher?:typeof fetch,dispatcher=databaseDispatcher):typeof fetch {
 let active=0;const waiting:{run:()=>void;signal:AbortSignal}[]=[];
 const acquire=(signal:AbortSignal):Promise<()=>void>=>{
  signal.throwIfAborted();
  return new Promise((resolve,reject)=>{
   const ticket={signal,run:()=>{
    signal.removeEventListener('abort',abort);active++;
    let released=false;resolve(()=>{if(released)return;released=true;active--;while(waiting.length){const next=waiting.shift()!;if(!next.signal.aborted){next.run();break;}}});
   }};
   const abort=()=>{const index=waiting.indexOf(ticket);if(index>=0)waiting.splice(index,1);signal.removeEventListener('abort',abort);reject(signal.reason??new Error('Database request cancelled'));};
   if(active<limit&&!waiting.length)ticket.run();else{if(waiting.length>=2048){reject(new Error('Database request queue full'));return;}waiting.push(ticket);signal.addEventListener('abort',abort,{once:true});if(signal.aborted)abort();}
  });
 };
 return async(input,init)=>{
  const url=typeof input==='string'?input:input instanceof URL?input.href:input.url;
  const pathname=new URL(url).pathname;
  if(!pathname.startsWith('/rest/v1/')&&pathname!=='/auth/v1/user')return (fetcher??globalThis.fetch)(input,init);
  const original=init?.signal??(input instanceof Request?input.signal:undefined);
  const signal=AbortSignal.any([AbortSignal.timeout(30000),...(original?[original]:[])]);
  const queuedAt=Date.now();const release=await acquire(signal);const acquiredAt=Date.now();let headersAt:number|undefined;let bodyAt:number|undefined;
  try{
   const response=await abortableWait((fetcher??globalThis.fetch)(input,{...init,signal,cache:'no-store',dispatcher} as RequestInit & {dispatcher:Agent}),signal,discardResponse);
   headersAt=Date.now();
   let bytes:ArrayBuffer;try{bytes=await abortableWait(response.arrayBuffer(),signal);}catch(error){discardResponse(response);throw error;}bodyAt=Date.now();const headers=new Headers(response.headers);
   // Native fetch has already decoded the wire representation.
   headers.delete('content-encoding');headers.delete('content-length');headers.delete('transfer-encoding');
   const noBody=[204,205,304].includes(response.status)||(init?.method??(input instanceof Request?input.method:'GET')).toUpperCase()==='HEAD';
   return new Response(noBody?null:bytes,{status:response.status,statusText:response.statusText,headers});
  }finally{release();if(Date.now()-queuedAt>2000)console.info('[db-transport] '+JSON.stringify({path:pathname,queueMs:acquiredAt-queuedAt,headersMs:headersAt?headersAt-acquiredAt:null,bodyMs:bodyAt&&headersAt?bodyAt-headersAt:null,totalMs:Date.now()-queuedAt,active,queued:waiting.length}));}
 };
}
/** Identical, concurrent metadata lookups issue one GET. Each consumer
 * receives its own body and cancellation. No grants, POSTs, usage calls,
 * live job-status checks or completed results are cached here. */
export function shareScopedMetadata(fetcher:typeof fetch):typeof fetch{
 type Buffered={body:ArrayBuffer|null;init:ResponseInit};
 const running=new Map<string,{work:Promise<Buffered>;controller:AbortController;users:number}>();
 return async(input,init)=>{
  if(input instanceof Request||(init?.method??'GET').toUpperCase()!=='GET'||init?.body||init?.credentials==='include')return fetcher(input,init);
  const url=new URL(input.toString());
  const params=url.searchParams;
  const metadata=/^\/rest\/v1\/(?:documents|data_sources|knowledge_objects|chunks)$/.test(url.pathname)&&params.get('id')?.startsWith('in.(');
  const saved=url.pathname==='/rest/v1/jobs'&&params.get('type')==='eq.call_research'
   &&params.get('params->>apiKeyId')?.startsWith('eq.')&&params.get('id')?.startsWith('eq.')&&params.get('select')?.includes('deliverable:');
  if(!params.get('org_id')?.startsWith('eq.')||!(metadata||saved))return fetcher(input,init);
  const signal=init?.signal??new AbortController().signal;
  signal.throwIfAborted();
  const key=createHash('sha256').update(JSON.stringify([url.href,Array.from(new Headers(init?.headers).entries()),init?.redirect,init?.credentials])).digest('hex');
  let entry=running.get(key);
  if(!entry){
   if(running.size>=128)return fetcher(input,init);
   const controller=new AbortController();
   const work=fetcher(input,{...init,signal:controller.signal}).then(async r=>({
    body:r.body?await r.arrayBuffer():null,init:{status:r.status,statusText:r.statusText,headers:r.headers},
   }));
   entry={work,controller,users:0};
   running.set(key,entry);
   const current=entry;
   const clear=()=>{if(running.get(key)===current)running.delete(key);};
   void work.then(clear,clear);
  }
  entry.users++;
  try{
   // The underlying transport buffers through the last byte before resolving.
   const response=await abortableWait(entry.work,signal);
   return new Response(response.body,response.init);
  }finally{
   if(--entry.users===0&&running.get(key)===entry){
    running.delete(key);
    entry.controller.abort();
   }
  }
 };
}
// Background bookkeeping must not occupy read slots or their underlying
// connections. All queues are bounded. Database writes keep the original
// deadline, request body, error propagation and single execution.
export function routeDatabaseRequests(foreground:typeof fetch,accountReads:typeof fetch,bookkeeping:typeof fetch):typeof fetch{
 return (input,init)=>{
  const url=new URL(input instanceof Request?input.url:String(input));
  const method=(init?.method??(input instanceof Request?input.method:'GET')).toUpperCase();
  if(method==='GET'&&['/auth/v1/user','/rest/v1/profiles','/rest/v1/admin_users'].includes(url.pathname))return accountReads(input,init);
  if(method==='POST'&&['/rest/v1/usage_events','/rest/v1/query_log','/rest/v1/chunk_retrievals'].includes(url.pathname))return bookkeeping(input,init);
  return foreground(input,init);
 };
}
function dedicatedPool(limit:number,connections:number){
 return createDatabaseFetch(limit,undefined,new Agent({connections,allowH2:true,maxConcurrentStreams:limit,pipelining:1}));
}
export const databaseFetch=shareScopedMetadata(routeDatabaseRequests(
 // User and profile checks are per-session and cannot be combined across
 // users. Keep this read-only queue separate from source and logging traffic.
 dedicatedPool(16,4),dedicatedPool(20,10),dedicatedPool(12,4)
));
