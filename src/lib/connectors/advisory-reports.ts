import {PayrollReadFailure} from './payroll-read-recovery';
import {isSetterActivityRequest,scopeSetterReports} from './setter-activity';
import {createHash} from 'node:crypto';
import {inFlightRead} from './inflight-read';
import {sharedSourceRead} from './shared-source-read';
import {requireSourceReportGrants} from './source-access';
import {readLivePayroll,sourcePermissions,type planPayrollReports} from './payroll-live';
import {selectAdvisoryReport} from '@/lib/response-guidance';
/** Request-local grants only. An authorized source read can recover once;
 * recovery rechecks current grants before touching the source again. */
export async function readAdvisoryReports(query:string,plan:ReturnType<typeof planPayrollReports>,token:string|null,signal:AbortSignal,onRetry?:(report:string)=>void){
 if(!plan||plan.unsupported)return [];
 const identity=requireSourceReportGrants(token,signal).catch(()=>null);
 const combinedActivityEvidence=isSetterActivityRequest(query)||(/\bdials?\b/i.test(query)&&/\bteams?\b/i.test(query));
 const reports=await Promise.all(plan.reports.map(async report=>{
  const allowed=(grant:Awaited<ReturnType<typeof requireSourceReportGrants>>)=>grant.permissions.includes('*')||grant.permissions.includes(sourcePermissions[report]);
  const run=async(email:string)=>{
   const key=createHash('sha256').update(JSON.stringify([process.env.PAYROLL_BRIDGE_KEY,email,report,plan.from,plan.through,query])).digest('hex');
   return inFlightRead('report:'+key,signal,()=>sharedSourceRead(key,AbortSignal.timeout(25000),async readSignal=>{
    const selected=selectAdvisoryReport(query,await readLivePayroll(report,email,plan.from,plan.through,readSignal));
    if(JSON.stringify(selected).length>(combinedActivityEvidence?90000:Math.floor(90000/plan.reports.length)))throw Error('Report too large for a complete answer');
    return selected;
   }));
  };
  try{
   const grant=await identity;if(!grant||!allowed(grant))throw Error('Source access denied');
   signal.throwIfAborted();let result;
   try{result=await run(grant.email);}
   catch(error){
    signal.throwIfAborted();
    if(error instanceof PayrollReadFailure||error instanceof Error&&error.message==='Report too large for a complete answer')throw error;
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
 const scoped=scopeSetterReports(query,reports);
 if(!combinedActivityEvidence)return scoped;
 // One combined allowance for complete domains, not an artificial quarter per report.
 let total=scoped.reduce((n,row)=>n+JSON.stringify(row).length,0);
 if(total<=90000)return scoped;
 const excluded=new Set<number>();
 for(const entry of scoped.map((row,index)=>({index,size:JSON.stringify(row).length,available:row.available})).filter(r=>r.available).sort((a,b)=>b.size-a.size)){
  if(total<=90000)break;excluded.add(entry.index);total-=entry.size;
 }
 return scoped.map((row,index)=>excluded.has(index)?{...row,available:false,result:undefined,reason:'Complete source reports exceed the combined answer evidence allowance. Narrow the request; no partial rows or zero totals were substituted.'}:row);
}
