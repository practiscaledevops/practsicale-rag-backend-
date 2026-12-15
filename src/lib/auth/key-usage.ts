import {supabaseAdmin} from '@/lib/supabase';
type UsageKey={id:string;org_id:string;request_count:number};
type Group={key:UsageKey;count:number;resolve:(()=>void)[]};
type Result={data:{request_count:number}|null;error:{message?:string}|null};
/** Best-effort operational counters only. This never resolves permissions.
 * Coalesce simultaneous stamps; compare-and-set cannot overwrite newer chat
 * increments. Retry only after a definite zero-row CAS, never after timeout. */
export function createKeyUsageRecorder(db:()=>ReturnType<typeof supabaseAdmin>=supabaseAdmin){
 const pending=new Map<string,Group>();
 async function flush(identity:string,group:Group){
  if(pending.get(identity)!==group)return;pending.delete(identity);
  const signal=AbortSignal.timeout(1500);
  try{
   const client=db(),apply=(count:number)=>client.from('api_keys')
    .update({last_used_at:new Date().toISOString(),request_count:count+group.count})
    .eq('org_id',group.key.org_id).eq('id',group.key.id).eq('request_count',count)
    .select('request_count').abortSignal(signal).maybeSingle();
   let result:Result=await apply(group.key.request_count);
   if(result.error)throw Error('Usage stamp unavailable');
   if(!result.data){
    const fresh=await client.from('api_keys').select('request_count').eq('org_id',group.key.org_id).eq('id',group.key.id).abortSignal(signal).maybeSingle();
    if(fresh.error||!fresh.data||!Number.isSafeInteger(fresh.data.request_count)||fresh.data.request_count<0)return;
    result=await apply(fresh.data.request_count);
    if(result.error)throw Error('Usage stamp unavailable');
   }
   // Repeated contention is deliberately not replayed. This counter remains
   // best effort until a service-only atomic increment is introduced.
   if(!result.data)console.warn('[auth] usage stamp skipped after concurrent updates');
  }catch{console.warn('[auth] usage stamp unavailable');}
  finally{for(const resolve of group.resolve)resolve();}
 }
 return(key:UsageKey):Promise<void>=>{
  if(!Number.isSafeInteger(key.request_count)||key.request_count<0)return Promise.resolve();
  const identity=key.org_id+':'+key.id;
  return new Promise(resolve=>{
   let group=pending.get(identity);
   if(!group){group={key:{...key},count:0,resolve:[]};pending.set(identity,group);const scheduled=group;setTimeout(()=>void flush(identity,scheduled),25);}
   group.count++;group.resolve.push(resolve);
   // Pending write groups are bounded; no completed key or scope is cached.
   if(pending.size>=128||group.count>=256)void flush(identity,group);
  });
 };
}
export const recordKeyUsage=createKeyUsageRecorder();
