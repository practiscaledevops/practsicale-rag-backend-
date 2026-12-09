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

export type SegmentRecovery={segmentAttempts?:Record<string,number>;failureHistory?:{index:number;attempt:number;error:string;unknownPaidOutcome:boolean}[]};
/** Automatic work may spend on at most three attempts per failed segment.
 * Prior reservations are never cleared; successful segments are never rerun.
 */
export function recoverableSegmentError(error:string){return /^Unsupported extraction|^Segment provider or evidence validation failed|^Literal source evidence could not|^Interrupted paid attempt|^Model budget service unavailable|^Request model budget reached/.test(error);}
export function segmentHasRecovery(result:{segments:{index:number;finding?:unknown;error?:string}[]}&SegmentRecovery){return result.segments.some(s=>!s.finding&&!!s.error&&recoverableSegmentError(s.error)&&(result.segmentAttempts?.[s.index]??1)<3);}
