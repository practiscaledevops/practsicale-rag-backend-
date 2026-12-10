import {z} from 'zod';
import {resolveContext,AuthError} from '@/lib/auth/context';
import {supabaseAdmin} from '@/lib/supabase';
import {requireSourcePermissionIdentity} from '@/lib/connectors/source-access';
import {requireCurrentWorkerAccess} from '@/lib/jobs/worker-access';
export const runtime='nodejs';export const preferredRegion=['sin1'];export const dynamic='force-dynamic';
export async function POST(req:Request,route:{params:Promise<{id:string}>}){
 let ctx;try{ctx=await resolveContext(req);}catch(e){const err=e as AuthError;return Response.json({error:err.message},{status:err.status??401});}
 const {id}=await route.params;
 if(!z.string().uuid().safeParse(id).success)return Response.json({error:'Not found'},{status:404});
 if(!ctx.key.capabilities.includes('chat')||ctx.key.source_types?.length&&!ctx.key.source_types.includes('transcript')||ctx.key.data_source_ids?.length||ctx.key.collection_ids?.length)return Response.json({error:'Access denied'},{status:403});
 const signal=AbortSignal.any([req.signal,AbortSignal.timeout(15000)]),db=supabaseAdmin();
 try{
  const read=()=>db.from('jobs').select('id,org_id,type,title,status,params').eq('id',id).eq('org_id',ctx.orgId).abortSignal(signal).maybeSingle();
  const found=await read();if(found.error)throw Error('Unavailable');const job=found.data;
  if(!job||!['call_research','historical_sales_analysis'].includes(job.type))return Response.json({error:'Not found'},{status:404});
  const identity=await requireSourcePermissionIdentity(req.headers.get('x-chatbot-user-token'),'reporting.view',signal,{adminOnly:true});
  if(job.params.apiKeyId!==ctx.key.id||job.params.requesterEmail!==identity.email||job.params.requesterUserId!==undefined&&job.params.requesterUserId!==identity.userId)return Response.json({error:'Access denied'},{status:403});
  // Profile/key/source checks still apply to terminal idempotent requests.
  await requireCurrentWorkerAccess({org_id:job.org_id,type:job.type,params:job.params},signal);
  if(!['queued','running'].includes(job.status))return Response.json({job:{id:job.id,title:job.title,status:job.status},changed:false});
  const update=await db.from('jobs').update({status:'canceled',finished_at:new Date().toISOString()}).eq('id',id).eq('org_id',ctx.orgId).in('status',['queued','running']).select('id,title,status').abortSignal(signal).maybeSingle();
  if(update.error)throw Error('Unavailable');
  if(update.data)return Response.json({job:update.data,changed:true});
  const current=await read();if(current.error||!current.data)throw Error('Unavailable');
  return Response.json({job:{id:current.data.id,title:current.data.title,status:current.data.status},changed:false});
 }catch{return Response.json({error:'Cancel unavailable or current access denied. No cancellation is claimed.'},{status:403});}
}
