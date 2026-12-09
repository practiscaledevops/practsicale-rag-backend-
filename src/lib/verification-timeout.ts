/** Bound verification by observed model latency and the remaining request deadline. */
export function verificationTimeoutMs(modelId:string,shortAnswer:boolean,remainingMs:number):number {
 const modelBudget=shortAnswer?(/^claude-(?:sonnet|opus)-5(?:[.-]|$)/i.test(modelId)?25_000:12_000):45_000;
 if(!Number.isFinite(remainingMs))return 1;
 return Math.max(1,Math.min(modelBudget,Math.floor(remainingMs)));
}

/** Claude 5 verification can consume the old 1,000-token ceiling before emitting JSON. */
export function verificationTokenLimit(modelId:string):number {
 return /^claude-(?:sonnet|opus)-5(?:[.-]|$)/i.test(modelId)?2500:1000;
}
