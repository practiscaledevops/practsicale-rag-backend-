import {answerWordLimit} from './answer-length';
import {requestedDeliverable} from './request-plan';
import {routingIntentText} from './routing-intent';
/** Output shape is selected from the current task, independently of source size.
 * This never reduces retrieval coverage or truncates a finished answer. */
export function deliveryPlan(request:string){
 const task=routingIntentText(request).split('Follow-up requested:').at(-1)??request;
 const kind=requestedDeliverable(task),wordLimit=answerWordLimit(task);
 const detailed=/\b(?:comprehensive|exhaustive|in[ -]depth|detailed|full breakdown|call[ -]by[ -]call|per[ -]call|every call|each call|all details)\b/i.test(task);
 const roster=/\b(?:roster|consultant[ -]wise|per[ -]call|call[ -]by[ -]call|call report|calls report)\b/i.test(task);
 const includeRoster=roster||kind==='report';
 const targetWords=wordLimit!==null?null:!detailed&&(kind==='analysis'||kind==='coaching')?(kind==='coaching'?250:500):null;
 return {kind,wordLimit,includeRoster,detailed,targetWords};
}
export function deliveryInstruction(request:string){
 const p=deliveryPlan(request);
 return 'CURRENT DELIVERABLE CONTRACT: '+JSON.stringify(p)+'. '+
  (p.includeRoster?'Provide the requested reporting tables and complete requested rows. ':'Do not add a full call roster, consultant-wise summary, status/category totals or definition tables merely because call evidence is present. Use cited examples and material coverage/conflict notes relevant to the requested output. ')+
  (p.wordLimit!==null?'Respect the explicit whole-answer word ceiling. ':p.targetWords?'Normally aim for about '+p.targetWords+' words; exceed this only to complete explicitly requested parts or retain material evidence qualifications. ':'Preserve the requested depth, script duration and all requested deliverables. ')+
  'Keep all source filters and evidence checks intact. This output contract does not authorize omitting requested calls, inventing counts, hiding source conflicts or treating partial evidence as complete.';
}
