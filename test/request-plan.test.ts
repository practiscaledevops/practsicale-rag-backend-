import {it,expect} from 'vitest';
import {readFileSync} from 'node:fs';
import {latestCallCount,planCompanyRequest,requestedDeliverable} from '@/lib/request-plan';
import {resolveReviewFilterWithHistory,parseCallReviewFilter} from '@/lib/call-review';
import {withPromptContract,PROMPT_CONTRACTS,CONTRACT_VERSION} from '@/lib/prompt-contracts';
import {eligibleKnowledge,evidenceLabel} from '@/lib/knowledge-evidence';
import {detectWorkModeHeuristic} from '@/lib/work-modes';
it.each(['Develop ten complete video scripts using our sales research.','Generate scripts from our playbooks.','Based on these calls script ready kardo','Write a VSL using the latest two calls'])('preserves the finished writing deliverable: %s',q=>expect(requestedDeliverable(q)).toBe('writing'));
it('keeps an audit of an existing script as analysis',()=>expect(requestedDeliverable('Review this script for factual accuracy')).toBe('analysis'));
it('uses writing mode for the real long brief despite incidental training and strategy words',()=>{const q=readFileSync(new URL('./fixtures/creative-video-brief.txt',import.meta.url),'utf8');expect(requestedDeliverable(q)).toBe('writing');expect(detectWorkModeHeuristic(q)).toBe('copywriter');});
it.each([['latest two calls',2],['last 3 closed calls',3],['latest HT calls',1],['aakhri do calls batao',2],['last week calls',undefined]])('parses occurrence-based selection without mistaking a period: %s',(q,n)=>expect(latestCallCount(q as string)).toBe(n));
it('clarifies a materially ambiguous selector without model or database calls',()=>{expect(planCompanyRequest('Write scripts from the last two consultants calls').clarification).toContain('two specific consultants');expect(planCompanyRequest('Show latest 2 calls').clarification).toBeUndefined();});
it('asks about missing referents once, but not when the conversation resolves them',()=>{expect(planCompanyRequest('Write a script from those calls').clarification).toContain('Which calls');expect(planCompanyRequest('Write a script from those calls',[{role:'user',content:'Show Kate November calls'}]).clarification).toBeUndefined();});
it('retains latest-N call identity and ticket filter for the writing follow-up',()=>{const f=resolveReviewFilterWithHistory('Write a script based on those calls',[{role:'user',content:'Show the latest two high ticket calls'},{role:'assistant',content:'A table'}],{referenceDate:'2026-12-09',knownConsultants:[]});expect(f).toMatchObject({latest:true,latestCount:2,ticketCategory:'high_ticket'});expect(parseCallReviewFilter('Show latest 2 closed calls')).toMatchObject({latest:true,latestCount:2,crmStatus:'closed'});});
it.each(Object.keys(PROMPT_CONTRACTS))('adds the runtime contract to active custom prompt without replacing it: %s',uc=>{const p=withPromptContract(uc,'Our custom company voice and rules');expect(p).toContain('Our custom company voice and rules');expect(p).toContain(CONTRACT_VERSION);expect(withPromptContract(uc,p)).toBe(p);});
const active={status:'active',internal_validation:'unvalidated',intelligence_class:'playbook',effective_from:null,effective_until:null};
it('allows unvalidated source teaching but labels it without manufacturing proof',()=>{expect(eligibleKnowledge(active)).toBe(true);expect(evidenceLabel(active)).toContain('not verified PractiScale results');});
it('excludes expired active playbooks from current/default advice, retaining historical evidence when requested',()=>{const expired={...active,effective_until:'2020-01-01'};expect(eligibleKnowledge(expired,'current')).toBe(false);expect(eligibleKnowledge(expired,'any')).toBe(false);expect(eligibleKnowledge(expired,'historical')).toBe(true);});
it.each([{status:'draft'},{status:'archived'},{internal_validation:'rejected'},{effective_from:'2099-01-01'}])('keeps inappropriate company guidance out of current synthesis: %j',change=>expect(eligibleKnowledge({...active,...change})).toBe(false));

it('retrieves both company guidance and call evidence for a mixed task rather than trusting one source keyword',async()=>{
 const {evidenceSourcesForTask}=await import('@/lib/router');
 expect(evidenceSourcesForTask('Write scripts using these consultant calls',['transcript'])).toEqual(expect.arrayContaining(['document','transcript','call_score']));
 expect(evidenceSourcesForTask('Recommend coaching from our calls',['coaching'])).toEqual(expect.arrayContaining(['document','transcript','call_score']));
});

it('does not confuse supporting examples with the requested parent deliverable',()=>{
 expect(requestedDeliverable('Create a full training course including email scripts')).toBe('build');
 expect(detectWorkModeHeuristic('Create a full training course including email scripts')).toBe('training_builder');
 expect(requestedDeliverable('Create a call report for Kate')).toBe('report');
 expect(requestedDeliverable('Do not create a call report. Write video scripts instead')).toBe('writing');
 expect(requestedDeliverable('sales guidelines')).toBe('coaching');
 expect(requestedDeliverable('how in LT and HT earning by kate melody only?')).toBe('report');
});

it('does not interpret internal conversation labels as source outcome filters',()=>{
 const q='Show the latest two not closed calls\nFollow-up requested: Write a VSL based on those calls';
 const f=parseCallReviewFilter(q);expect(f).toMatchObject({latest:true,latestCount:2,crmStatus:'not_closed'});expect(f.originalOutcome).toBeUndefined();
 expect(parseCallReviewFilter('Show Follow Up calls').originalOutcome).toBe('FOLLOW_UP');
});

it('selects the company-wide low-ticket VSL source instead of generic RAG',()=>{
 const q='Using the latest 1 company-wide low-ticket call with verified recording times only and its complete transcript, write a 60-second video script answering one supported prospect concern. Anonymize the client, do not invent results or guarantees. Include a title, hook, spoken body and CTA. Under 180 words.';
 expect(planCompanyRequest(q)).toMatchObject({latestCount:1,exactSelection:true,deliverable:'writing'});
 expect(planCompanyRequest(q).clarification).toBeUndefined();
 expect(parseCallReviewFilter(q)).toMatchObject({latest:true,latestCount:1,verifiedTimesOnly:true,ticketCategory:'low_ticket'});
});
it.each(['latest 3 company-wide low-ticket calls','recent 3 recorded sales calls','aakhri teen company-wide calls'])('accepts natural qualifiers: %s',q=>expect(latestCallCount(q)).toBe(3));
it.each(['last 5 days calls','last week calls','last 2 consultants calls'])('does not turn period/consultant count into call count: %s',q=>expect(latestCallCount(q)).toBeUndefined());
it('clarifies unparsed latest intent',()=>expect(planCompanyRequest('Write from the latest thirty company-wide calls').clarification).toContain('Which recent calls'));
it('defaults verified timestamps, preserving strict unknown-time selection',()=>{
 expect(parseCallReviewFilter('latest 80 company-wide calls')).toMatchObject({latest:true,latestCount:80,verifiedTimesOnly:true});
 expect(parseCallReviewFilter('latest 80 calls including unknown times')).toMatchObject({latest:true,verifiedTimesOnly:false});
});


it('keeps the original writing deliverable when Other replaces the call selection',async()=>{
 const {businessFollowup}=await import('@/lib/connectors/business-followup');
 const {needsCallResearchJob}=await import('@/lib/request-plan');
 const original='Analyse my last 30 calls and help me create a video answering the most repetitive concern, with thumbnail text, a 5-minute video script and YouTube title.';
 const answer='Use all Assisted Living calls by Kate Melody on December 8, 2026 instead of the last 30. Keep the requested title, thumbnail and 5-minute video script, anonymize prospects and do not invent guarantees.';
 const history=[{role:'user',content:original},{role:'assistant',content:planCompanyRequest(original).clarification!}];
 const resolved=businessFollowup(answer,[...history,{role:'user',content:answer}]);
 expect(resolved).toContain('create a video answering the most repetitive concern');
 expect(resolved).not.toContain('my last 30 calls');
 expect(requestedDeliverable(resolved)).toBe('writing');expect(needsCallResearchJob(resolved)).toBe(true);
 const filter=resolveReviewFilterWithHistory(resolved,history,{referenceDate:'2026-12-10',knownConsultants:['Kate Melody'],timeZone:'Asia/Karachi'});
 expect(filter).toMatchObject({consultants:['Kate Melody'],date:'2026-12-08',practiceType:'Assisted Living'});
 expect(filter.latest).toBeFalsy();
});
it('does not inherit a call analysis brief for an unrelated Other answer',async()=>{
 const {resolveCallClarificationReply}=await import('@/lib/request-plan');
 const original='Analyze my last 30 calls and create a video script';
 const history=[{role:'user',content:original},{role:'assistant',content:planCompanyRequest(original).clarification!}];
 expect(resolveCallClarificationReply('Write a general email about our new offer.',history)).toBe('Write a general email about our new offer.');
});
