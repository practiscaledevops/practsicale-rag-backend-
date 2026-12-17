import {it,expect} from 'vitest';
import {businessFollowup} from '@/lib/connectors/business-followup';
import {resolveReviewFilterWithHistory} from '@/lib/call-review';
import {writingDirection,rankFramework} from '@/lib/writing-framework';

const [first,edit,next]=["Analyze last 10 calls from low ticket & High Ticket calls from HomeCare niche, and take out the concerns for not closing","Now make the scripts on these concerns. following best copywriting frameworks.","Now do the same analysis for the last 10 NEMT HT calls that did not close."];
const history=[first,edit].map(content=>({role:'user',content}));
const opts={referenceDate:'2026-12-18',knownConsultants:[]};
it('does not apply a previous mixed-ticket filter when switching to a fresh cohort after scripts',()=>{
 const task=businessFollowup(next,history);
 expect(task).toContain('concerns');
 expect(task).not.toContain('HomeCare');
 const f=resolveReviewFilterWithHistory(task,history,opts);
 expect(f).toMatchObject({latestCount:10,practiceType:'NEMT',ticketCategory:'high_ticket',crmStatus:'not_closed'});
 expect(f.consultants).toBeUndefined();
 expect(resolveReviewFilterWithHistory(first,[],opts).crmStatus).toBeUndefined();
});
it('does not lose a fresh LT or named consultant selection or interpret generated text as filters',()=>{
 const q="Analyze last 12 LT Home Care calls by Kate Melody that didn't close.";
 expect(businessFollowup(q,[...history,{role:'assistant',content:'NEMT HT'}])).toBe(q);
 const f=resolveReviewFilterWithHistory("Analyze last 12 LT Home Care calls that didn't close.",history,opts);
 expect(f).toMatchObject({latestCount:12,ticketCategory:'low_ticket',crmStatus:'not_closed'});
});
it('distinguishes a saved strategy and framework from the same brand’s second playbook',()=>{
 const base={id:'a',name:'PractiScale VSL Strategy & Framework',ref:'A',status:'active',version:2,object_type:'framework',content_format:null,internal_validation:'unvalidated',effective_from:null,effective_until:null,priority:'normal',brand:null,funnel_stage:null};
 const other={...base,id:'b',name:'PractiScale VSL Framework Playbook',ref:'B'};
 const d=writingDirection("Write a short main VSL for PractiScale for US home care agency owners worried that introductions might not turn into referrals. Use our saved VSL strategy and framework. Keep the spoken part under 170 words. Include the production notes required by the framework.")!;
 expect(rankFramework(d,[base,other])?.ref).toBe('A');
 expect(rankFramework(d,[base,{...base,id:'c'}])).toBeNull();
 expect(rankFramework(writingDirection('Write a VSL using our VSL framework playbook')!,[base,other])?.ref).toBe('B');
});
