import {createHash} from 'node:crypto';
import {sharedSourceRead} from './shared-source-read';
import {requireSourceReportGrants} from './source-access';
import {readLivePayroll, sourcePermissions, type planPayrollReports} from './payroll-live';
import {selectAdvisoryReport} from '@/lib/response-guidance';
/** Request-local identity only. Every source report still checks its live permissions. No cross-request cache. */
export async function readAdvisoryReports(query:string,plan:ReturnType<typeof planPayrollReports>,token:string|null,signal:AbortSignal){
 if(!plan||plan.unsupported)return [];
 const identity=requireSourceReportGrants(token,signal).catch(()=>null);
 return Promise.all(plan.reports.map(async report=>{
  try{
   const grant=await identity;if(!grant)throw new Error('Source identity unavailable');const email=grant.email;
   signal.throwIfAborted();
   // This request's current grant is checked separately for every domain.
   if(!grant.permissions.includes('*')&&!grant.permissions.includes(sourcePermissions[report]))throw Error('Source access denied');
   const key=createHash('sha256').update(JSON.stringify([process.env.PAYROLL_BRIDGE_KEY,email,report,plan.from,plan.through,query])).digest('hex');
   const result=await sharedSourceRead(key,signal,async readSignal=>{
    const selected=selectAdvisoryReport(query,await readLivePayroll(report,email,plan.from,plan.through,readSignal));
    if(JSON.stringify(selected).length>Math.floor(90000/plan.reports.length))throw Error('Report too large for a complete answer');
    return selected;
   });
   return {report,available:true,result};
  }catch(error){signal.throwIfAborted();console.warn('[source-read] report unavailable',report,error instanceof Error?error.name:'unknown');return {report,available:false,reason:'Unavailable, unsupported scope or permission denied. This is not zero.'};}
 }));
}
