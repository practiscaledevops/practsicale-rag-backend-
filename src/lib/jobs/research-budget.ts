import {withRequestBudget,withTaskBudget} from '@/lib/request-budget';

/** Automatic research is admin-authorized, finite work, not unmetered work.
 * Every provider call still reserves in the durable usage ledger and observes
 * organization/provider limits. Only the artificial per-job slice is omitted.
 */
export function automaticResearch(params:Record<string,unknown>){return params.budgetMode==='automatic';}
export function researchBudget<T>(params:Record<string,unknown>,allocation:number,work:()=>T,queued=true):T{
 if(automaticResearch(params))return work();
 return (queued?withTaskBudget:withRequestBudget)(allocation,work);
}

type RecoverableCall={segments:{index:number;finding?:unknown;error?:string}[];attempted?:number[]};
/** A local reservation refusal happens before any provider request. It alone
 * is safe to retry automatically. Interrupted/unknown paid attempts stay put.
 */
export function recoverBudgetDeniedSegments<T extends RecoverableCall>(result:T):T{
 const denied=new Set(result.segments.filter(s=>!s.finding&&s.error==='Request model budget reached').map(s=>s.index));
 return {...result,segments:result.segments.filter(s=>!denied.has(s.index)),attempted:(result.attempted??[]).filter(i=>!denied.has(i))};
}
