import {routingIntentText} from '@/lib/routing-intent';
import {resolveCallClarificationReply} from '@/lib/request-plan';
import {payrollPersonHint} from './payroll-person';
import { needsSynthesis } from '@/lib/response-guidance';
/** Resolve narrow drill-down follow-ups from user turns only. Never use assistant prose as evidence. */
function hasNamedTeam(query:string){return /\bteam\s+(?!(?:leader|lead|manager|members?|performance|performs?|performed|period|figures?|denominator|and|or|with|without|that|this|its|our)\b)[a-z]+/i.test(query);}
function inheritScope(query:string,prior:string){
 const correction=query.toLowerCase().replace(/[?.!,’']/g,' ').trim().split(/\s+/);
 if(prior&&correction.some(w=>/^setters?$/.test(w))&&correction.length<=10&&correction.every(w=>['i','am','im','m','talking','taking','asking','about','setter','setters','only','just','mean','meant','actually','for','data','the'].includes(w))){
  return prior+'\nPopulation requested: Payroll setters only. Preserve the previously requested grouping, metrics and period.\nScope correction: '+query;
 }
 // Source-only switches retain the last user-requested subject and dates.
 if(prior && /^(?:(?:and|also|then|now)\s+)?(?:(?:what\s+(?:is|does)|how about|what about|check|show(?: me)?|in|from)\s+)?(?:(?:in|does|the)\s+)*(?:ghl|crm|call[ -]scoring(?: app)?|payroll)(?:\s+(?:say|says|show|shows))?[?.! ]*$/i.test(query.trim()))
   return prior.split('\nSource requested:')[0]+'\nSource requested: '+query;
 // Explicit temporal references are scope, not an analysis-intent classifier.
 // A new date or named subject still wins over prior context.
 const newDate=/\b(today|yesterday|(?:this|last|next)\s+(?:month|week|year)|last\s+\d+\s+(?:days?|hours?)|20\d{2}|january|february|march|april|may|june|july|august|september|october|november|december)\b/i.test(query);
 const newPerson=payrollPersonHint(query);
 if(prior&&!newDate&&/\bsame period\b/i.test(query)&&(hasNamedTeam(query)||newPerson)){
  // Carry only the date phrase when the user explicitly changes the subject.
  // Never paste the old person's metrics or team into the new request.
  const dates=prior.match(/\b20\d{2}-\d{2}-\d{2}(?:\s+(?:through|to|until)\s+20\d{2}-\d{2}-\d{2})?|\b(?:january|february|march|april|may|june|july|august|september|october|november|december)(?:\s+\d{1,2}(?!\d)(?:[–-]\d{1,2}(?!\d))?,?)?(?:\s+20\d{2})?|\b(?:this|last|next)\s+(?:month|week|year)|\blast\s+\d+\s+(?:days?|hours?)/gi);
  if(dates?.length)return query+'\nReporting period inherited: '+dates.at(-1);
 }

 if(prior && !newDate && !hasNamedTeam(query) && !newPerson &&
   (/\bsame (?:team|person|period|figures?)\b/i.test(query) || (needsSynthesis(query)&&/\bwhich (?:action|priority)\b/i.test(query))))
   return prior+'\nFollow-up requested: '+query;
 const missingClient=/^(?:and\s+)?(?:where\s+is|what\s+about|where\s+was)\s+([a-z][a-z .'-]{1,70})[?.! ]*$/i.exec(query.trim());
 if(prior && missingClient && /\b(closings?|closed|sales)\b/i.test(prior) && !/\b(team|ghl|crm|payroll|call scoring)\b/i.test(missingClient[1]))return prior.split('\nClient requested:')[0]+'\nClient requested: '+missingClient[1].trim();
 const priorPerson=payrollPersonHint(prior);
 if(priorPerson&&/^[a-z]+(?:[ .'-]+[a-z]+){0,2}[.]?$/i.test(query.trim())&&!/\b(yes|no|okay|ok|thanks|today|yesterday|month|week|all|everyone|show|tell|how|what|why|and|please)\b/i.test(query)){
   return prior.replace(priorPerson,query.trim());
 }

 if(/\b(he|she|his|her)\b/i.test(query)){
  const person=payrollPersonHint(prior);
  if(person)query=query.replace(/\b(he|she)\b/gi,person).replace(/\b(his|her)\b/gi,person+"'s");
 }

 // Resolve short advisory/edit follow-ups from user intent, never assistant claims.
 if(prior && needsSynthesis(query) && /\b(it|this|that|these|those|them|we|our)\b/i.test(query)
   && !hasNamedTeam(query) && !/\b(company.wide|all teams|today|yesterday|month|week|20\d{2})\b/i.test(query))
   return prior+'\nFollow-up requested: '+query;

 const otherTeam=/^(?:(?:and|what about|how about|also|now|for)\s+)?(team\s+[a-z]+(?:\s+[a-z]+)?)[?.! ]*$/i.exec(query.trim());
 if(otherTeam&&/\b(closed|closings?|sales|show[ -]?rate)\b/i.test(prior)&&/\bteam\s+[a-z]+/i.test(prior)){
  // Keep the requested measure and dates; replace only the previously named team.
  return prior.replace(/\bteam\s+[a-z]+(?:\s+(?!has\b|have\b|closed\b|this\b|last\b|in\b|for\b|show\b|closings?\b)[a-z]+)?/gi,otherTeam[1]);
 }

 const metricFollowup=/\b(show[ -]?rate)\b/i.test(query);
 if(!metricFollowup&&(!/\b(details?|breakdown|each|those|these|them)\b/i.test(query)||! /\b(closings?|sales|deals?|those|these|them)\b/i.test(query)))return query;
 // An explicit scope is a new request, not a reason to reuse another team's scope.
 if(hasNamedTeam(query)||/\b(consultant|closer|setter)\s+[a-z]|\b(company.wide|all teams)\b/i.test(query))return query;

 if(!/\b(closed|closings?|sales|deals?|show[ -]?rate)\b/i.test(prior))return query;
 // Do not override a newly requested date or ticket filter with an old one.
 if(/\b(today|yesterday|month|week|20\d{2}|january|february|march|april|may|june|july|august|september|october|november|december|ht|lt|high.ticket|low.ticket)\b/i.test(query))return query;
 return prior+'\nFollow-up requested: '+query;
}

export function businessFollowup(query:string,turns:{role:string;content:string}[]){
 const users=turns.filter(t=>t.role==='user');if(users.at(-1)?.content===query)users.pop();
 query=resolveCallClarificationReply(query,turns);
 const normalize=(s:string)=>{
   const words:Record<string,string>={hw:'how',mch:'much',earnd:'earned',eraned:'earned',earnned:'earned',clsoed:'closed',clsoings:'closings',closngs:'closings',salry:'salary',commision:'commission',mnth:'month',montth:'month',dis:'this',consulant:'consultant',consulants:'consultants'};
   return s.replace(/\b[a-z]+\b/gi,w=>words[w.toLowerCase()]??w).replace(/\bhowmuch\b/gi,'how much');
 };
 query=normalize(query);
 let previous='';for(const turn of users.slice(-40)){const resolved=resolveCallClarificationReply(turn.content,turns.slice(0,turns.indexOf(turn)));previous=inheritScope(normalize(resolved),previous).slice(-16000);}
 return inheritScope(query,previous);
}

/** Latest explicit source wins; earlier source-switch text is not the current request. */
export function requestedBusinessSource(query:string) {
 query=routingIntentText(query);
 const task=(query.split('Follow-up requested:').at(-1)??query).split('Source requested:').at(-1)??query;
 if(/\b(ghl|crm)\b/i.test(task))return 'crm';
 if(/\bcall[ -]scoring\b/i.test(task))return 'call-scoring';
 if(/\bpayroll\b/i.test(task))return 'payroll';
 return null;
}
