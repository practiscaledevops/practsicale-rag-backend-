import {z} from 'zod';
import {routingIntentText} from '@/lib/routing-intent';
export type TeamMetric='show_rate'|'closings'|'revenue';
type Turn={role:string;content:string};
type Work={population:string;metrics:TeamMetric[];period:string|null};
export type SetterTeamResolution={query?:string;clarification?:{question:string;options:string[]}};
export type TeamSourceRow={report:string;available:boolean;reason?:string;result?:{from:string;through:string;fetched_at?:string;data?:unknown;[key:string]:unknown}};
const monthNames='January|February|March|April|May|June|July|August|September|October|November|December';
const labels:Record<TeamMetric,string>={show_rate:'show-up rate',closings:'recognized closings',revenue:'sales revenue (USD)'};
const metricOptions=['Show-up rate','Recognized closings','Sales revenue (USD)','[input] Other metric or full request'];
const periodOptions=['This month','Last month','Last 7 days','[input] Exact dates or month and year'];
const noSource=/\b(?:GHL|CRM|Call Scoring|Scoring app)\b/i;
const contentTask=/\b(?:write|rewrite|script|video|coach(?:ing)?|content|email|hooks?|thumbnail)\b/i;
const headcount=(q:string)=>/\bsetters?\b/i.test(q)&&/\b(?:how many|count|number|roster|list|names|current|active)\b/i.test(q)&&!/\b(?:closings?|sales|dials?|show[ -]?ups?|show[ -]?rate|calls?)\b/i.test(q);
const teamIntent=(q:string)=>/\bteams?\b/i.test(q)&&/\b(?:best|top|highest|leading|perform\w*|rank\w*|compare)\b/i.test(q);
const metrics=(q:string):TeamMetric[]=>{
 const out:TeamMetric[]=[];
 if(/\bshow[ -]?up\s+rate\b|\bshow[ -]?rate\b/i.test(q))out.push('show_rate');
 if(/\b(?:recognized\s+)?closings?\b|\bclosed\s+deals?\b/i.test(q))out.push('closings');
 if(/\b(?:sales\s+)?revenue\b|\b(?:sales|closed)\s+value\b/i.test(q))out.push('revenue');
 return out;
};
function reportingPeriod(q:string):string|null{
 const iso=q.match(/\b20\d{2}-\d{2}-\d{2}\b/g);
 if(iso?.length){if(iso.length>2||iso.some(d=>!Number.isFinite(Date.parse(d+'T00:00:00Z'))||new Date(d+'T00:00:00Z').toISOString().slice(0,10)!==d)||iso.length===2&&iso[0]>iso[1])return null;return iso.join(' through ');}
 const month=new RegExp('\\b('+monthNames+')\\s*(20\\d{2})\\b','i').exec(q);if(month)return month[1]+' '+month[2];
 const relative=/\b(this month|last month|this week|last week|today|yesterday)\b/i.exec(q);if(relative)return relative[1].toLowerCase();
 const days=/\b(?:last|past)\s*(\d+)\s*days?\b/i.exec(q);return days&&Number(days[1])>=1&&Number(days[1])<=366?'last '+Number(days[1])+' days':null;
}
function strictMetricOrPeriodFollowup(q:string){
 if(!metrics(q).length&&!reportingPeriod(q))return false;
 const remainder=q
  .replace(/\b20\d{2}-\d{2}-\d{2}\b/g,' ')
  .replace(new RegExp('\\b('+monthNames+')\\s*20\\d{2}\\b','gi'),' ')
  .replace(/\b(?:this month|last month|this week|last week|today|yesterday)\b/gi,' ')
  .replace(/\b(?:last|past)\s*\d+\s*days?\b/gi,' ')
  .replace(/\bshow[ -]?up\s+rate\b|\bshow[ -]?rate\b|\b(?:recognized\s+)?closings?\b|\bclosed\s+deals?\b|\b(?:sales\s+)?revenue\b|\b(?:sales|closed)\s+value\b/gi,' ')
  .replace(/\b(?:and|also|what|about|how|same|for|now|show|compare|in|from|through|to|until|please|USD)\b/gi,' ')
  .replace(/[\s?.!,()—–-]/g,'');
 return remainder.length===0;
}
const sanitizeAnswer=(q:string)=>q.trim().replace(/^(?:other|something else)\s*:\s*/i,'').trim();
function question(work:Work):SetterTeamResolution{
 return !work.metrics.length?{clarification:{question:'Which metric should I use to compare the appointment setters’ teams? This report supports show-up rate, recognized closings or sales revenue; other metrics need a separate source definition.',options:metricOptions}}:{clarification:{question:'Which reporting period should I use for the appointment setters’ teams by '+work.metrics.map(m=>labels[m]).join(' and ')+'?',options:periodOptions}};
}
function finished(work:Work):SetterTeamResolution{
 if(!work.metrics.length||!work.period)return question(work);
 return{query:'Compare Payroll appointment-setter teams by '+work.metrics.map(m=>labels[m]).join(' and ')+(/ through /.test(work.period)?' from ':' for ')+work.period+'. Population context: '+work.population+'. Rank current active Payroll team leaders using Payroll source-attributed team results for that period. This is not a consultant sales ranking or an overall team-quality score. Current team membership is separate from historical performance attribution.'};
}
/** Bounded option/Other replay. No assistant counts or factual claims enter scope. */
export function resolveSetterTeamRequest(query:string,turns:readonly Turn[]):SetterTeamResolution|null{
 const history=turns.slice(-81);if(history.at(-1)?.role==='user'&&history.at(-1)?.content===query)history.pop();
 const recent=history.slice(-80);let context:string|null=null,work:Work|null=null,pending:SetterTeamResolution['clarification']=undefined,matched=false,userCount=0;
 let start=0;for(let i=recent.length-1;i>=0;i--)if(recent[i].role==='user'&&++userCount===40){start=i;break;}
 const apply=(raw:string):SetterTeamResolution|null=>{
  const q=sanitizeAnswer(raw),positive=routingIntentText(q);
  // Explicit setter activity already has a complete dedicated source/report path.
  const activity=/\bsetters?\b/i.test(positive)&&/\b(?:dials?|dialing|dialling|connected|activity)\b/i.test(positive);
  if(activity||contentTask.test(positive)||noSource.test(positive)){context=null;work=null;pending=undefined;matched=false;return null;}
  if(matched&&work&&pending){
   const found=metrics(q),period=reportingPeriod(q);
   if(found.length)work.metrics=found;if(period)work.period=period;
   matched=false;
   // A button affordance or unsupported value remains a clarification, never a guessed metric/date.
   const result=finished(work);pending=result.clarification;return result;
  }
  if(work&&!pending&&work.metrics.length&&work.period&&strictMetricOrPeriodFollowup(q)){
   const found=metrics(q),period=reportingPeriod(q);if(found.length)work.metrics=found;if(period)work.period=period;
   const result=finished(work);pending=result.clarification;matched=false;return result;
  }
  if(headcount(positive)){context=/\bactive\b/i.test(positive)?'current active appointment setters':'appointment setters';work=null;pending=undefined;matched=false;return null;}
  if(teamIntent(positive)&&(context||/\bsetters?\b/i.test(positive))){
   context??=/\bactive\b/i.test(positive)?'current active appointment setters':'appointment setters';
   work={population:context,metrics:metrics(positive),period:reportingPeriod(positive)};
   const result=finished(work);pending=result.clarification;matched=false;return result;
  }
  context=null;work=null;pending=undefined;matched=false;return null;
 };
 for(const turn of recent.slice(start)){
  if(turn.role==='assistant'){
   const currentPending=pending as SetterTeamResolution['clarification'];
   matched=!!currentPending&&/^(?:Which metric should I use|Which reporting period should I use)/.test(turn.content.trim())&&turn.content.includes(currentPending.question);
  }else if(turn.role==='user')apply(turn.content);
 }
 return apply(query);
}
/** The compact source contract for this explicit report family. */
export function setterTeamReportPlan(query:string){
 if(!/\bPayroll appointment-setter teams\b/i.test(query))return null;
 const chosen=metrics(query),period=reportingPeriod(query);return chosen.length&&period?{reports:['performance','teams'] as const,metrics:chosen,period}:null;
}
export function projectSetterTeamSource<T extends {report:string;data?:unknown}>(query:string,source:T):T{
 if(!setterTeamReportPlan(query)||!source.data||typeof source.data!=='object')return source;
 const d=source.data as Record<string,unknown>;
 if(source.report==='performance')return{...source,data:{teams:d.teams,summary:d.summary}};
 if(source.report==='teams'&&Array.isArray(d.teams))return{...source,data:{teams:d.teams.map((t:any)=>({name:t.name,leader:t.leader?{employeeId:t.leader.employeeId,name:t.leader.name}:null})),basis:'Payroll teamsOverview: current active team leaders and their teams; membership is not historical attribution.'}};
 return source;
}
const count=z.number().int().safe().nonnegative();
const performance=z.object({teams:z.array(z.object({key:z.string(),label:z.string(),showed:count,happened:count,show_rate:z.number().min(0).max(1).nullable().optional(),closings:count,usd_minor:z.number().int().safe()})),summary:z.object({absent_shows:z.string().nullable().optional()}).passthrough()});
const roster=z.object({teams:z.array(z.object({name:z.string(),leader:z.object({employeeId:z.string(),name:z.string()}).nullable()}))});
const safe=(x:unknown)=>String(x??'Not supplied').replace(/[|<>\r\n]/g,' ');
const n=(v:number)=>v.toLocaleString('en-US'),usd=(v:number)=>'$'+(v/100).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
/** Source-backed ranking, not an inferred definition of "best". */
export function renderSetterTeamReport(query:string,rows:readonly TeamSourceRow[]):string|null{
 const plan=setterTeamReportPlan(query);if(!plan)return null;
 const perf=rows.find(r=>r.report==='performance'),teams=rows.find(r=>r.report==='teams');
 const p=performance.safeParse(perf?.available?perf.result?.data:null),t=roster.safeParse(teams?.available?teams.result?.data:null);
 if(!p.success||!t.success||!perf?.result||!teams?.result)return 'The team comparison needs complete authorized Payroll performance and current team-leader records. '+(!p.success?'Performance unavailable. ':'')+(!t.success?'Current team leaders unavailable. ':'')+'Unavailable does not mean zero; no winner was inferred.';
 if(perf.result.from!==teams.result.from||perf.result.through!==teams.result.through)return 'The supplied Payroll reports cover different periods. No team ranking was inferred.';
 const byLeader=new Map<string,{employeeId:string;name:string}[]>();
 for(const row of t.data.teams)if(row.leader&&!/^(?:no team|no setter|not attributed|unassigned|unknown)\b/i.test(row.name)){const matches=byLeader.get(row.leader.employeeId)??[];matches.push(row.leader);byLeader.set(row.leader.employeeId,matches);}
 const performanceKeyCounts=new Map<string,number>();for(const row of p.data.teams)performanceKeyCounts.set(row.key,(performanceKeyCounts.get(row.key)??0)+1);
 const comparable=p.data.teams.filter(row=>byLeader.get(row.key)?.length===1&&performanceKeyCounts.get(row.key)===1),excluded=p.data.teams.length-comparable.length;
 const out=['**Appointment-setter teams — '+safe(perf.result.from)+' through '+safe(perf.result.through)+'**'];
 for(const metric of plan.metrics){
  if(metric==='show_rate'&&p.data.summary.absent_shows){out.push('Show-up rate unavailable: '+safe(p.data.summary.absent_shows)+'. No rate winner was inferred.');continue;}
  const ranked=comparable.filter(r=>metric!=='show_rate'||r.happened>0&&r.show_rate!=null&&Math.abs(r.show_rate-r.showed/r.happened)<1e-9).sort((a,b)=>metric==='show_rate'?b.show_rate!-a.show_rate!:metric==='closings'?b.closings-a.closings:b.usd_minor-a.usd_minor);
  if(!ranked.length){out.push('No comparable current-leader teams have a verified '+labels[metric]+' for this period.');continue;}
  const value=(r:typeof ranked[number])=>metric==='show_rate'?r.show_rate!:metric==='closings'?r.closings:r.usd_minor;
  const format=(r:typeof ranked[number])=>metric==='show_rate'?(r.show_rate!*100).toFixed(1)+'% ('+n(r.showed)+'/'+n(r.happened)+')':metric==='revenue'?usd(r.usd_minor):n(r.closings);
  const leaders=ranked.filter(r=>value(r)===value(ranked[0]));
  out.push('**Leader'+(leaders.length>1?'s':'')+' by '+labels[metric]+': '+leaders.map(r=>safe(r.label)).join(', ')+' — '+format(leaders[0])+'.**');
  if(metric==='show_rate'){
   out.push('Rates are unadjusted. '+(new Set(ranked.map(r=>r.happened)).size>1?'Sample sizes differ; compare the displayed denominators.':'Compare the displayed sample sizes before interpreting rate differences.'));
   const one=leaders.filter(r=>r.happened===1);if(one.length)out.push(one.map(r=>safe(r.label)).join(', ')+' '+(one.length===1?'has':'have')+' only one elapsed meeting each. One observation cannot establish best overall team performance.');
  }
  out.push('| Team | Current leader | '+labels[metric]+' |\n| --- | --- | --- |\n'+ranked.map(r=>'| '+safe(r.label)+' | '+safe(byLeader.get(r.key)![0].name)+' | '+format(r)+' |').join('\n'));
 }
 if(plan.metrics.includes('show_rate'))out.push('Show-up rate = reviewed show-ups / elapsed meeting contacts. Zero-denominator or unavailable rates are excluded, not treated as 0%.');
 out.push('Comparison uses current active team leaders; period results retain Payroll’s recorded team attribution. It does not reconstruct the current setter roster historically or rank consultants. '+excluded+' unattributed, unmatched or ambiguous team rows excluded. Different metrics can produce different leaders.');
 out.push('Source: [Sales Payroll](https://salesops.practicescalingsystems.com/admin). Performance checked '+safe(perf.result.fetched_at)+'; current leaders checked '+safe(teams.result.fetched_at)+'.');
 return out.join('\n\n');
}

