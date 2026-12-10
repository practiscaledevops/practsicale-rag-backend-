import {payrollSalesMetricIssues} from './payroll-sales-metric-guard';
/** Narrow rejection checks for definitions established by live Payroll data.
 * Passing these checks never certifies the rest of a generated answer. */
export function payrollMetricIssues(query:string,answer:string,reports:readonly unknown[]):string[] {
 const salesIssues=payrollSalesMetricIssues(query,answer,reports);if(salesIssues.length)return salesIssues;
 if(!/\bshow[ -]?rates?\b/i.test(query))return [];
 type Performance={available?:boolean;report?:string;result?:{report?:string;data?:{metric_definitions?:Record<string,unknown>;teams?:Record<string,unknown>[]}}};
 const sources=reports.filter((row):row is Performance=>!!row&&typeof row==='object').filter(row=>{
  const d=row.result?.data?.metric_definitions;
  return row.available===true&&row.report==='performance'&&row.result?.report==='performance'&&
   typeof d?.happened==='string'&&/elapsed meeting contacts/i.test(d.happened)&&
   typeof d.show_rate==='string'&&/elapsed meeting contacts/i.test(d.show_rate);
 });
 if(!sources.length)return [];
 // Normalize negation only in the analysis copy; never rewrite the user's answer.
 const text=answer.replace(/[*_`]/g,'').replace(/\[[^\]\n]+\]/g,'')
  .replace(/\b(are|is|were|was|do|does|did|could|would|should|must|has|have|had)n['’]t\b/gi,'$1 not')
  .replace(/\bcan['’]t\b/gi,'cannot').replace(/\bwon['’]t\b/gi,'will not');
 const isPayroll=(index:number)=>{
  if(!/\b(?:ghl|crm)\b/i.test(query))return true;
  const labels=[...text.slice(Math.max(0,index-240),index).matchAll(/\b(payroll|ghl|crm)\b/gi)];
  return labels.at(-1)?.[1].toLowerCase()==='payroll';
 };
 // Only a single source-selected team establishes this complement unambiguously.
 // A separately reported confirmed count can establish its own classification.
 for(const source of sources){
  const data=source.result!.data!,definitions=data.metric_definitions!;
  if(typeof definitions.not_marked_as_show!=='string'||!/not (?:a )?confirmed no[ -]?show/i.test(definitions.not_marked_as_show)||data.teams?.length!==1)continue;
  const team=data.teams[0],h=team.happened,s=team.showed;
  if(typeof h!=='number'||typeof s!=='number'||!Number.isSafeInteger(h)||!Number.isSafeInteger(s)||s<0||h<s)continue;
  const complement=h-s;
  const confirmed=team.confirmed_no_shows===complement||team.confirmed_no_show_count===complement||team.reviewed_no_shows===complement;
  const unresolved=team.unresolved_count===complement||team.unresolved_outcomes===complement;
  const assertions=/(?:\b(\d[\d,]*)\b[^.;!?\n\d]{0,85}\b(unresolved|(?:confirmed\s+)?no[ -]?shows?)\b)|(?:\b(unresolved(?:\s+outcomes?)?|(?:confirmed\s+)?no[ -]?shows?)\s*[:=]\s*(\d[\d,]*)\b)/gi;
  for(const match of text.matchAll(assertions)){
   const count=Number((match[1]??match[4]).replace(/,/g,''));
   if(count!==complement||!isPayroll(match.index!))continue;
   const label=(match[2]??match[3]).toLowerCase();
   if(label.startsWith('unresolved')?unresolved:confirmed)continue;
   const claim=match[0];
   const prefix=text.slice(Math.max(0,match.index!-70),match.index);
   const suffix=text.slice(match.index!+claim.length,match.index!+claim.length+55);
   // Explicit uncertainty and corrections are not positive classifications.
   if(/\b(?:may|might|could|possibly|some|includes?|including|not|never|unknown|unclassified|incorrect|wrong|cannot)\b|n['’]t\b/i.test(claim)||/(?:not|never|incorrect|wrong|rather than|instead of|cannot|n['’]t)\b[^.;!?\n]{0,55}$/i.test(prefix)||/^\s*(?:(?:is|are|was|were)\s+)?(?:not|unknown|unconfirmed)\b|^\s*(?:isn|aren|wasn|weren)['’]t\b/i.test(suffix))continue;
   return ['The answer classifies the entire '+complement+'-contact difference as '+label+'. Matched phrase: '+JSON.stringify(claim)+'. Payroll establishes only elapsed meeting contacts minus reviewed show-ups; its definition says this complement is not a confirmed no-show count and may include unresolved or unfiled outcomes. Keep that qualification; do not classify every remaining contact without a separate source count.'];
  }
 }
 const booked='(?:(?:all\\s+)?(?:booked|scheduled)\\s+(?:meetings?|appointments?|calls?|contacts?)|bookings?)';
 const count='(?:[\\d,.]+\\s+)?';
 const patterns=[
  new RegExp('(?:out\\s+of|divided\\s+by|/|denominator\\s*(?:is|:|=)?)\\s*(?:the\\s+)?'+count+booked,'gi'),
  new RegExp(booked+'\\s+(?:is|are|as|used\\s+as|for)\\s+(?:the\\s+)?(?:show[ -]?rate\\s+)?denominator','gi'),
 ];
 for(const pattern of patterns)for(const match of text.matchAll(pattern)){
  if(!isPayroll(match.index!))continue;
  const before=text.slice(Math.max(0,match.index!-100),match.index);
  if(/(?:not|never|incorrect|wrong|rather than|instead of)\b[^.;!?\n]{0,55}$/i.test(before))continue;
  return ['The answer labels booked or scheduled meetings as the show-rate denominator. Payroll defines show rate as reviewed show-ups divided by elapsed meeting contacts; equal booking and elapsed counts do not make their definitions interchangeable. Correct this factual label using the current report.'];
 }
 return [];
}
