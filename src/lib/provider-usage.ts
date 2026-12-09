import {criticalDatabaseCall} from '@/lib/critical-database';
import {waitUntil} from '@vercel/functions';
import {reserveRequestCost,hasRequestBudget} from '@/lib/request-budget';
import { randomUUID } from "node:crypto";
import { costUsd, PRICING } from "@/lib/pricing";
import { supabaseAdmin } from "@/lib/supabase";

export async function reserveUsage(provider: string, model: string, inputBound: number, outputBound: number, caller?:AbortSignal) {
  if (process.env.NODE_ENV === "test" && !process.env.TEST_PROVIDER_LEDGER) return async (_input: number, _output: number) => {};
  const raw = process.env.BRAIN_DAILY_MODEL_BUDGET_USD;
  const cap = raw === undefined ? null : Number(raw);
  if (cap !== null && (!raw?.trim() || !Number.isFinite(cap) || cap < 0)) throw new Error("Invalid model budget");
  if (cap !== null && !Object.keys(PRICING).some(k => model === k || model.startsWith(k + "-"))) {
    throw new Error("Model has no configured budget rate");
  }
  if(hasRequestBudget()&&!Object.keys(PRICING).some(k=>model===k||model.startsWith(k+'-')))throw new Error('Unknown request budget rate');
  const settleRequest=reserveRequestCost(costUsd(model,inputBound,outputBound));
  const id = randomUUID();
  const db = supabaseAdmin();
  let data:unknown;
  // Retry the same reservation ID, never another charge or request-budget debit.
  for(let attempt=0;attempt<3;attempt++){
    caller?.throwIfAborted();
    const args={p_id:id,p_provider:provider,p_model:model,p_reserved:costUsd(model,inputBound,outputBound),p_cap:cap};
    const deadline=AbortSignal.any([AbortSignal.timeout(attempt<2?5000:8000),...(caller?[caller]:[])]);
    const result=await criticalDatabaseCall<boolean>('reserve_provider_usage',args,deadline,()=>db.rpc('reserve_provider_usage',args).abortSignal(deadline));
    if(!result.error){data=result.data;break;}
    caller?.throwIfAborted();
    const transient=['PGRST003','57014','53300','08006'].includes(result.error.code??'') || /abort|timeout|timed out|fetch failed/i.test(result.error.message??'');
    if(attempt===2||!transient){console.warn('[provider-usage] reservation unavailable',result.error.code??'transport');throw new Error('Model budget service unavailable');}
    await new Promise(resolve=>setTimeout(resolve,100+Math.floor(Math.random()*200)));
  }

  if (data !== true) throw new Error("Daily model budget reached");
  let settled=false;
  return async (input: number, output: number) => {
    if (settled||![input, output].every(n => Number.isSafeInteger(n) && n >= 0)) return;
    settled=true;
    const actual=costUsd(model,input,output);
    // Request-local budget is reconciled immediately, before a verifier or
    // another model call can reserve. The durable original reservation already
    // protects the daily cap while the idempotent usage update is pending.
    settleRequest(actual);
    const persist=async()=>{
      try{
        for(let attempt=0;attempt<2;attempt++){
          const deadline=AbortSignal.timeout(8000);
          const {error}=await criticalDatabaseCall('usage_finalize',{p_id:id,p_input:input,p_output:output,p_cost:actual},deadline,()=>db.from('provider_usage_ledger').update({input_tokens:input,output_tokens:output,estimated_usd:actual}).eq('id',id).abortSignal(deadline));
          if(!error)return;
          const transient=['PGRST003','57014','53300','08006'].includes(error.code??'')||/abort|timeout|timed out|fetch failed/i.test(error.message??'');
          if(attempt||!transient)break;
          await new Promise(r=>setTimeout(r,100+Math.floor(Math.random()*200)));
        }
        console.error('Could not settle provider usage',id);
      }catch{console.error('Could not settle provider usage',id);}
      // Unknown usage stays conservatively reserved, never recorded as zero.
    };
    const pending=persist();
    if(process.env.VERCEL==='1'){waitUntil(pending);return;}
    await pending;
  };
}
