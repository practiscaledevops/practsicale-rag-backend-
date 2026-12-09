import {criticalDatabaseCall} from '@/lib/critical-database';
import {inFlightRead} from './inflight-read';
import {randomUUID} from 'node:crypto';
import {supabaseAdmin} from '@/lib/supabase';
import {abortableModelWork} from '@/lib/model-runtime';
type Claim={id:string;owner:boolean};
const sleep=(ms:number,signal:AbortSignal)=>abortableModelWork(new Promise<void>(resolve=>{const timer=setTimeout(resolve,ms);timer.unref?.();}),signal);
/** A caller can join only a running read, never a completed snapshot. Each
 * waiter retains the exact flight ID so a later fresh read cannot replace its
 * result. Current source permissions MUST be checked before calling this. */
export async function sharedSourceRead<T>(key:string,caller:AbortSignal,work:(signal:AbortSignal)=>Promise<T>):Promise<T>{
 caller.throwIfAborted();const db=supabaseAdmin();
 const args={p_key:key,p_id:randomUUID()};
 const claimed=await criticalDatabaseCall<Claim>('claim_source_read',args,caller,()=>db.rpc('claim_source_read',args).abortSignal(caller));
 if(claimed.error){console.warn('[source-read] coordination unavailable');return work(caller);}
 const claim=claimed.data as Claim;
 if(!claim||typeof claim.owner!=='boolean'||!claim.id)throw Error('Invalid source read claim');
 if(claim.owner){
  try{
   const result=await work(AbortSignal.timeout(20000));
   const done={p_key:key,p_id:claim.id,p_result:result,p_error:null},deadline=AbortSignal.timeout(10000);
   const published=await criticalDatabaseCall<boolean>('finish_source_read',done,deadline,()=>db.rpc('finish_source_read',done).abortSignal(deadline));
   if(published.error||published.data!==true)console.warn('[source-read] result publication unavailable');
   caller.throwIfAborted();return result;
   }catch(error){const failed={p_key:key,p_id:claim.id,p_result:null,p_error:'source_unavailable'},deadline=AbortSignal.timeout(10000);await criticalDatabaseCall<boolean>('finish_source_read',failed,deadline,()=>db.rpc('finish_source_read',failed).abortSignal(deadline));throw error;}
 }
 // Every caller already claimed its own flight after a current permission check.
 // Same-instance waiters share one poller for this exact ID; never a settled result.
 // A cancelled waiter cannot abort another caller's source read.
 return inFlightRead('source-flight-wait:'+key+':'+claim.id,caller,async()=>{
  const signal=AbortSignal.timeout(23000);let delay=750;
  for(;;){
   signal.throwIfAborted();
   const row=await criticalDatabaseCall<{state:string;result:T}>('source_flight',{p_key:key,p_id:claim.id},signal,()=>db.from('source_read_flights').select('state,result').eq('id',claim.id).eq('read_key',key).gt('expires_at',new Date().toISOString()).abortSignal(signal).maybeSingle());
   if(row.error||!row.data)throw Error('Shared source read unavailable');
   if(row.data.state==='complete')return row.data.result as T;
   if(row.data.state==='failed')throw Error('Source read failed');
   await sleep(delay+Math.floor(Math.random()*250),signal);
   delay=Math.min(1500,delay*2);
  }
 });
}
