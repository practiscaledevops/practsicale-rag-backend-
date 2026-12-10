type Result<T>={data:T|null;error:{message:string;code?:string}|null};
type Operation='resolve_chat_access_batch'|'reserve_provider_usage'|'claim_source_read'|'finish_source_read'|'source_flight'|'usage_finalize'|'current_chat_setup'|'provider_secret'|'hybrid_search_lane'|'current_settings'|'current_active_prompt'|'current_active_prompts'|'hybrid_search_scoped';
/** Fixed operations only, using the existing server key. Normal source/user
 * permissions still run at their original call sites. No data is cached.
 * Fallback callers MUST use the same IDs for retryable writes. */
export async function criticalDatabaseCall<T>(operation:Operation,args:Record<string,unknown>,signal:AbortSignal,fallback:()=>PromiseLike<Result<T>>):Promise<Result<T>>{
 if(process.env.BRAIN_DIRECT_DB_GATEWAY!=='1')return await fallback();
 const url=process.env.NEXT_PUBLIC_SUPABASE_URL,key=process.env.SUPABASE_SERVICE_ROLE_KEY;
 if(!url||!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(url)||!key)return {data:null,error:{code:'GATEWAY_CONFIG',message:'Database gateway configuration unavailable'}};
 signal.throwIfAborted();
 try{
  const response=await fetch(url+'/functions/v1/brain-chat-runtime-v1',{method:'POST',redirect:'error',cache:'no-store',signal:AbortSignal.any([signal,AbortSignal.timeout(8000)]),headers:{authorization:'Bearer '+key,'content-type':'application/json','x-region':'ap-southeast-1'},body:JSON.stringify({operation,args})});
  if(response.status>=500)throw Error('Gateway unavailable');
  if(!response.ok)return {data:null,error:{code:'GATEWAY_DENIED',message:'Database gateway denied this operation'}};
  const value=await response.json();if(!value||!('data' in value)||!('error' in value))throw Error('Invalid gateway reply');
  return value as Result<T>;
 }catch{
  if(signal.aborted)return {data:null,error:{code:'57014',message:'Database operation cancelled or timed out'}};
  console.warn('[db-gateway] fallback',operation);
  return await fallback();
 }
}
