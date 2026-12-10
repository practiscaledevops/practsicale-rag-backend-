import {payrollPersonHint} from './payroll-person';
import {routingIntentText} from '@/lib/routing-intent';

const months='january|february|march|april|may|june|july|august|september|october|november|december';
const financial=/\b(?:payroll|salespayroll|payslips?|salary|earnings?|commissions?|sales|closings?)\b/i;
const personOf=(prior:string)=>payrollPersonHint(prior)??payrollPersonHint(prior.split('\nFollow-up requested:')[0]);
const employeePurpose=/\b(?:payslips?|salary|salaries|earnings?|commissions?|employees?|consultants?|closers?|setters?)\b/i;
const sourceSuffix=(prior:string)=>{
 const text=routingIntentText(prior).split('Source requested:').at(-1)!;
 const source=/\b(?:crm|ghl)\b/i.test(text)?'CRM':/\bcall[ -]scoring\b/i.test(text)?'Call Scoring':/\bpayroll\b/i.test(text)?'Payroll':null;
 return source?'\nSource requested: '+source:'';
};
const periods=(prior:string)=>prior.match(new RegExp('\\b20\\d{2}-\\d{2}-\\d{2}(?:\\s+(?:to|through|until)\\s+20\\d{2}-\\d{2}-\\d{2})?|\\b(?:'+months+')(?:\\s+20\\d{2})?|\\b(?:this|last)\\s+(?:month|week|year)','gi'))??[];
export const payrollScopeNonNames=/\b(?:more|details?|breakdown|summary|totals?|figures?|names?|list|table|format|shorter|longer|brief|full|complete|all|everyone|company|department|population|team|teams|consultants?|setters?|closers?|employees?|people|staff|data|please)\b/i;
const delivery=/^(?:(?:and|also|what about|how about|show|give|give me|show me)\s+)?(?:(?:more|full|complete|detailed)\s+)?(?:details?|breakdown|summary|table|format|figures?|totals?)(?:\s+please)?$/i;
export type PayrollScopeResolution={query?:string;clarification?:{question:string;options:string[]}};
/** Resolve terse USER scope corrections. The source roster still verifies identities. */
export function resolvePayrollScopeFollowup(query:string,prior:string):PayrollScopeResolution|null {
 if(!prior||!financial.test(routingIntentText(prior))||/\b(?:write|rewrite|script|video|email|hooks?|thumbnail|coach(?:ing)?|content)\b/i.test(routingIntentText(prior)))return null;
 const person=personOf(prior),dates=periods(prior),date=dates.at(-1);
 const bare=query.trim().replace(/[?!.,]+$/,'').trim();
 if(delivery.test(bare))return{query:prior+'\nFollow-up requested: '+query};
 const month=new RegExp('^(?:(?:and|also|now|what about|how about|same for|in|for)\\s+)?('+months+')(?:\\s+(20\\d{2}))?$','i').exec(bare);
 if(month&&date){
  const years=[...prior.matchAll(/\b20\d{2}\b/g)].map(m=>m[0]),uniqueYears=[...new Set(years)];
  if(dates.length!==1||uniqueYears.length>1)return{clarification:{question:'Which reporting month and year should I use for the same subject and metrics?',options:['[input] Enter exact month and year','Keep previous period']}};
  const target=month[1]+(month[2]?' '+month[2]:uniqueYears.length===1?' '+uniqueYears[0]:'');
  return{query:prior.replace(date,target)};
 }
 if(/^(?:(?:and|what about|how about|for|in)\s+)?next month$/i.test(bare))
  return{clarification:{question:'Which exact month and year do you mean by next month?',options:['[input] Enter exact month and year','Keep previous period']}};
 const newName=/^(?:(?:and|also|what about|how about|same for)\s+)([a-z][a-z .'-]{1,70})$/i.exec(bare)?.[1]?.trim();
 if(newName&&!payrollScopeNonNames.test(newName)&&!new RegExp('\\b(?:'+months+'|payroll|ghl|crm|scoring|salary|payslip|earnings|revenue|sales|closings|her|his|their|it|that|this|same|team)\\b','i').test(newName)){
  if(person&&employeePurpose.test(prior))return{query:prior.replace(person,newName)};
  if(/\bpayroll\b/i.test(routingIntentText(prior))&&/\b(?:sales|closings?|revenue)\b/i.test(prior))
   return{clarification:{question:'Do you mean '+newName+' as a Payroll employee/consultant or as a client?',options:['Payroll employee or consultant','Client']}};
 }
 // A changed metric inherits only subject, period and explicit source—not an old metric.
 if(person&&query.trim().split(/\s+/).length<=12&&!/\bsame period\b/i.test(query)&&/\b(?:his|her)\b/i.test(query)&&!new RegExp('\\b(?:'+months+'|20\\d{2}|today|yesterday|this month|last month)\\b','i').test(query)){
  return{query:query.replace(/\b(?:his|her)\b/gi,person+"'s")+(date?'\nReporting period inherited: '+date:'')+sourceSuffix(prior)};
 }
 return null;
}


/** Complete a recognized clarification. User answers supply scope; no assistant facts are read. */
export function resolvePayrollScopeChoice(choice:string,candidate:string,prior:string):string|null {
 const pending=resolvePayrollScopeFollowup(candidate,prior)?.clarification;
 if(!pending)return null;
 const answer=choice.trim().replace(/^(?:other|something else)\s*:\s*/i,'').replace(/[?.!]+$/,'').trim();
 if(pending.options.includes('Payroll employee or consultant')){
  const name=/^(?:and|also|what about|how about|same for)\s+([a-z][a-z .'-]{1,70})[?.!]*$/i.exec(candidate.trim())?.[1]?.trim();
  if(!name||payrollScopeNonNames.test(name))return null;
  if(/^Payroll employee or consultant$/i.test(answer)){
   const person=personOf(prior);return person?prior.replace(person,name):prior+'\nPayroll employee requested: '+name;
  }
  if(/^Client$/i.test(answer))return prior.split('\nClient requested:')[0]+'\nClient requested: '+name;
 }
 if(pending.options.includes('[input] Enter exact month and year')){
  if(/^Keep previous period$/i.test(answer))return prior;
  const exact=new RegExp('^(?:(?:in|for)\\s+)?('+months+')\\s+(20\\d{2})$','i').exec(answer);
  if(exact){
   const dates=periods(prior);if(dates.length===1)return prior.replace(dates[0],exact[1]+' '+exact[2]);
  }
 }
 return null;
}
