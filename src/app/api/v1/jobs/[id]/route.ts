import {jsonStreamResponse} from '@/lib/json-stream';
import {resolveContext,AuthError} from '@/lib/auth/context';
import {getJobWithTasks} from '@/lib/jobs/engine';
import {getJobProgress} from '@/lib/jobs/progress-view';
import {requireSourcePermission} from '@/lib/connectors/source-access';
export const runtime='nodejs';export const preferredRegion=['sin1'];export const dynamic='force-dynamic';
export async function GET(req:Request,ctx2:{params:Promise<{id:string}>}){
 let ctx;try{ctx=await resolveContext(req);}catch(e){const error=e as AuthError;return Response.json({error:error.message},{status:error.status??401});}
 const {id}=await ctx2.params;const url=new URL(req.url);const download=url.searchParams.get('download');const details=url.searchParams.get('view')==='report';
 const data=download==='json'||details?await getJobWithTasks(id,ctx.orgId,download==='json'):await getJobProgress(id,ctx.orgId);if(!data)return Response.json({error:'Not found'},{status:404});
 if(['historical_sales_analysis','call_research'].includes(data.job.type)){
  try{const email=await requireSourcePermission(req.headers.get('x-chatbot-user-token'),'reporting.view',AbortSignal.timeout(8000),{adminOnly:true});if(data.job.params.requesterEmail!==email||data.job.params.apiKeyId!==ctx.key.id)throw Error('Denied');}catch{return Response.json({error:'Not found or access denied'},{status:403});}
 }
 if(download==='json'&&['historical_sales_analysis','call_research'].includes(data.job.type)){
  const encoder=new TextEncoder();let i=-1;
  return new Response(new ReadableStream({pull(controller){if(i===-1){controller.enqueue(encoder.encode(JSON.stringify({job:data.job})+'\n'));i++;return;}const task=data.tasks[i++];if(!task){controller.close();return;}controller.enqueue(encoder.encode(JSON.stringify({callId:task.input.documentId,state:task.status,result:task.result,error:task.error})+'\n'));}}),{headers:{'Content-Type':'application/x-ndjson','Content-Disposition':'attachment; filename="historical-sales-analysis.ndjson"','Cache-Control':'no-store'}});
 }
 return jsonStreamResponse({job:{id:data.job.id,title:data.job.title,status:data.job.status,total_tasks:data.job.total_tasks,completed_tasks:data.job.completed_tasks,failed_tasks:data.job.failed_tasks,result:data.job.result,finished_at:data.job.finished_at,evidenceMode:data.job.params.evidenceMode??(data.job as unknown as Record<string,unknown>).evidenceMode,selectedCallCount:data.job.params.selectedCallCount??(data.job as unknown as Record<string,unknown>).selectedCallCount},tasks:data.tasks.map(t=>({idx:t.idx,label:t.label,status:t.status,phase:t.phase??t.input?.phase,callCount:t.callCount??t.input?.callCount,reportsRead:t.reportsRead??(t.result as Record<string,unknown>|null)?.reportsRead}))});
}
