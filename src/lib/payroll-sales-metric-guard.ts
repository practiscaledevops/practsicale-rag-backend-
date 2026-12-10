import {z} from 'zod';
const selected=z.object({scope_person:z.string().min(1),sales:z.array(z.object({owner:z.string(),ticket:z.enum(['high_ticket','low_ticket']),usd_minor:z.number().int().safe().nonnegative()}))});
/** Exact arithmetic over complete person-selected evidence, never an expected-number allowlist. */
export function selectedPayrollSalesTotals(data:unknown){
 const parsed=selected.safeParse(data);if(!parsed.success)return null;
 const {scope_person,sales}=parsed.data;if(!sales.length||sales.some(r=>r.owner!==scope_person))return null;
 const sum=(ticket?:string)=>sales.filter(r=>!ticket||r.ticket===ticket).reduce((n,r)=>n+r.usd_minor,0);
 const total=sum(),high=sum('high_ticket'),low=sum('low_ticket');if(![total,high,low].every(Number.isSafeInteger))return null;
 return {person:scope_person,rows:sales.length,high_ticket_rows:sales.filter(r=>r.ticket==='high_ticket').length,low_ticket_rows:sales.filter(r=>r.ticket==='low_ticket').length,total_minor:total,high_ticket_minor:high,low_ticket_minor:low};
}
function currencyMinor(raw:string){
 let s=raw.replace(/\s/g,'');const comma=s.lastIndexOf(','),dot=s.lastIndexOf('.');
 if(comma>=0&&dot>=0)s=comma>dot?s.replace(/\./g,'').replace(',','.'):s.replace(/,/g,'');
 else if(comma>=0)s=/,\d{1,2}$/.test(s)?s.replace(',','.'):s.replace(/,/g,'');
 else if(dot>=0&&/^\d{1,3}(?:\.\d{3})+$/.test(s))s=s.replace(/\./g,'');
 const amount=Number(s);return Number.isFinite(amount)?Math.round(amount*100):null;
}
/** Reject only explicit USD ticket/detail totals in an unambiguous current Payroll cohort.
 * This is additional to (and cannot replace) independent semantic verification. */
export function payrollSalesMetricIssues(query:string,answer:string,reports:readonly unknown[]):string[]{
 if(/\b(?:ghl|crm|compare\s+people|different\s+(?:period|month))\b/i.test(query))return [];
 const candidates=reports.flatMap(row=>{
  const r=row as {available?:boolean;report?:string;result?:{report?:string;from?:string;through?:string;data?:unknown}};
  if(r?.available!==true||r.report!=='performance'||r.result?.report!=='performance'||!/^\d{4}-\d{2}-\d{2}$/.test(r.result.from??'')||!/^\d{4}-\d{2}-\d{2}$/.test(r.result.through??''))return [];
  const totals=selectedPayrollSalesTotals(r.result.data);return totals?[{...totals,from:r.result.from,through:r.result.through}]:[];
 });
 if(candidates.length!==1)return [];
 const totals=candidates[0],issues:string[]=[];
 const clean=answer.replace(/[*_`]/g,'').replace(/\[[^\]\n]+\]/g,'');
 const segmenter=new Intl.Segmenter('en',{granularity:'sentence'});
 for(const line of clean.split(/\n|[;!?]/).flatMap(line=>Array.from(segmenter.segment(line),s=>s.segment))){
  // Suggestions, averages, historic comparisons and explicit rejected values are not total assertions.
  if(/\b(?:difference|exceeds?|gap|higher|lower|increase|decrease|commissions?|salary|payslip|earnings?|averages?|avg|per[ -](?:row|entry|sale|deal)|previous|prior|last month|hypothetical|target|propos\w*|not|incorrect|wrong|instead of|rather than|would|could|might)\b/i.test(line))continue;
  // A ticket label alone does not assert its entire cohort revenue: it may be
  // an individual zero-valued entry or an average column under a table heading.
  if(!/\b(?:revenues?|totals?|sums?)\b/i.test(line))continue;
  if(/\b(?:one|single|individual|each|an?)\s+(?:(?:HT|LT|high[ -]ticket|low[ -]ticket)\s+)?(?:entry|row|sale|deal)\b|\b(?:HT|LT|high[ -]ticket|low[ -]ticket)\s+(?:entry|row|sale|deal)\b/i.test(line))continue;
  const labels=[...line.matchAll(/\b(?:high[ -]ticket|low[ -]ticket|HT|LT|detailed?(?:[ -]row)?(?: revenue| sales)?(?: sum| total)?|sales[ -]row(?: revenue| sum| total)?)\b/gi)];
  for(let i=0;i<labels.length;i++){
   const label=labels[i][0],part=line.slice(labels[i].index!+label.length,labels[i+1]?.index??line.length);
   const amounts=[...part.matchAll(/(?:US\$|USD\s*|\$)\s*(\d[\d,.]*(?:\s\d{3})*(?:[.,]\d{1,2})?)/gi)];
   if(amounts.length!==1)continue;
   const actual=currencyMinor(amounts[0][1]),expected=/^(?:high|HT)/i.test(label)?totals.high_ticket_minor:/^(?:low|LT)/i.test(label)?totals.low_ticket_minor:totals.total_minor;
   if(actual!==null&&actual!==expected)issues.push('Current Payroll '+totals.person+' '+(totals.from??'')+' to '+(totals.through??'')+' complete sales rows establish '+label+' total USD '+(expected/100).toFixed(2)+', not '+amounts[0][0]+'. Recompute this row sum from supplied integer usd_minor amounts. Keep reported closing aggregates and row-count reconciliation separate. Matched assertion: '+JSON.stringify(line.trim()));
  }
 }
 return issues;
}
