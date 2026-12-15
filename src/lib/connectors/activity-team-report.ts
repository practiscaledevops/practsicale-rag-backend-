import {z} from 'zod';
import {isSetterActivityRequest} from './setter-activity';

export type ActivityTeamSourceRow={report:string;available:boolean;reason?:string;result?:{from:string;through:string;fetched_at?:string;data?:unknown;[key:string]:unknown}};
const count=z.number().int().safe().nonnegative();
const money=z.number().int().safe();
const activity=z.object({totals:z.object({dials:count,connected_calls:count}).optional(),source_user_count:count.optional(),setter_activity_available:z.boolean().optional(),setter_dials:count.nullable().optional(),verified_mapped_setter_dials:count.optional(),verified_mapped_setter_connected_calls:count.optional(),classified_setters:count.optional(),mapped_setters:count.optional(),unmapped_setters:count.optional(),current_team_activity:z.array(z.object({team:z.string(),dials:count,connected_calls:count,setters:count})).nullable().optional()});
const performance=z.object({summary:z.object({closings:count,usd_minor:money}),teams:z.array(z.object({label:z.string(),closings:count,usd_minor:money}))});
const cell=(x:unknown)=>String(x??'Not supplied').replace(/[|\r\n<>]/g,' ');
const n=(x:number)=>x.toLocaleString('en-US');
const usd=(x:number)=>'$'+(x/100).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
const table=(headers:string[],rows:unknown[][])=>'| '+headers.join(' | ')+' |\n| '+headers.map(()=>'---').join(' | ')+' |\n'+rows.map(r=>'| '+r.map(cell).join(' | ')+' |').join('\n');

/** Plain data reports only. Writing/coaching requests keep their normal writer. */
export function wantsActivityTeamReport(query:string):boolean {
 return /\bdials?\b/i.test(query)&&(/\bteams?\b/i.test(query)||/\bsetters?\b/i.test(query)&&/\bbest\b/i.test(query))
  &&!/\b(coach(?:ing)?|write|rewrit\w*|script|strategy|recommend\w*|improve\w*|why|analy[sz]\w*|message|content|video)\b/i.test(query);
}

/** All figures come from complete authorized source domains; no client rows or model judgments. */
export function renderActivityTeamReport(query:string,rows:readonly ActivityTeamSourceRow[]):string {
 const activityRow=rows.find(r=>r.report==='activity'),performanceRow=rows.find(r=>r.report==='performance');
 const a=activity.safeParse(activityRow?.available?activityRow.result?.data:null);
 const p=performance.safeParse(performanceRow?.available?performanceRow.result?.data:null);
 const periods=rows.filter(r=>r.available&&r.result).map(r=>r.result!.from+' through '+r.result!.through);
 const period=periods[0]??'Not available';
 const setter=isSetterActivityRequest(query),out=['**'+(setter?'Setter':'CRM')+' activity and team performance — '+cell(period)+'**'];
 if(a.success&&setter&&a.data.verified_mapped_setter_dials!=null&&a.data.verified_mapped_setter_connected_calls!=null){
  const d=a.data,complete=d.setter_activity_available===true&&d.setter_dials!=null;
  out.push('**'+n(complete?d.setter_dials!:d.verified_mapped_setter_dials!)+' '+(complete?'setter dials':'verified mapped-setter dials (subtotal only)')+' · '+n(d.verified_mapped_setter_connected_calls!)+' connected calls.** '+n(d.mapped_setters??0)+' of '+n(d.classified_setters??0)+' current Payroll setters have recorded CRM mappings.');
  if(!complete)out.push(n(d.unmapped_setters??0)+' setters are unlinked; a complete setter total is unavailable, not zero.');
  if(d.current_team_activity){
   const ranked=[...d.current_team_activity].sort((a,b)=>b.dials-a.dials||a.team.localeCompare(b.team));
   out.push('Current-membership dial grouping:\n'+table(['Team','Dials','Connected'],ranked.map(t=>[t.team,n(t.dials),n(t.connected_calls)])));
   const eligible=ranked.filter(t=>!/unassigned|ambiguous/i.test(t.team));
   if(eligible.length)out.push('Highest named-team dial volume: '+eligible.filter(t=>t.dials===eligible[0].dials).map(t=>cell(t.team)).join(', ')+' ('+n(eligible[0].dials)+').');
  }else out.push('Current-team dial grouping is unavailable; no individual ranking was substituted.');
  out.push('Setter roles and team memberships are current, not reconstructed at activity time. Synced activity does not establish a live CRM refresh.');
 }else if(a.success&&!setter&&a.data.totals){
  out.push('**'+n(a.data.totals.dials)+' all-CRM-user dials · '+n(a.data.totals.connected_calls)+' connected calls.**'+(a.data.source_user_count!=null?' '+n(a.data.source_user_count)+' activity users.':'')+' These are not setter-only totals.');
 }else out.push((setter?'Setter':'CRM')+' dial totals are unavailable from the current authorized activity evidence, not zero. This does not invalidate an earlier differently scoped source total.');
 if(p.success&&performanceRow?.result&&performanceRow.result.from+' through '+performanceRow.result.through===period){
  const d=p.data,ranked=[...d.teams].sort((a,b)=>b.closings-a.closings||b.usd_minor-a.usd_minor||a.label.localeCompare(b.label));
  out.push('Payroll source-attributed team results:\n'+table(['Team','Recognized closings','Sales value'],ranked.map(t=>[t.label,n(t.closings),usd(t.usd_minor)])));
  const named=ranked.filter(t=>!/^(?:no team|not attributed|no setter|unassigned|unattributed|unknown)\b/i.test(t.label));
  for(const [metric,label,format]of[['closings','closings',n],['usd_minor','sales value',usd]]as const){
   const max=Math.max(...named.map(t=>t[metric]));
   if(named.length)out.push('Leader'+(named.filter(t=>t[metric]===max).length>1?'s':'')+' by '+label+': '+named.filter(t=>t[metric]===max).map(t=>cell(t.label)).join(', ')+' ('+format(max)+').');
  }
  const total=ranked.reduce((s,t)=>({closings:s.closings+t.closings,value:s.value+t.usd_minor}),{closings:0,value:0});
  if(total.closings!==d.summary.closings||total.value!==d.summary.usd_minor)out.push('Displayed team attribution totals '+n(total.closings)+' closings / '+usd(total.value)+'; company summary is '+n(d.summary.closings)+' / '+usd(d.summary.usd_minor)+'. The source difference is unreconciled.');
  out.push('Team results use Payroll attribution, separately from current-membership dial grouping. These metrics do not establish overall team quality or a matched dial-to-close conversion cohort.');
 }else out.push('Payroll team performance is unavailable for the same period; no winner was inferred.');
 out.push('Source: [Sales Payroll](https://salesops.practicescalingsystems.com/admin). '+rows.filter(r=>r.available&&r.result).map(r=>cell(r.report)+': '+cell(r.result!.fetched_at)).join('; ')+'.');
 return out.join('\n\n');
}

