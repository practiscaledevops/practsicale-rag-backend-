type Period={from:string;through:string};
type Report={report?:string;available?:boolean;result?:{report?:string;from?:string;through?:string;data?:{teams?:{label?:string;happened?:number}[];metric_definitions?:{happened?:unknown;show_rate?:unknown}}}};
/** Restore one omitted source qualifier before the full answer is verified.
 * This never changes counts, source scope, dates, bookings, or the user draft. */
export function clarifyPayrollMetricLabels(query:string,answer:string,reports:readonly unknown[],period:Period|null|undefined):{answer:string;clarifications:string[]} {
 const unchanged={answer,clarifications:[] as string[]};
 if(!period||!/\bshow[ -]?rates?\b/i.test(query)||/\b(?:ghl|crm)\b/i.test(query)||/\belapsed\s+meeting\s+contacts\b/i.test(answer))return unchanged;
 const rows=reports.filter((r):r is Report=>!!r&&typeof r==='object'&&(r as Report).report==='performance');
 if(rows.length!==1)return unchanged;
 const source=rows[0],result=source.result,data=result?.data,d=data?.metric_definitions;
 if(source.available!==true||result?.report!=='performance'||result.from!==period.from||result.through!==period.through||data?.teams?.length!==1||typeof d?.happened!=='string'||!/elapsed meeting contacts/i.test(d.happened)||typeof d.show_rate!=='string'||!/elapsed meeting contacts/i.test(d.show_rate))return unchanged;
 const team=data.teams[0],count=team.happened;
 if(!team.label||!query.toLowerCase().includes(team.label.toLowerCase())||typeof count!=='number'||!Number.isSafeInteger(count)||count<0)return unchanged;
 // Explicitly different team attribution must be repaired, not silently relabeled.
 const named=[...answer.matchAll(/\bTeam\s+([A-Z][A-Za-z'’-]*)/g)].map(m=>m[1].replace(/['’]s$/,''));
 if(named.some(n=>!/^(?:Lead|Leader|Leadership|Members)$/.test(n)&&!team.label!.toLowerCase().startsWith(('Team '+n).toLowerCase())))return unchanged;
 const digits=[String(count),count.toLocaleString('en-US')].filter((v,i,a)=>a.indexOf(v)===i).join('|');
 const pattern=new RegExp('(?<![\\d,.])('+digits+')(?![\\d,.])(\\s+)(meeting\\s+contacts)\\b','gi');
 let changed=false;
 const clarified=answer.replace(pattern,(match,number,space,label,offset)=>{
  const after=answer.slice(offset+match.length,offset+match.length+55);
  if(/^\s+(?:that\s+)?(?:(?:have|had|were)\s+)?(?:already\s+)?(?:elapsed|occurred|took place|taken place)\b/i.test(after))return match;
  changed=true;return number+space+'elapsed '+label;
 });
 return changed?{answer:clarified,clarifications:['Restored “elapsed” to the matching Payroll meeting-contact denominator using the current source definition; counts, dates and other wording were unchanged. The full clarified answer still requires factual verification.']}:unchanged;
}
