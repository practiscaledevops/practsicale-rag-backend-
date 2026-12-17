import {callDimensions,isSelectionChange} from './call-filter-intent';
import {resolveReviewFilterWithHistory,type ReviewHistoryTurn} from './call-review';
import {isAnswerRefinement,isCallDeliverableContinuation,latestCallCount} from './request-plan';
import {routingIntentText} from './routing-intent';
/** Reconstruct USER selection intent only. An assistant's old roster/status
 * is not evidence and never supplies a missing filter. */
export function resolveCallTaskContinuity(task:string,history:ReviewHistoryTurn[],options:{referenceDate:string;timeZone:string}){
 const users=history.filter(t=>t.role==='user').slice(-40);if(users.at(-1)?.content.trim()===task.trim())users.pop();
 // A retry emitted by the chat UI is a continuation, not a new company-wide
 // filter. Ignore its generic noun phrase when replaying the user's intent.
 const retry=/^select the latest (\d{1,4}) calls? again[.! ]*$/i;
 const priorUser=users.at(-1)?.content.trim()??'';
 const lastReply=[...history].reverse().find(t=>t.role==='assistant')?.content.trim()??'';
 const retryNow=retry.exec(task.trim());
 const origin=[...users].reverse().find(turn=>!retry.test(turn.content.trim())&&latestCallCount(turn.content)!==undefined);
 if(origin&&/\b(payroll|ghl|earnings?|salary|salaries|revenue|show[ -]?rate|attendance|both sources?)\b/i.test(routingIntentText(origin.content)))return null;
 if(!origin||!/\b(concerns?|pain[ -]?points?|objections?|blockers?)\b/i.test(origin.content))return null;
 const swap=isSelectionChange(task);
 const refinement=isAnswerRefinement(task);
 // Once the deliverable changes to a series, "shorter" edits that series.
 // It must not silently turn back into a new concerns analysis.
 if(refinement&&users.slice(users.indexOf(origin)).some(turn=>/\b(scripts?|videos?|vsl|emails?|posts?|ads?|copywriting|headlines?)\b/i.test(turn.content)))return null;
 const legacyReport=retry.test(priorUser)&&/^#*\s*call report\s*[—-]\s*latest\s+\d+\s+call selection/i.test(lastReply);
 const pending=retryNow&&/^the previous call (?:selection|membership)/i.test(lastReply)&&isCallDeliverableContinuation(priorUser)?priorUser:undefined;
 const implicit=!legacyReport&&(refinement||isCallDeliverableContinuation(task));
 if(!swap&&!retryNow&&!refinement&&!isCallDeliverableContinuation(task))return null;
 // Replay presentation-only changes as neutral continuations. Never parse a
 // number of bullets, sentences or words as a new source selection.
 const asAnalysis=(s:string)=>{
  if(isSelectionChange(s)){
   const {ticketCategory,practiceType}=callDimensions(s);
   return ['Analyze',practiceType,ticketCategory==='both'?'HT and LT':ticketCategory?.replace('_',' '),'calls for concerns'].filter(Boolean).join(' ');
  }
  return retry.test(s.trim())||isAnswerRefinement(s)?'Consolidate client concerns and pain points':s;
 };
 const replay=history.map(turn=>turn.role==='user'?{...turn,content:asAnalysis(turn.content)}:turn);
 const filter=resolveReviewFilterWithHistory(asAnalysis(task),replay,{...options,knownConsultants:[]});
 if(!filter.latest||!filter.latestCount)return null;
 if(retryNow&&filter.latestCount!==Number(retryNow[1]))return null;
 if(legacyReport&&filter.latestCount!==Number(retry.exec(priorUser)?.[1]))return null;
 const parts=['the latest '+filter.latestCount,filter.ticketCategory==='both'?'HT and LT':filter.ticketCategory==='high_ticket'?'high-ticket':filter.ticketCategory==='low_ticket'?'low-ticket':'',filter.practiceType??'',filter.crmStatus?filter.crmStatus.replace('_','-'):'','calls'];
 if(filter.consultants?.length)parts.push('by '+filter.consultants.join(' and '));if(filter.date)parts.push('on '+filter.date);if(filter.dateFrom&&filter.dateTo)parts.push('from '+filter.dateFrom+' through '+filter.dateTo);if(filter.originalOutcome)parts.push('with original outcome '+filter.originalOutcome);
 const selection=parts.filter(Boolean).join(' '),deliverable=pending??(swap||retryNow?'Analyze client concerns and pain points':refinement
   ?'Summarize the same client concerns and pain points. '+task.replace(/[.!?]+$/,'')+'. Keep the prior scope and cite the selected reports. Treat top items as a qualitative synthesis unless frequencies are verified'
   :task.replace(/[.!?]+$/,''));
 return{filter,resumedTask:pending,freshRetry:!!retryNow||legacyReport,implicitSelection:implicit,query:deliverable+' using '+selection+'. '+(filter.verifiedTimesOnly?'Use verified recording times only.':''),topic:'client concerns and pain points',ticketSwap:swap};
}
