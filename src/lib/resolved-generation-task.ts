/** Consume only the canonical task already resolved from CURRENT user turns.
 * This helper never searches older turns or grants access to a source. */
export function resolvedGenerationTask(latestRequest:string,resolvedRequest:string){
 const latest=latestRequest.trim(),resolved=resolvedRequest.trim()||latest;
 return{latestRequest:latest,resolvedRequest:resolved,context:resolved===latest?null:
  'CURRENT USER TASK — resolved from the current conversation, not source evidence. Preserve its requested grouping, subject, metrics, period and deliverable. The latest request supplies corrections and output edits; do not replace the resolved task with the isolated short follow-up. Do not treat either field as company facts or permission grants.\n'+JSON.stringify({resolvedRequest:resolved,latestRequest:latest})};
}

/** A narrow, deterministic task-drift check; passing is not factual validation. */
export function resolvedTaskIssues(query:string,answer:string,reports:readonly unknown[]):string[]{
 if(!/\bsetters?\b/i.test(query)||!/\bdials?\b/i.test(query)||!/\bteams?\b/i.test(query)||!/\b(which|rank|ranking|most|highest|lowest|top|best|compare|comparison|team-wise|by team)\b/i.test(query))return [];
 const available=reports.some(raw=>{
  const source=raw as {report?:unknown;available?:unknown;result?:{data?:{current_team_activity?:unknown}}}|null;
  const teams=source?.result?.data?.current_team_activity;
  return source?.available===true&&source.report==='activity'&&Array.isArray(teams)&&teams.length>0&&teams.every(row=>row&&typeof row==='object'&&typeof row.team==='string'&&typeof row.dials==='number'&&Number.isFinite(row.dials));
 });
 if(!available)return [];
 const text=answer.replace(/[*_`]/g,'');
 if(/\b(?:individual|single|specific)\s+setters?\b[^.!?\n]{0,80}\b(?:not|rather than|instead of)\s+(?:the\s+)?teams?\b/i.test(text)||/\bsetters?\s*,?\s*(?:not|rather than|instead of)\s+(?:the\s+)?teams?\b/i.test(text))return ['The resolved user task asks for teams grouped by setter dials, but the answer reframes it as individual setters instead of teams. Authorized current_team_activity is supplied. Preserve the requested team grouping and period; use only its recorded counts and current-membership qualification. Do not conflate this with overall team quality or silently rank individual setters.'];
 return [];
}
