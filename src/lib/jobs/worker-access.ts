import {requireRunningJob,isJobStoppedError} from './job-stop';
import {z} from 'zod';
import {supabaseAdmin} from '@/lib/supabase';
import {databaseFetch} from '@/lib/database-transport';
import {requireWorkerSourcePermission} from '@/lib/connectors/source-access';
import type {Job} from './engine';

const scopeArray=z.array(z.string()).nullish().transform(value=>value??[]);
const keySchema=z.object({id:z.string().uuid(),org_id:z.string().uuid(),capabilities:scopeArray,source_types:scopeArray,data_source_ids:scopeArray,collection_ids:scopeArray,revoked_at:z.string().nullable(),expires_at:z.string().nullable()});
const aliasesSchema=z.record(z.string().uuid(),z.string().email());
const denial=()=>new Error('Current worker access is denied or unavailable');
/** A queued job is not a permanent grant. Recheck the saved server-verified
 * requester, current key and source permissions at every source/paid phase.
 * No user token or broad remote service credential is persisted in a job. */
export async function requireCurrentWorkerAccess(job:Pick<Job,'org_id'|'type'|'params'>&Partial<Pick<Job,'id'>>,signal:AbortSignal):Promise<void>{
 if(!['call_research','historical_sales_analysis'].includes(job.type))return;
 if(job.id)await requireRunningJob({id:job.id,org_id:job.org_id},signal);
 const deadline=AbortSignal.any([signal,AbortSignal.timeout(10000)]);
 const keyId=z.string().uuid().safeParse(job.params.apiKeyId),sourceEmail=z.string().email().safeParse(job.params.requesterEmail);
 if(!keyId.success||!sourceEmail.success)throw denial();
 const email=sourceEmail.data.trim().toLowerCase();
 let userId:string|undefined;
 if(job.params.requesterUserId!==undefined){
  const parsed=z.string().uuid().safeParse(job.params.requesterUserId);if(!parsed.success)throw denial();userId=parsed.data;
 }else{
  let aliases:Record<string,string>;
  try{aliases=aliasesSchema.parse(JSON.parse(process.env.SOURCE_ACCOUNT_ALIASES??'{}'));}catch{throw denial();}
  const mapped=Object.entries(aliases).filter(([,value])=>value.toLowerCase()===email).map(([id])=>id);
  if(mapped.length>1)throw denial();
  userId=mapped[0];
 }
 const target=process.env.CHATBOT_WORKER_ACCESS_URL,secret=process.env.WORKER_ACCESS_BRIDGE_KEY;
 if(!target||!secret||secret.length<32)throw denial();
 let bridge:URL;try{bridge=new URL(target);}catch{throw denial();}
 if(bridge.protocol!=='https:'||bridge.username||bridge.password||bridge.pathname!=='/api/internal/worker-access'||bridge.search||bridge.hash)throw denial();
 const keyCheck=async()=>{
  const result=await supabaseAdmin().from('api_keys').select('id,org_id,capabilities,source_types,data_source_ids,collection_ids,revoked_at,expires_at').eq('id',keyId.data).eq('org_id',job.org_id).limit(2).abortSignal(deadline);
  const parsed=z.array(keySchema).length(1).safeParse(result.data);
  if(result.error||!parsed.success)throw denial();
  const key=parsed.data[0];
  if(key.id!==keyId.data||key.org_id!==job.org_id||key.revoked_at||!key.capabilities.includes('chat')||
    key.source_types.length&&!key.source_types.includes('transcript')||key.data_source_ids.length||key.collection_ids.length)throw denial();
  if(key.expires_at!==null&&(!Number.isFinite(Date.parse(key.expires_at))||Date.parse(key.expires_at)<=Date.now()))throw denial();
  // Research guidance uses the snapshotted source scope too. A later narrowing
  // must stop the job, rather than reading guidance under its former grant.
  const oldScope=job.params.scope as {sourceTypes?:unknown}|undefined;
  if(oldScope){
   const old=z.array(z.string()).safeParse(oldScope.sourceTypes);if(!old.success)throw denial();
   if(key.source_types.length&&(!old.data.length||old.data.some(type=>!key.source_types.includes(type))))throw denial();
  }
 };
 const profileCheck=async()=>{
  const response=await databaseFetch(bridge.toString(),{method:'POST',redirect:'error',cache:'no-store',signal:deadline,headers:{authorization:'Bearer '+secret,'content-type':'application/json'},body:JSON.stringify(userId?{userId}:{email})});
  if(!response.ok)throw denial();
  const profile=z.object({userId:z.string().uuid(),active:z.literal(true)}).safeParse(await response.json());
  if(!profile.success||userId&&profile.data.userId!==userId)throw denial();
 };
 try{await Promise.all([keyCheck(),profileCheck(),requireWorkerSourcePermission(email,'reporting.view',deadline)]);deadline.throwIfAborted();}
 catch{throw denial();}
}

