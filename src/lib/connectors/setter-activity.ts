import {rosterStatusSelection,matchesRosterStatus} from './roster-status';
import {z} from 'zod';
export const isSetterActivityRequest=(query:string)=>/\bsetters?\b/i.test(query)&&/\b(dials?|dialing|dialling|connected|activity)\b/i.test(query);
const object=(x:unknown):Record<string,any>=>x&&typeof x==='object'&&!Array.isArray(x)?x as Record<string,any>:{};
/** Exact DTO contract verified against Payroll adfce7c activitySnapshotRange:
 * activity.people uses ghl_user_id, while people.id is a Payroll employee UUID. */
export function projectSetterSource<T extends {report:string;data?:unknown}>(query:string,source:T):T{
 if(!isSetterActivityRequest(query)&&!(/\bdials?\b/i.test(query)&&/\bteams?\b/i.test(query)))return source;
 const d=object(source.data);
 if(source.report==='people'&&Array.isArray(d.people))return {...source,data:{role_basis:d.role_basis,identity_basis:d.identity_basis,people:d.people.map((p:any)=>({id:p.id,name:p.name,role:p.role,sales_role:p.sales_role,status:p.status,role_conflict:p.role_conflict,ghl_user_id:p.ghl_user_id}))}};
 if(source.report==='teams'&&Array.isArray(d.teams))return {...source,data:{teams:d.teams.map((t:any)=>({name:t.name,members:Array.isArray(t.members)?t.members.map((m:any)=>({employeeId:m.employeeId})):[]})),assignment_basis:'Current team membership, not historical activity-time attribution'}};
 if(source.report==='performance')return {...source,data:{summary:d.summary,teams:d.teams,setters:d.setters,metric_basis:'Payroll source-attributed team and setter performance. Sales-entry rows and recognized closing counts remain separate; client-level rows are omitted.'}};
 if(source.report==='activity')return {...source,data:{from:d.from,to:d.to,fetched_at:d.fetched_at,people:Array.isArray(d.people)?d.people.map((p:any)=>({ghl_user_id:p.ghl_user_id,dials:p.dials,connected_calls:p.connected_calls})):null,source_user_count:Array.isArray(d.people)?d.people.length:null,totals:isSetterActivityRequest(query)?undefined:d.totals,population:'Synced CRM activity users; not all users are Payroll setters'}};
 return source;
}
type Row={report:string;available:boolean;result?:{report:string;from:string;through:string;data?:unknown;[k:string]:unknown};[k:string]:unknown};
const person=z.object({id:z.string(),name:z.string().nullable().optional(),role:z.string().nullable().optional(),sales_role:z.string().nullable().optional(),status:z.string(),role_conflict:z.union([z.string(),z.boolean()]).nullable().optional(),ghl_user_id:z.string().nullable().optional()});
const people=z.object({people:z.array(person)});
const activity=z.object({from:z.string(),to:z.string(),people:z.array(z.object({ghl_user_id:z.string().min(1),dials:z.number().int().nonnegative(),connected_calls:z.number().int().nonnegative()}))});
const teams=z.object({teams:z.array(z.object({name:z.string(),members:z.array(z.object({employeeId:z.string()}))}))});
const qualification='Current Payroll sales-role classification and recorded employee-to-CRM IDs; not a reconstruction of historical roles. Synced CRM activity is separate from Payroll-recognized sales. Current-team membership is not historical attribution.';
export function scopeSetterReports<T extends Row>(query:string,rows:T[]):T[]{
 if(!isSetterActivityRequest(query))return rows;
 const a=rows.find(r=>r.report==='activity'),p=rows.find(r=>r.report==='people'),t=rows.find(r=>r.report==='teams');
 if(!a?.available||!a.result)return rows;
 const ar=activity.safeParse(a.result.data),pr=people.safeParse(p?.available?p.result?.data:null),tr=teams.safeParse(t?.available?t.result?.data:null);
 let data:Record<string,unknown>;
 const fail=(reason:string)=>({population:'Payroll setters only',setter_activity_available:false,setter_dials:null,reason,prior_fact_qualification:'This does not disprove an earlier sourced all-CRM-user total. That total cannot be relabelled as setter activity.',qualification});
 if(!ar.success||!pr.success)data=fail('Current source activity schema or authorized Payroll roster is unavailable; no setter total was inferred.');
 else if(ar.data.from!==a.result.from||ar.data.to!==a.result.through)data=fail('CRM activity window differs from the requested report period.');
 else{
  const roster=pr.data.people,linked=roster.filter(p=>p.ghl_user_id),activityRows=ar.data.people;
  const duplicatePeople=new Set(roster.map(p=>p.id)).size!==roster.length;
  const duplicateMapping=new Set(linked.map(p=>p.ghl_user_id)).size!==linked.length;
  const duplicateActivity=new Set(activityRows.map(p=>p.ghl_user_id)).size!==activityRows.length;
  const conflictingRoles=roster.some(p=>p.sales_role!=null&&p.role!=null&&p.sales_role!==p.role);
  if(duplicatePeople||duplicateMapping||duplicateActivity||conflictingRoles)data=fail('Payroll/CRM identities or sales-role classifications are ambiguous. No duplicate activity was added.');
  else{
   const status=rosterStatusSelection(query,'all');
   const setters=roster.filter(p=>(p.sales_role??p.role)==='setter'&&matchesRosterStatus(p.status,status));
   const mapped=setters.filter(p=>!!p.ghl_user_id),unmapped=setters.filter(p=>!p.ghl_user_id),byCrm=new Map(activityRows.map(p=>[p.ghl_user_id,p]));
   const details=mapped.map(p=>({employee_id:p.id,name:p.name??'Not recorded',ghl_user_id:p.ghl_user_id!,dials:byCrm.get(p.ghl_user_id!)?.dials??0,connected_calls:byCrm.get(p.ghl_user_id!)?.connected_calls??0}));
   const subtotal=details.reduce((n,p)=>n+p.dials,0),connected=details.reduce((n,p)=>n+p.connected_calls,0);
   const teamRows=new Map<string,{team:string;dials:number;connected_calls:number;setters:number}>();
   if(tr.success)for(const d of details){
    const memberships=tr.data.teams.filter(t=>t.members.some(m=>m.employeeId===d.employee_id)),label=memberships.length===1?memberships[0].name:'Unassigned or ambiguous current team';
    const bucket=teamRows.get(label)??{team:label,dials:0,connected_calls:0,setters:0};bucket.dials+=d.dials;bucket.connected_calls+=d.connected_calls;bucket.setters++;teamRows.set(label,bucket);
   }
   const setterCrm=new Set(mapped.map(p=>p.ghl_user_id)),ranked=[...teamRows.values()].sort((a,b)=>b.dials-a.dials||a.team.localeCompare(b.team));
   data={population:'Current Payroll setter sales roles'+(status==='all'?', all supplied statuses':', '+status+' only'),setter_activity_available:unmapped.length===0,setter_dials:unmapped.length?null:subtotal,verified_mapped_setter_dials:subtotal,verified_mapped_setter_connected_calls:connected,classified_setters:setters.length,source_role_conflict_setters:setters.filter(p=>!!p.role_conflict).length,mapped_setters:mapped.length,unmapped_setters:unmapped.length,unmapped_setter_names:unmapped.map(p=>p.name??'Not recorded'),excluded_nonsetter_or_unmatched_crm_rows:activityRows.filter(p=>!setterCrm.has(p.ghl_user_id)).length,setter_activity:details,current_team_activity:tr.success?ranked:null,team_activity_basis:'Mapped setter activity grouped by current team membership only; not historical activity-time attribution or overall team quality. Payroll source-attributed team closings/revenue are a separate report.',coverage:unmapped.length?'Mapped subtotal only; unlinked setters prevent a complete setter total. Do not call the subtotal the full total.':'All current classified setters have recorded CRM mappings. Missing activity rows mean zero tracked dials in the complete supplied CRM window; no live refresh is implied.',qualification};
  }
 }
 return rows.map(r=>r===a?{...r,result:{...a.result!,data}}:r) as T[];
}

