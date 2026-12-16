import {routingIntentText} from '@/lib/routing-intent';
export function isSelectedPayrollCoverage(query:string){
 const q=routingIntentText(query);
 return /\b(?:these|those|same|selected)\s+(?:same\s+)?calls\b/i.test(q)&&/\b(?:sales\s*payroll|payroll)\b/i.test(q)
  &&/\b(?:transcripts?|coverage|present|exist|stored|available|in payroll)\b/i.test(q)
  &&!/\b(?:instead|replace|switch|refresh|reselect|latest|new|write|generate|create|salary|earnings?|commissions?|revenue|sales value|ghl|crm)\b/i.test(q);
}
