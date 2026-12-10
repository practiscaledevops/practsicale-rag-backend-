/** A routing view only. Keep the original request for generation, verification,
 * permissions, factual filters and saved conversation context. Negated commands
 * must not nominate the very source/metric the user said not to substitute. */
export function routingIntentText(query:string):string {
 const stop='(?=[.!?;\\n]|,?\\s+\\b(?:but|instead|rather|however|only)\\b|,?\\s+and\\s+(?:show|give|tell|list|write|use|fetch|calculate|compare)\\b|$)';
 const verbs='(?:substitut(?:e|ing)|use|using|include|including|fetch|fetching|pull|pulling|retrieve|retrieving|read|reading|consult|consulting|analy[sz](?:e|ing)|audit|auditing|classify|classifying|investigate|investigating|create|generate|write|guess|infer|replace|change|modify|update|edit|alter|touch|mutate)';
 let positive=query.replace(new RegExp('\\b(?:do\\s+not|don[\'’]t|never)\\s+'+verbs+'\\b[^.!?;\\n]*?'+stop,'gi'),' ');
 positive=positive.replace(new RegExp('(?:^|[.!?;,\\n])\\s*(?:avoid|omit|exclude)\\s+[^.!?;\\n]*?'+stop,'gi'),' ');
 positive=positive.replace(new RegExp('\\bwithout\\s+(?:using|fetching|reading|analy[sz]ing|substituting)\\b[^.!?;\\n]*?'+stop,'gi'),' ');
 positive=positive.replace(/\bno\s+(?:call|transcript|scorecard)\s+analysis\s+(?:is\s+)?(?:needed|required|necessary)\b/gi,' ');
 // This is source preference, unlike positive filters such as "not closed",
 // "without CRM links", and "not only Payroll", which remain untouched.
 positive=positive.replace(/\bnot\s+(?:ghl|crm|payroll|call[ -]scoring(?:\s+app)?)\b/gi,' ');
 return positive.replace(/[ \t]+/g,' ').trim();
}
