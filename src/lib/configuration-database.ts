import {criticalDatabaseCall} from '@/lib/critical-database';
import {configurationRead,ConfigurationUnavailableError} from '@/lib/configuration-read';
type Result<T>={data:T|null;error:{code?:string;message:string}|null};
/** Current configuration only, one same-org/use-case retry for a transient read.
 * A verified absent row differs from an unavailable read; never cache a policy. */
export async function currentConfigurationRead<T>(operation:'current_settings'|'current_active_prompt'|'current_active_prompts',args:Record<string,unknown>,fallback:(signal:AbortSignal)=>PromiseLike<Result<T>>):Promise<T|null>{
 for(let attempt=0;attempt<2;attempt++){
  try{const result=await configurationRead(8000,signal=>criticalDatabaseCall<T>(operation,args,signal,()=>fallback(signal)));
   if(!result.error)return result.data;
   if(attempt===0&&(['57014','PGRST003','53300','08006','GATEWAY_UNAVAILABLE'].includes(result.error.code??'')||/timeout|timed out|fetch failed/i.test(result.error.message)))continue;
   throw new ConfigurationUnavailableError();
  }catch(error){if(attempt===0&&(error as {name?:string})?.name==='TimeoutError')continue;throw new ConfigurationUnavailableError();}
 }
 throw new ConfigurationUnavailableError();
}
