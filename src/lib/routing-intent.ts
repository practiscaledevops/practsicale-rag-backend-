/** A routing view only. Keep the original request for generation, verification,
 * permissions, factual filters and saved conversation context. Negated commands
 * must not nominate the very source/metric the user said not to substitute. */
export function routingIntentText(query:string):string {
 const stop='(?=[.!?;\\n]|,?\\s+\\b(?:but|instead|rather|however|only)\\b|,?\\s+and\\s+(?:show|give|tell|list|write|use|fetch|calculate|compare)\\b|$)';
 const verbs='(?:substitut(?:e|ing)|use|using|include|including|fetch|fetching|pull|pulling|retrieve|retrieving|read|reading|consult|consulting|analy[sz](?:e|ing)|audit|auditing|classify|classifying|investigate|investigating|add|merge|mix|count|create|generate|write|expose|disclose|reveal|publish|mention|name|guess|infer|replace|change|modify|update|edit|alter|touch|mutate)';
 let positive=query.replace(new RegExp('\\b(?:do\\s+not|don[\'’]t|never)\\s+'+verbs+'\\b[^.!?;\\n]*?'+stop,'gi'),' ');
 positive=positive.replace(new RegExp('(?:^|[.!?;,\\n])\\s*(?:avoid|omit|exclude)\\s+[^.!?;\\n]*?'+stop,'gi'),' ');
 positive=positive.replace(new RegExp('\\bwithout\\s+(?:using|fetching|reading|analy[sz]ing|substituting)\\b[^.!?;\\n]*?'+stop,'gi'),' ');
 // Output redaction is a constraint on the draft, not a request to fetch
 // the sensitive source. Only the routing view changes; generation retains it.
 positive=positive.replace(/\bkeep\s+[^.!?;\n]{1,200}?\s+out\s+of\s+(?:(?:the|this|that|public|final)\s+){0,3}(?:script|video|copy|answer|response|message|post|email)\b/gi,clause=>/\b(clients?|prospects?|employees?|staff|payroll|salary|salaries|payslips?|personnel|names?|identit(?:y|ies)|personal|private|confidential)\b/i.test(clause)?' ':clause);
 positive=positive.replace(/\bno\s+(?:call|transcript|scorecard)\s+analysis\s+(?:is\s+)?(?:needed|required|necessary)\b/gi,' ');
 // This is source preference, unlike positive filters such as "not closed",
 // "without CRM links", and "not only Payroll", which remain untouched.
 positive=positive.replace(/\bnot\s+(?:ghl|crm|payroll|call[ -]scoring(?:\s+app)?)\b/gi,' ');
 // Roman Urdu source/metric exclusions stay in the original prompt, but cannot
 // nominate those prohibited call metrics as positive report-routing intent.
 positive=positive.replace(/\b(?:call[ -]?scoring|scoring|ghl|crm)\b[^.!?;\n]{0,100}?\bko\b[^.!?;\n]{0,60}?\b(?:add|include|mix|merge|use)\s+(?:mat|nahi|nahin)\s+(?:karna|karo|karen)\b/gi,' ');
 positive=positive.replace(/\bsalespayroll\b/gi,'Sales Payroll');
 return positive.replace(/[ \t]+/g,' ').trim();
}
