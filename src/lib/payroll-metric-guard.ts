/** Protect known live Payroll metric semantics even when two counts coincide.
 * This is a narrow rejection guard, never certification of the rest of a draft. */
export function payrollMetricIssues(query:string,answer:string,reports:readonly unknown[]):string[] {
 if(!/\bshow[ -]?rates?\b/i.test(query))return [];
 const defined=reports.some(row=>{
  if(!row||typeof row!=='object')return false;
  const report=row as {available?:boolean;report?:string;result?:{report?:string;data?:{metric_definitions?:{happened?:unknown;show_rate?:unknown}}}};
  const definitions=report.result?.data?.metric_definitions;
  return report.available===true&&report.report==='performance'&&report.result?.report==='performance'&&
   typeof definitions?.happened==='string'&&/elapsed meeting contacts/i.test(definitions.happened)&&
   typeof definitions.show_rate==='string'&&/elapsed meeting contacts/i.test(definitions.show_rate);
 });
 if(!defined)return [];
 const text=answer.replace(/[*_`]/g,'').replace(/\[[^\]\n]+\]/g,'');
 const booked='(?:(?:all\\s+)?(?:booked|scheduled)\\s+(?:meetings?|appointments?|calls?|contacts?)|bookings?)';
 const count='(?:[\\d,.]+\\s+)?';
 const patterns=[
  new RegExp('(?:out\\s+of|divided\\s+by|/|denominator\\s*(?:is|:|=)?)\\s*(?:the\\s+)?'+count+booked,'gi'),
  new RegExp(booked+'\\s+(?:is|are|as|used\\s+as|for)\\s+(?:the\\s+)?(?:show[ -]?rate\\s+)?denominator','gi'),
 ];
 for(const pattern of patterns)for(const match of text.matchAll(pattern)){
  const before=text.slice(Math.max(0,match.index!-100),match.index);
  // Another source can define its own measure. Leave ambiguous cross-source
  // claims to the full verifier rather than applying Payroll's definition to GHL.
  if(/\b(?:ghl|crm)\b/i.test(query)){
   const prefix=text.slice(Math.max(0,match.index!-240),match.index);
   const labels=[...prefix.matchAll(/\b(payroll|ghl|crm)\b/gi)];
   if(labels.at(-1)?.[1].toLowerCase()!=='payroll')continue;
  }
  if(/(?:not|never|incorrect|wrong|rather than|instead of)\b[^.;!?\n]{0,55}$/i.test(before))continue;
  return ['The answer labels booked or scheduled meetings as the show-rate denominator. Payroll defines show rate as reviewed show-ups divided by elapsed meeting contacts; equal booking and elapsed counts do not make their definitions interchangeable. Correct this factual label using the current report.'];
 }
 return [];
}
