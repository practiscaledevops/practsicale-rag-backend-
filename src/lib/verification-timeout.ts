/** Bound verification by observed model latency and the remaining request deadline. */
export function verificationTimeoutMs(modelId:string,shortAnswer:boolean,remainingMs:number):number {
 const modelBudget=shortAnswer?(/^claude-(?:sonnet|opus)-5(?:[.-]|$)/i.test(modelId)?25_000:12_000):45_000;
 if(!Number.isFinite(remainingMs))return 1;
 return Math.max(1,Math.min(modelBudget,Math.floor(remainingMs)));
}

/** Six parallel writers create a burst of simultaneous reviews. Let an
 * in-flight check finish under load instead of multiplying model work.
 * Keep the retry inside the caller's separate 48s outer deadline. */
export function scriptCheckTimeoutMs(model:string,focused:boolean,clip:boolean,retry:boolean,remaining:number,contextChars:number){
 if(focused&&clip&&!retry&&remaining>50000&&contextChars<=40000&&model==='gpt-6.1-sol')return 24000;
 return focused&&retry?18000:14000;
}

/** Claude 5 verification can consume the old 1,000-token ceiling before emitting JSON. */
export function verificationTokenLimit(modelId:string):number {
 return /^claude-(?:sonnet|opus)-5(?:[.-]|$)/i.test(modelId)?2500:1000;
}

/** Small evidence-backed edits normally verify in a few seconds. Recover a
 * stalled provider within the old 45 s window, keeping the same evidence
 * and policy and never using the answer size to change the writer's limit. */
export function answerCheckTimeoutMs(model:string,short:boolean,remaining:number,retry:boolean,edit:boolean,words:number,evidenceChars:number){
 const compact=edit && model==='gpt-6.1-sol' && !short && words>0 && words<=80 && evidenceChars<=16000;
 if(!Number.isFinite(remaining))return 1;
 if(compact)return Math.max(1,Math.min(retry?35000:10000,Math.floor(remaining)));
 return retry?Math.max(1,Math.min(20000,Math.floor(remaining))):verificationTimeoutMs(model,short,remaining);
}
