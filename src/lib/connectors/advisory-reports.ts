import {createHash} from 'node:crypto';
import {sharedSourceRead} from './shared-source-read';
import {requireSourceReportGrants} from './source-access';
import {readLivePayroll,sourcePermissions,type planPayrollReports} from './payroll-live';
import {selectAdvisoryReport} from '@/lib/response-guidance';
/** Request-local grants only. An authorized source read can recover once;
 * recovery rechecks current grants before touching the source again. */
export async function readAdvisoryReports(query:string,plan:ReturnType<typeof planPayrollReports>,token:string|null,signal:AbortSignal,onRetry?:(report:string)=>void){
 if(!plan||plan.unsupported)return [];
 const identity=requireSourceReportGrants(token,signal).catch(()=>null);
 return Promise.all(plan.reports.map(async report=>{
  const allowed=(grant:Awaited<ReturnType<typeof requireSourceReportGrants>>)=>grant.permissions.includes('*')||grant.permissions.includes(sourcePermissions[report]);
  const run=async(email:string)=>{
   const key=createHash('sha256').update(JSON.stringify([process.env.PAYROLL_BRIDGE_KEY,email,report,plan.from,plan.through,query])).digest('hex');
   return sharedSourceRead(key,signal,async readSignal=>{
    const selected=selectAdvisoryReport(query,await readLivePayroll(report,email,plan.from,plan.through,readSignal));
    if(JSON.stringify(selected).length>Math.floor(90000/plan.reports.length))throw Error('Report too large for a complete answer');
    return selected;
   });
  };
  try{
   const grant=await identity;if(!grant||!allowed(grant))throw Error('Source access denied');
   signal.throwIfAborted();let result;
   try{result=await run(grant.email);}
   catch(error){
    signal.throwIfAborted();
    if(error instanceof Error&&error.message==='Report too large for a complete answer')throw error;
    onRetry?.(report);
    await new Promise(r=>setTimeout(r,150+Math.floor(Math.random()*150)));
    signal.throwIfAborted();
    const current=await requireSourceReportGrants(token,signal);
    if(!allowed(current))throw Error('Source access denied');
    result=await run(current.email);
   }
   return {report,available:true,result};
  }catch(error){signal.throwIfAborted();console.warn('[source-read] report unavailable',report,error instanceof Error?error.name:'unknown');return {report,available:false,reason:'Unavailable, unsupported scope or permission denied. This is not zero.'};}
 }));
}
