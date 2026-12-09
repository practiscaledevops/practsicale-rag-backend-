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
 const claimed=await db.rpc('claim_source_read',{p_key:key,p_id:randomUUID()}).abortSignal(caller);
 if(claimed.error){console.warn('[source-read] coordination unavailable');return work(caller);}
 const claim=claimed.data as Claim;
 if(!claim||typeof claim.owner!=='boolean'||!claim.id)throw Error('Invalid source read claim');
 if(claim.owner){
  try{
   const result=await work(AbortSignal.timeout(20000));
   const published=await db.rpc('finish_source_read',{p_key:key,p_id:claim.id,p_result:result,p_error:null});
   if(published.error||published.data!==true)console.warn('[source-read] result publication unavailable');
   caller.throwIfAborted();return result;
  }catch(error){await db.rpc('finish_source_read',{p_key:key,p_id:claim.id,p_result:null,p_error:'source_unavailable'});throw error;}
 }
 // Every caller already claimed its own flight after a current permission check.
 // Same-instance waiters share one poller for this exact ID; never a settled result.
 // A cancelled waiter cannot abort another caller's source read.
 return inFlightRead('source-flight-wait:'+key+':'+claim.id,caller,async()=>{
  const signal=AbortSignal.timeout(23000);let delay=750;
  for(;;){
   signal.throwIfAborted();
   const row=await db.from('source_read_flights').select('state,result').eq('id',claim.id).eq('read_key',key).gt('expires_at',new Date().toISOString()).abortSignal(signal).maybeSingle();
   if(row.error||!row.data)throw Error('Shared source read unavailable');
   if(row.data.state==='complete')return row.data.result as T;
   if(row.data.state==='failed')throw Error('Source read failed');
   await sleep(delay+Math.floor(Math.random()*250),signal);
   delay=Math.min(3000,delay*2);
  }
 });
}
