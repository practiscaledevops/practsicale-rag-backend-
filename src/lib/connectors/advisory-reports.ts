import {PayrollReadFailure} from './payroll-read-recovery';
import {isSetterActivityRequest,scopeSetterReports} from './setter-activity';
import {createHash} from 'node:crypto';
import {inFlightRead} from './inflight-read';
import {sharedSourceRead} from './shared-source-read';
import {requireSourceReportGrants} from './source-access';
import {type LivePayrollReport,readLivePayroll,sourcePermissions,type planPayrollReports} from './payroll-live';
import {selectAdvisoryReport} from '@/lib/response-guidance';
/** Request-local grants only. An authorized source read can recover once;
 * recovery rechecks current grants before touching the source again. */
export async function readAdvisoryReports(query:string,plan:ReturnType<typeof planPayrollReports>,token:string|null,signal:AbortSignal,onRetry?:(report:string)=>void,onPerformanceGrant?:(email:string)=>LivePayrollReport|undefined){
 if(!plan||plan.unsupported)return [];
 const identity=requireSourceReportGrants(token,signal).catch(()=>null);
 const combinedActivityEvidence=isSetterActivityRequest(query)||(/\bdials?\b/i.test(query)&&/\bteams?\b/i.test(query));
 const reports=await Promise.all(plan.reports.map(async report=>{
  const allowed=(grant:Awaited<ReturnType<typeof requireSourceReportGrants>>)=>grant.permissions.includes('*')||grant.permissions.includes(sourcePermissions[report]);
  const run=async(email:string)=>{
   // Share the authorized aggregate only while it is in flight. Select named
   // teams per caller. A query requiring other records keeps the full path.
   const requestedDetails=query.replace(/\b(?:no|omit|without|exclude|avoid)\s+(?:client|prospect)\s+names?\b/gi,'');
   if(report==='performance'&&!combinedActivityEvidence&&/\bteam\s+(?!(?:using|show|performance|leader|with|and|on|in|by|for|based|from|is|has|of)\b)[a-z]/i.test(query)&&/\bshow[\s-]?(?:ups?|rate)\b/i.test(query)
      &&!/\b(?:setters?|consultants?|individuals?|all teams|company.wide|clients?|prospects?|dials?|appointments?|bookings?|booked|closings?)\b/i.test(requestedDetails)){
    const key=createHash('sha256').update(JSON.stringify(['team-metrics-v1',process.env.PAYROLL_BRIDGE_KEY,email,report,plan.from,plan.through])).digest('hex');
    const compact=await inFlightRead('report:'+key,signal,()=>sharedSourceRead(key,AbortSignal.timeout(25000),async readSignal=>{
     const raw=await readLivePayroll(report,email,plan.from,plan.through,readSignal);
     const data=raw.data as {teams?:unknown[];summary?:{absent_shows?:unknown}}|null;
     if(!Array.isArray(data?.teams))return null;
     const teams=data.teams.map(row=>{
      const t=row as Record<string,unknown>;
      return {key:t.key,label:t.label,showed:t.showed,happened:t.happened,show_rate:t.show_rate,closings:t.closings,usd_minor:t.usd_minor};
     });
     const metrics:LivePayrollReport={...raw,data:{teams,summary:{absent_shows:data.summary?.absent_shows??null}}};
     return JSON.stringify(metrics).length<=90000?metrics:null;
    }));
    if(compact){
     const selected=selectAdvisoryReport(query,compact);
     const projection=selected.data as {teams?:unknown;metric_definitions?:unknown};
     if(selected!==compact&&Array.isArray(projection?.teams)&&projection.metric_definitions&&JSON.stringify(selected).length<=Math.floor(90000/plan.reports.length))return selected;
    }
   }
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
   const previous=report==='performance'&&plan.reports.length===1?onPerformanceGrant?.(grant.email):undefined;
   try{result=previous??await run(grant.email);}
   catch(error){
    signal.throwIfAborted();
    if(error instanceof PayrollReadFailure||error instanceof Error&&error.message==='Report too large for a complete answer')throw error;
    onRetry?.(report);
    await new Promise(r=>setTimeout(r,150+Math.floor(Math.random()*150)));
    signal.throwIfAborted();
    const current=await requireSourceReportGrants(token,signal);
    if(!allowed(current))throw Error('Source access denied');
    if(report==='performance'&&plan.reports.length===1)onPerformanceGrant?.(current.email);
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
