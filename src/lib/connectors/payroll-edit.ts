import {createCipheriv,createDecipheriv,createHash,randomBytes} from 'node:crypto';
import {todayIn} from '@/lib/timezone';
import type {LivePayrollReport,planPayrollReports} from './payroll-live';

type Binding = {
  org:string; keyId:string; thread:string; token:string; email:string;
  answer:string; scope:unknown; zone:string;
};
type Plan=ReturnType<typeof planPayrollReports>;

// Reuse only a historical show-rate aggregate for a rewrite that explicitly
// keeps the figures. The connector still obtains current grants first.
function boundKey(b:Binding){
  const key=process.env.PAYROLL_BRIDGE_KEY;
  if(!key||!b.thread||!b.token||!b.email||!b.answer.trim())return null;
  return createHash('sha256').update(JSON.stringify([
    'historical-show-edit-1',key,b.org,b.keyId,b.thread,b.token,b.email,b.answer.trim(),b.scope,b.zone
  ])).digest();
}
function eligible(report:LivePayrollReport,b:Binding){
  const age=Date.now()-Date.parse(report.fetched_at);
  return report.source==='Sales Payroll' && report.complete===true && report.report==='performance'
    && age>=0 && age<15*60_000 && report.through<todayIn(b.zone);
}
export function sealShowRate(report:LivePayrollReport,b:Binding){
  const key=boundKey(b);
  if(!key||!eligible(report,b))return;
  const data=report.data as Record<string,unknown>|null;
  if(!data?.metric_definitions || !Array.isArray(data.teams) || data.teams.length!==1)return;
  const team=data.teams[0];
  if(!team||typeof team.label!=='string'||!team.label.trim()||!b.answer.toLowerCase().includes(team.label.toLowerCase())
    ||!Number.isSafeInteger(team.showed)||!Number.isSafeInteger(team.happened)||team.happened<=0)return;
  if(!/\bshow[\s-]?ups?\b/i.test(b.answer)||!/\belapsed\b/i.test(b.answer))return;
  const snapshot={...report,data:{teams:[{label:team.label,showed:team.showed,happened:team.happened,show_rate:team.show_rate}],
    metric_definitions:data.metric_definitions,company_outcome_warning:data.company_outcome_warning,
    evidence_selection:'One previously verified team show rate. No booking rows, closings, individual data or causes are supplied.'}};
  const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv);
  const encrypted=Buffer.concat([cipher.update(JSON.stringify(snapshot)),cipher.final()]);
  const receipt=Buffer.concat([iv,cipher.getAuthTag(),encrypted]).toString('base64url');
  return receipt.length<=5000?receipt:undefined;
}
export function previousShowRate(receipt:string,b:Binding,plan:Plan,request:string,query:string){
  const key=boundKey(b);
  if(!key||!plan||plan.unsupported||plan.reports.length!==1||plan.reports[0]!=='performance'||receipt.length>5000)return;
  if(!/^(?:please\s+)?(?:turn|rewrite|rephrase|shorten|convert|make|polish|put|adapt|format|translate)\s+(?:it|that|this|the (?:same|above|previous|last))\b/i.test(request.trim())||
     !/\b(?:same|original|unchanged|previous|those|these)\b[^.?!]{0,55}\b(?:counts?|figures?|numbers?|percentage|metrics?|stats|data|show rate)\b/i.test(request)||
     /\b(?:today|yesterday|now|new|current|refresh|live|updated?|recheck|verify|latest|compare|other|different|another|all|add|include|also|lookup|find|pull|fetch|appointments?|closings?|commissions?|salar(?:y|ies)|sales|revenue|bookings?|setters?|dials?|consultants?|team\s+(?!leader\b|lead\b|manager\b)|teams|crm|ghl|calls?)\b/i.test(request.replace(/\bteam\s+(leader|lead|manager)\b/gi,'leader')))return;
  try{
    const bytes=Buffer.from(receipt,'base64url');
    if(bytes.toString('base64url')!==receipt)return;
    const decipher=createDecipheriv('aes-256-gcm',key,bytes.subarray(0,12));
    decipher.setAuthTag(bytes.subarray(12,28));
    const source=JSON.parse(Buffer.concat([decipher.update(bytes.subarray(28)),decipher.final()]).toString()) as LivePayrollReport;
    const {teams}=source.data as {teams:{label:string}[]};
    if(!eligible(source,b)||source.from!==plan.from||source.through!==plan.through||!query.toLowerCase().includes(teams[0].label.toLowerCase()))return;
    return source;
  }catch{return;}
}
