import {criticalDatabaseCall} from '@/lib/critical-database';
import {randomUUID} from 'node:crypto';
import {supabaseAdmin} from '@/lib/supabase';
import type {ApiKeyRecord} from './context';
import type {RateLimitResult} from '@/lib/ratelimit';

type Value={key?:ApiKeyRecord;rateLimit?:RateLimitResult}|null;
type BatchResult={key?:ApiKeyRecord;slots?:{id:string;rateLimit:RateLimitResult}[]}|null;
type Ticket={id:string;signal:AbortSignal;resolve:(v:Value)=>void;reject:(e:unknown)=>void;cleanup:()=>void};
type Group={prefix:string;hash:string;tickets:Ticket[];timer:ReturnType<typeof setTimeout>};

/** Only unfinished arrivals in a 25ms window share a database transaction.
 * Every ticket gets its own atomic rate decision and usage count. No key,
 * scope, permission or fulfilled result is cached between batches. */
export function createChatAccessBatcher(db:()=>ReturnType<typeof supabaseAdmin>=supabaseAdmin){
 const pending=new Map<string,Group>();
 async function flush(key:string,group:Group){
  if(pending.get(key)!==group)return;
  pending.delete(key);clearTimeout(group.timer);
  const tickets=group.tickets.filter(t=>!t.signal.aborted);
  if(!tickets.length)return;
  const ids=tickets.map(t=>t.id);
  try{
   let value:BatchResult=null;
   for(let attempt=0;attempt<3;attempt++){
    const args={p_prefix:group.prefix,p_hash:group.hash,p_request_ids:ids},deadline=AbortSignal.timeout(7000);
    const result=await criticalDatabaseCall<BatchResult>('resolve_chat_access_batch',args,deadline,()=>db().rpc('resolve_chat_access_batch',args).abortSignal(deadline));
    if(!result.error){value=result.data as BatchResult;break;}
    const transient=['PGRST003','57014','53300','08006'].includes(result.error.code??'')||/abort|timeout|timed out|fetch failed/i.test(result.error.message??'');
    if(attempt===2||!transient)throw Error('Access checks unavailable');
    // The IDs stay identical. The database rechecks the current key and reuses
    // only the original per-request rate decision, never stale key scopes.
    await new Promise(r=>setTimeout(r,100+Math.floor(Math.random()*150)));
   }
   for(const ticket of tickets){
    ticket.cleanup();if(ticket.signal.aborted)continue;
    if(!value?.key){ticket.resolve(null);continue;}
    ticket.resolve({key:structuredClone(value.key),rateLimit:value.slots?.find(slot=>slot.id===ticket.id)?.rateLimit});
   }
  }catch(error){for(const ticket of tickets){ticket.cleanup();if(!ticket.signal.aborted)ticket.reject(error);}}
 }
 return (prefix:string,hash:string,signal:AbortSignal):Promise<Value>=>{
  signal.throwIfAborted();
  return new Promise((resolve,reject)=>{
   const key=prefix+':'+hash;let group=pending.get(key);
   if(!group){
    const created={prefix,hash,tickets:[],timer:null as unknown as ReturnType<typeof setTimeout>} as Group;
    created.timer=setTimeout(()=>void flush(key,created),25);pending.set(key,created);group=created;
   }
   const abort=()=>{signal.removeEventListener('abort',abort);reject(signal.reason??new Error('Request cancelled'));};
   const ticket:Ticket={id:randomUUID(),signal,resolve,reject,cleanup:()=>signal.removeEventListener('abort',abort)};
   group.tickets.push(ticket);signal.addEventListener('abort',abort,{once:true});
   if(signal.aborted)abort();
   if(group.tickets.length>=32||pending.size>=128)void flush(key,group);
  });
 };
}
export const batchedChatAccess=createChatAccessBatcher();
