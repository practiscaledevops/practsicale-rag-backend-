import {it,expect} from 'vitest';
import {isObjectionBrief,priorObjectionBrief,OBJECTION_TASK,objectionDelivery} from '@/lib/objection-writing';
import {callSelectionFiltersChanged} from '@/lib/call-selection-reference';
import {requestedDeliverable} from '@/lib/request-plan';
const original='Analyze last 10 low ticket calls from Home Care and identify concerns.';
const brief='Act as a VSL writer. Turn the existing objection insights from Call Scoring into scripts. In Afra’s tone. Avoid “In today’s competitive world”. For every objection give A through E.\nObjections:\n• Price: not affordable\n• Capacity: paperwork';
const correction='You have already given me those objections, after this: '+original;
const turns=(...texts:string[])=>texts.map(content=>({role:'user',content}));
it('keeps style, examples and the number of objections out of the signed call selection',()=>{
 expect(isObjectionBrief(brief)).toBe(true);
 expect(requestedDeliverable(OBJECTION_TASK)).toBe('writing');
 expect(objectionDelivery(brief)).toContain('2 distinct');
 expect(callSelectionFiltersChanged(brief,{isReview:true,latest:true,latestCount:10,ticketCategory:'low_ticket',practiceType:'Home Care'})).toBe(false);
});
it('restores the requested deliverable only for an exact source reminder after the writing task',()=>{
 expect(priorObjectionBrief(correction,turns(original,brief,correction))).toBe(brief);
 expect(priorObjectionBrief(correction,turns(original,brief,'Coach a different team',correction))).toBeUndefined();
 expect(priorObjectionBrief(correction.replace('10','12'),turns(original,brief))).toBeUndefined();
});
it.each(['Use the latest 20 calls','Use calls from March','Use high-ticket calls','Use Payroll','Use calls by David','Audit the latest calls','Select consultant David'])('respects explicit scope changes %s',extra=>{
 expect(isObjectionBrief(brief+'\n'+extra)).toBe(false);
});
