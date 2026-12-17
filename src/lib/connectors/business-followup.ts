import {resolvePayrollScopeFollowup,resolvePayrollScopeChoice,payrollScopeNonNames} from './payroll-scope-followup';
import {routingIntentText} from '@/lib/routing-intent';
import {latestCallCount,resolveCallClarificationReply} from '@/lib/request-plan';
import {payrollPersonHint} from './payroll-person';
import { needsSynthesis } from '@/lib/response-guidance';
/** Resolve narrow drill-down follow-ups from user turns only. Never use assistant prose as evidence. */
function hasNamedTeam(query:string){return /\bteam\s+(?!(?:leader|lead|manager|members?|performance|performs?|performed|period|figures?|denominator|and|or|with|without|that|this|its|our)\b)[a-z]+/i.test(query);}
function inheritScope(query:string,prior:string){
 // A fresh call cohort cannot be parsed from concatenated old and new
 // filters. Inherit the requested analysis topic, never old roster values.
 if(latestCallCount(query)!==undefined&&!/\b(?:same (?:period|team|consultant|person)|payroll|earnings?|salary|show[ -]?rate|ghl)\b/i.test(query)){
  if(/\bsame (?:analysis|breakdown|review)\b/i.test(query)){
   const previous=prior.split('\nFollow-up requested: ').reverse().find(q=>latestCallCount(q)!==undefined);
   if(previous&&/\b(?:concerns?|pain[ -]?points?|objections?|blockers?)\b/i.test(previous))
    return query.replace(/\b(?:the )?same (?:analysis|breakdown|review)\b/i,'an analysis of client concerns and pain points');
  }
  return query;
 }
 const scoped=resolvePayrollScopeFollowup(query,prior);
 if(scoped)return scoped.query??query;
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
 if(prior && missingClient && !payrollScopeNonNames.test(missingClient[1]) && /\b(closings?|closed|sales)\b/i.test(prior) && !/\b(team|ghl|crm|payroll|call scoring)\b/i.test(missingClient[1]))return prior.split('\nClient requested:')[0]+'\nClient requested: '+missingClient[1].trim();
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

type ScopeTurn={role:string;content:string};
type PendingScope={candidate:string;prior:string;pending:NonNullable<ReturnType<typeof resolvePayrollScopeFollowup>>['clarification'];matched:boolean};
type ScopeReplay={prior:string;pending:PendingScope|null;lastAssistant:string;users:number};
const recognizedFinancialQuestion=/^(?:Do you mean .{1,100} as a Payroll employee\/consultant or as a client\?|Which exact month and year do you mean by next month\?|Which reporting month and year should I use for the same subject and metrics\?)/i;
const recognizedCallQuestion=/which consultant|whose calls|company.wide call library|how many[\s\S]{0,100}calls?|recent calls[\s\S]{0,80}(?:use|between)|call count|exact requested set|exact latest|verified recording times only/i;
const financialChoiceReply=(query:string)=>/^(?:other|something else|enter exact month and year|keep previous period|Payroll employee or consultant|Client|(?:in|for)?\s*(?:january|february|march|april|may|june|july|august|september|october|november|december))\b/i.test(query.trim().replace(/^\[input\]\s*/i,''));
function normalizeBusinessText(s:string){
 const words:Record<string,string>={hw:'how',mch:'much',earnd:'earned',eraned:'earned',earnned:'earned',clsoed:'closed',clsoings:'closings',closngs:'closings',salry:'salary',commision:'commission',mnth:'month',montth:'month',dis:'this',consulant:'consultant',consulants:'consultants'};
 return s.replace(/\b[a-z]+\b/gi,w=>words[w.toLowerCase()]??w).replace(/\bhowmuch\b/gi,'how much');
}
function historyBefore(query:string,turns:ScopeTurn[]){
 const history=turns.slice(-81);if(history.at(-1)?.role==='user'&&history.at(-1)?.content===query)history.pop();
 const bounded=history.slice(-80);let users=0,start=0;
 for(let i=bounded.length-1;i>=0;i--)if(bounded[i].role==='user'&&++users===40){start=i;break;}
 return bounded.slice(start);
}
/** One bounded pass. Assistant text only recognizes the pending local question;
 * it never contributes a person, period, source metric or factual answer. */
function replayBusinessScope(history:ScopeTurn[]):ScopeReplay{
 const state:ScopeReplay={prior:'',pending:null,lastAssistant:'',users:0};
 const previous:ScopeTurn[]=[];
 for(const turn of history){
  if(turn.role==='assistant'){
   state.lastAssistant=turn.content;
   // Reject ordinary answer prose before attempting any pending-question match.
   if(!recognizedFinancialQuestion.test(turn.content.trim().replace(/^\*\*/,'')))state.pending=null;
   else if(state.pending?.pending&&turn.content.includes(state.pending.pending.question))state.pending.matched=true;
   else state.pending=null;
  }else if(turn.role==='user'){
   advanceBusinessUser(state,turn.content,previous);state.users++;
  }
  previous.push(turn);
 }
 return state;
}
function advanceBusinessUser(state:ScopeReplay,raw:string,history:ScopeTurn[]):string{
 let query=raw;
 if(state.pending?.matched){
  const resolved=resolvePayrollScopeChoice(raw,state.pending.candidate,state.pending.prior);
  if(resolved){query=resolved;state.pending=null;}
  else if(financialChoiceReply(raw)){
   state.pending.matched=false;state.lastAssistant='';return raw;
  }else state.pending=null;
 }
 if(recognizedCallQuestion.test(state.lastAssistant))query=resolveCallClarificationReply(query,history);
 query=normalizeBusinessText(query);
 const pending=resolvePayrollScopeFollowup(query,state.prior)?.clarification;
 const previous=state.prior;
 state.prior=inheritScope(query,previous).slice(-16000);
 state.pending=pending?{candidate:query,prior:previous,pending,matched:false}:null;
 state.lastAssistant='';
 return state.prior;
}
export function businessFollowup(query:string,turns:ScopeTurn[]){
 const history=historyBefore(query,turns),state=replayBusinessScope(history);
 return advanceBusinessUser(state,query,history);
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
/** Optional early clarification with the same bounded iterative scope replay. */
export function payrollScopeClarification(query:string,turns:ScopeTurn[]){
 const state=replayBusinessScope(historyBefore(query,turns));
 if(state.pending?.matched){
  if(resolvePayrollScopeChoice(query,state.pending.candidate,state.pending.prior))return null;
  if(financialChoiceReply(query))return state.pending.pending??null;
 }
 return resolvePayrollScopeFollowup(query,state.prior)?.clarification??null;
}
