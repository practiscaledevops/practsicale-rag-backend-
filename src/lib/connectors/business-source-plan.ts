import {routingIntentText} from '@/lib/routing-intent';
export type BusinessSource = 'payroll' | 'call-scoring' | 'crm';
/** Positive source intent only, NOT authorization. Execution retains current
 * key, selected knowledge scope and per-source RBAC checks. */
export function planBusinessSources(query:string):{sources:BusinessSource[];kind:'automatic'|'single'|'multiple';payrollScoring:boolean}{
 const q=(routingIntentText(query).split('Follow-up requested:').at(-1)??routingIntentText(query)).split('Source requested:').at(-1)!;
 const sources:BusinessSource[]=[];
 if(/\b(?:sales\s*payroll|payroll)\b/i.test(q))sources.push('payroll');
 if(/\b(?:call[ -]scoring(?: app)?|scoring app)\b/i.test(q)||sources.includes('payroll')&&/\bscoring\b/i.test(q))sources.push('call-scoring');
 if(/\b(?:ghl|crm|go[ -]?high[ -]?level)\b/i.test(q))sources.push('crm');
 return {sources,kind:sources.length>1?'multiple':sources.length?'single':'automatic',payrollScoring:sources.includes('payroll')&&sources.includes('call-scoring')};
}
